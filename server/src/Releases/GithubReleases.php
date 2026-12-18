<?php

declare(strict_types=1);

namespace BlazingSun\Api\Releases;

use BlazingSun\Api\Http\HttpException;
use Closure;
use DateTimeImmutable;
use JsonException;

/**
 * The releases of Remote Control (github.com/donmilorad87/remote_controll) for its page: the last ten, trimmed to
 * what the page shows and checked field by field. The list is kept in a file for fifteen minutes; when GitHub fails
 * the last list is served (and kept again, so GitHub is not asked on every visit), and with none the page has no
 * version block: its download links (/releases/latest/download/) work without it.
 *
 * @phpstan-type Reply array{status: int, body: string}
 * @phpstan-type Release array{tag: string, date: string, url: string, notes: list<string>, assets: array<string, int>}
 */
final readonly class GithubReleases
{
    public const string REPOSITORY = 'https://github.com/donmilorad87/remote_controll';

    /** The files every release has: the page shows their sizes; any other asset is ignored. */
    public const array FILES = ['RemoteControl-windows-x64.zip', 'RemoteControl-macos.dmg', 'RemoteControl-linux-x64.tar.gz', 'RemoteControl-android.apk', 'RemoteControl-ios-unsigned.ipa'];

    public const int KEEP_SECONDS = 900;

    public const int MAX_NOTES = 12;

    private const string API = 'https://api.github.com/repos/donmilorad87/remote_controll/releases?per_page=10';

    private const int TIMEOUT_SECONDS = 4;

    private const int NOTE_LENGTH = 200;

    /**
     * @param Closure(string, string, list<string>, string|null): Reply $http method, URL, header lines, body
     * @param string $file where the list is kept
     * @param Closure(): int $now the time, in seconds
     */
    public function __construct(private Closure $http, private string $file, private Closure $now)
    {
    }

    /**
     * GET with PHP's own HTTPS stream (the certificate is checked by default) and a short timeout: a page waits for it.
     *
     * @param list<string> $headers
     * @return Reply
     */
    public static function send(string $method, string $url, array $headers, ?string $body): array
    {
        $context = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $headers), 'content' => $body ?? '', 'timeout' => self::TIMEOUT_SECONDS, 'ignore_errors' => true]]);
        $reply = @file_get_contents($url, false, $context);
        $status = preg_match('~^HTTP/\S+ (\d{3})~', http_get_last_response_headers()[0] ?? '', $match) === 1 ? (int) $match[1] : 0;
        if ($reply === false || $status === 0) {
            throw new HttpException(502, 'GitHub could not be reached');
        }

        return ['status' => $status, 'body' => $reply];
    }

    /** @return list<Release> newest first */
    public function all(): array
    {
        $now = ($this->now)();
        $kept = is_file($this->file) ? file_get_contents($this->file) : false;
        $keptList = $kept === false ? null : self::decode($kept);
        if ($keptList !== null && $now - (int) filemtime($this->file) < self::KEEP_SECONDS) {
            return $keptList;
        }
        $fresh = $this->ask();
        $list = $fresh ?? $keptList ?? [];
        $this->keep(json_encode($list, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $now);

        return $list;
    }

    /** @return list<Release>|null null when GitHub failed */
    private function ask(): ?array
    {
        try {
            $reply = ($this->http)('GET', self::API, ['User-Agent: blazingsun-site', 'Accept: application/vnd.github+json'], null);
        } catch (HttpException $error) {
            error_log('[releases] GitHub not reached: ' . $error->getMessage());

            return null;
        }
        $list = $reply['status'] === 200 ? self::parse($reply['body']) : null;
        if ($list === null) {
            error_log('[releases] GitHub answered status ' . $reply['status'] . ' without a list of releases');
        }

        return $list;
    }

    /**
     * GitHub's reply as releases: published ones with a vX.Y.Z tag and a date only.
     *
     * @return list<Release>|null null when the reply is not a list
     */
    public static function parse(string $json): ?array
    {
        $data = self::decode($json, raw: true);
        if ($data === null) {
            return null;
        }
        $releases = [];
        foreach ($data as $entry) {
            $release = is_array($entry) ? self::release($entry) : null;
            if ($release !== null) {
                $releases[] = $release;
            }
        }

        return array_slice($releases, 0, 10);
    }

    /**
     * @param array<mixed> $entry
     * @return Release|null
     */
    private static function release(array $entry): ?array
    {
        $tag = $entry['tag_name'] ?? null;
        $published = $entry['published_at'] ?? null;
        if (($entry['draft'] ?? true) !== false || ($entry['prerelease'] ?? false) === true || !is_string($tag) || preg_match('/^v\d{1,4}\.\d{1,4}\.\d{1,6}$/', $tag) !== 1
            || !is_string($published) || preg_match('/^\d{4}-\d{2}-\d{2}T/', $published) !== 1) {
            return null;
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', substr($published, 0, 10));
        if ($date === false) {
            return null;
        }
        $assets = [];
        foreach (is_array($entry['assets'] ?? null) ? $entry['assets'] : [] as $asset) {
            if (is_array($asset) && in_array($asset['name'] ?? null, self::FILES, true) && is_int($asset['size'] ?? null) && $asset['size'] >= 0) {
                $assets[(string) $asset['name']] = $asset['size'];
            }
        }

        return [
            'tag' => $tag,
            'date' => $date->format('Y-m-d'),
            // Built from the checked tag: a link from the reply could lead anywhere.
            'url' => self::REPOSITORY . '/releases/tag/' . $tag,
            'notes' => self::notes($entry['body'] ?? null),
            'assets' => $assets,
        ];
    }

    /**
     * The release notes as plain lines (list markers taken off). Never HTML: the template escapes every line.
     *
     * @return list<string>
     */
    private static function notes(mixed $body): array
    {
        $notes = [];
        foreach (is_string($body) ? (preg_split('/\R/u', $body) ?: []) : [] as $line) {
            $line = trim((string) preg_replace(['/[\x00-\x1F\x7F]/u', '/^\s*[-*]\s+/u'], '', $line));
            if ($line !== '') {
                $notes[] = mb_substr($line, 0, self::NOTE_LENGTH);
            }
            if (count($notes) === self::MAX_NOTES) {
                break;
            }
        }

        return $notes;
    }

    /**
     * A JSON list: GitHub's reply (raw) or the kept, already checked list.
     *
     * @return list<mixed>|null
     */
    private static function decode(string $json, bool $raw = false): ?array
    {
        try {
            $data = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }
        if (!is_array($data) || !array_is_list($data)) {
            return null;
        }
        /** @var list<mixed> $data */
        return $raw ? $data : array_values(array_filter($data, static fn (mixed $release): bool => is_array($release) && is_string($release['tag'] ?? null)));
    }

    private function keep(string $json, int $now): void
    {
        $directory = dirname($this->file);
        if (!is_dir($directory) && !@mkdir($directory, 0o775, true) && !is_dir($directory)) {
            error_log('[releases] cannot create ' . $directory);

            return;
        }
        if (file_put_contents($this->file, $json, LOCK_EX) === false || !touch($this->file, $now)) {
            error_log('[releases] cannot write ' . $this->file);
        }
    }
}
