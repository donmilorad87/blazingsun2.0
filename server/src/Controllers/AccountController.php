<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use Closure;

/**
 * API of the Blazing Sun account (/login/ and /settings/): registration, login, password, username, profile picture
 * and the wallet (play credits and their history).
 *
 * @phpstan-import-type User from UserStore
 */
final readonly class AccountController
{
    public const int HISTORY_ROWS = 50;

    /** @param Closure(string): bool $isUploadedFile is_uploaded_file() in production */
    public function __construct(private Accounts $accounts, private UserStore $users, private Avatars $avatars, private Closure $isUploadedFile)
    {
    }

    /** GET /api/account/session — the logged-in account, or null. */
    public function session(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['user' => self::publicUser($this->accounts->current()), 'gift' => Accounts::GIFT_CREDITS]);
    }

    /** POST /api/account/register {username, email, password, agree} */
    public function register(Request $request): JsonResponse
    {
        $input = $request->json();
        $this->accounts->register($request->ip, self::string($input, 'username'), self::string($input, 'email'), self::string($input, 'password'), ($input['agree'] ?? false) === true);

        return new JsonResponse(201, ['ok' => true]);
    }

    /** POST /api/account/activate {token} */
    public function activate(Request $request): JsonResponse
    {
        $this->accounts->activate(self::string($request->json(), 'token'));

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/account/login {username, password} */
    public function login(Request $request): JsonResponse
    {
        $input = $request->json();

        return new JsonResponse(200, ['user' => self::publicUser($this->accounts->login($request->ip, self::string($input, 'username'), self::string($input, 'password')))]);
    }

    /** POST /api/account/logout */
    public function logout(Request $request): JsonResponse
    {
        $this->accounts->logout();

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/account/forgot {email} — always answers ok, whether or not the address is registered. */
    public function forgot(Request $request): JsonResponse
    {
        $this->accounts->forgotPassword($request->ip, self::string($request->json(), 'email'));

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/account/reset {token, password} */
    public function reset(Request $request): JsonResponse
    {
        $input = $request->json();
        $this->accounts->resetPassword(self::string($input, 'token'), self::string($input, 'password'));

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/account/username {username} */
    public function username(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['user' => self::publicUser($this->accounts->rename(self::string($request->json(), 'username')))]);
    }

    /** POST /api/account/password {current, password} */
    public function password(Request $request): JsonResponse
    {
        $input = $request->json();
        $this->accounts->changePassword(self::string($input, 'current'), self::string($input, 'password'));

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/account/avatar (multipart: file) — a new profile picture; the old one is deleted. */
    public function avatar(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $file = $request->files['file'] ?? null;
        if (!is_array($file) || !is_string($file['tmp_name'] ?? null) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new HttpException(422, 'Choose a picture of at most 4 MB');
        }
        if (!($this->isUploadedFile)($file['tmp_name'])) {
            throw new HttpException(400, 'Invalid upload');
        }
        $name = $this->avatars->store($file['tmp_name']);
        $this->users->setAvatar($user['id'], $name);
        $this->avatars->delete($user['avatar']);

        return new JsonResponse(200, ['user' => self::publicUser([...$user, 'avatar' => $name])]);
    }

    /** POST /api/account/avatar/remove — back to the placeholder picture. */
    public function removeAvatar(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->users->setAvatar($user['id'], null);
        $this->avatars->delete($user['avatar']);

        return new JsonResponse(200, ['user' => self::publicUser([...$user, 'avatar' => null])]);
    }

    /** POST /api/account/credits — the wallet's button: adds another 100,000 play credits. */
    public function credits(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['credits' => $this->accounts->addCredits()]);
    }

    /** GET /api/account/transactions — the newest changes of the balance. */
    public function transactions(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['transactions' => $this->users->transactions($this->accounts->require()['id'], self::HISTORY_ROWS)]);
    }

    /**
     * @param User|null $user
     * @return array{username: string, email: string, credits: int, avatar: string|null}|null what the browser may know
     */
    public static function publicUser(?array $user): ?array
    {
        return $user === null ? null : ['username' => $user['username'], 'email' => $user['email'], 'credits' => $user['credits'], 'avatar' => Avatars::url($user['avatar'])];
    }

    /** @param array<mixed> $input */
    private static function string(array $input, string $field): string
    {
        $value = $input[$field] ?? null;
        if (!is_string($value)) {
            throw new HttpException(422, "Missing $field");
        }

        return $value;
    }
}
