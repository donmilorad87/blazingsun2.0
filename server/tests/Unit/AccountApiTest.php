<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Controllers\AccountController;
use BlazingSun\Api\Controllers\BingoController;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\View\Templates;
use PHPUnit\Framework\TestCase;

/** The account and bingo APIs end to end, with the database, the mail server and the clock replaced by in-memory fakes. */
final class AccountApiTest extends TestCase
{
    private const string PASSWORD = 'Correct horse 1!';

    private MemoryUsers $users;

    private RecordingMailer $mailer;

    private int $now = 1_000_000;

    /** @var list<int> the accounts that logged out, as Accounts told of them */
    private array $loggedOut = [];

    private string $uploads;

    private Application $app;

    protected function setUp(): void
    {
        $this->users = new MemoryUsers();
        $this->mailer = new RecordingMailer();
        $this->uploads = sys_get_temp_dir() . '/blazing-avatars-' . bin2hex(random_bytes(6));
        $mails = new AccountMails($this->mailer, new Templates(dirname(__DIR__, 2) . '/templates'), 'https://example.test');
        $accounts = new Accounts($this->users, new ArraySession(), new CountingThrottle(), $mails, fn (): int => $this->now, function (int $id): void {
            $this->loggedOut[] = $id;
        });
        $account = new AccountController($accounts, $this->users, new Avatars($this->uploads), is_file(...));
        // The "random" draw always picks the first remaining number: 1…12 are drawn.
        $bingo = new BingoController($accounts, $this->users, static fn (int $min, int $max): int => $min);
        $router = new Router();
        foreach (['register', 'activate', 'login', 'logout', 'forgot', 'reset', 'username', 'password', 'avatar', 'credits'] as $action) {
            $router->add('POST', "/account/$action", [$account, $action]);
        }
        $router->add('POST', '/account/avatar/remove', $account->removeAvatar(...));
        $router->add('GET', '/account/session', $account->session(...));
        $router->add('GET', '/account/transactions', $account->transactions(...));
        $router->add('GET', '/bingo/session', $bingo->session(...));
        $router->add('POST', '/bingo/play', $bingo->play(...));
        $this->app = new Application($router, static function (string $message): void {
            self::fail("Unexpected server error: $message");
        });
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->uploads . '/*') ?: []);
        if (is_dir($this->uploads)) {
            rmdir($this->uploads);
        }
    }

    /** @param array<string, mixed> $body */
    private function post(string $path, array $body = []): JsonResponse
    {
        return $this->app->handle(new Request('POST', "/api/$path", [], (string) json_encode($body), '1.2.3.4'));
    }

    /** @return array<string, mixed> */
    private function get(string $path): array
    {
        return $this->app->handle(new Request('GET', "/api/$path"))->payload();
    }

    /** @return array<string, mixed>|null */
    private function user(): ?array
    {
        $user = $this->get('account/session')['user'];

        return is_array($user) ? $user : null;
    }

    /** The token in the newest e-mail's link (?activate=… or ?reset=…). */
    private function mailedToken(string $kind): string
    {
        $mail = $this->mailer->sent[array_key_last($this->mailer->sent) ?? 0] ?? ['html' => ''];
        self::assertSame(1, preg_match("~https://example\\.test/login/\\?$kind=([0-9a-f]{64})~", $mail['html'], $match), $mail['html']);

        return $match[1] ?? '';
    }

    /** @param array<string, mixed> $change */
    private function register(array $change = []): JsonResponse
    {
        return $this->post('account/register', [...['username' => 'player_one', 'email' => 'one@example.test', 'password' => self::PASSWORD, 'agree' => true], ...$change]);
    }

    private function logIn(): void
    {
        self::assertSame(201, $this->register()->status());
        self::assertSame(200, $this->post('account/activate', ['token' => $this->mailedToken('activate')])->status());
        self::assertSame(200, $this->post('account/login', ['username' => 'player_one', 'password' => self::PASSWORD])->status());
    }

    public function testRegistrationSendsAnActivationMailAndLoginWaitsForIt(): void
    {
        self::assertSame(201, $this->register()->status());

        self::assertSame(['one@example.test', 'Confirm your e-mail address for Blazing Sun'], [$this->mailer->sent[0]['to'], $this->mailer->sent[0]['subject']]);
        self::assertStringContainsString('<p>Hello player_one,</p>', $this->mailer->sent[0]['html']);
        self::assertStringNotContainsString(self::PASSWORD, (string) json_encode($this->users->rows), 'the password is stored as a hash');
        self::assertSame(403, $this->post('account/login', ['username' => 'player_one', 'password' => self::PASSWORD])->status());
        self::assertNull($this->user());

        $token = $this->mailedToken('activate');
        self::assertSame(404, $this->post('account/activate', ['token' => str_repeat('0', 64)])->status());
        self::assertSame(404, $this->post('account/activate', ['token' => '../x'])->status());
        self::assertSame(200, $this->post('account/activate', ['token' => $token])->status());
        self::assertSame(404, $this->post('account/activate', ['token' => $token])->status(), 'a link works once');

        $login = $this->post('account/login', ['username' => 'player_one', 'password' => self::PASSWORD]);
        $expected = ['username' => 'player_one', 'email' => 'one@example.test', 'credits' => 100_000, 'avatar' => null];
        self::assertSame(['user' => $expected], $login->payload());
        self::assertSame($expected, $this->user());

        self::assertSame(200, $this->post('account/logout')->status());
        self::assertNull($this->user());

        // The e-mail address logs in as well as the username.
        self::assertSame(['user' => $expected], $this->post('account/login', ['username' => 'one@example.test', 'password' => self::PASSWORD])->payload());
        self::assertSame(401, $this->post('account/login', ['username' => 'two@example.test', 'password' => self::PASSWORD])->status());
    }

    public function testRegistrationRejectsBadInputAndTakenNames(): void
    {
        $bad = [['username' => 'ab'], ['username' => 'has space'], ['username' => '<b>bold</b>'], ['username' => 'dot.name'], ['username' => 'a-b_c-d_e-f'], ['email' => 'not-an-email'], ['email' => "a@b.co\r\nBcc: x@y.z"],
            ['password' => 'Sh0rt!'], ['password' => 'no capital 1!'], ['password' => 'NO SMALL 1!'], ['password' => 'No digit here!'], ['password' => 'NoSpecial123'], ['password' => ['x']], ['agree' => false], ['agree' => 'yes']];
        foreach ($bad as $change) {
            self::assertSame(422, $this->register($change)->status(), (string) json_encode($change));
        }
        self::assertSame([], $this->mailer->sent);

        self::assertSame(201, $this->register()->status());
        self::assertSame(201, $this->register(['username' => 'a-b_c-d_e', 'email' => 'two@example.test'])->status(), 'four special characters are allowed');
        self::assertSame(409, $this->register(['email' => 'three@example.test'])->status(), 'a taken username says so: usernames are public');
    }

    public function testRegisteringATakenEmailLooksLikeSuccessAndTellsTheOwner(): void
    {
        self::assertSame(201, $this->register()->status());

        $again = $this->register(['username' => 'player_three']);

        self::assertSame([201, $this->register(['username' => 'player_four', 'email' => 'four@example.test'])->payload()], [$again->status(), $again->payload()], 'the answer does not reveal who is registered');
        self::assertSame(['one@example.test', 'Someone tried to register with your e-mail address'], [$this->mailer->sent[1]['to'], $this->mailer->sent[1]['subject']]);
        self::assertStringContainsString('https://example.test/login/', $this->mailer->sent[1]['html']);
        self::assertStringNotContainsString('player_three', (string) json_encode($this->users->rows), 'no account was made');
    }

    public function testAFailedActivationMailFreesTheNameAgain(): void
    {
        $this->mailer->fails = true;
        self::assertSame(503, $this->register()->status());

        $this->mailer->fails = false;
        self::assertSame(201, $this->register()->status());
    }

    public function testRegistrationsAndFailedLoginsAreRateLimitedPerIp(): void
    {
        for ($i = 0; $i < Accounts::MAX_REGISTRATIONS; $i++) {
            self::assertSame(201, $this->register(['username' => "player_$i", 'email' => "p$i@example.test"])->status());
        }
        self::assertSame(429, $this->register(['username' => 'one_more', 'email' => 'more@example.test'])->status());

        for ($i = 0; $i < Accounts::MAX_LOGIN_FAILURES; $i++) {
            self::assertSame(401, $this->post('account/login', ['username' => $i % 2 === 0 ? 'player_0' : 'nobody', 'password' => 'wrong password'])->status());
        }
        self::assertSame(429, $this->post('account/login', ['username' => 'player_0', 'password' => self::PASSWORD])->status());
    }

    public function testALogoutIsToldWithTheAccountOnce(): void
    {
        self::assertSame(200, $this->post('account/logout')->status());
        self::assertSame([], $this->loggedOut, 'nobody was logged in');
        $this->logIn();
        $id = $this->users->byUsername('player_one')['id'] ?? 0;
        $this->post('account/logout');
        $this->post('account/logout');
        self::assertSame([$id], $this->loggedOut);
    }

    public function testAForgottenPasswordIsResetOnceWithTheMailedLink(): void
    {
        $this->logIn();
        $this->post('account/logout');

        self::assertSame(200, $this->post('account/forgot', ['email' => 'nobody@example.test'])->status(), 'the answer does not reveal who is registered');
        self::assertCount(1, $this->mailer->sent);
        self::assertSame(200, $this->post('account/forgot', ['email' => 'ONE@example.test'])->status());
        self::assertSame('Choose a new password for Blazing Sun', $this->mailer->sent[1]['subject']);
        self::assertStringContainsString('within 60 minutes', $this->mailer->sent[1]['html']);
        $token = $this->mailedToken('reset');

        self::assertSame(422, $this->post('account/reset', ['token' => $token, 'password' => 'weak'])->status());
        self::assertSame(404, $this->post('account/reset', ['token' => str_repeat('a', 64), 'password' => 'New password 2?'])->status());
        self::assertSame(200, $this->post('account/reset', ['token' => $token, 'password' => 'New password 2?'])->status());
        self::assertSame('Your Blazing Sun password was changed', $this->mailer->sent[2]['subject']);
        self::assertSame(404, $this->post('account/reset', ['token' => $token, 'password' => 'Another one 3!'])->status(), 'a link works once');

        self::assertSame(401, $this->post('account/login', ['username' => 'player_one', 'password' => self::PASSWORD])->status());
        self::assertSame(200, $this->post('account/login', ['username' => 'player_one', 'password' => 'New password 2?'])->status());
    }

    public function testAResetLinkExpiresAndRequestsAreRateLimited(): void
    {
        $this->logIn();
        $this->post('account/forgot', ['email' => 'one@example.test']);
        $token = $this->mailedToken('reset');
        $this->now += Accounts::RESET_SECONDS;
        self::assertSame(404, $this->post('account/reset', ['token' => $token, 'password' => 'New password 2?'])->status());

        for ($i = 1; $i < Accounts::MAX_RESET_REQUESTS; $i++) {
            self::assertSame(200, $this->post('account/forgot', ['email' => 'one@example.test'])->status());
        }
        self::assertSame(429, $this->post('account/forgot', ['email' => 'one@example.test'])->status());
    }

    public function testTheProfileChangesTheUsernameAndThePassword(): void
    {
        $this->logIn();
        $this->register(['username' => 'player_two', 'email' => 'two@example.test']);

        self::assertSame(409, $this->post('account/username', ['username' => 'PLAYER_TWO'])->status());
        self::assertSame(422, $this->post('account/username', ['username' => 'x'])->status());
        self::assertSame('first', $this->post('account/username', ['username' => 'first'])->payload()['user']['username'] ?? null);
        self::assertSame('first', $this->user()['username'] ?? null);

        self::assertSame(422, $this->post('account/password', ['current' => 'not it', 'password' => 'New password 2?'])->status());
        self::assertSame(422, $this->post('account/password', ['current' => self::PASSWORD, 'password' => 'weak'])->status());
        self::assertSame(200, $this->post('account/password', ['current' => self::PASSWORD, 'password' => 'New password 2?'])->status());
        self::assertSame('Your Blazing Sun password was changed', $this->mailer->sent[array_key_last($this->mailer->sent) ?? 0]['subject']);
        self::assertSame('first', $this->user()['username'] ?? null, 'still logged in');

        $this->post('account/logout');
        self::assertSame(401, $this->post('account/login', ['username' => 'first', 'password' => self::PASSWORD])->status());
        self::assertSame(200, $this->post('account/login', ['username' => 'first', 'password' => 'New password 2?'])->status());
    }

    public function testAProfilePictureIsReEncodedAsASquareAndReplacedOrRemoved(): void
    {
        $this->logIn();
        $upload = tempnam(sys_get_temp_dir(), 'avatar');
        self::assertIsString($upload);
        $image = imagecreatetruecolor(600, 300);
        imagepng($image, $upload);
        $send = fn (string $file): JsonResponse => $this->app->handle(new Request('POST', '/api/account/avatar', [], '', '1.2.3.4', ['file' => ['tmp_name' => $file, 'error' => UPLOAD_ERR_OK]]));

        $first = $send($upload)->payload()['user']['avatar'] ?? '';
        self::assertMatchesRegularExpression('~^/uploads/avatars/[0-9a-f]{24}\.(webp|png)$~', $first);
        $stored = $this->uploads . '/' . basename($first);
        self::assertSame([Avatars::SIZE_PX, Avatars::SIZE_PX], array_slice((array) getimagesize($stored), 0, 2));
        self::assertSame($first, $this->user()['avatar'] ?? null);

        $second = $send($upload)->payload()['user']['avatar'] ?? '';
        self::assertNotSame($first, $second);
        self::assertFileDoesNotExist($stored, 'the old picture is deleted');

        file_put_contents($upload, '<?php echo "not an image";');
        self::assertSame(422, $send($upload)->status());
        self::assertSame(422, $this->post('account/avatar')->status(), 'no file');

        self::assertNull($this->post('account/avatar/remove')->payload()['user']['avatar'] ?? null);
        self::assertSame([], glob($this->uploads . '/*'));
        unlink($upload);
    }

    public function testTheWalletAddsCreditsAndListsEveryChangeNewestFirst(): void
    {
        $this->logIn();

        self::assertSame(['credits' => 200_000], $this->post('account/credits')->payload());
        // Drawn: 1…12. Ticket 1 wins 1000 × 5.58; ticket 2 loses.
        $play = $this->post('bingo/play', ['tickets' => [['numbers' => [3, 9], 'stake' => 1000], ['numbers' => [3, 20], 'stake' => 500]]]);
        self::assertSame(200, $play->status());
        self::assertSame(range(1, 12), $play->payload()['drawn']);
        self::assertSame([['hits' => 2, 'win' => 5580], ['hits' => 1, 'win' => 0]], $play->payload()['tickets']);
        self::assertSame(204_080, $play->payload()['credits']);
        self::assertSame(204_080, $this->user()['credits'] ?? null);

        $history = $this->get('account/transactions')['transactions'];
        self::assertSame([
            ['kind' => 'bingo', 'amount' => 4080, 'balance' => 204_080, 'note' => 'Bingo: staked 1,500, won 5,580', 'at' => 0],
            ['kind' => 'add', 'amount' => 100_000, 'balance' => 200_000, 'note' => 'Credits added', 'at' => 0],
            ['kind' => 'gift', 'amount' => 100_000, 'balance' => 100_000, 'note' => 'Welcome credits', 'at' => 0],
        ], $history);
    }

    public function testCannotStakeMoreThanTheBalance(): void
    {
        $this->logIn();

        self::assertSame(409, $this->post('bingo/play', ['tickets' => [['numbers' => [20], 'stake' => 100_001]]])->status());
        self::assertSame(422, $this->post('bingo/play', ['tickets' => [['numbers' => [99], 'stake' => 1]]])->status());
        self::assertSame(100_000, $this->user()['credits'] ?? null, 'a refused draw changes nothing');
        self::assertCount(1, $this->users->history[1]);

        self::assertSame(200, $this->post('bingo/play', ['tickets' => [['numbers' => [20], 'stake' => 100_000]]])->status());
        self::assertSame(0, $this->user()['credits'] ?? null);
    }

    public function testEverythingPersonalNeedsALoginAndIdleSessionsExpire(): void
    {
        foreach (['bingo/play', 'account/credits', 'account/username', 'account/password', 'account/avatar', 'account/avatar/remove'] as $path) {
            self::assertSame(401, $this->post($path, ['tickets' => [['numbers' => [1], 'stake' => 1]], 'username' => 'someone', 'current' => 'x', 'password' => 'y'])->status(), $path);
        }
        self::assertSame(401, $this->app->handle(new Request('GET', '/api/account/transactions'))->status());

        $this->logIn();
        $this->now += Accounts::IDLE_SECONDS + 1;

        self::assertNull($this->user());
        self::assertSame(401, $this->post('account/credits')->status());
    }

    public function testTheBingoSessionDescribesTheRulesAndThePlayer(): void
    {
        $session = $this->get('bingo/session');
        self::assertNull($session['user']);
        self::assertSame(['numbers' => 30, 'drawn' => 12, 'maxTickets' => 5, 'maxPicks' => 5, 'maxStake' => 1_000_000_000, 'oddsHundredths' => [207, 558, 1594, 4883, 16194]], $session['rules']);

        $this->logIn();
        self::assertSame('player_one', $this->get('bingo/session')['user']['username'] ?? null);
        self::assertSame(100_000, $this->get('account/session')['gift']);
    }
}
