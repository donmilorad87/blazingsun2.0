<?php

declare(strict_types=1);

namespace BlazingSun\Api\Mail;

use RuntimeException;

/**
 * Used when neither an SMTP server nor a mail folder is configured (a live site whose deploy had no SMTP settings):
 * refuses every e-mail, so the caller tells the visitor it was not sent instead of asking them to wait for it.
 */
final readonly class NoMailer implements Mailer
{
    public function send(string $to, string $subject, string $html): void
    {
        throw new RuntimeException('SMTP is not configured (config "mail.host" is empty): the e-mail was not sent');
    }
}
