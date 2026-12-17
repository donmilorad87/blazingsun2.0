<?php

declare(strict_types=1);

namespace BlazingSun\Api\Http;

final readonly class JsonResponse
{
    private const array DEFAULT_HEADERS = [
        'Content-Type' => 'application/json; charset=utf-8',
        'Cache-Control' => 'no-store',
        'X-Content-Type-Options' => 'nosniff',
    ];

    /**
     * @param array<string, mixed> $payload
     * @param array<string, string> $headers
     */
    public function __construct(
        private int $status,
        private array $payload,
        private array $headers = [],
        private ?string $html = null,
    ) {
    }

    /** A whole HTML document instead of JSON (the pages of Blazing Sun in Space, shown in a frame of this site). */
    public static function html(int $status, string $html): self
    {
        return new self($status, [], ['Content-Type' => 'text/html; charset=utf-8', 'X-Frame-Options' => 'SAMEORIGIN', 'Referrer-Policy' => 'strict-origin-when-cross-origin'], $html);
    }

    /** A file to show (or, $download, to save: a data export) instead of JSON. $name is the file's name, made of safe characters. */
    public static function file(string $body, string $contentType, string $name, bool $download = false): self
    {
        assert(preg_match('/^[A-Za-z0-9._-]+$/', $name) === 1, 'a file name without quotes, slashes or spaces');
        $disposition = $download ? 'attachment' : 'inline';

        return new self(200, [], ['Content-Type' => $contentType, 'Content-Disposition' => "$disposition; filename=\"$name\"", 'Cache-Control' => 'private, no-store'], $body);
    }

    public static function error(int $status, string $message): self
    {
        return new self($status, ['error' => $message]);
    }

    /** Returns a copy with one more header (PHP 8.5 clone-with on a readonly class). */
    public function withHeader(string $name, string $value): self
    {
        return clone($this, ['headers' => [...$this->headers, $name => $value]]);
    }

    public function status(): int
    {
        return $this->status;
    }

    /** @return array<string, mixed> */
    public function payload(): array
    {
        return $this->payload;
    }

    /** @return array<string, string> */
    public function headers(): array
    {
        return [...self::DEFAULT_HEADERS, ...$this->headers];
    }

    public function body(): string
    {
        return $this->html ?? json_encode($this->payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    public function send(): void
    {
        http_response_code($this->status);
        foreach ($this->headers() as $name => $value) {
            header("$name: $value");
        }
        echo $this->body();
    }
}
