<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Gdpr\Anonymize;
use BlazingSun\Api\Gdpr\ConsentCookie;
use BlazingSun\Api\Gdpr\ConsentRecorder;
use BlazingSun\Api\Gdpr\GdprMails;
use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Requests;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use BlazingSun\Api\Models\Profiles;
use Closure;

/**
 * The GDPR API of visitors and accounts (docs/ADMIN_PORTAL.md, "GDPR"):
 * - public: the consent endpoint (§3.4: no session, no CSRF token: pages are cached), the current policy versions,
 *   and the guest's privacy request with its e-mailed confirmation (§5);
 * - the logged-in account's privacy page (/settings/privacy/, §4): its data, details, export, consents, requests
 *   and the deletion of the account; and the re-acceptance of changed policies (§3.5);
 * - registration and login go through here first (§8: the terms, privacy policy and minimum age are recorded).
 *
 * Like the rest of /api/account, the account's changes are protected from other sites by its SameSite=Strict session
 * cookie; the guest's request needs a JSON body, which a form on another site cannot send.
 *
 * @phpstan-import-type User from UserStore
 */
final readonly class GdprController
{
    /** [method, path, action] of every route; routes/api.php registers them after the account's (register and login are wrapped). */
    public const array ROUTES = [
        ['POST', '/gdpr/consent', 'consent'],
        ['GET', '/gdpr/policies', 'policies'],
        ['POST', '/gdpr/requests', 'guestRequest'],
        ['POST', '/gdpr/requests/verify', 'verify'],
        ['GET', '/account/privacy', 'privacy'],
        ['POST', '/account/privacy/details', 'saveDetails'],
        ['GET', '/account/privacy/export', 'export'],
        ['POST', '/account/privacy/request', 'accountRequest'],
        ['POST', '/account/privacy/delete', 'deleteAccount'],
        ['GET', '/account/privacy/status', 'status'],
        ['POST', '/account/privacy/accept', 'accept'],
        ['POST', '/account/register', 'register'],
        ['POST', '/account/login', 'login'],
    ];

    public const int MAX_DELETE_ATTEMPTS = 5;

    public const int DELETE_WINDOW_SECONDS = 900;

    /** @param Closure(): int $clock */
    public function __construct(
        private Accounts $accounts,
        private AccountController $account,
        private UserStore $users,
        private Profiles $profiles,
        private GdprSettingsStore $settings,
        private ConsentRecorder $recorder,
        private Requests $desk,
        private GdprRequests $requests,
        private GdprConsents $consents,
        private GdprRecords $records,
        private PersonalData $personalData,
        private GdprMails $mails,
        private LoginThrottle $throttle,
        private Closure $clock,
    ) {
    }

    /** POST /api/gdpr/consent {action, services[], consent_version, banner_hash, page, locale} → {consent_id, issued_at, signature} */
    public function consent(Request $request): JsonResponse
    {
        if (strlen($request->body()) > ConsentRecorder::MAX_BODY_BYTES) {
            throw new HttpException(413, 'The request is too large');
        }
        // Only a browser that has the account's cookie: anybody else costs no session.
        $userId = str_contains($request->header('Cookie') ?? '', 'blazing_account=') ? ($this->accounts->current()['id'] ?? null) : null;

        return new JsonResponse(201, $this->recorder->record($request->json(), $request->ip, $request->header('User-Agent') ?? '', $userId));
    }

    /** GET /api/gdpr/policies — the versions a registration accepts, and the minimum age. */
    public function policies(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['policies' => self::policyList($this->records->currentPolicies()), 'minimum_age' => $this->settings->settings()['minimum_age']]);
    }

    /** POST /api/gdpr/requests {type, email, name, details, privacy} — a guest's request, confirmed by e-mail. */
    public function guestRequest(Request $request): JsonResponse
    {
        if (!str_starts_with(strtolower($request->header('Content-Type') ?? ''), 'application/json')) {
            throw new HttpException(415, 'Send the request as JSON');
        }
        $input = $request->json();
        $this->desk->submitGuest($request->ip, $input['type'] ?? null, $input['email'] ?? null, $input['name'] ?? null, $input['details'] ?? null, ($input['privacy'] ?? false) === true);

        return new JsonResponse(201, ['ok' => true]);
    }

    /** POST /api/gdpr/requests/verify {token} → {reference, due_at} */
    public function verify(Request $request): JsonResponse
    {
        return new JsonResponse(200, $this->desk->verify($request->json()['token'] ?? null));
    }

    /** GET /api/account/privacy — everything the account's privacy page shows. */
    public function privacy(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $settings = $this->settings->settings();
        $cookie = ConsentCookie::parse(self::cookie($request, ConsentCookie::NAME), (int) $settings['consent_version'], $this->settings->secret(), ($this->clock)(), (int) $settings['cookie_days']);

        return new JsonResponse(200, [
            'data' => $this->personalData->export($user['id'], $user['email']),
            'details' => $this->details($user),
            'cookie' => $cookie === null ? null : [...$cookie, 'categories' => GdprSettings::allowedCategories($settings, $cookie['keys'])],
            'consents' => array_map(static fn (array $row): array => array_intersect_key($row, array_flip(['consent_id', 'action', 'services', 'categories', 'consent_version', 'page', 'created_at'])), $this->consents->forUser($user['id'])),
            'acceptances' => array_map(static fn (array $row): array => ['document' => $row['document'], 'version' => $row['version'], 'accepted_at' => $row['accepted_at']], $this->records->acceptances($user['id'])),
            'policies' => self::policyList($this->records->currentPolicies()),
            'requests' => array_map(Requests::forSubject(...), $this->requests->forSubject($user['id'], $user['email'])),
            'request_types' => Requests::ACCOUNT_TYPES,
        ]);
    }

    /** POST /api/account/privacy/details {full_name, phone, address, info, marketing_opt_in} (Art. 16) */
    public function saveDetails(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $errors = [];
        $address = self::text($input['address'] ?? '', 255, 'address', $errors);
        $info = self::text($input['info'] ?? '', 2000, 'info', $errors);
        $marketing = $input['marketing_opt_in'] ?? false;
        if (!is_bool($marketing)) {
            $errors['marketing_opt_in'] = 'Expected true or false';
        }
        $profile = $this->profiles->of($user['id']);
        try {
            $profile = Profile::validate([...$profile, 'full_name' => $input['full_name'] ?? '', 'phone' => $input['phone'] ?? '']);
        } catch (ValidationException $error) {
            $errors = [...$errors, ...array_intersect_key($error->errors, ['full_name' => 1, 'phone' => 1])];
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $this->profiles->save($user['id'], $profile);
        $this->records->saveDetails($user['id'], $address, $info, $marketing === true, ($this->clock)());

        return new JsonResponse(200, ['details' => $this->details($user)]);
    }

    /** GET /api/account/privacy/export — my-data.zip: the export as JSON and as a page to read (Art. 15/20). */
    public function export(Request $request): JsonResponse
    {
        $user = $this->accounts->require();

        return JsonResponse::file($this->personalData->zip($this->personalData->export($user['id'], $user['email'])), 'application/zip', 'my-data.zip', true);
    }

    /** POST /api/account/privacy/request {type, details} — restriction, objection, rectification or other. */
    public function accountRequest(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $name = $this->profiles->of($user['id'])['full_name'];
        $row = $this->desk->submitAccount($user['id'], $user['email'], $name !== '' ? $name : $user['username'], $input['type'] ?? null, $input['details'] ?? null);

        return new JsonResponse(201, ['request' => Requests::forSubject($row)]);
    }

    /** POST /api/account/privacy/delete {password, confirm} — erases the account (Art. 17) and logs out. */
    public function deleteAccount(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $key = substr(hash('sha256', 'gdpr-delete|' . $user['id']), 0, 45);
        if ($this->throttle->failures($key, self::DELETE_WINDOW_SECONDS) >= self::MAX_DELETE_ATTEMPTS) {
            throw new HttpException(429, 'Too many attempts. Try again in 15 minutes.');
        }
        $this->throttle->recordFailure($key);
        $input = $request->json();
        $password = $input['password'] ?? null;
        if (!is_string($password) || !password_verify($password, $user['password_hash'])) {
            throw new HttpException(422, 'The password is not right');
        }
        if (($input['confirm'] ?? false) !== true) {
            throw new HttpException(422, 'Please confirm that the account and its data are deleted for good');
        }
        $this->personalData->erase($user['id']);
        $this->accounts->logout();
        $this->mails->accountDeleted($user['email'], $user['username']);

        return new JsonResponse(200, ['ok' => true]);
    }

    /** GET /api/account/privacy/status — the policies the logged-in account must accept again (none for a visitor). */
    public function status(Request $request): JsonResponse
    {
        $user = $this->accounts->current();

        return new JsonResponse(200, ['reconsent' => $user === null ? [] : $this->pending($user['id'])]);
    }

    /** POST /api/account/privacy/accept {documents: [...]} — accepts the current versions shown in the notice. */
    public function accept(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $documents = $request->json()['documents'] ?? null;
        $pending = $this->pending($user['id']);
        if (!is_array($documents) || array_diff(array_column($pending, 'document'), $documents) !== []) {
            throw new HttpException(422, 'Accept every changed document to go on');
        }
        foreach ($pending as $policy) {
            $this->records->accept($user['id'], $policy['document'], $policy['version'], Anonymize::ip($request->ip), Anonymize::userAgent($request->header('User-Agent') ?? ''), ($this->clock)());
        }

        return new JsonResponse(200, ['reconsent' => []]);
    }

    /**
     * POST /api/account/register {username, email, password, agree, age, marketing} — the account's registration
     * with what §8 adds: the age confirmed, the acceptances of the current terms and privacy policy recorded, and the
     * marketing opt-in (unticked unless chosen) stored with its time.
     */
    public function register(Request $request): JsonResponse
    {
        $input = $request->json();
        if (($input['age'] ?? false) !== true) {
            throw new HttpException(422, 'You need to be at least ' . $this->settings->settings()['minimum_age'] . ' years old to register');
        }
        $response = $this->account->register($request);
        $user = $this->users->byEmail(is_string($input['email'] ?? null) ? $input['email'] : '');
        if ($user !== null) {
            $now = ($this->clock)();
            foreach ($this->records->currentPolicies() as $document => $policy) {
                if ($document !== 'cookies') {
                    $this->records->accept($user['id'], $document, $policy['version'], Anonymize::ip($request->ip), Anonymize::userAgent($request->header('User-Agent') ?? ''), $now);
                }
            }
            $this->records->saveDetails($user['id'], '', '', ($input['marketing'] ?? false) === true, $now);
        }

        return $response;
    }

    /** POST /api/account/login — the account's login; a successful one is remembered for the inactive-account retention. */
    public function login(Request $request): JsonResponse
    {
        $response = $this->account->login($request);
        $user = $this->accounts->current();
        if ($user !== null) {
            $this->records->touch($user['id'], ($this->clock)());
        }

        return $response->withHeader('X-Gdpr-Reconsent', $user !== null && $this->pending($user['id']) !== [] ? '1' : '0');
    }

    /**
     * @param User $user
     * @return array<string, string|bool|int|null>
     */
    private function details(array $user): array
    {
        $profile = $this->profiles->of($user['id']);
        $details = $this->records->details($user['id']);

        return ['full_name' => $profile['full_name'], 'phone' => $profile['phone'], 'address' => $details['address'], 'info' => $details['info'], 'marketing_opt_in' => $details['marketing_opt_in'], 'marketing_opt_in_at' => $details['marketing_opt_in_at']];
    }

    /** @return list<array{document: string, version: int, title: string, url: string, summary: string}> */
    private function pending(int $userId): array
    {
        $accepted = [];
        foreach ($this->records->acceptances($userId) as $acceptance) {
            $accepted[$acceptance['document']] = max($accepted[$acceptance['document']] ?? 0, $acceptance['version']);
        }
        $current = $this->records->currentPolicies();
        $pending = [];
        foreach ($this->records->requiredVersions() as $document => $version) {
            if ($document !== 'cookies' && ($accepted[$document] ?? 0) < $version && isset($current[$document])) {
                $pending[] = ['document' => $document, 'version' => $current[$document]['version'], 'title' => $current[$document]['title'], 'url' => $current[$document]['url'], 'summary' => $current[$document]['summary_of_changes']];
            }
        }

        return $pending;
    }

    /**
     * @param array<string, array{version: int, title: string, url: string}> $policies
     * @return array<string, array{version: int, title: string, url: string}>
     */
    private static function policyList(array $policies): array
    {
        return array_map(static fn (array $policy): array => ['version' => $policy['version'], 'title' => $policy['title'], 'url' => $policy['url']], $policies);
    }

    /** One cookie's value from the Cookie header ('' when absent). */
    private static function cookie(Request $request, string $name): string
    {
        foreach (explode(';', $request->header('Cookie') ?? '') as $pair) {
            [$key, $value] = array_pad(explode('=', trim($pair), 2), 2, '');
            if ($key === $name) {
                return urldecode($value);
            }
        }

        return '';
    }

    /** @param array<string, string> $errors */
    private static function text(mixed $value, int $max, string $field, array &$errors): string
    {
        if (!is_string($value) || mb_strlen($value) > $max) {
            $errors[$field] = "At most $max characters";

            return '';
        }

        return trim($value);
    }
}
