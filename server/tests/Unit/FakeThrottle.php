<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Auth\LoginThrottle;

/** A login throttle that counts in memory: for the tests of everything that is rate-limited (admin, roulette). */
final class FakeThrottle implements LoginThrottle
{
    public int $count = 0;

    /** @var list<string> */
    public array $cleared = [];

    public function failures(string $ip, int $windowSeconds): int
    {
        return $this->count;
    }

    public function recordFailure(string $ip): void
    {
        $this->count++;
    }

    public function clear(string $ip): void
    {
        $this->cleared[] = $ip;
        $this->count = 0;
    }
}
