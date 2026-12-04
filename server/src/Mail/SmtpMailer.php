<?php

declare(strict_types=1);

namespace BlazingSun\Api\Mail;

use RuntimeException;

/**
 * A minimal SMTP client (RFC 5321 with AUTH LOGIN), enough to send one HTML e-mail through the hosting's mail
 * server. No library: the deploy ships no vendor/ directory. The password never appears in error messages.
 * The hosting's server now and then drops a connection during login, so a send is tried up to MAX_ATTEMPTS times,
 * but never again once the message itself was handed over (no duplicates).
 */
final readonly class SmtpMailer implements Mailer
{
    private const int MAX_REPLY_LINES = 50;

    private const int MAX_ATTEMPTS = 3;

    private const int RETRY_PAUSE_MS = 700;

    /** Exception code of an explicit "no" from the server (wrong password, unknown recipient): trying again cannot help. */
    private const int REFUSED = 1;

    /**
     * @param string $transport stream address of the server, e.g. "ssl://smtp.hostinger.com:465" (implicit TLS)
     * @param string $username '' skips authentication
     */
    public function __construct(
        private string $transport,
        private string $username,
        private string $password,
        private string $fromAddress,
        private string $fromName,
        private int $timeoutSec = 10,
    ) {
    }

    public function send(string $to, string $subject, string $html): void
    {
        // Addresses go into SMTP commands and headers: refuse anything that could add a line.
        foreach ([$to, $this->fromAddress] as $address) {
            if (filter_var($address, FILTER_VALIDATE_EMAIL) === false) {
                throw new RuntimeException('Refusing to send: invalid e-mail address');
            }
        }
        for ($attempt = 1; $attempt <= self::MAX_ATTEMPTS; $attempt++) {
            $handedOver = false;
            try {
                $this->deliver($to, $subject, $html, $handedOver);

                return;
            } catch (RuntimeException $error) {
                if ($handedOver || $error->getCode() === self::REFUSED || $attempt === self::MAX_ATTEMPTS) {
                    throw $error;
                }
                error_log("[mail] attempt $attempt failed, trying again: " . $error->getMessage());
                usleep(self::RETRY_PAUSE_MS * 1000);
            }
        }
    }

    /** One connection: log in and hand the message over. $handedOver turns true once the message text was sent. */
    private function deliver(string $to, string $subject, string $html, bool &$handedOver): void
    {
        $socket = @stream_socket_client($this->transport, $errorCode, $errorText, $this->timeoutSec);
        if ($socket === false) {
            throw new RuntimeException("Cannot connect to the mail server: $errorText ($errorCode)");
        }
        try {
            stream_set_timeout($socket, $this->timeoutSec);
            $this->expect($socket, 220);
            $this->command($socket, 'EHLO ' . (parse_url('//' . $this->fromAddress, PHP_URL_HOST) ?: 'localhost'), 250);
            if ($this->username !== '') {
                $this->command($socket, 'AUTH LOGIN', 334);
                $this->command($socket, base64_encode($this->username), 334);
                $this->command($socket, base64_encode($this->password), 235);
            }
            $this->command($socket, "MAIL FROM:<{$this->fromAddress}>", 250);
            $this->command($socket, "RCPT TO:<$to>", 250);
            $this->command($socket, 'DATA', 354);
            $handedOver = true;
            $this->command($socket, $this->message($to, $subject, $html) . "\r\n.", 250);
            // The message is accepted; a server that hangs up without saying goodbye is not an error.
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }

    /**
     * Headers and body. The body goes out twice, as plain text (the HTML without its tags) and as HTML: spam
     * filters distrust HTML-only mail. Both are base64 in 76-character lines, so no line can be too long or start with a dot.
     */
    private function message(string $to, string $subject, string $html): string
    {
        $encode = static fn (string $text): string => '=?UTF-8?B?' . base64_encode($text) . '?=';
        $boundary = 'part-' . bin2hex(random_bytes(12));
        $part = static fn (string $type, string $body): array => [
            "--$boundary",
            "Content-Type: text/$type; charset=UTF-8",
            'Content-Transfer-Encoding: base64',
            '',
            rtrim(chunk_split(base64_encode($body), 76, "\r\n")),
        ];
        $plain = trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));

        return implode("\r\n", [
            'Date: ' . gmdate('D, d M Y H:i:s') . ' +0000',
            'From: ' . $encode($this->fromName) . " <{$this->fromAddress}>",
            "To: <$to>",
            'Subject: ' . $encode($subject),
            'Message-ID: <' . bin2hex(random_bytes(16)) . '@' . (substr((string) strrchr($this->fromAddress, '@'), 1) ?: 'localhost') . '>',
            'MIME-Version: 1.0',
            "Content-Type: multipart/alternative; boundary=\"$boundary\"",
            '',
            ...$part('plain', $plain),
            ...$part('html', $html),
            "--$boundary--",
        ]);
    }

    /** @param resource $socket */
    private function command($socket, string $line, int $expected): void
    {
        if (fwrite($socket, $line . "\r\n") === false) {
            throw new RuntimeException('The mail server closed the connection');
        }
        $this->expect($socket, $expected);
    }

    /**
     * Reads one (possibly multi-line) reply and checks its status code.
     *
     * @param resource $socket
     */
    private function expect($socket, int $expected): void
    {
        $reply = '';
        for ($i = 0; $i < self::MAX_REPLY_LINES; $i++) {
            $line = fgets($socket, 1024);
            if ($line === false) {
                throw new RuntimeException('The mail server did not answer');
            }
            $reply = $line;
            // "250-..." continues, "250 ..." is the last line.
            if (($line[3] ?? ' ') !== '-') {
                break;
            }
        }
        if ((int) substr($reply, 0, 3) !== $expected) {
            throw new RuntimeException("The mail server refused (expected $expected): " . trim($reply), self::REFUSED);
        }
    }
}
