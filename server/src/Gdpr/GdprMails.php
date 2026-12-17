<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Mail\Mailer;
use BlazingSun\Api\View\Templates;
use Throwable;

/**
 * The GDPR module's e-mails (§9), Twig templates in templates/emails/gdpr. Sending never stops the work it reports:
 * a failure is logged (without the address: no personal data in logs) and the caller is told by the return value.
 */
final readonly class GdprMails
{
    public const array TYPES = [
        'access' => 'access to your data', 'portability' => 'a copy of your data', 'rectification' => 'correction of your data',
        'erasure' => 'erasure of your data', 'restriction' => 'restriction of processing', 'objection' => 'objection to processing', 'other' => 'other',
    ];

    public function __construct(private Mailer $mailer, private Templates $templates, private string $siteUrl)
    {
    }

    public function verifyRequest(string $to, string $name, string $type, string $token): bool
    {
        return $this->send('request-verify', $to, ['username' => $name, 'type' => self::TYPES[$type] ?? $type, 'link' => $this->siteUrl . '/privacy-request/?verify=' . $token]);
    }

    public function requestReceived(string $to, string $name, string $reference, string $type, int $due): bool
    {
        return $this->send('request-received', $to, ['username' => $name, 'reference' => $reference, 'type' => self::TYPES[$type] ?? $type, 'due' => self::date($due)]);
    }

    /** @param list<string> $to the admin and the DPO */
    public function newRequest(array $to, string $reference, string $type, int $due): bool
    {
        $sent = true;
        foreach ($to as $address) {
            $sent = $this->send('request-new', $address, ['username' => 'administrator', 'reference' => $reference, 'type' => self::TYPES[$type] ?? $type, 'due' => self::date($due), 'link' => $this->siteUrl . '/adminportal/gdpr-requests/']) && $sent;
        }

        return $sent;
    }

    public function requestExtended(string $to, string $name, string $reference, string $type, int $until, string $reason): bool
    {
        return $this->send('request-extended', $to, ['username' => $name, 'reference' => $reference, 'type' => self::TYPES[$type] ?? $type, 'until' => self::date($until), 'reason' => $reason]);
    }

    public function requestClosed(string $to, string $name, string $reference, string $type, bool $completed, string $response, string $authority): bool
    {
        return $this->send('request-closed', $to, ['username' => $name, 'reference' => $reference, 'type' => self::TYPES[$type] ?? $type, 'completed' => $completed, 'response' => $response, 'authority' => $authority]);
    }

    /**
     * @param list<string> $to
     * @param list<array{reference: string, type: string, due: int}> $requests
     * @param list<array{title: string, deadline: int}> $breaches
     */
    public function overdueDigest(array $to, array $requests, array $breaches): bool
    {
        $variables = [
            'username' => 'administrator',
            'requests' => array_map(static fn (array $request): array => [...$request, 'due' => self::date($request['due'])], $requests),
            'breaches' => array_map(static fn (array $breach): array => [...$breach, 'deadline' => gmdate('j F Y H:i', $breach['deadline']) . ' UTC'], $breaches),
            'link' => $this->siteUrl . '/adminportal/gdpr/',
        ];
        $sent = true;
        foreach ($to as $address) {
            $sent = $this->send('overdue-digest', $address, $variables) && $sent;
        }

        return $sent;
    }

    public function accountDeleted(string $to, string $username): bool
    {
        return $this->send('account-deleted', $to, ['username' => $username]);
    }

    public function inactiveWarning(string $to, string $username, int $eraseOn): bool
    {
        return $this->send('inactive-warning', $to, ['username' => $username, 'date' => self::date($eraseOn), 'link' => $this->siteUrl . '/login/']);
    }

    public function breachNotification(string $to, string $name, string $title, string $message, string $contact): bool
    {
        return $this->send('breach-notification', $to, ['username' => $name, 'title' => $title, 'message' => $message, 'contact' => $contact]);
    }

    public static function date(int $time): string
    {
        return gmdate('j F Y', $time);
    }

    /** @param array<string, mixed> $variables */
    private function send(string $name, string $to, array $variables): bool
    {
        $template = "emails/gdpr/$name.html.twig";
        try {
            $this->mailer->send($to, $this->templates->block($template, 'subject', $variables), $this->templates->render($template, $variables));

            return true;
        } catch (Throwable $error) {
            // No personal data in the log: a mail server's refusal often quotes the recipient's address.
            error_log("[gdpr] the $name e-mail could not be sent (" . $error::class . '): ' . preg_replace('/[^\s<>"\'@]+@[^\s<>"\']+/', '[address]', $error->getMessage()));

            return false;
        }
    }
}
