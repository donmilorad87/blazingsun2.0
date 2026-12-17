<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Mail\Mailer;
use RuntimeException;

/** Keeps the e-mails instead of sending them; can play a mail server that is down. */
final class RecordingMailer implements Mailer
{
    /** @var list<array{to: string, subject: string, html: string}> */
    public array $sent = [];

    public bool $fails = false;

    public function send(string $to, string $subject, string $html): void
    {
        if ($this->fails) {
            // Like a real SMTP refusal, the message names the recipient.
            throw new RuntimeException("mail server down: 550 <$to> refused");
        }
        $this->sent[] = ['to' => $to, 'subject' => $subject, 'html' => $html];
    }
}
