<?php

declare(strict_types=1);

namespace BlazingSun\Api\Auth;

use RuntimeException;

/**
 * PHP's own session, started only when an endpoint needs it. The cookie is HttpOnly, SameSite=Strict,
 * Secure over HTTPS, and scoped to its API path (default: the admin's), so the public page never sends or receives it.
 */
final class NativeSession implements Session
{
    public const string COOKIE = 'blazing_admin';

    private bool $started = false;

    public function __construct(
        private readonly bool $secure,
        private readonly string $cookie = self::COOKIE,
        private readonly string $path = '/api/admin',
        /** An older path this cookie had: expired on login and logout, so the browser never sends two of them. */
        private readonly ?string $retiredPath = null,
    ) {
    }

    public function get(string $key): mixed
    {
        $this->start();

        return $_SESSION[$key] ?? null;
    }

    public function set(string $key, mixed $value): void
    {
        $this->start();
        $_SESSION[$key] = $value;
    }

    public function regenerate(): void
    {
        $this->start();
        if (!session_regenerate_id(true)) {
            throw new RuntimeException('Could not regenerate the session id');
        }
        $this->expireRetiredCookie();
    }

    public function destroy(): void
    {
        $this->start();
        $_SESSION = [];
        setcookie($this->cookie, '', ['expires' => 1, 'path' => $this->path, 'secure' => $this->secure, 'httponly' => true, 'samesite' => 'Strict']);
        session_destroy();
        $this->started = false;
        $this->expireRetiredCookie();
    }

    private function expireRetiredCookie(): void
    {
        if ($this->retiredPath !== null) {
            setcookie($this->cookie, '', ['expires' => 1, 'path' => $this->retiredPath, 'secure' => $this->secure, 'httponly' => true, 'samesite' => 'Strict']);
        }
    }

    private function start(): void
    {
        if ($this->started) {
            return;
        }
        session_name($this->cookie);
        session_set_cookie_params(['lifetime' => 0, 'path' => $this->path, 'secure' => $this->secure, 'httponly' => true, 'samesite' => 'Strict']);
        $started = session_start([
            'use_strict_mode' => true,
            'use_only_cookies' => true,
            'cookie_httponly' => true,
        ]);
        if (!$started) {
            throw new RuntimeException('Could not start the session');
        }
        $this->started = true;
    }
}
