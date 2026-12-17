<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use Closure;

/**
 * Data-subject requests (§5, §6): a guest's request confirmed by e-mail, an account's own requests, and the admin's
 * handling of them, every step in the request's timeline. Deadlines (Art. 12(3)): one month (30 days) from receipt,
 * extendable by at most two more (90 days from receipt in all), with a reason the subject is told.
 *
 * @phpstan-import-type RequestRow from GdprRequests
 */
final readonly class Requests
{
    public const array TYPES = ['access', 'portability', 'rectification', 'erasure', 'restriction', 'objection', 'other'];

    /** What an account asks for here; access, portability and erasure are self-service on its privacy page. */
    public const array ACCOUNT_TYPES = ['rectification', 'restriction', 'objection', 'other'];

    public const int DAY = 86400;

    public const int DUE_DAYS = 30;

    public const int MAX_DAYS = 90;

    public const int MAX_EXTENSION_DAYS = 60;

    public const int VERIFY_SECONDS = 48 * 3600;

    public const int MAX_PER_HOUR = 3;

    public const int MAX_TEXT = 5000;

    /** @param Closure(): int $clock */
    public function __construct(
        private GdprRequests $requests,
        private GdprSettingsStore $settings,
        private GdprMails $mails,
        private LoginThrottle $throttle,
        private Closure $clock,
    ) {
    }

    /** A guest's request: kept unverified until the link e-mailed to the address is opened. */
    public function submitGuest(string $ip, mixed $type, mixed $email, mixed $name, mixed $details, bool $noticeRead): void
    {
        $type = self::type($type, self::TYPES);
        $email = is_string($email) ? trim($email) : '';
        if (strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw new HttpException(422, 'Enter a valid e-mail address');
        }
        if (!$noticeRead) {
            throw new HttpException(422, 'Please confirm that you read the privacy notice');
        }
        $name = self::text($name, 120);
        $details = self::text($details, self::MAX_TEXT);
        $this->limit('ip|' . Anonymize::limiterKey($ip));
        $this->limit('email|' . strtolower($email));

        $token = bin2hex(random_bytes(32));
        $id = $this->requests->create(GdprRecords::uuid(), $type, 'unverified', null, $email, $name, $details, hash('sha256', $token), ($this->clock)());
        if (!$this->mails->verifyRequest($email, $name !== '' ? $name : $email, $type, $token)) {
            // Without the e-mail the request could never be confirmed.
            $this->requests->delete($id);
            throw new HttpException(503, 'We could not send the confirmation e-mail. Please try again later.');
        }
        $this->requests->addEvent($id, 'subject', 'submitted', '', ($this->clock)());
    }

    /**
     * Opens the e-mailed link: the request is received now and due in 30 days. Works once, for 48 hours.
     *
     * @return array{reference: string, due_at: int}
     */
    public function verify(mixed $token): array
    {
        $now = ($this->clock)();
        $hash = is_string($token) && preg_match('/^[0-9a-f]{64}$/', $token) === 1 ? hash('sha256', $token) : '';
        $row = $hash !== '' ? $this->requests->byToken($hash, $now - self::VERIFY_SECONDS) : null;
        $due = $now + self::DUE_DAYS * self::DAY;
        // The conditional UPDATE decides: of two clicks at once only one confirms (and mails) the request.
        if ($row === null || !$this->requests->claimVerification($row['id'], $hash, ['status' => 'received', 'verify_token_hash' => null, 'verified_at' => $now, 'received_at' => $now, 'due_at' => $due], $now)) {
            throw new HttpException(404, 'This link is not valid any more. Please make the request again.');
        }
        $this->requests->addEvent($row['id'], 'subject', 'verified', 'E-mail address confirmed', $now);
        $this->announce($row, $due);

        return ['reference' => $row['uuid'], 'due_at' => $due];
    }

    /**
     * A logged-in account's request: its identity is known, so it is received at once.
     *
     * @return RequestRow
     */
    public function submitAccount(int $userId, string $email, string $name, mixed $type, mixed $details): array
    {
        $type = self::type($type, self::ACCOUNT_TYPES);
        $details = self::text($details, self::MAX_TEXT);
        if ($details === '') {
            throw new HttpException(422, 'Please describe what you ask for');
        }
        $this->limit("user|$userId");
        $now = ($this->clock)();
        $id = $this->requests->create(GdprRecords::uuid(), $type, 'received', $userId, $email, $name, $details, null, $now);
        $due = $now + self::DUE_DAYS * self::DAY;
        $this->requests->update($id, ['verified_at' => $now, 'received_at' => $now, 'due_at' => $due], $now);
        $this->requests->addEvent($id, 'subject', 'submitted', '', $now);
        $row = $this->requests->byId($id) ?? throw new \LogicException('the request was just created');
        $this->announce($row, $due);

        return $row;
    }

    /**
     * One step of the admin's handling. start; note (note); extend (reason, days ≤ 60, never past 90 days from
     * receipt); complete and reject (response). The subject is e-mailed when it is extended, completed or rejected.
     *
     * @param array<mixed> $input
     * @return RequestRow
     */
    public function handle(int $id, string $action, array $input, string $actor): array
    {
        $row = $this->requests->byId($id);
        if ($row === null || $row['status'] === 'unverified') {
            throw new HttpException(404, 'No such request');
        }
        $now = ($this->clock)();
        $open = in_array($row['status'], GdprRequests::OPEN, true);
        if (!$open && $action !== 'note') {
            throw new HttpException(409, 'This request is closed');
        }
        $note = self::text($input['note'] ?? $input['reason'] ?? $input['response'] ?? '', self::MAX_TEXT);
        match ($action) {
            'start' => $row['status'] === 'received' ? $this->requests->update($id, ['status' => 'in_progress', 'handled_by' => $actor], $now) : throw new HttpException(409, 'Only a received request can be started'),
            'note' => $note !== '' ? null : throw new HttpException(422, 'Write a note'),
            'extend' => $this->extend($row, $input, $note, $actor, $now),
            'complete', 'reject' => $this->close($row, $action === 'complete', $note, $actor, $now),
            'erased', 'exported' => null,
            default => throw new HttpException(422, 'Unknown action'),
        };
        $this->requests->addEvent($id, $actor, $action, $note, $now);

        return $this->requests->byId($id) ?? $row;
    }

    /** @param RequestRow $row */
    public static function deadline(array $row): ?int
    {
        return $row['extended_until'] ?? $row['due_at'];
    }

    /** @param RequestRow $row */
    public static function isOverdue(array $row, int $now): bool
    {
        $deadline = self::deadline($row);

        return in_array($row['status'], GdprRequests::OPEN, true) && $deadline !== null && $deadline < $now;
    }

    /**
     * What the subject sees of a request.
     *
     * @param RequestRow $row
     * @return array{reference: string, type: string, status: string, received_at: int|null, due_at: int|null, completed_at: int|null, response: string}
     */
    public static function forSubject(array $row): array
    {
        return ['reference' => $row['uuid'], 'type' => $row['type'], 'status' => $row['status'], 'received_at' => $row['received_at'], 'due_at' => self::deadline($row), 'completed_at' => $row['completed_at'], 'response' => $row['response']];
    }

    /** @return list<string> who hears of new requests and overdue ones: the notification addresses, else the DPO and the controller */
    public function adminEmails(): array
    {
        $settings = $this->settings->settings();
        $emails = $settings['notify_emails'];

        return array_values(array_unique($emails !== [] ? $emails : array_filter([$settings['dpo']['email'], $settings['controller']['email']])));
    }

    /**
     * @param RequestRow $row
     * @param array<mixed> $input
     */
    private function extend(array $row, array $input, string $reason, string $actor, int $now): void
    {
        $days = $input['days'] ?? null;
        if ($reason === '') {
            throw new HttpException(422, 'Give the reason for the extension: the subject is told');
        }
        if (!is_int($days) || $days < 1 || $days > self::MAX_EXTENSION_DAYS) {
            throw new HttpException(422, 'Extend by 1 to ' . self::MAX_EXTENSION_DAYS . ' days');
        }
        $limit = (int) $row['received_at'] + self::MAX_DAYS * self::DAY;
        $until = min($limit, (int) self::deadline($row) + $days * self::DAY);
        if ($until <= (int) self::deadline($row)) {
            throw new HttpException(409, 'The request cannot be extended past 90 days from its receipt');
        }
        $this->requests->update($row['id'], ['status' => 'extended', 'extended_until' => $until, 'extension_reason' => $reason, 'handled_by' => $actor], $now);
        $this->mails->requestExtended($row['email'], self::name($row), $row['uuid'], $row['type'], $until, $reason);
    }

    /** @param RequestRow $row */
    private function close(array $row, bool $completed, string $response, string $actor, int $now): void
    {
        if ($response === '') {
            throw new HttpException(422, 'Write the answer: the subject is e-mailed it');
        }
        $this->requests->update($row['id'], ['status' => $completed ? 'completed' : 'rejected', 'completed_at' => $now, 'response' => $response, 'handled_by' => $actor], $now);
        $authority = $this->settings->settings()['authority'];
        $this->mails->requestClosed($row['email'], self::name($row), $row['uuid'], $row['type'], $completed, $response, trim($authority['name'] . ' ' . $authority['url']));
    }

    /** @param RequestRow $row */
    private function announce(array $row, int $due): void
    {
        $this->mails->requestReceived($row['email'], self::name($row), $row['uuid'], $row['type'], $due);
        $this->mails->newRequest($this->adminEmails(), $row['uuid'], $row['type'], $due);
    }

    /** Counts a request against MAX_PER_HOUR for this key (an IP address or IPv6 /64, an e-mail address or an account). */
    private function limit(string $subject): void
    {
        $key = substr(hash('sha256', "gdpr-request|$subject"), 0, 45);
        if ($this->throttle->failures($key, 3600) >= self::MAX_PER_HOUR) {
            throw new HttpException(429, 'Too many privacy requests. Try again in an hour.');
        }
        $this->throttle->recordFailure($key);
    }

    /** @param RequestRow $row */
    private static function name(array $row): string
    {
        return $row['name'] !== '' ? $row['name'] : $row['email'];
    }

    /** @param list<string> $allowed */
    private static function type(mixed $type, array $allowed): string
    {
        if (!is_string($type) || !in_array($type, $allowed, true)) {
            throw new HttpException(422, 'Choose the kind of request');
        }

        return $type;
    }

    private static function text(mixed $value, int $max): string
    {
        return is_string($value) ? mb_substr(trim($value), 0, $max) : '';
    }
}
