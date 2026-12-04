<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Auth\LoginThrottle;

/** Counts attempts per key in memory (no time window). */
final class CountingThrottle implements LoginThrottle
{
    /** @var array<string, int> */
    private array $counts = [];

    public function failures(string $ip, int $windowSeconds): int
    {
        return $this->counts[$ip] ?? 0;
    }

    public function recordFailure(string $ip): void
    {
        $this->counts[$ip] = ($this->counts[$ip] ?? 0) + 1;
    }

    public function clear(string $ip): void
    {
        unset($this->counts[$ip]);
    }
}
