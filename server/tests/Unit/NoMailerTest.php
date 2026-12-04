<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Mail\NoMailer;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class NoMailerTest extends TestCase
{
    public function testRefusesEveryEmailSoTheVisitorIsToldItWasNotSent(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('SMTP is not configured');

        (new NoMailer())->send('visitor@example.test', 'Activate your account', '<p>link</p>');
    }
}
