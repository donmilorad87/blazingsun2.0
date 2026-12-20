<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\AdminAuth;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Controllers\AccountController;
use BlazingSun\Api\Controllers\Admin\GdprAdminController;
use BlazingSun\Api\Controllers\GdprController;
use BlazingSun\Api\Gdpr\ConsentRecorder;
use BlazingSun\Api\Gdpr\GdprMails;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Requests;
use BlazingSun\Api\Gdpr\Retention;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use BlazingSun\Api\Models\GdprSubjects;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Tests\Unit\RecordingMailer;
use BlazingSun\Api\View\Templates;

/**
 * The GDPR API wired as routes/api.php wires it, on the test database, with the mail server, the sessions and the
 * clock replaced: requests go through Application like real ones.
 */
abstract class GdprTestCase extends DatabaseTestCase
{
    protected const string PASSWORD = 'Correct horse 1!';

    protected const string ADMIN_PASSWORD = 'admin-password';

    protected int $now = 1_800_000_000;

    protected RecordingMailer $mailer;

    protected ArraySession $accountSession;

    protected ArraySession $adminSession;

    protected Users $users;

    protected GdprSettingsStore $settings;

    protected GdprRecords $records;

    protected Retention $retention;

    protected Application $app;

    protected string $uploads;

    protected string $csrf = '';

    /** @var list<int> the accounts whose live streams were ended (PersonalData's erased hook) */
    protected array $streamsEnded = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->mailer = new RecordingMailer();
        $this->accountSession = new ArraySession();
        $this->adminSession = new ArraySession();
        $this->uploads = sys_get_temp_dir() . '/blazing-gdpr-' . bin2hex(random_bytes(6));
        $clock = fn (): int => $this->now;
        $connection = $this->connection;
        $templates = new Templates(dirname(__DIR__, 2) . '/templates');
        $throttle = new LoginFailures($connection);
        $this->users = new Users($connection);
        $accounts = new Accounts($this->users, $this->accountSession, $throttle, new AccountMails($this->mailer, $templates, 'https://example.test'), $clock);
        $account = new AccountController($accounts, $this->users, new Avatars($this->uploads), is_file(...));
        $this->settings = new GdprSettingsStore($connection);
        $requests = new GdprRequests($connection);
        $consents = new GdprConsents($connection);
        $this->records = new GdprRecords($connection);
        $mails = new GdprMails($this->mailer, $templates, 'https://example.test');
        $personalData = new PersonalData(new GdprSubjects($connection), $consents, $requests, $this->records, new Avatars($this->uploads), $clock, function (int $id): void {
            $this->streamsEnded[] = $id;
        });
        $desk = new Requests($requests, $this->settings, $mails, $throttle, $clock);
        $this->retention = new Retention($this->settings, $consents, $requests, $this->records, $personalData, $desk, $mails, $clock);
        $auth = new AdminAuth($this->adminSession, $throttle, 'admin', password_hash(self::ADMIN_PASSWORD, PASSWORD_BCRYPT, ['cost' => 4]), $clock);

        $router = new Router();
        foreach (['register', 'activate', 'login', 'logout'] as $action) {
            $router->add('POST', "/account/$action", [$account, $action]);
        }
        $gdpr = new GdprController($accounts, $account, $this->users, new Profiles($connection), $this->settings, new ConsentRecorder($this->settings, $consents, $this->records, $throttle, $clock), $desk, $requests, $consents, $this->records, $personalData, $mails, $throttle, $clock);
        foreach (GdprController::ROUTES as [$method, $path, $action]) {
            $router->add($method, $path, [$gdpr, $action]);
        }
        $admin = new GdprAdminController($auth, $this->settings, $requests, $desk, $consents, $this->records, $personalData, $this->users, $this->retention, $mails, static function (): void {
        }, static fn (): bool => true, $clock);
        foreach (GdprAdminController::ROUTES as [$method, $path, $action]) {
            $router->add($method, $path, static fn (Request $request): JsonResponse => $auth->guard($request) ?? $admin->$action($request));
        }
        $router->add('POST', '/admin/login', static function (Request $request) use ($auth): JsonResponse {
            $session = $auth->login('9.9.9.9', 'admin', self::ADMIN_PASSWORD);

            return $session instanceof JsonResponse ? $session : new JsonResponse(200, $session);
        });
        $this->app = new Application($router, static function (string $message): void {
            self::fail("Unexpected server error: $message");
        });
    }

    private string $previousLog = '';

    private string $logFile = '';

    /** Sends error_log() to a temporary file for this test; returns its path. */
    protected function captureLog(): string
    {
        $this->previousLog = (string) ini_get('error_log');
        $this->logFile = (string) tempnam(sys_get_temp_dir(), 'gdpr-log');
        ini_set('error_log', $this->logFile);

        return $this->logFile;
    }

    protected function tearDown(): void
    {
        if ($this->logFile !== '') {
            ini_set('error_log', $this->previousLog);
            unlink($this->logFile);
        }
        array_map(unlink(...), glob($this->uploads . '/*') ?: []);
        if (is_dir($this->uploads)) {
            rmdir($this->uploads);
        }
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, string> $headers
     */
    protected function post(string $path, array $body = [], array $headers = [], string $ip = '203.0.113.77'): JsonResponse
    {
        return $this->app->handle(new Request('POST', "/api/$path", ['Content-Type' => 'application/json', 'User-Agent' => 'TestBrowser/1.0', ...$headers], (string) json_encode($body), $ip));
    }

    /** @param array<string, string> $headers */
    protected function get(string $path, array $headers = []): JsonResponse
    {
        return $this->app->handle(new Request('GET', "/api/$path", $headers));
    }

    /** @param array<string, mixed> $body */
    protected function admin(string $path, array $body = []): JsonResponse
    {
        $this->adminLogin();

        return $this->post($path, $body, ['X-CSRF-Token' => $this->csrf]);
    }

    protected function adminGet(string $path): JsonResponse
    {
        $this->adminLogin();

        return $this->get($path);
    }

    /** Logs the admin in, again after the clock moved past the session's idle time. */
    private function adminLogin(): void
    {
        if ($this->csrf === '' || !is_int($this->adminSession->data['seen'] ?? null) || $this->now - $this->adminSession->data['seen'] > 3600) {
            $this->csrf = (string) $this->post('admin/login')->payload()['csrf'];
        }
    }

    /** An activated account, logged in; returns its id. */
    protected function loggedInAccount(string $username = 'ana_dev', string $email = 'ana@example.test'): int
    {
        $response = $this->post('account/register', ['username' => $username, 'email' => $email, 'password' => self::PASSWORD, 'agree' => true, 'age' => true, 'marketing' => true]);
        self::assertSame(201, $response->status(), (string) json_encode($response->payload()));
        preg_match('/activate=([0-9a-f]{64})/', end($this->mailer->sent)['html'] ?? '', $token);
        self::assertSame(200, $this->post('account/activate', ['token' => $token[1] ?? ''])->status());
        self::assertSame(200, $this->post('account/login', ['username' => $username, 'password' => self::PASSWORD])->status());

        return (int) ($this->users->byUsername($username)['id'] ?? 0);
    }

    /** @return list<string> the subjects of the e-mails sent to $to */
    protected function subjects(string $to): array
    {
        return array_values(array_map(static fn (array $mail): string => $mail['subject'], array_filter($this->mailer->sent, static fn (array $mail): bool => $mail['to'] === $to)));
    }
}
