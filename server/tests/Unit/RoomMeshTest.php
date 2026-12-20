<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Controllers\RoomMeshController;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Live\IceServers;
use PHPUnit\Framework\TestCase;

/** The Roulette Room's peer-to-peer mesh: signalling bound to accounts, and the ICE servers (docs/roulette-room.md). */
final class RoomMeshTest extends TestCase
{
    private string $dir;

    private CountingThrottle $throttle;

    /** @var list<array{method: string, url: string, headers: list<string>, body: ?string}> what was asked of Cloudflare */
    private array $sent = [];

    /** @var array{status: int, body: string}|null Cloudflare's answer; null: it cannot be reached */
    private ?array $cloudflare = null;

    /** @var list<string> */
    private array $logged = [];

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-mesh-test-' . bin2hex(random_bytes(6));
        $this->throttle = new CountingThrottle();
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/hall/*.json') ?: []);
        foreach ([$this->dir . '/hall', $this->dir] as $dir) {
            if (is_dir($dir)) {
                rmdir($dir);
            }
        }
    }

    /**
     * One browser of an account ($userId 0: logged out): its own session, the shared mesh file and throttle.
     *
     * @param array{turn_key_id?: string, turn_api_token?: string, turn_urls?: list<string>, turn_secret?: string} $webrtc
     */
    private function browser(int $userId, array $webrtc = []): Application
    {
        $settings = [...['turn_key_id' => '', 'turn_api_token' => '', 'turn_urls' => [], 'turn_secret' => ''], ...$webrtc];
        $ice = new IceServers($settings, $this->send(...), function (string $message): void {
            $this->logged[] = $message;
        }, static fn (): int => 1_800_000_000);
        $user = static fn (): array => $userId > 0 ? ['id' => $userId] : throw new HttpException(401, 'Please log in');
        $mesh = new RoomMeshController($user, new ArraySession(), new ChatRooms($this->dir, static fn (): int => 1_000_000), $this->throttle, $ice);
        $router = new Router();
        foreach (RoomMeshController::ROUTES as [$method, $path, $action]) {
            $router->add($method, $path, [$mesh, $action]);
        }

        return new Application($router, static function (string $message): void {
            self::fail("Unexpected server error: $message");
        });
    }

    /**
     * The fake Cloudflare: records the request and answers $cloudflare.
     *
     * @param list<string> $headers
     * @return array{status: int, body: string}
     */
    private function send(string $method, string $url, array $headers, ?string $body): array
    {
        $this->sent[] = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $body];

        return $this->cloudflare ?? throw new HttpException(502, 'Cloudflare could not be reached');
    }

    /** @param array<string, mixed> $body */
    private static function post(Application $browser, string $path, array $body = []): JsonResponse
    {
        return $browser->handle(new Request('POST', "/api/roulette-room/$path", [], (string) json_encode($body)));
    }

    private static function get(Application $browser, string $path): JsonResponse
    {
        return $browser->handle(new Request('GET', "/api/roulette-room/$path"));
    }

    private static function peer(Application $browser): string
    {
        $entered = self::post($browser, 'mesh/enter', ['kind' => 'hall', 'room' => 'hall', 'nick' => 'whoever', 'verifier' => '', 'create' => true]);
        self::assertSame(200, $entered->status(), $entered->body());

        return $entered->payload()['peer'];
    }

    public function testEveryRouteRefusesAVisitor(): void
    {
        $visitor = $this->browser(0);
        foreach (RoomMeshController::ROUTES as [$method, $path]) {
            $answer = $visitor->handle(new Request($method, '/api' . $path, [], '{}'));
            self::assertSame(401, $answer->status(), $path);
        }
        self::assertSame([], $this->sent);
    }

    public function testTwoAccountsMeetWithTheIdsTheServerGaveThemAndExchangeSignalsAsThemselves(): void
    {
        [$ana, $bob] = [$this->browser(12), $this->browser(34)];
        $anaPeer = self::peer($ana);
        $bobPeer = self::peer($bob);
        self::assertMatchesRegularExpression('/^[0-9a-f]{16}$/', $anaPeer);

        // The nick is the account id the server set, whatever the page sent as nick.
        self::assertSame([['id' => $bobPeer, 'nick' => '34']], self::get($ana, 'mesh/poll')->payload()['peers']);
        self::assertSame([['id' => $anaPeer, 'nick' => '12']], self::get($bob, 'mesh/poll')->payload()['peers']);

        // A "from" in the body is ignored: a signal is always the sender's own.
        self::assertSame(200, self::post($ana, 'mesh/signal', ['to' => $bobPeer, 'data' => '{"type":"offer"}', 'from' => $bobPeer])->status());
        self::assertSame([['from' => $anaPeer, 'data' => '{"type":"offer"}']], self::get($bob, 'mesh/poll')->payload()['signals']);
        self::assertSame([], self::get($bob, 'mesh/poll')->payload()['signals'], 'delivered once');

        // Left, Ana is no peer of Bob's any more, and she cannot poll without entering again.
        self::assertSame(200, self::post($ana, 'mesh/leave')->status());
        self::assertSame([], self::get($bob, 'mesh/poll')->payload()['peers']);
        self::assertSame(410, self::get($ana, 'mesh/poll')->status());
    }

    public function testOnesOwnOtherTabIsNoPeerAndAThirdTabIsRefused(): void
    {
        [$tab1, $tab2, $tab3] = [$this->browser(12), $this->browser(12), $this->browser(12)];
        self::peer($tab1);
        self::peer($tab2);
        self::assertSame([], self::get($tab1, 'mesh/poll')->payload()['peers']);
        self::assertSame(409, self::post($tab3, 'mesh/enter')->status());
        // Entering again from the same tab takes its own place, not a new one.
        self::peer($tab2);
    }

    public function testTheMeshHoldsTwentyAccounts(): void
    {
        for ($id = 1; $id <= 20; $id++) {
            self::peer($this->browser($id));
        }
        self::assertSame(409, self::post($this->browser(21), 'mesh/enter')->status());
    }

    public function testASignalIsRefusedWhenItsAddressOrDataIsWrong(): void
    {
        $ana = $this->browser(12);
        self::peer($ana);
        $bobPeer = self::peer($this->browser(34));
        self::assertSame(422, self::post($ana, 'mesh/signal', ['to' => '../x', 'data' => 'offer'])->status());
        self::assertSame(422, self::post($ana, 'mesh/signal', ['to' => $bobPeer, 'data' => str_repeat('x', 8001)])->status());
        self::assertSame(422, self::post($ana, 'mesh/signal', ['to' => $bobPeer, 'data' => ['type' => 'offer']])->status());
        // A peer that left a moment ago: no error (the browser would log one), and nothing is queued.
        $gone = self::post($ana, 'mesh/signal', ['to' => '0123456789abcdef', 'data' => 'offer']);
        self::assertSame([200, ['ok' => false]], [$gone->status(), $gone->payload()]);
        // Not in the mesh: nothing to signal as.
        self::assertSame(410, self::post($this->browser(56), 'mesh/signal', ['to' => $bobPeer, 'data' => 'offer'])->status());
    }

    public function testPollingIsRateLimitedPerAccount(): void
    {
        $ana = $this->browser(12);
        self::peer($ana);
        for ($poll = 0; $poll < RoomMeshController::LIMITS['poll']; $poll++) {
            self::assertSame(200, self::get($ana, 'mesh/poll')->status());
        }
        self::assertSame(429, self::get($ana, 'mesh/poll')->status());
        $bob = $this->browser(34);
        self::peer($bob);
        self::assertSame(200, self::get($bob, 'ice')->status(), 'another account is not held back');
    }

    /**
     * In the mesh: a page that entered the hall's mesh from this session and still polls it.
     *
     * @param array{turn_key_id?: string, turn_api_token?: string, turn_urls?: list<string>, turn_secret?: string} $webrtc
     */
    private function inMesh(int $userId, array $webrtc = []): Application
    {
        $browser = $this->browser($userId, $webrtc);
        self::peer($browser);

        return $browser;
    }

    public function testIceIsOnlyForAPageInTheHallsMeshAndCloudflareIsNotAskedForOthers(): void
    {
        $webrtc = ['turn_key_id' => 'key-1', 'turn_api_token' => 'secret-token'];
        $this->cloudflare = ['status' => 201, 'body' => '{"iceServers":[{"urls":["turn:turn.cloudflare.com:3478"],"username":"u","credential":"c"}]}'];
        $ana = $this->browser(12, $webrtc);
        self::assertSame(403, self::get($ana, 'ice')->status(), 'not in the mesh');
        self::assertSame([], $this->sent);

        self::peer($ana);
        self::assertSame(200, self::get($ana, 'ice')->status());
        self::assertSame(200, self::post($ana, 'mesh/leave')->status());
        self::assertSame(403, self::get($ana, 'ice')->status(), 'left the mesh');
        self::assertCount(1, $this->sent);
    }

    public function testWithoutATurnServerThereAreNoIceServersAndCloudflareIsNotAsked(): void
    {
        $answer = self::get($this->inMesh(12), 'ice');
        self::assertSame(200, $answer->status());
        self::assertSame(['iceServers' => []], $answer->payload());
        self::assertSame('no-store', $answer->headers()['Cache-Control'] ?? null);
        self::assertSame([], $this->sent);
    }

    public function testWithATurnKeyShortLivedCredentialsAreMintedAndTheTokenNeverLeaves(): void
    {
        $this->cloudflare = ['status' => 201, 'body' => (string) json_encode(['iceServers' => [
            ['urls' => ['stun:stun.cloudflare.com:3478']],
            ['urls' => ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp', 'javascript:alert(1)'], 'username' => 'user-1', 'credential' => 'cred-1', 'extra' => 'dropped'],
            ['urls' => 'https://not-ice.test'],
        ]])];
        $answer = self::get($this->inMesh(12, ['turn_key_id' => 'key-1', 'turn_api_token' => 'secret-token']), 'ice');

        self::assertSame(200, $answer->status());
        self::assertSame(['iceServers' => [
            ['urls' => ['stun:stun.cloudflare.com:3478']],
            ['urls' => ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], 'username' => 'user-1', 'credential' => 'cred-1'],
        ]], $answer->payload());
        self::assertStringNotContainsString('secret-token', $answer->body());
        self::assertSame([[
            'method' => 'POST',
            'url' => 'https://rtc.live.cloudflare.com/v1/turn/keys/key-1/credentials/generate-ice-servers',
            'headers' => ['Authorization: Bearer secret-token', 'Content-Type: application/json'],
            'body' => '{"ttl":3600}', // an hour, as the own TURN server's
        ]], $this->sent);
    }

    public function testWhenCloudflareFailsThereAreNoIceServersAndTheCauseIsLoggedWithoutSecrets(): void
    {
        $ana = $this->inMesh(12, ['turn_key_id' => 'key-1', 'turn_api_token' => 'secret-token']);
        $expected = ['iceServers' => []];
        self::assertSame($expected, self::get($ana, 'ice')->payload(), 'not reached');
        $this->cloudflare = ['status' => 401, 'body' => '{"error":"secret-token is wrong"}'];
        self::assertSame($expected, self::get($ana, 'ice')->payload(), 'refused');
        $this->cloudflare = ['status' => 201, 'body' => 'not json'];
        self::assertSame($expected, self::get($ana, 'ice')->payload(), 'garbled');

        self::assertCount(3, $this->logged);
        self::assertStringNotContainsString('secret-token', implode("\n", $this->logged));
    }

    public function testAnOwnTurnServerGetsCredentialsOfTheTurnRestApiForTheAccountAndWinsOverCloudflare(): void
    {
        $secret = 'local-shared-secret';
        $answer = self::get($this->inMesh(12, ['turn_urls' => ['turn:192.168.0.9:3478?transport=udp', 'turn:192.168.0.9:3478?transport=tcp'], 'turn_secret' => $secret, 'turn_key_id' => 'key-1', 'turn_api_token' => 'secret-token']), 'ice');

        $username = (1_800_000_000 + IceServers::SECRET_TTL_SEC) . ':12';
        self::assertSame(['iceServers' => [
            // coturn checks exactly this (use-auth-secret): base64 of the HMAC-SHA1 of the username with the secret.
            ['urls' => ['turn:192.168.0.9:3478?transport=udp', 'turn:192.168.0.9:3478?transport=tcp'], 'username' => $username, 'credential' => base64_encode(hash_hmac('sha1', $username, $secret, true))],
        ]], $answer->payload());
        self::assertStringNotContainsString($secret, $answer->body());
        self::assertSame([], $this->sent, 'Cloudflare is not asked');
        // The same vector computed by openssl (printf '1800003600:12' | openssl dgst -sha1 -hmac … -binary | base64).
        self::assertSame('O1YV58itwxchDEeMjm9hYZyYP9w=', base64_encode(hash_hmac('sha1', '1800003600:12', $secret, true)));
    }

    public function testMintingIsRateLimitedPerAccount(): void
    {
        $this->cloudflare = ['status' => 201, 'body' => '{"iceServers":[{"urls":["turn:turn.cloudflare.com:3478"],"username":"u","credential":"c"}]}'];
        $ana = $this->inMesh(12, ['turn_key_id' => 'key-1', 'turn_api_token' => 'secret-token']);
        for ($ask = 0; $ask < RoomMeshController::LIMITS['ice']; $ask++) {
            self::assertSame(200, self::get($ana, 'ice')->status());
        }
        self::assertSame(429, self::get($ana, 'ice')->status());
        self::assertCount(RoomMeshController::LIMITS['ice'], $this->sent);
    }
}
