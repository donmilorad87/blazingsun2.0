<?php

declare(strict_types=1);

namespace BlazingSun\Api\Mail;

use RuntimeException;

/** Used when no SMTP server is configured (local development, E2E tests): writes each e-mail to a file instead of sending it. */
final readonly class FileMailer implements Mailer
{
    public function __construct(private string $directory)
    {
    }

    public function send(string $to, string $subject, string $html): void
    {
        if (!is_dir($this->directory) && !mkdir($this->directory, 0700, true) && !is_dir($this->directory)) {
            throw new RuntimeException("Cannot create the mail directory {$this->directory}");
        }
        $file = sprintf('%s/%s-%s.html', $this->directory, hash('sha256', strtolower($to)), bin2hex(random_bytes(4)));
        if (file_put_contents($file, "<!-- To: " . htmlspecialchars($to) . " | Subject: " . htmlspecialchars($subject) . " -->\n$html") === false) {
            throw new RuntimeException("Cannot write the e-mail to $file");
        }
        error_log("[mail] SMTP is not configured: the e-mail was written to $file instead of being sent");
    }
}
