<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Releases\GithubReleases;
use PHPUnit\Framework\TestCase;

final class GithubReleasesTest extends TestCase
{
    /** Two releases as GitHub's API answers them, newest first. */
    private const string REPLY = '[
        {"tag_name":"v1.2.0","name":"v1.2.0","draft":false,"prerelease":false,"published_at":"2026-12-18T10:20:30Z","html_url":"https://github.com/donmilorad87/remote_controll/releases/tag/v1.2.0","body":"- Volume keys\r\n* Faster pairing\n\n  plain line  ","assets":[{"name":"RemoteControl-windows-x64.zip","size":5242880},{"name":"RemoteControl-android.apk","size":20971520},{"name":"evil.exe","size":1},{"name":"RemoteControl-macos.dmg","size":"big"}]},
        {"tag_name":"v1.1.0","draft":false,"prerelease":false,"published_at":"2026-12-01T08:00:00Z","html_url":"https://github.com/donmilorad87/remote_controll/releases/tag/v1.1.0","body":null,"assets":[]}
    ]';

    private string $file;

    /** @var list<string> */
    private array $asked = [];

    private int $now = 1_800_000_000;

    protected function setUp(): void
    {
        $this->file = sys_get_temp_dir() . '/blazingsun-releases-' . bin2hex(random_bytes(6)) . '/releases.json';
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        @rmdir(dirname($this->file));
    }

    private function releases(int $status = 200, string $body = self::REPLY, bool $unreachable = false): GithubReleases
    {
        return new GithubReleases(function (string $method, string $url, array $headers) use ($status, $body, $unreachable): array {
            $this->asked[] = "$method $url " . implode('|', $headers);
            if ($unreachable) {
                throw new HttpException(502, 'GitHub could not be reached');
            }

            return ['status' => $status, 'body' => $body];
        }, $this->file, fn (): int => $this->now);
    }

    public function testReleasesAreTrimmedToWhatThePageShows(): void
    {
        $releases = $this->releases()->all();

        self::assertSame([
            ['tag' => 'v1.2.0', 'date' => '2026-12-18', 'url' => 'https://github.com/donmilorad87/remote_controll/releases/tag/v1.2.0', 'notes' => ['Volume keys', 'Faster pairing', 'plain line'], 'assets' => ['RemoteControl-windows-x64.zip' => 5242880, 'RemoteControl-android.apk' => 20971520]],
            ['tag' => 'v1.1.0', 'date' => '2026-12-01', 'url' => 'https://github.com/donmilorad87/remote_controll/releases/tag/v1.1.0', 'notes' => [], 'assets' => []],
        ], $releases);
        self::assertCount(1, $this->asked);
        self::assertStringStartsWith('GET https://api.github.com/repos/donmilorad87/remote_controll/releases?per_page=10 ', $this->asked[0]);
        self::assertStringContainsString('User-Agent: ', $this->asked[0]);
    }

    public function testNotesStayPlainTextAndBadTagsDraftsAndForeignLinksAreDropped(): void
    {
        $reply = (string) json_encode([
            ['tag_name' => 'v2.0.0', 'draft' => false, 'prerelease' => false, 'published_at' => '2026-12-18T00:00:00Z', 'html_url' => 'https://evil.example/phish', 'body' => '<script>alert(1)</script>', 'assets' => []],
            ['tag_name' => 'v2.0.0"><img src=x>', 'draft' => false, 'published_at' => '2026-12-18T00:00:00Z', 'body' => 'x'],
            ['tag_name' => 'latest', 'draft' => false, 'published_at' => '2026-12-18T00:00:00Z'],
            ['tag_name' => 'v1.9.0', 'draft' => true, 'published_at' => '2026-12-18T00:00:00Z'],
            ['tag_name' => 'v1.8.0', 'draft' => false, 'published_at' => 'yesterday'],
            'not a release',
        ]);

        $releases = $this->releases(body: $reply)->all();

        self::assertCount(1, $releases);
        self::assertSame('v2.0.0', $releases[0]['tag']);
        self::assertSame(['<script>alert(1)</script>'], $releases[0]['notes'], 'kept as text: the template escapes it');
        self::assertSame('https://github.com/donmilorad87/remote_controll/releases/tag/v2.0.0', $releases[0]['url'], 'the link is built from the checked tag, never taken from the reply');
    }

    public function testLongNotesAreCut(): void
    {
        $reply = (string) json_encode([['tag_name' => 'v1.0.0', 'draft' => false, 'published_at' => '2026-12-18T00:00:00Z', 'body' => str_repeat("line\n", 40) . str_repeat('é', 500)]]);

        $notes = $this->releases(body: $reply)->all()[0]['notes'];

        self::assertCount(GithubReleases::MAX_NOTES, $notes);
        self::assertSame(['line'], array_unique($notes));
    }

    public function testAnEmptyListIsNoReleases(): void
    {
        self::assertSame([], $this->releases(body: '[]')->all());
    }

    public function testTheListIsKeptForFifteenMinutes(): void
    {
        $this->releases()->all();
        $this->now += GithubReleases::KEEP_SECONDS - 1;
        $kept = $this->releases(body: '[]')->all();
        self::assertCount(1, $this->asked, 'from the file');
        self::assertSame('v1.2.0', $kept[0]['tag']);

        $this->now += 1;
        self::assertSame([], $this->releases(body: '[]')->all(), 'asked again once it ran out');
        self::assertCount(2, $this->asked);
    }

    public function testAFailureServesTheLastListAndIsNotRetriedOnEveryVisit(): void
    {
        $this->releases()->all();
        $this->now += GithubReleases::KEEP_SECONDS;

        foreach ([[500, '{"message":"oops"}', false], [200, 'not json', false], [200, '{"message":"rate limited"}', false], [0, '', true]] as [$status, $body, $unreachable]) {
            self::assertSame('v1.2.0', $this->releases($status, $body, $unreachable)->all()[0]['tag'] ?? null, "status $status: $body");
            $this->now += GithubReleases::KEEP_SECONDS;
        }
        $asked = count($this->asked);
        $this->releases(500)->all();
        $this->releases(500)->all();
        self::assertCount($asked + 1, $this->asked, 'a failure is kept as long as a success');
    }

    public function testAFailureWithNothingKeptIsNoReleases(): void
    {
        self::assertSame([], $this->releases(unreachable: true)->all());
        self::assertSame([], $this->releases(503, 'down')->all());
    }
}
