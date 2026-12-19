<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

/** §4 the account's privacy page, §8 registration and §3.5 re-acceptance of changed policies. */
final class GdprAccountTest extends GdprTestCase
{
    public function testRegistrationNeedsTheAgeAndRecordsTheAcceptancesAndTheOptIn(): void
    {
        $missing = $this->post('account/register', ['username' => 'young', 'email' => 'young@example.test', 'password' => self::PASSWORD, 'agree' => true]);
        self::assertSame(422, $missing->status());
        self::assertSame('You need to be at least 16 years old to register', $missing->payload()['error']);
        self::assertNull($this->users->byUsername('young'), 'nothing is created');
        self::assertSame(422, $this->post('account/register', ['username' => 'noterms', 'email' => 'noterms@example.test', 'password' => self::PASSWORD, 'age' => true])->status());

        $id = $this->loggedInAccount();

        self::assertSame([['privacy', 1], ['terms', 1]], array_map(static fn (array $row): array => [$row['document'], $row['version']], array_reverse($this->records->acceptances($id))));
        self::assertSame('203.0.113.0', $this->records->acceptances($id)[0]['ip']);
        $details = $this->records->details($id);
        self::assertTrue($details['marketing_opt_in']);
        self::assertSame($this->now, $details['marketing_opt_in_at']);
        self::assertSame($this->now, $details['last_seen_at'], 'the login is remembered for the inactive-account retention');
    }

    public function testThePrivacyPageShowsTheDataAsTextAndTheProfileFieldsCanBeEdited(): void
    {
        self::assertSame(401, $this->get('account/privacy')->status(), 'logged-in accounts only');
        $this->loggedInAccount();

        $saved = $this->post('account/privacy/details', ['full_name' => 'Ana <b>Dev</b>', 'phone' => '+381 62 123 4567', 'address' => "Main street 1\nBelgrade", 'info' => 'Ring twice', 'marketing_opt_in' => false]);
        self::assertSame(200, $saved->status(), (string) json_encode($saved->payload()));
        self::assertSame(422, $this->post('account/privacy/details', ['full_name' => 'Ana', 'phone' => 'call me', 'address' => '', 'info' => '', 'marketing_opt_in' => false])->status());

        $page = $this->get('account/privacy')->payload();
        self::assertSame('Ana <b>Dev</b>', $page['details']['full_name'], 'stored as text; the page renders it with textContent');
        self::assertFalse($page['details']['marketing_opt_in']);
        self::assertSame('gdpr-export/1', $page['data']['schema']);
        self::assertSame(['id' => (int) ($this->users->byUsername('ana_dev')['id'] ?? 0), 'email' => 'ana@example.test'], $page['data']['subject']);
        self::assertSame(['account', 'profile', 'credits', 'slot_machine', 'roulette', 'roulette_room', 'roulette_room_winnings', 'roulette_room_seat', 'payments', 'stripe', 'cv_content', 'consents', 'acceptances', 'requests'], array_column($page['data']['groups'], 'key'));
        self::assertSame('Ana <b>Dev</b>', $page['data']['groups'][1]['items'][0]['full_name']);
        self::assertSame("Main street 1\nBelgrade", $page['data']['groups'][1]['items'][0]['address']);
        self::assertSame(['rectification', 'restriction', 'objection', 'other'], $page['request_types']);
        self::assertSame(['privacy', 'terms'], array_keys($page['policies']));
    }

    public function testTheExportIsAZipWithTheJsonAndAReadablePage(): void
    {
        $this->loggedInAccount();
        $this->post('account/privacy/details', ['full_name' => '<script>alert(1)</script>', 'phone' => '', 'address' => '', 'info' => '', 'marketing_opt_in' => false]);

        $response = $this->get('account/privacy/export');

        self::assertSame('application/zip', $response->headers()['Content-Type']);
        self::assertSame('attachment; filename="my-data.zip"', $response->headers()['Content-Disposition']);
        $zip = $response->body();
        self::assertStringContainsString('"schema": "gdpr-export/1"', $zip);
        self::assertStringContainsString('&lt;script&gt;alert(1)&lt;/script&gt;', $zip, 'the HTML file escapes every value');
        self::assertStringNotContainsString('<dd><script>', $zip);
    }

    public function testAnAccountRequestIsReceivedAtOnceWithItsDueDate(): void
    {
        $this->loggedInAccount();

        self::assertSame(422, $this->post('account/privacy/request', ['type' => 'erasure', 'details' => 'x'])->status(), 'erasure is self-service');
        $response = $this->post('account/privacy/request', ['type' => 'objection', 'details' => 'No newsletters']);

        self::assertSame(201, $response->status());
        self::assertSame('received', $response->payload()['request']['status']);
        self::assertSame($this->now + 30 * 86400, $response->payload()['request']['due_at']);
        self::assertSame(1, count($this->get('account/privacy')->payload()['requests']));
        self::assertStringContainsString('was received', implode(' | ', $this->subjects('ana@example.test')));
    }

    public function testDeletingTheAccountErasesItsDataAndKeepsTheConsentProofAnonymised(): void
    {
        $id = $this->loggedInAccount();
        $this->post('gdpr/consent', ['action' => 'reject_all', 'services' => [], 'consent_version' => 1, 'banner_hash' => str_repeat('b', 64)], ['Cookie' => 'blazing_account=1']);
        $this->post('account/privacy/details', ['full_name' => 'Ana', 'phone' => '', 'address' => 'Street 1', 'info' => '', 'marketing_opt_in' => true]);

        self::assertSame(422, $this->post('account/privacy/delete', ['password' => 'wrong', 'confirm' => true])->status());
        self::assertSame(422, $this->post('account/privacy/delete', ['password' => self::PASSWORD])->status(), 'the confirmation is required');
        $deleted = $this->post('account/privacy/delete', ['password' => self::PASSWORD, 'confirm' => true]);

        self::assertSame(200, $deleted->status());
        self::assertNull($this->users->byId($id));
        self::assertSame([], $this->accountSession->data, 'logged out');
        self::assertSame(0, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_user_details WHERE user_id = ?', [$id]));
        self::assertSame(0, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_acceptances WHERE user_id = ?', [$id]));
        $proof = $this->connection->select('SELECT user_id, ip, action FROM gdpr_consents')[0] ?? [];
        self::assertSame(['user_id' => null, 'ip' => null, 'action' => 'reject_all'], $proof, 'the proof stays without identifying the person');
        self::assertSame('Your Blazing Sun account was deleted', end($this->mailer->sent)['subject'] ?? '');
    }

    public function testTheAccountIsDeletedEvenWhenItsGoodbyeMailCannotBeSent(): void
    {
        $log = $this->captureLog();
        $id = $this->loggedInAccount();
        $this->mailer->fails = true;

        self::assertSame(200, $this->post('account/privacy/delete', ['password' => self::PASSWORD, 'confirm' => true])->status());

        self::assertNull($this->users->byId($id));
        $written = (string) file_get_contents($log);
        self::assertStringContainsString('[gdpr] the account-deleted e-mail could not be sent', $written);
        self::assertStringNotContainsString('@example.test', $written, 'no e-mail address in the log');
    }

    public function testDeletionIsRateLimited(): void
    {
        $this->loggedInAccount();
        for ($i = 0; $i < 5; $i++) {
            self::assertSame(422, $this->post('account/privacy/delete', ['password' => 'wrong', 'confirm' => true])->status());
        }

        self::assertSame(429, $this->post('account/privacy/delete', ['password' => self::PASSWORD, 'confirm' => true])->status());
    }

    public function testAPolicyThatAsksAgainIsAcceptedAgainAndAsksVisitorsAgainAboutCookies(): void
    {
        $this->loggedInAccount();
        self::assertSame([], $this->get('account/privacy/status')->payload()['reconsent']);

        self::assertSame(200, $this->admin('admin/gdpr/policies', ['document' => 'privacy', 'title' => 'Privacy Policy', 'summary_of_changes' => 'Minor wording', 'url' => '/privacy/', 'requires_reconsent' => false])->status());
        self::assertSame([], $this->get('account/privacy/status')->payload()['reconsent'], 'a minor version asks nobody');
        self::assertSame(1, $this->settings->settings()['consent_version']);

        $this->admin('admin/gdpr/policies', ['document' => 'privacy', 'title' => 'Privacy Policy', 'summary_of_changes' => 'New processor', 'url' => '/privacy/', 'requires_reconsent' => true]);
        $pending = $this->get('account/privacy/status')->payload()['reconsent'];
        self::assertSame([['document' => 'privacy', 'version' => 3, 'title' => 'Privacy Policy', 'url' => '/privacy/', 'summary' => 'New processor']], $pending);
        self::assertSame(2, $this->settings->settings()['consent_version'], 'cookie consent is asked again too');
        self::assertSame('1', $this->post('account/login', ['username' => 'ana_dev', 'password' => self::PASSWORD])->headers()['X-Gdpr-Reconsent']);

        self::assertSame(422, $this->post('account/privacy/accept', ['documents' => []])->status());
        self::assertSame(200, $this->post('account/privacy/accept', ['documents' => ['privacy']])->status());
        self::assertSame([], $this->get('account/privacy/status')->payload()['reconsent']);
    }
}
