<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Models\GdprRequests;

/** §5 guest requests, §6 the admin's handling with its deadlines, admin authorisation, breaches and the CSV export. */
final class GdprRequestsTest extends GdprTestCase
{
    private const int DAY = 86400;

    protected function setUp(): void
    {
        parent::setUp();
        $this->settings->save(GdprSettings::update($this->settings->settings(), 'contacts', ['controller' => ['name' => 'Blazing Sun', 'email' => 'owner@example.test'], 'dpo' => ['email' => 'dpo@example.test'], 'authority' => ['name' => 'Commissioner', 'url' => 'https://authority.example.test'], 'notify_emails' => []], true));
    }

    /** Makes a guest request and opens its e-mailed link; returns the request's id. */
    private function verifiedGuestRequest(string $email = 'guest@example.test'): int
    {
        self::assertSame(201, $this->post('gdpr/requests', ['type' => 'access', 'email' => $email, 'name' => 'Guest', 'details' => 'All of it', 'privacy' => true])->status());
        preg_match('/verify=([0-9a-f]{64})/', end($this->mailer->sent)['html'] ?? '', $token);
        self::assertSame(200, $this->post('gdpr/requests/verify', ['token' => $token[1] ?? ''])->status());

        return (int) $this->connection->scalar('SELECT MAX(id) FROM gdpr_requests');
    }

    public function testAGuestRequestIsReceivedOnlyOnceItsLinkIsOpenedWithin48Hours(): void
    {
        self::assertSame(415, $this->app->handle(new \BlazingSun\Api\Http\Request('POST', '/api/gdpr/requests', ['Content-Type' => 'application/x-www-form-urlencoded'], 'type=access'))->status(), 'a form from another site cannot post it');
        self::assertSame(422, $this->post('gdpr/requests', ['type' => 'access', 'email' => 'guest@example.test', 'privacy' => false])->status(), 'the privacy notice must be read');
        self::assertSame(422, $this->post('gdpr/requests', ['type' => 'hack', 'email' => 'guest@example.test', 'privacy' => true])->status());

        self::assertSame(201, $this->post('gdpr/requests', ['type' => 'erasure', 'email' => 'guest@example.test', 'name' => 'Guest', 'details' => '', 'privacy' => true])->status());
        $row = $this->connection->select('SELECT status, verify_token_hash, received_at FROM gdpr_requests')[0] ?? [];
        self::assertSame('unverified', $row['status']);
        self::assertNull($row['received_at']);
        preg_match('/verify=([0-9a-f]{64})/', end($this->mailer->sent)['html'] ?? '', $token);
        self::assertSame(hash('sha256', $token[1] ?? ''), $row['verify_token_hash'], 'stored hashed');

        $this->now += 49 * 3600;
        self::assertSame(404, $this->post('gdpr/requests/verify', ['token' => $token[1] ?? ''])->status(), 'expired');
        $this->now -= 2 * 3600;
        $verified = $this->post('gdpr/requests/verify', ['token' => $token[1] ?? '']);
        self::assertSame(200, $verified->status());
        self::assertSame($this->now + 30 * self::DAY, $verified->payload()['due_at']);
        self::assertSame(404, $this->post('gdpr/requests/verify', ['token' => $token[1] ?? ''])->status(), 'single-use');
        self::assertSame(['Confirm your privacy request to Blazing Sun', 'Your privacy request ' . $verified->payload()['reference'] . ' was received'], $this->subjects('guest@example.test'));
        self::assertCount(1, $this->subjects('dpo@example.test'), 'the DPO hears of it');
    }

    public function testAVerificationLinkIsClaimedByOneUpdateOnly(): void
    {
        self::assertSame(201, $this->post('gdpr/requests', ['type' => 'access', 'email' => 'race@example.test', 'privacy' => true])->status());
        $row = $this->connection->select('SELECT id, verify_token_hash FROM gdpr_requests')[0] ?? [];
        $requests = new GdprRequests($this->connection);
        $fields = ['status' => 'received', 'verify_token_hash' => null, 'verified_at' => $this->now, 'received_at' => $this->now, 'due_at' => $this->now + 30 * self::DAY];

        self::assertTrue($requests->claimVerification((int) $row['id'], (string) $row['verify_token_hash'], $fields, $this->now), 'the first of two simultaneous clicks');
        self::assertFalse($requests->claimVerification((int) $row['id'], (string) $row['verify_token_hash'], $fields, $this->now), 'the second changes nothing');
    }

    public function testAnIpv6Subscribers64CountsAsOneAddressForRequests(): void
    {
        for ($i = 0; $i < 3; $i++) {
            self::assertSame(201, $this->post('gdpr/requests', ['type' => 'access', 'email' => "six$i@example.test", 'privacy' => true], [], "2001:db8:5:6::$i")->status());
        }

        self::assertSame(429, $this->post('gdpr/requests', ['type' => 'access', 'email' => 'six9@example.test', 'privacy' => true], [], '2001:db8:5:6:abcd::1')->status());
    }

    public function testThreeRequestsAnHourPerAddressAndPerEmail(): void
    {
        for ($i = 0; $i < 3; $i++) {
            self::assertSame(201, $this->post('gdpr/requests', ['type' => 'other', 'email' => "g$i@example.test", 'privacy' => true], [], '198.51.100.1')->status());
        }
        self::assertSame(429, $this->post('gdpr/requests', ['type' => 'other', 'email' => 'g9@example.test', 'privacy' => true], [], '198.51.100.1')->status());

        for ($i = 2; $i < 5; $i++) {
            $this->post('gdpr/requests', ['type' => 'other', 'email' => 'same@example.test', 'privacy' => true], [], "198.51.100.$i");
        }
        self::assertSame(429, $this->post('gdpr/requests', ['type' => 'other', 'email' => 'SAME@example.test', 'privacy' => true], [], '198.51.100.9')->status());
    }

    public function testTheAdminAreaNeedsTheLoginAndItsCsrfToken(): void
    {
        self::assertSame(401, $this->get('admin/gdpr')->status());
        self::assertSame(401, $this->post('admin/gdpr/retention')->status());
        $this->admin('admin/gdpr/retention');
        self::assertSame(200, $this->adminGet('admin/gdpr')->status());
        self::assertSame(403, $this->post('admin/gdpr/settings', ['section' => 'compliance', 'values' => []])->status(), 'no CSRF token');
        self::assertSame(403, $this->post('admin/gdpr/settings', [], ['X-CSRF-Token' => 'forged'])->status());
    }

    public function testARequestIsHandledWithItsDeadlinesAndTimeline(): void
    {
        $id = $this->verifiedGuestRequest();
        $received = $this->now;

        self::assertSame(200, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'start'])->status());
        self::assertSame(422, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'extend', 'days' => 30])->status(), 'a reason is required');
        self::assertSame(422, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'extend', 'days' => 61, 'reason' => 'Complex'])->status(), 'at most 60 days');
        $extended = $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'extend', 'days' => 45, 'reason' => 'Many systems'])->payload()['request'];
        self::assertSame('extended', $extended['status']);
        self::assertSame($received + 75 * self::DAY, $extended['deadline']);
        $capped = $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'extend', 'days' => 30, 'reason' => 'Still more'])->payload()['request'];
        self::assertSame($received + 90 * self::DAY, $capped['deadline'], 'never past 90 days from receipt (Art. 12(3))');
        self::assertSame(409, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'extend', 'days' => 1, 'reason' => 'More'])->status());

        $this->now = $received + 91 * self::DAY;
        self::assertTrue($this->adminGet("admin/gdpr/request?id=$id")->payload()['request']['overdue']);
        self::assertSame(1, $this->adminGet('admin/gdpr')->payload()['dashboard']['overdue']);
        self::assertCount(1, $this->adminGet('admin/gdpr/requests?overdue=1')->payload()['requests']);

        self::assertSame(422, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'complete'])->status(), 'the answer is required');
        $done = $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'complete', 'response' => 'Your data is attached.']);
        self::assertSame('completed', $done->payload()['request']['status']);
        self::assertSame('admin', $done->payload()['request']['handled_by']);
        self::assertSame(['submitted', 'verified', 'start', 'extend', 'extend', 'complete'], array_column($done->payload()['events'], 'event'));
        self::assertSame(409, $this->admin('admin/gdpr/request', ['id' => $id, 'action' => 'reject', 'response' => 'No'])->status(), 'closed');
        self::assertContains('Your privacy request ' . $done->payload()['request']['uuid'] . ' was completed', $this->subjects('guest@example.test'));
        self::assertCount(2, array_filter($this->subjects('guest@example.test'), static fn (string $subject): bool => str_contains($subject, 'needs more time')));
    }

    public function testTheAdminExportsAndErasesTheSubjectOfARequest(): void
    {
        $userId = $this->loggedInAccount('subject_one', 'subject@example.test');
        $id = $this->verifiedGuestRequest('subject@example.test');

        $export = $this->adminGet("admin/gdpr/request/export?id=$id");
        self::assertSame('application/zip', $export->headers()['Content-Type']);
        self::assertStringContainsString('"username": "subject_one"', $export->body());

        self::assertSame(422, $this->admin('admin/gdpr/request/erase', ['id' => $id])->status(), 'confirmed only');
        $erased = $this->admin('admin/gdpr/request/erase', ['id' => $id, 'confirm' => true]);
        self::assertSame(200, $erased->status());
        self::assertNull($this->users->byId($userId));
        self::assertSame([$userId], $this->streamsEnded, 'its live streams end at once, as at a logout');
        self::assertSame(['submitted', 'verified', 'exported', 'erased'], array_column($erased->payload()['events'], 'event'));
        self::assertSame(404, $this->admin('admin/gdpr/request/erase', ['id' => $id, 'confirm' => true])->status(), 'nothing left to erase');
    }

    public function testBreachesHaveA72HourDeadlineAndTheChecksOfArt33And34(): void
    {
        $breach = ['title' => 'Lost laptop', 'detected_at' => $this->now, 'description' => 'A laptop with a database copy was stolen', 'risk' => 'high', 'status' => 'open', 'subjects_count' => 40, 'records_count' => 40];
        $overview = $this->admin('admin/gdpr/breaches', $breach)->payload();
        $saved = $overview['breaches'][0];
        self::assertSame($this->now + 72 * 3600, $saved['authority_deadline']);
        self::assertSame(72, $overview['dashboard']['breaches'][0]['hours_left']);

        $late = $this->admin('admin/gdpr/breaches', [...$breach, 'id' => $saved['id'], 'authority_notified_at' => $this->now + 80 * 3600]);
        self::assertSame(422, $late->status());
        self::assertArrayHasKey('delay_reason', $late->payload()['fields']);
        $closed = $this->admin('admin/gdpr/breaches', [...$breach, 'id' => $saved['id'], 'status' => 'closed', 'authority_notified_at' => $this->now + 3600]);
        self::assertArrayHasKey('subjects_notified_at', $closed->payload()['fields'], 'a high risk is told to the people first');

        $this->loggedInAccount();
        $sent = $this->admin('admin/gdpr/breaches/notify', ['id' => $saved['id'], 'recipients' => ($this->users->byUsername('ana_dev')['id'] ?? 0) . ", other@example.test\nnot-an-address", 'subject' => 'About your data', 'message' => 'A laptop was stolen.']);
        self::assertSame(['sent' => 2, 'skipped' => 1], $sent->payload());
        self::assertSame($this->now, $this->records->breach($saved['id'])['subjects_notified_at'] ?? null);
        self::assertSame(200, $this->admin('admin/gdpr/breaches', [...$breach, 'id' => $saved['id'], 'status' => 'closed', 'authority_notified_at' => $this->now + 3600, 'subjects_notified_at' => $this->now])->status());
    }

    public function testTheConsentLogIsSearchedAndExportedAsSafeCsv(): void
    {
        $this->post('gdpr/consent', ['action' => 'reject_all', 'services' => [], 'consent_version' => 1, 'banner_hash' => str_repeat('c', 64), 'page' => '/'], ['User-Agent' => '=HYPERLINK("http://evil")']);
        $id = $this->connection->scalar('SELECT consent_id FROM gdpr_consents');
        $this->admin('admin/gdpr/retention');

        self::assertCount(1, $this->adminGet("admin/gdpr/consents?q=$id")->payload()['consents']);
        self::assertCount(0, $this->adminGet('admin/gdpr/consents?q=nobody')->payload()['consents']);
        self::assertCount(0, $this->adminGet('admin/gdpr/consents?from=2099-01-01')->payload()['consents']);
        $csv = $this->adminGet('admin/gdpr/consents/csv')->body();
        self::assertStringContainsString("\"'=HYPERLINK(\"\"http://evil\"\")\"", $csv);
        self::assertStringStartsWith("\u{FEFF}time_utc,consent_id", $csv);
        self::assertStringContainsString('Cookie consent log', $this->adminGet('admin/gdpr/activities/csv')->body(), 'the Art. 30 register is seeded');
    }

    public function testRetentionDeletesExpiredRecordsAndWarnsThenErasesInactiveAccounts(): void
    {
        $start = $this->now;
        $userId = $this->loggedInAccount();
        $this->post('gdpr/consent', ['action' => 'reject_all', 'services' => [], 'consent_version' => 1, 'banner_hash' => str_repeat('d', 64)]);
        $requestId = $this->verifiedGuestRequest();
        $this->admin('admin/gdpr/request', ['id' => $requestId, 'action' => 'reject', 'response' => 'Not ours']);
        $this->post('gdpr/requests', ['type' => 'other', 'email' => 'never@example.test', 'privacy' => true], [], '198.51.100.20');
        $this->admin('admin/gdpr/settings', ['section' => 'retention', 'values' => ['consent_months' => 24, 'closed_request_months' => 36, 'inactive_account_months' => 12, 'inactive_warning_days' => 30]]);

        $this->now = $start + 8 * self::DAY;
        self::assertSame(1, $this->retention->run()['unverified_deleted']);

        $this->now = $start + 340 * self::DAY;
        $summary = $this->retention->run();
        self::assertSame(1, $summary['accounts_warned']);
        self::assertContains('Your Blazing Sun account will be deleted on ' . gmdate('j F Y', $this->now + 30 * self::DAY), $this->subjects('ana@example.test'), 'at least the warning period ahead');
        self::assertSame(0, $this->retention->run()['accounts_warned'], 'warned once');

        $this->now = $start + 400 * self::DAY;
        self::assertSame(1, $this->retention->run()['accounts_erased']);
        self::assertNull($this->users->byId($userId));

        $this->now = $start + 3 * 366 * self::DAY + self::DAY;
        $summary = $this->retention->run();
        self::assertSame(1, $summary['consents_deleted'], 'older than 24 months');
        self::assertSame(1, $summary['requests_deleted'], 'closed more than 36 months ago');
        self::assertSame($summary, $this->settings->lastRun());
    }

    public function testAWarningThatCannotBeSentDoesNotStopTheRunAndIsSentNextTime(): void
    {
        $log = $this->captureLog();
        $start = $this->now;
        $userId = $this->loggedInAccount();
        $this->admin('admin/gdpr/settings', ['section' => 'retention', 'values' => ['consent_months' => 24, 'closed_request_months' => 36, 'inactive_account_months' => 12, 'inactive_warning_days' => 30]]);
        $this->now = $start + 340 * self::DAY;
        $this->mailer->fails = true;

        $summary = $this->retention->run();

        self::assertSame(0, $summary['accounts_warned']);
        self::assertSame($summary, $this->settings->lastRun(), 'the run went on to the end');
        $written = (string) file_get_contents($log);
        self::assertStringContainsString("user $userId", $written);
        self::assertStringNotContainsString('@example.test', $written, 'no e-mail address in the log');
        $this->mailer->fails = false;
        self::assertSame(1, $this->retention->run()['accounts_warned'], 'tried again on the next run');
    }

    public function testTheDigestTellsTheAdminOfOverdueRequestsAndUrgentBreaches(): void
    {
        $this->verifiedGuestRequest();
        $this->admin('admin/gdpr/breaches', ['title' => 'Leak', 'detected_at' => $this->now - 50 * 3600, 'description' => 'Leaked', 'risk' => 'risk', 'status' => 'open']);
        $this->now += 31 * self::DAY;
        $this->mailer->sent = [];

        self::assertSame(2, $this->retention->run()['digest_items']);
        self::assertSame(['Privacy: 1 overdue requests, 1 breach deadlines'], $this->subjects('dpo@example.test'));
    }
}
