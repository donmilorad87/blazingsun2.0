<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Mail\SmtpMailer;
use PHPUnit\Framework\TestCase;
use RuntimeException;

/** Talks to a tiny scripted SMTP server (a separate PHP process on a local port, without TLS). */
final class SmtpMailerTest extends TestCase
{
    /** @var resource|null */
    private $server = null;

    private string $log = '';

    protected function tearDown(): void
    {
        if (is_resource($this->server)) {
            proc_terminate($this->server);
            proc_close($this->server);
        }
        if ($this->log !== '' && is_file($this->log)) {
            unlink($this->log);
        }
    }

    /**
     * Starts the fake server; it answers $authReply to the password and writes everything it receives to the log.
     * The first $dropped connections are closed without an answer right after the password (as the real server sometimes does).
     */
    private function startServer(string $authReply, int $dropped = 0): string
    {
        $this->log = sys_get_temp_dir() . '/blazing-smtp-' . bin2hex(random_bytes(6)) . '.log';
        $script = <<<'PHP'
            $server = stream_socket_server('tcp://127.0.0.1:0');
            echo stream_socket_get_name($server, false), "\n";
            $log = fopen($argv[1], 'w');
            for ($connection = 0; $connection <= (int) $argv[3]; $connection++) {
            $client = stream_socket_accept($server, 10);
            $say = static fn (string $line) => fwrite($client, $line . "\r\n");
            $say('220 fake ESMTP');
            $step = 0;
            $inData = false;
            for ($i = 0; $i < 500 && ($line = fgets($client)) !== false; $i++) {
                fwrite($log, $line);
                $line = rtrim($line, "\r\n");
                if ($inData) {
                    if ($line === '.') { $inData = false; $say('250 queued'); }
                    continue;
                }
                match (true) {
                    str_starts_with($line, 'EHLO') => $say("250-fake\r\n250 AUTH LOGIN"),
                    $line === 'AUTH LOGIN' => $say('334 VXNlcm5hbWU6') && $step = 1,
                    $step === 1 => $say('334 UGFzc3dvcmQ6') && $step = 2,
                    $step === 2 && $connection < (int) $argv[3] => fclose($client) && $i = 500,
                    $step === 2 => $say($argv[2]) && $step = 3,
                    str_starts_with($line, 'MAIL FROM') || str_starts_with($line, 'RCPT TO') => $say('250 ok'),
                    $line === 'DATA' => $say('354 go ahead') && $inData = true,
                    $line === 'QUIT' => $say('221 bye'),
                    default => $say('500 unknown'),
                };
            }
            }
            PHP;
        $server = proc_open([PHP_BINARY, '-r', $script, '--', $this->log, $authReply, (string) $dropped], [1 => ['pipe', 'w']], $pipes);
        self::assertIsResource($server);
        $this->server = $server;
        $address = trim((string) fgets($pipes[1]));
        self::assertNotSame('', $address);

        return "tcp://$address";
    }

    public function testSendsAnAuthenticatedHtmlMail(): void
    {
        $transport = $this->startServer('235 authenticated');
        $mailer = new SmtpMailer($transport, 'bingo@example.test', 's3cret-pass', 'bingo@example.test', 'Blazing Sun', 5);

        $mailer->send('player@example.org', 'Activate your account ☀', "<p>Hello</p>\n.<p>a line starting with a dot</p>");
        self::assertIsResource($this->server);
        proc_close($this->server);
        $this->server = null;

        $received = (string) file_get_contents($this->log);
        self::assertStringContainsString("EHLO example.test\r\n", $received);
        self::assertStringContainsString(base64_encode('bingo@example.test') . "\r\n" . base64_encode('s3cret-pass') . "\r\n", $received);
        self::assertStringContainsString("MAIL FROM:<bingo@example.test>\r\nRCPT TO:<player@example.org>\r\nDATA\r\n", $received);
        self::assertStringContainsString('From: =?UTF-8?B?' . base64_encode('Blazing Sun') . "?= <bingo@example.test>\r\n", $received);
        self::assertStringContainsString('Subject: =?UTF-8?B?' . base64_encode('Activate your account ☀') . "?=\r\n", $received);
        // Plain text first, then the HTML, each base64 (so the body's own "." line cannot end the message early).
        self::assertSame(1, preg_match('~Content-Type: multipart/alternative; boundary="(part-[0-9a-f]{24})"\r\n~', $received, $match));
        $boundary = $match[1] ?? '';
        $encoded = "; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
        self::assertStringContainsString(
            "--$boundary\r\nContent-Type: text/plain$encoded" . base64_encode("Hello\n.a line starting with a dot") . "\r\n"
            . "--$boundary\r\nContent-Type: text/html$encoded" . base64_encode("<p>Hello</p>\n.<p>a line starting with a dot</p>") . "\r\n--$boundary--\r\n.\r\nQUIT\r\n",
            $received,
        );
    }

    public function testADroppedConnectionDuringLoginIsRetriedAndTheMailSentOnce(): void
    {
        $transport = $this->startServer('235 authenticated', 2);

        (new SmtpMailer($transport, 'bingo@example.test', 's3cret-pass', 'bingo@example.test', 'Bingo', 5))->send('player@example.org', 'Hi', '<p>Hi</p>');
        self::assertIsResource($this->server);
        proc_close($this->server);
        $this->server = null;

        $received = (string) file_get_contents($this->log);
        self::assertSame(3, substr_count($received, 'AUTH LOGIN'), 'two dropped attempts, then the one that worked');
        self::assertSame(1, substr_count($received, "DATA\r\n"), 'the message is sent once');
    }

    public function testARefusedLoginFailsWithoutLeakingThePassword(): void
    {
        $transport = $this->startServer('535 authentication failed');
        $mailer = new SmtpMailer($transport, 'bingo@example.test', 's3cret-pass', 'bingo@example.test', 'Bingo', 5);

        try {
            $mailer->send('player@example.org', 'Hi', '<p>Hi</p>');
            self::fail('Expected the send to fail');
        } catch (RuntimeException $error) {
            self::assertStringContainsString('535', $error->getMessage());
            self::assertStringNotContainsString('s3cret-pass', $error->getMessage());
            self::assertStringNotContainsString(base64_encode('s3cret-pass'), $error->getMessage());
        }
    }

    public function testRefusesAddressesThatCouldInjectCommands(): void
    {
        $mailer = new SmtpMailer('tcp://127.0.0.1:1', '', '', 'bingo@example.test', 'Bingo', 1);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('invalid e-mail address');
        $mailer->send("player@example.org>\r\nRCPT TO:<victim@example.org", 'Hi', '<p>Hi</p>');
    }

    public function testAnUnreachableServerIsAnError(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Cannot connect to the mail server');

        (new SmtpMailer('tcp://127.0.0.1:1', '', '', 'bingo@example.test', 'Bingo', 1))->send('player@example.org', 'Hi', '<p>Hi</p>');
    }
}
