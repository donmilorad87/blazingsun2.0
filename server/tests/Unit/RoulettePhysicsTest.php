<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\AdminAuth;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Controllers\Admin\AuthController;
use BlazingSun\Api\Controllers\RoulettePhysicsController;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Space\RoulettePhysics;
use Closure;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

final class RoulettePhysicsTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-roulette-physics-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    private function store(): RoulettePhysics
    {
        return new RoulettePhysics($this->dir . '/physics.json');
    }

    public function testNothingIsSavedAtFirst(): void
    {
        self::assertNull($this->store()->load());
    }

    public function testSavedSettingsAreLoadedBack(): void
    {
        $saved = $this->store()->save(['slopeGravity' => 3.5, 'bounce' => 1, 'wildShare' => 0.02]);

        self::assertSame(['slopeGravity' => 3.5, 'bounce' => 1.0, 'wildShare' => 0.02], $saved);
        self::assertSame($saved, $this->store()->load());
    }

    /** @return iterable<string, array{mixed}> */
    public static function badSettings(): iterable
    {
        yield 'not an object' => [[1, 2, 3]];
        yield 'empty' => [[]];
        yield 'a string value' => [['bounce' => '1']];
        yield 'not finite' => [['bounce' => INF]];
        yield 'a strange key' => [['bounce; drop' => 1]];
        yield 'a long key' => [[str_repeat('a', 41) => 1]];
        yield 'too many' => [array_combine(array_map(static fn (int $i): string => "key$i", range(1, 65)), array_fill(0, 65, 1))];
        yield 'a scalar' => ['bounce'];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('badSettings')]
    public function testOnlyAnObjectOfNamedNumbersIsSaved(mixed $settings): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->store()->save($settings);
    }

    public function testACorruptFileIsReadAsNothingSaved(): void
    {
        mkdir($this->dir);
        file_put_contents($this->dir . '/physics.json', '{not json');

        self::assertNull($this->store()->load());
    }

    /** A browser of the game and of its admin page: the settings for everyone, saving for the logged-in admin only. */
    private function browser(ArraySession $session): Application
    {
        $hash = password_hash('admin', PASSWORD_BCRYPT, ['cost' => 4]);
        $auth = new AdminAuth($session, new FakeThrottle(), 'admin', $hash, static fn (): int => 1_000_000);
        $guard = static fn (Closure $handler): Closure => static fn (Request $request): JsonResponse => $auth->guard($request) ?? $handler($request);
        $physics = new RoulettePhysicsController($this->store());
        $session = new AuthController($auth);
        $router = new Router();
        $router->add('GET', '/roulette/physics', $physics->show(...));
        $router->add('POST', '/roulette-admin/login', $session->login(...));
        $router->add('POST', '/roulette-admin/physics', $guard($physics->save(...)));

        return new Application($router, static function (string $message): void {
            self::fail("Unexpected server error: $message");
        });
    }

    /** @param array<string, mixed> $body */
    private static function post(Application $browser, string $path, array $body, string $csrf = ''): JsonResponse
    {
        return $browser->handle(new Request('POST', "/api/$path", $csrf === '' ? [] : ['X-CSRF-Token' => $csrf], (string) json_encode($body)));
    }

    public function testTheAdminSavesSettingsTheGameThenReads(): void
    {
        $browser = $this->browser(new ArraySession());
        self::assertSame(['settings' => null], $browser->handle(new Request('GET', '/api/roulette/physics'))->payload());

        $login = self::post($browser, 'roulette-admin/login', ['username' => 'admin', 'password' => 'admin']);
        self::assertSame(200, $login->status());
        $csrf = $login->payload()['csrf'];
        self::assertIsString($csrf);

        $saved = self::post($browser, 'roulette-admin/physics', ['settings' => ['slopeGravity' => 4.2]], $csrf);
        self::assertSame(200, $saved->status());
        self::assertSame(['settings' => ['slopeGravity' => 4.2]], $browser->handle(new Request('GET', '/api/roulette/physics'))->payload());
    }

    public function testSavingNeedsTheAdminAndTheCsrfToken(): void
    {
        $browser = $this->browser(new ArraySession());
        self::assertSame(401, self::post($browser, 'roulette-admin/physics', ['settings' => ['bounce' => 1]])->status());

        self::post($browser, 'roulette-admin/login', ['username' => 'admin', 'password' => 'admin']);
        self::assertSame(403, self::post($browser, 'roulette-admin/physics', ['settings' => ['bounce' => 1]], 'wrong')->status());
        self::assertNull($this->store()->load());
    }

    public function testBadSettingsAreRefusedWith400(): void
    {
        $browser = $this->browser(new ArraySession());
        $csrf = self::post($browser, 'roulette-admin/login', ['username' => 'admin', 'password' => 'admin'])->payload()['csrf'];
        self::assertIsString($csrf);

        self::assertSame(400, self::post($browser, 'roulette-admin/physics', ['settings' => ['bounce' => 'high']], $csrf)->status());
        self::assertSame(400, self::post($browser, 'roulette-admin/physics', ['nothing' => true], $csrf)->status());
        self::assertNull($this->store()->load());
    }
}
