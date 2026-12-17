<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use Closure;
use DateTimeImmutable;
use Throwable;

/**
 * The daily GDPR task (§7), run by server/bin/gdpr-retention.php from cron and by "Run now" in the admin:
 * 1. consent rows older than consent_months go (an erased account's rows were already anonymised, not deleted);
 * 2. closed requests (and their events) older than closed_request_months go;
 * 3. unverified guest requests older than 7 days go;
 * 4. inactive accounts (when enabled): warned inactive_warning_days before, then erased;
 * 5. the admin gets a digest of overdue requests and of breaches whose 72 hours end within a day.
 */
final readonly class Retention
{
    public const int UNVERIFIED_DAYS = 7;

    public const int BREACH_HOURS = 72;

    /** @param Closure(): int $clock */
    public function __construct(
        private GdprSettingsStore $settings,
        private GdprConsents $consents,
        private GdprRequests $requests,
        private GdprRecords $records,
        private PersonalData $personalData,
        private Requests $desk,
        private GdprMails $mails,
        private Closure $clock,
    ) {
    }

    /** @return array<string, int> what was done, also kept as the last run's summary */
    public function run(): array
    {
        $now = ($this->clock)();
        $settings = $this->settings->settings();
        $summary = [
            'at' => $now,
            'consents_deleted' => $this->consents->deleteBefore(self::monthsAgo($now, (int) $settings['consent_months'])),
            'requests_deleted' => $this->requests->deleteClosedBefore(self::monthsAgo($now, (int) $settings['closed_request_months'])),
            'unverified_deleted' => $this->requests->deleteUnverifiedBefore($now - self::UNVERIFIED_DAYS * Requests::DAY),
            'accounts_warned' => 0,
            'accounts_erased' => 0,
            'digest_items' => 0,
        ];
        $months = $settings['inactive_account_months'];
        if (is_int($months)) {
            [$summary['accounts_warned'], $summary['accounts_erased']] = $this->inactiveAccounts($now, $months, (int) $settings['inactive_warning_days']);
        }
        $summary['digest_items'] = $this->digest($now);
        $this->settings->saveLastRun($summary);

        return $summary;
    }

    /** @return array{0: int, 1: int} accounts warned, accounts erased */
    private function inactiveAccounts(int $now, int $months, int $warningDays): array
    {
        $eraseBefore = self::monthsAgo($now, $months);
        $warnBefore = $eraseBefore + $warningDays * Requests::DAY;
        [$warned, $erased] = [0, 0];
        foreach ($this->records->inactiveSince($warnBefore) as $account) {
            $warnedInTime = $account['warned_at'] !== null && $account['warned_at'] >= $account['last_active'] && $account['warned_at'] <= $now - $warningDays * Requests::DAY;
            // One account's failure never stops the run. Logs name the account by id only (§10), never an SQL
            // message (it may quote its values) or a mail error (it may quote the address).
            if ($account['last_active'] < $eraseBefore && $warnedInTime) {
                try {
                    $this->personalData->erase($account['id']);
                } catch (Throwable $error) {
                    error_log("[gdpr] retention: erasing inactive user {$account['id']} failed (" . $error::class . '); tried again next run');
                    continue;
                }
                if (!$this->mails->accountDeleted($account['email'], $account['username'])) {
                    error_log("[gdpr] retention: user {$account['id']} was erased; the account-deleted e-mail could not be sent");
                }
                $erased++;
            } elseif ($account['warned_at'] === null || $account['warned_at'] < $account['last_active']) {
                if (!$this->mails->inactiveWarning($account['email'], $account['username'], max($now + $warningDays * Requests::DAY, $account['last_active'] + ($now - $eraseBefore)))) {
                    // Not marked as warned: the next run tries again (and erases only after a warning was sent).
                    error_log("[gdpr] retention: the inactive-account warning to user {$account['id']} could not be sent; tried again next run");
                    continue;
                }
                $this->records->markWarned($account['id'], $now);
                $warned++;
            }
        }

        return [$warned, $erased];
    }

    /** E-mails the overdue requests and the breaches due to be reported within a day; returns how many items. */
    private function digest(int $now): int
    {
        $requests = [];
        foreach ($this->requests->open() as $row) {
            if (Requests::isOverdue($row, $now)) {
                $requests[] = ['reference' => $row['uuid'], 'type' => $row['type'], 'due' => (int) Requests::deadline($row)];
            }
        }
        $breaches = [];
        foreach ($this->records->unreportedBreaches() as $breach) {
            if ((int) $breach['authority_deadline'] - $now < Requests::DAY) {
                $breaches[] = ['title' => (string) $breach['title'], 'deadline' => (int) $breach['authority_deadline']];
            }
        }
        $to = $this->desk->adminEmails();
        if (($requests !== [] || $breaches !== []) && $to !== []) {
            $this->mails->overdueDigest($to, $requests, $breaches);
        }

        return count($requests) + count($breaches);
    }

    private static function monthsAgo(int $now, int $months): int
    {
        return (new DateTimeImmutable("@$now"))->modify("-$months months")->getTimestamp();
    }
}
