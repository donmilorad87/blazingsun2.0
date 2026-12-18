<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Application;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class ApplicationTest extends TestCase
{
    public function testUnexpectedErrorsBecomeAGeneric500AndAreLogged(): void
    {
        $router = new Router();
        $router->add('POST', '/visits', static function (Request $request): JsonResponse {
            throw new RuntimeException('SQLSTATE[HY000] secret connection details');
        });
        $logged = [];

        $response = (new Application($router, static function (string $message) use (&$logged): void {
            $logged[] = $message;
        }))->handle(new Request('POST', '/api/visits'));

        self::assertSame(500, $response->status());
        self::assertSame(['error' => 'Internal server error'], $response->payload());
        self::assertCount(1, $logged);
        self::assertStringContainsString('secret connection details', $logged[0]);
    }

    /**
     * SameSite=Strict cookies still travel from a sibling subdomain (same site), so a write must come from this origin.
     */
    public function testAWriteFromAnotherOriginIsRefusedBeforeItRuns(): void
    {
        $ran = 0;
        $router = new Router();
        $router->add('POST', '/account/username', static function () use (&$ran): JsonResponse {
            $ran++;

            return new JsonResponse(200, ['ok' => true]);
        });
        $router->add('GET', '/account/username', static fn (): JsonResponse => new JsonResponse(200, ['ok' => true]));
        $app = new Application($router, static function (string $message): void {
        });
        $from = static fn (string $method, ?string $site): Request => new Request($method, '/api/account/username', $site === null ? [] : ['Sec-Fetch-Site' => $site]);

        self::assertSame(403, $app->handle($from('POST', 'same-site'))->status());
        self::assertSame(403, $app->handle($from('POST', 'cross-site'))->status());
        self::assertSame(0, $ran);
        self::assertSame(200, $app->handle($from('POST', 'same-origin'))->status());
        self::assertSame(200, $app->handle($from('POST', null))->status(), 'servers (the Stripe webhook) and old browsers send no Sec-Fetch-Site');
        self::assertSame(200, $app->handle($from('GET', 'cross-site'))->status(), 'reads are not writes');
    }
}
