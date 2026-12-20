<?php

declare(strict_types=1);

namespace BlazingSun\Api\Account;

use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Auth\Session;
use BlazingSun\Api\Http\HttpException;
use Closure;
use RuntimeException;

/**
 * Blazing Sun accounts: registration with e-mail activation, login, the logged-in session, forgotten and changed
 * passwords, the username, and the play credits every game on the site uses.
 *
 * - Passwords are stored as argon2id hashes; activation and reset tokens as sha256 hashes (the e-mail has the token).
 * - Rate limits per IP: failed logins, registrations and reset requests (each of the last two sends an e-mail).
 * - The session cookie is SameSite=Strict and the session id changes on login.
 *
 * @phpstan-import-type User from UserStore
 */
final readonly class Accounts
{
    public const int GIFT_CREDITS = 100_000;

    public const int CREDIT_CAP = 1_000_000_000_000;

    public const int MAX_LOGIN_FAILURES = 5;

    public const int LOGIN_WINDOW_SECONDS = 900;

    public const int MAX_USERNAME_SPECIALS = 4;

    public const int MAX_REGISTRATIONS = 5;

    public const int REGISTRATION_WINDOW_SECONDS = 60;

    public const int MAX_RESET_REQUESTS = 5;

    public const int RESET_WINDOW_SECONDS = 900;

    /** How long a "forgot password" link works. */
    public const int RESET_SECONDS = 3600;

    public const int IDLE_SECONDS = 7200;

    /** A real argon2id hash of a discarded random password: verified when the username does not exist. */
    private const string UNKNOWN_USER_HASH = '$argon2id$v=19$m=65536,t=4,p=1$b2ZYQVBrUGFNY0NpVDltYw$uRsjbt6ox/8XJVHwXIQOYk3cWW7E2zlc7SfesE7Hieg';

    /**
     * @param Closure(): int $clock current Unix time
     * @param Closure(int): void|null $loggedOut told the account of a session that logs out (live streams end with it)
     */
    public function __construct(
        private UserStore $users,
        private Session $session,
        private LoginThrottle $throttle,
        private AccountMails $mails,
        private Closure $clock,
        private ?Closure $loggedOut = null,
    ) {
    }

    /** Creates a not yet activated account and e-mails its activation link. */
    public function register(string $ip, string $username, string $email, string $password, bool $agreed): void
    {
        if (!$agreed) {
            throw new HttpException(422, 'You need to agree to the Terms and Conditions and the Privacy Policy');
        }
        self::checkUsername($username);
        if (strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw new HttpException(422, 'Enter a valid e-mail address');
        }
        self::checkPassword($password);
        $this->limit('register', $ip, self::MAX_REGISTRATIONS, self::REGISTRATION_WINDOW_SECONDS, 'Too many registrations from this network. Try again in a minute.');

        $token = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $token);
        $taken = $this->users->create($username, $email, password_hash($password, PASSWORD_ARGON2ID), $tokenHash);
        if ($taken === 'email') {
            // Answered like a success, so the form does not reveal who is registered; the owner hears of it by e-mail.
            $this->tellOwnerOfRegistrationAttempt($email);

            return;
        }
        if ($taken !== '') {
            throw new HttpException(409, 'That username is taken');
        }
        try {
            $this->mails->activation($email, $username, $token);
        } catch (RuntimeException $error) {
            error_log('[account] activation e-mail failed: ' . $error->getMessage());
            // Without the e-mail the account could never be activated: free the name again.
            $this->users->deletePending($tokenHash);
            throw new HttpException(503, 'We could not send the activation e-mail. Please try again later.');
        }
    }

    private function tellOwnerOfRegistrationAttempt(string $email): void
    {
        $owner = $this->users->byEmail($email);
        if ($owner === null) {
            return;
        }
        try {
            $this->mails->registrationAttempt($email, $owner['username']);
        } catch (RuntimeException $error) {
            error_log('[account] registration-attempt e-mail failed: ' . $error->getMessage());
        }
    }

    /** Activates the account the e-mailed token belongs to. */
    public function activate(string $token): void
    {
        if (!self::isToken($token) || !$this->users->activate(hash('sha256', $token), self::GIFT_CREDITS)) {
            throw new HttpException(404, 'This activation link is not valid or was already used');
        }
    }

    /** @return User */
    public function login(string $ip, string $username, string $password): array
    {
        $key = self::throttleKey('login', $ip);
        if ($this->throttle->failures($key, self::LOGIN_WINDOW_SECONDS) >= self::MAX_LOGIN_FAILURES) {
            throw new HttpException(429, 'Too many failed logins. Try again in 15 minutes.');
        }
        // The account's e-mail address works in place of the username (a username has no "@").
        $user = str_contains($username, '@') ? $this->users->byEmail($username) : $this->users->byUsername($username);
        // Always verify against some hash, so an unknown username takes as long as a wrong password.
        $hash = $user['password_hash'] ?? self::UNKNOWN_USER_HASH;
        if (!password_verify($password, $hash) || $user === null) {
            $this->throttle->recordFailure($key);
            throw new HttpException(401, 'Wrong username or password');
        }
        if (!$user['active']) {
            throw new HttpException(403, 'Your account is not activated yet. Open the link in the e-mail we sent you.');
        }
        $this->throttle->clear($key);
        $this->signIn($user['id']);

        return $user;
    }

    /** @return User|null the logged-in account (refreshing the idle timer), or null */
    public function current(): ?array
    {
        $id = $this->session->get('user');
        $seen = $this->session->get('seen');
        if (!is_int($id) || !is_int($seen)) {
            return null;
        }
        $now = ($this->clock)();
        $user = $now - $seen > self::IDLE_SECONDS ? null : $this->users->byId($id);
        if ($user === null || !$user['active']) {
            $this->session->destroy();

            return null;
        }
        $this->session->set('seen', $now);

        return $user;
    }

    /** @return User the logged-in account, or a 401 */
    public function require(): array
    {
        return $this->current() ?? throw new HttpException(401, 'Please log in');
    }

    public function logout(): void
    {
        $id = $this->session->get('user');
        $this->session->destroy();
        if (is_int($id) && $this->loggedOut !== null) {
            ($this->loggedOut)($id);
        }
    }

    /**
     * E-mails a link to choose a new password, if an activated account has this address. The answer is the same
     * either way, so nobody can find out which addresses are registered.
     */
    public function forgotPassword(string $ip, string $email): void
    {
        $this->limit('forgot', $ip, self::MAX_RESET_REQUESTS, self::RESET_WINDOW_SECONDS, 'Too many requests. Try again in 15 minutes.');
        $user = $this->users->byEmail($email);
        if ($user === null || !$user['active']) {
            return;
        }
        $token = bin2hex(random_bytes(32));
        $this->users->startReset($user['id'], hash('sha256', $token), ($this->clock)() + self::RESET_SECONDS);
        try {
            $this->mails->forgotPassword($user['email'], $user['username'], $token, intdiv(self::RESET_SECONDS, 60));
        } catch (RuntimeException $error) {
            error_log('[account] password reset e-mail failed: ' . $error->getMessage());
            throw new HttpException(503, 'We could not send the e-mail. Please try again later.');
        }
    }

    /** Sets a new password with the token from the "forgot password" e-mail; the token works once. */
    public function resetPassword(string $token, string $password): void
    {
        self::checkPassword($password);
        $user = self::isToken($token) ? $this->users->byReset(hash('sha256', $token), ($this->clock)()) : null;
        if ($user === null) {
            throw new HttpException(404, 'This link is not valid any more. Ask for a new one.');
        }
        $this->storePassword($user, $password);
    }

    /** Changes the logged-in account's password; the current one must be given. */
    public function changePassword(string $current, string $password): void
    {
        $user = $this->require();
        if (!password_verify($current, $user['password_hash'])) {
            throw new HttpException(422, 'The current password is not right');
        }
        self::checkPassword($password);
        $this->storePassword($user, $password);
        // A new session id: a stolen old session cookie stops working.
        $this->signIn($user['id']);
    }

    /**
     * Changes the logged-in account's username, if nobody else has it.
     *
     * @return User
     */
    public function rename(string $username): array
    {
        $user = $this->require();
        self::checkUsername($username);
        if (!$this->users->rename($user['id'], $username)) {
            throw new HttpException(409, 'That username is taken');
        }

        return [...$user, 'username' => $username];
    }

    /** Adds the gift amount to the logged-in account again; returns the new balance. */
    public function addCredits(): int
    {
        $user = $this->require();

        return $this->users->changeCredits($user['id'], 'add', 0, self::GIFT_CREDITS, 'Credits added', self::CREDIT_CAP) ?? throw new HttpException(401, 'Please log in');
    }

    public static function isToken(string $token): bool
    {
        return preg_match('/^[0-9a-f]{64}$/', $token) === 1;
    }

    /** The same rules as the forms show (src/account/AccountRules.js). */
    private static function checkUsername(string $username): void
    {
        if (preg_match('/^[A-Za-z0-9_-]{3,32}$/', $username) !== 1 || preg_match_all('/[_-]/', $username) > self::MAX_USERNAME_SPECIALS) {
            throw new HttpException(422, 'The username is 3 to 32 letters, digits, "-" or "_" (at most ' . self::MAX_USERNAME_SPECIALS . ' of "-" and "_")');
        }
    }

    private static function checkPassword(string $password): void
    {
        if (strlen($password) < 8 || strlen($password) > 128) {
            throw new HttpException(422, 'The password is 8 to 128 characters');
        }
        foreach (['/[A-Z]/', '/[a-z]/', '/[0-9]/', '/[^A-Za-z0-9]/'] as $needed) {
            if (preg_match($needed, $password) !== 1) {
                throw new HttpException(422, 'The password needs a capital letter, a small letter, a number and a special character');
            }
        }
    }

    /** @param User $user */
    private function storePassword(array $user, string $password): void
    {
        $this->users->setPassword($user['id'], password_hash($password, PASSWORD_ARGON2ID));
        try {
            $this->mails->passwordUpdated($user['email'], $user['username']);
        } catch (RuntimeException $error) {
            // The password is changed either way; the notice is a courtesy.
            error_log('[account] password notice e-mail failed: ' . $error->getMessage());
        }
    }

    private function signIn(int $id): void
    {
        $this->session->regenerate();
        $this->session->set('user', $id);
        $this->session->set('seen', ($this->clock)());
    }

    /** Counts one attempt and refuses it with a 429 once $max were made within $window seconds. */
    private function limit(string $purpose, string $ip, int $max, int $window, string $message): void
    {
        $key = self::throttleKey($purpose, $ip);
        if ($this->throttle->failures($key, $window) >= $max) {
            throw new HttpException(429, $message);
        }
        $this->throttle->recordFailure($key);
    }

    /** The throttle table keys are at most 45 characters (an IP address); a hash keeps these counters apart from the admin's. */
    private static function throttleKey(string $purpose, string $ip): string
    {
        return substr(hash('sha256', "account-$purpose|$ip"), 0, 45);
    }
}
