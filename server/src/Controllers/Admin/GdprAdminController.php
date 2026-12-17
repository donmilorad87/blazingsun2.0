<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers\Admin;

use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Auth\AdminAuth;
use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Gdpr\Csv;
use BlazingSun\Api\Gdpr\GdprMails;
use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Requests;
use BlazingSun\Api\Gdpr\Retention;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use Closure;

/**
 * The admin portal's GDPR zone (§6, /adminportal/gdpr…): dashboard, requests, consent log, cookie banner,
 * compliance, policies, the Art. 30 register, breaches, contacts and retention. Every route is behind the admin's
 * login, and every change behind its CSRF token (routes/api.php wraps them in AdminAuth::guard).
 *
 * @phpstan-import-type RequestRow from GdprRequests
 */
final readonly class GdprAdminController
{
    /** [method, path, action] of every route. */
    public const array ROUTES = [
        ['GET', '/admin/gdpr', 'overview'],
        ['POST', '/admin/gdpr/settings', 'saveSettings'],
        ['GET', '/admin/gdpr/requests', 'requests'],
        ['GET', '/admin/gdpr/request', 'request'],
        ['POST', '/admin/gdpr/request', 'handleRequest'],
        ['GET', '/admin/gdpr/request/export', 'exportRequest'],
        ['POST', '/admin/gdpr/request/erase', 'eraseRequest'],
        ['GET', '/admin/gdpr/consents', 'consents'],
        ['GET', '/admin/gdpr/consents/csv', 'consentsCsv'],
        ['POST', '/admin/gdpr/policies', 'publishPolicy'],
        ['POST', '/admin/gdpr/activities', 'saveActivity'],
        ['POST', '/admin/gdpr/activities/delete', 'deleteActivity'],
        ['GET', '/admin/gdpr/activities/csv', 'activitiesCsv'],
        ['POST', '/admin/gdpr/breaches', 'saveBreach'],
        ['POST', '/admin/gdpr/breaches/delete', 'deleteBreach'],
        ['POST', '/admin/gdpr/breaches/notify', 'notifyBreach'],
        ['POST', '/admin/gdpr/retention', 'runRetention'],
    ];

    public const array LEGAL_BASES = ['consent', 'contract', 'legal_obligation', 'vital_interests', 'public_task', 'legitimate_interests'];

    public const array RISKS = ['none', 'low', 'risk', 'high'];

    public const array BREACH_STATUSES = ['open', 'contained', 'closed'];

    public const array DOCUMENTS = ['privacy', 'terms', 'cookies'];

    public const int BREACH_HOURS = 72;

    public const int MAX_RECIPIENTS = 500;

    /**
     * @param Closure(): void $clearPages drops the rendered pages (they carry the banner)
     * @param Closure(): bool $privacyWritten whether the privacy policy page has a text
     * @param Closure(): int $clock
     */
    public function __construct(
        private AdminAuth $auth,
        private GdprSettingsStore $settings,
        private GdprRequests $requests,
        private Requests $desk,
        private GdprConsents $consents,
        private GdprRecords $records,
        private PersonalData $personalData,
        private UserStore $users,
        private Retention $retention,
        private GdprMails $mails,
        private Closure $clearPages,
        private Closure $privacyWritten,
        private Closure $clock,
    ) {
    }

    /** GET /api/admin/gdpr — the dashboard, the settings and the records the screens edit. */
    public function overview(Request $request): JsonResponse
    {
        $now = ($this->clock)();
        $settings = $this->settings->settings();
        $running = array_map(static fn (array $breach): array => [...$breach, 'hours_left' => intdiv((int) $breach['authority_deadline'] - $now, 3600)], array_values(array_filter($this->records->unreportedBreaches(), static fn (array $breach): bool => (int) $breach['authority_deadline'] > $now - 7 * 86400)));

        return new JsonResponse(200, [
            'dashboard' => [
                ...$this->requests->counts($now, $now + 7 * Requests::DAY),
                'breaches' => $running,
                'last_run' => $this->settings->lastRun(),
                'warnings' => $this->warnings($settings),
            ],
            'settings' => $settings,
            'built_in' => GdprSettings::BUILT_IN,
            'policies' => $this->records->policies(),
            'activities' => $this->records->activities(),
            'breaches' => $this->records->breaches(),
            'choices' => ['types' => Requests::TYPES, 'statuses' => ['received', 'in_progress', 'extended', 'completed', 'rejected'], 'legal_bases' => self::LEGAL_BASES, 'risks' => self::RISKS, 'breach_statuses' => self::BREACH_STATUSES, 'documents' => self::DOCUMENTS],
            'now' => $now,
        ]);
    }

    /** POST /api/admin/gdpr/settings {section: banner|compliance|contacts|retention, values} */
    public function saveSettings(Request $request): JsonResponse
    {
        $input = $request->json();
        $values = is_array($input['values'] ?? null) ? $input['values'] : [];
        // The one admin may save service scripts (the "super-admin" of §6).
        $settings = GdprSettings::update($this->settings->settings(), is_string($input['section'] ?? null) ? $input['section'] : '', $values, true);
        $this->settings->save($settings);
        ($this->clearPages)();

        return $this->overview($request);
    }

    /** GET /api/admin/gdpr/requests?status=&type=&overdue=1 */
    public function requests(Request $request): JsonResponse
    {
        $now = ($this->clock)();
        $rows = $this->requests->search(self::choice($request->query('status'), ['received', 'in_progress', 'extended', 'completed', 'rejected']), self::choice($request->query('type'), Requests::TYPES), $request->query('overdue') === '1', $now);

        return new JsonResponse(200, ['requests' => array_map(fn (array $row): array => $this->requestView($row, $now), $rows), 'now' => $now]);
    }

    /** GET /api/admin/gdpr/request?id= — one request and its timeline. */
    public function request(Request $request): JsonResponse
    {
        $row = $this->find((int) $request->query('id'));

        return new JsonResponse(200, ['request' => $this->requestView($row, ($this->clock)()), 'events' => $this->requests->events($row['id'])]);
    }

    /** POST /api/admin/gdpr/request {id, action: start|note|extend|complete|reject, note|reason|response, days} */
    public function handleRequest(Request $request): JsonResponse
    {
        $input = $request->json();
        $row = $this->desk->handle(is_int($input['id'] ?? null) ? $input['id'] : 0, is_string($input['action'] ?? null) ? $input['action'] : '', $input, $this->actor());

        return new JsonResponse(200, ['request' => $this->requestView($row, ($this->clock)()), 'events' => $this->requests->events($row['id'])]);
    }

    /** GET /api/admin/gdpr/request/export?id= — the subject's data as a ZIP (the exporters, by account or e-mail). */
    public function exportRequest(Request $request): JsonResponse
    {
        $row = $this->find((int) $request->query('id'));
        $userId = $row['user_id'] ?? $this->users->byEmail($row['email'])['id'] ?? null;
        $zip = $this->personalData->zip($this->personalData->export($userId, $row['email']));
        $this->requests->addEvent($row['id'], $this->actor(), 'exported', $userId === null ? 'No account: the requests kept for the e-mail address' : 'Data of the account exported', ($this->clock)());

        return JsonResponse::file($zip, 'application/zip', 'request-' . $row['uuid'] . '.zip', true);
    }

    /** POST /api/admin/gdpr/request/erase {id, confirm: true} — runs every eraser for the subject's account. */
    public function eraseRequest(Request $request): JsonResponse
    {
        $input = $request->json();
        $row = $this->find(is_int($input['id'] ?? null) ? $input['id'] : 0);
        if (($input['confirm'] ?? false) !== true) {
            throw new HttpException(422, 'Confirm the erasure: it cannot be undone');
        }
        $user = $row['user_id'] !== null ? $this->users->byId($row['user_id']) : $this->users->byEmail($row['email']);
        if ($user === null) {
            throw new HttpException(404, 'No account has this e-mail address: there is nothing to erase but the request itself');
        }
        $this->personalData->erase($user['id']);
        $this->mails->accountDeleted($user['email'], $user['username']);
        $updated = $this->desk->handle($row['id'], 'erased', ['note' => 'The account and its data were erased; its consent records were anonymised.'], $this->actor());

        return new JsonResponse(200, ['request' => $this->requestView($updated, ($this->clock)()), 'events' => $this->requests->events($row['id'])]);
    }

    /** GET /api/admin/gdpr/consents?q=&from=&to= (dates as YYYY-MM-DD) */
    public function consents(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['consents' => $this->searchConsents($request)]);
    }

    /** GET /api/admin/gdpr/consents/csv?q=&from=&to= */
    public function consentsCsv(Request $request): JsonResponse
    {
        $rows = array_map(static fn (array $row): array => [
            gmdate('Y-m-d H:i:s', $row['created_at']), $row['consent_id'], $row['user_id'] ?? '', $row['email'], $row['action'], implode(' ', $row['services']), implode(' ', $row['categories']),
            $row['consent_version'], $row['policy_version'] ?? '', $row['banner_hash'], $row['locale'], $row['page'], $row['ip'] ?? '', $row['user_agent'],
        ], $this->searchConsents($request));

        return JsonResponse::file(Csv::build(['time_utc', 'consent_id', 'user_id', 'email', 'action', 'services', 'categories', 'consent_version', 'policy_version', 'banner_hash', 'locale', 'page', 'ip', 'user_agent'], $rows), 'text/csv; charset=utf-8', 'consents.csv', true);
    }

    /** POST /api/admin/gdpr/policies {document, title, summary_of_changes, url, body, requires_reconsent} — a new version. */
    public function publishPolicy(Request $request): JsonResponse
    {
        $input = $request->json();
        $errors = [];
        $document = $input['document'] ?? '';
        if (!in_array($document, self::DOCUMENTS, true)) {
            $errors['document'] = 'Choose privacy, terms or cookies';
        }
        $title = self::text($input, 'title', 200, $errors, true);
        $summary = self::text($input, 'summary_of_changes', 2000, $errors, false);
        $url = self::text($input, 'url', 255, $errors, false);
        $body = self::text($input, 'body', 100_000, $errors, false);
        if ($url !== '' && preg_match('~^(/(?!/)\S*|https://\S+)$~', $url) !== 1) {
            $errors['url'] = 'A path of this site (/privacy/) or an https:// address';
        }
        if ($url === '' && $body === '') {
            $errors['url'] = 'Give the address of the document or its text';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $reconsent = ($input['requires_reconsent'] ?? false) === true;
        $this->records->publishPolicy((string) $document, $title, $summary, $url, $body, $reconsent, ($this->clock)());
        if ($reconsent) {
            // Visitors are asked again about cookies too (§3.5); accounts see the re-acceptance notice at their next visit.
            $settings = $this->settings->settings();
            $this->settings->save([...$settings, 'consent_version' => (int) $settings['consent_version'] + 1]);
            ($this->clearPages)();
        }

        return $this->overview($request);
    }

    /** POST /api/admin/gdpr/activities {id?, fields…} */
    public function saveActivity(Request $request): JsonResponse
    {
        $input = $request->json();
        $errors = [];
        $fields = [];
        foreach (GdprRecords::ACTIVITY_FIELDS as $field) {
            $fields[$field] = match ($field) {
                'special_categories' => ($input[$field] ?? false) === true ? 1 : 0,
                'legal_basis' => self::oneOf($input, $field, self::LEGAL_BASES, 'Choose a legal basis (Art. 6)', $errors),
                'role' => self::oneOf($input, $field, ['controller', 'processor'], 'Controller or processor', $errors),
                default => self::text($input, $field, $field === 'name' ? 120 : 2000, $errors, in_array($field, ['name', 'purpose', 'data_subjects', 'data_categories', 'retention'], true)),
            };
        }
        if ($fields['legal_basis'] === 'legitimate_interests' && $fields['legitimate_interest'] === '') {
            $errors['legitimate_interest'] = 'Describe the legitimate interest';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $this->records->saveActivity(is_int($input['id'] ?? null) ? $input['id'] : null, $fields, ($this->clock)());

        return $this->overview($request);
    }

    /** POST /api/admin/gdpr/activities/delete {id} */
    public function deleteActivity(Request $request): JsonResponse
    {
        $id = $request->json()['id'] ?? null;
        if (!is_int($id) || !$this->records->deleteActivity($id)) {
            throw new HttpException(404, 'No such activity');
        }

        return $this->overview($request);
    }

    /** GET /api/admin/gdpr/activities/csv — the Art. 30 register. */
    public function activitiesCsv(Request $request): JsonResponse
    {
        $rows = array_map(static fn (array $row): array => array_map(static fn (mixed $value): string => is_bool($value) ? ($value ? 'yes' : 'no') : (string) $value, array_values(array_intersect_key($row, array_flip(GdprRecords::ACTIVITY_FIELDS)))), $this->records->activities());

        return JsonResponse::file(Csv::build(GdprRecords::ACTIVITY_FIELDS, $rows), 'text/csv; charset=utf-8', 'processing-activities.csv', true);
    }

    /** POST /api/admin/gdpr/breaches {id?, fields…} — times are Unix seconds. */
    public function saveBreach(Request $request): JsonResponse
    {
        $input = $request->json();
        $errors = [];
        $time = static function (string $field, bool $required) use ($input, &$errors): ?int {
            $value = $input[$field] ?? null;
            if ($value === null || $value === '') {
                if ($required) {
                    $errors[$field] = 'Required';
                }

                return null;
            }
            if (!is_int($value) || $value < 0) {
                $errors[$field] = 'A date and time';

                return null;
            }

            return $value;
        };
        $detected = $time('detected_at', true) ?? 0;
        $deadline = $detected + self::BREACH_HOURS * 3600;
        $notified = $time('authority_notified_at', false);
        $fields = [
            'title' => self::text($input, 'title', 200, $errors, true),
            'detected_at' => $detected,
            'occurred_at' => $time('occurred_at', false),
            'description' => self::text($input, 'description', 5000, $errors, true),
            'data_categories' => self::text($input, 'data_categories', 2000, $errors, false),
            'subjects_count' => self::count($input, 'subjects_count', $errors),
            'records_count' => self::count($input, 'records_count', $errors),
            'consequences' => self::text($input, 'consequences', 5000, $errors, false),
            'measures' => self::text($input, 'measures', 5000, $errors, false),
            'risk' => self::oneOf($input, 'risk', self::RISKS, 'Choose the risk', $errors),
            'authority_deadline' => $deadline,
            'authority_notified_at' => $notified,
            'authority_reference' => self::text($input, 'authority_reference', 120, $errors, false),
            'delay_reason' => self::text($input, 'delay_reason', 5000, $errors, false),
            'subjects_notified_at' => $time('subjects_notified_at', false),
            'status' => self::oneOf($input, 'status', self::BREACH_STATUSES, 'Choose the status', $errors),
        ];
        if ($notified !== null && $notified > $deadline && $fields['delay_reason'] === '') {
            $errors['delay_reason'] = 'Reported after 72 hours: give the reasons for the delay (Art. 33(1))';
        }
        if ($fields['risk'] === 'high' && $fields['status'] === 'closed' && $fields['subjects_notified_at'] === null) {
            $errors['subjects_notified_at'] = 'A high risk must be told to the people affected before closing (Art. 34)';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $this->records->saveBreach(is_int($input['id'] ?? null) ? $input['id'] : null, $fields, $this->actor(), ($this->clock)());

        return $this->overview($request);
    }

    /** POST /api/admin/gdpr/breaches/delete {id} */
    public function deleteBreach(Request $request): JsonResponse
    {
        $id = $request->json()['id'] ?? null;
        if (!is_int($id) || !$this->records->deleteBreach($id)) {
            throw new HttpException(404, 'No such breach');
        }

        return $this->overview($request);
    }

    /**
     * POST /api/admin/gdpr/breaches/notify {id, recipients, subject, message} — the manual "notify subjects" e-mail
     * (Art. 34): recipients are account ids or e-mail addresses, separated by commas, spaces or lines.
     */
    public function notifyBreach(Request $request): JsonResponse
    {
        $input = $request->json();
        $breach = is_int($input['id'] ?? null) ? $this->records->breach($input['id']) : null;
        if ($breach === null) {
            throw new HttpException(404, 'No such breach');
        }
        $errors = [];
        $subject = self::text($input, 'subject', 200, $errors, true);
        $message = self::text($input, 'message', 10_000, $errors, true);
        $recipients = array_slice(array_values(array_filter(preg_split('/[\s,;]+/', is_string($input['recipients'] ?? null) ? $input['recipients'] : '') ?: [])), 0, self::MAX_RECIPIENTS + 1);
        if ($recipients === [] || count($recipients) > self::MAX_RECIPIENTS) {
            $errors['recipients'] = 'One to ' . self::MAX_RECIPIENTS . ' account ids or e-mail addresses';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }
        $settings = $this->settings->settings();
        $contact = $settings['dpo']['email'] !== '' ? $settings['dpo']['email'] : $settings['controller']['email'];
        [$sent, $skipped] = [0, 0];
        foreach ($recipients as $recipient) {
            $user = ctype_digit($recipient) ? $this->users->byId((int) $recipient) : null;
            $email = $user['email'] ?? (filter_var($recipient, FILTER_VALIDATE_EMAIL) !== false ? $recipient : null);
            if ($email !== null && $this->mails->breachNotification($email, $user['username'] ?? $email, $subject, $message, $contact)) {
                $sent++;
            } else {
                $skipped++;
            }
        }
        if ($sent > 0) {
            $this->records->markSubjectsNotified((int) $breach['id'], ($this->clock)());
        }

        return new JsonResponse(200, ['sent' => $sent, 'skipped' => $skipped]);
    }

    /** POST /api/admin/gdpr/retention — "Run now". */
    public function runRetention(Request $request): JsonResponse
    {
        $summary = $this->retention->run();

        return new JsonResponse(200, ['summary' => $summary]);
    }

    /** @return list<array<string, mixed>> */
    private function searchConsents(Request $request): array
    {
        $date = static fn (string $value, string $time): ?int => preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1 ? (strtotime("$value $time UTC") ?: null) : null;

        return $this->consents->search($request->query('q'), $date($request->query('from'), '00:00:00') ?? 0, $date($request->query('to'), '23:59:59') ?? PHP_INT_MAX >> 32);
    }

    /** @return RequestRow */
    private function find(int $id): array
    {
        $row = $this->requests->byId($id);
        if ($row === null || $row['status'] === 'unverified') {
            throw new HttpException(404, 'No such request');
        }

        return $row;
    }

    /**
     * @param RequestRow $row
     * @return array<string, mixed>
     */
    private function requestView(array $row, int $now): array
    {
        return [...$row, 'deadline' => Requests::deadline($row), 'overdue' => Requests::isOverdue($row, $now)];
    }

    /**
     * @param array<string, mixed> $settings
     * @return list<string>
     */
    private function warnings(array $settings): array
    {
        $warnings = [];
        if (!($this->privacyWritten)()) {
            $warnings[] = 'The privacy policy has no text: write it under Terms & privacy.';
        }
        if ($settings['controller']['name'] === '' || $settings['controller']['email'] === '') {
            $warnings[] = 'The controller\'s name and e-mail address are missing (Contacts).';
        }
        if ($settings['dpo']['email'] === '') {
            $warnings[] = 'No data protection officer contact (Contacts): fill it in if you appointed one (Art. 37).';
        }
        if (!$settings['enabled']) {
            $warnings[] = 'The cookie banner is switched off.';
        }
        if ($settings['mode'] === 'optout') {
            $warnings[] = 'Opt-out mode: optional cookies run before a visitor chooses. In the EU and the UK this needs opt-in.';
        }

        return $warnings;
    }

    private function actor(): string
    {
        return $this->auth->current()['username'] ?? 'admin';
    }

    /**
     * @param array<mixed> $input
     * @param array<string, string> $errors
     */
    private static function text(array $input, string $field, int $max, array &$errors, bool $required): string
    {
        $value = $input[$field] ?? '';
        if (!is_string($value) || mb_strlen($value) > $max) {
            $errors[$field] = "At most $max characters";

            return '';
        }
        $value = trim($value);
        if ($required && $value === '') {
            $errors[$field] = 'Required';
        }

        return $value;
    }

    /**
     * @param array<mixed> $input
     * @param array<string, string> $errors
     */
    private static function count(array $input, string $field, array &$errors): int
    {
        $value = $input[$field] ?? 0;
        if (!is_int($value) || $value < 0) {
            $errors[$field] = 'A whole number, 0 or more';

            return 0;
        }

        return $value;
    }

    /**
     * @param array<mixed> $input
     * @param list<string> $allowed
     * @param array<string, string> $errors
     */
    private static function oneOf(array $input, string $field, array $allowed, string $message, array &$errors): string
    {
        $value = $input[$field] ?? null;
        if (!is_string($value) || !in_array($value, $allowed, true)) {
            $errors[$field] = $message;

            return '';
        }

        return $value;
    }

    /** @param list<string> $allowed */
    private static function choice(string $value, array $allowed): string
    {
        return in_array($value, $allowed, true) ? $value : '';
    }
}
