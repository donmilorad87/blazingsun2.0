<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\SpaceStore;
use Closure;
use Throwable;

/**
 * The wallet of Blazing Sun in Space: play credits of the site's account are bought through Stripe Checkout (one
 * credit costs one cent) and cards are saved for the next time. A paid session is credited exactly once, whether
 * the player's return from Checkout or Stripe's webhook reports it first.
 *
 * @phpstan-import-type User from UserStore
 * @phpstan-type Card array{id: string, brand: string, last4: string, expiry: string, default: bool}
 */
final readonly class Wallet
{
    public const int MAX_TOPUP = 100_000;

    /** Where Stripe sends the player back to. */
    private const string PAGE = '/settings/wallet/';

    /** @param Closure(string): void $log */
    public function __construct(
        private Stripe $stripe,
        private SpaceStore $store,
        private UserStore $users,
        private string $siteUrl,
        private Closure $log,
    ) {
    }

    public function isConfigured(): bool
    {
        return $this->stripe->isConfigured();
    }

    public function isSandbox(): bool
    {
        return $this->stripe->isSandbox();
    }

    /**
     * @param User $user
     * @return string the address of the Checkout page that sells $credits credits
     */
    public function topupUrl(array $user, int $credits): string
    {
        if ($credits < 1 || $credits > self::MAX_TOPUP) {
            throw new HttpException(400, 'Invalid top-up amount');
        }
        [$success, $cancel] = $this->returnUrls('topup');

        return self::url($this->stripe->topupSession($this->customer($user), $user['id'], $credits, $success, $cancel));
    }

    /**
     * @param User $user
     * @return string the address of the Checkout page that saves a card
     */
    public function setupUrl(array $user): string
    {
        [$success, $cancel] = $this->returnUrls('setup');

        return self::url($this->stripe->setupSession($this->customer($user), $user['id'], $success, $cancel));
    }

    /** @return list<Card> the account's saved cards (none when Stripe cannot be asked) */
    public function cards(int $userId): array
    {
        $known = $this->store->stripeCustomer($userId);
        if ($known === null || !$this->stripe->isConfigured()) {
            return [];
        }
        try {
            $cards = $this->stripe->cards($known['customer']);
        } catch (HttpException $error) {
            ($this->log)('[space] saved cards could not be listed: ' . $error->getMessage());

            return [];
        }

        return array_map(static function (array $method) use ($known): array {
            $card = is_array($method['card'] ?? null) ? $method['card'] : [];
            $id = self::text($method['id'] ?? null);

            return [
                'id' => $id,
                'brand' => self::text($card['brand'] ?? null, 'card'),
                'last4' => self::text($card['last4'] ?? null, '----'),
                'expiry' => self::text($card['exp_month'] ?? null, '--') . '/' . self::text($card['exp_year'] ?? null, '--'),
                'default' => $id === $known['card'],
            ];
        }, $cards);
    }

    public function removeCard(int $userId, string $paymentMethod): void
    {
        $known = $this->store->stripeCustomer($userId) ?? throw new HttpException(400, 'No Stripe customer linked to this account');
        if (!in_array($paymentMethod, array_column($this->stripe->cards($known['customer']), 'id'), true)) {
            throw new HttpException(404, 'Card not found for this user');
        }
        if ($known['card'] === $paymentMethod) {
            $this->stripe->setDefaultCard($known['customer'], '');
            $this->store->setDefaultCard($userId, null);
        }
        $this->stripe->detachCard($paymentMethod);
    }

    /**
     * The player is back from Checkout (?topup=success&session_id=… or ?setup=success&…): credits the top-up or
     * remembers the card.
     *
     * @param User $user
     * @return string what to tell the player ('' when there is nothing to finish)
     */
    public function finish(array $user, string $sessionId, string $topup, string $setup): string
    {
        if (preg_match('/^cs_\w{1,120}$/', $sessionId) !== 1 || ($topup !== 'success' && $setup !== 'success')) {
            return '';
        }
        if (!$this->stripe->isConfigured()) {
            return 'Stripe is not configured on this server.';
        }
        try {
            $session = $this->stripe->session($sessionId);
            if (self::userId($session) !== $user['id']) {
                return 'Session does not belong to current user.';
            }
            $mode = $session['mode'] ?? '';
            if ($mode === 'payment' && $topup === 'success') {
                return $this->finishTopup($user['id'], $session);
            }
            if ($mode === 'setup' && $setup === 'success') {
                return $this->rememberCard($user['id'], $session) ? 'Card added successfully.' : 'Card setup succeeded, but payment method was not found.';
            }
        } catch (HttpException $error) {
            ($this->log)('[space] Stripe finalize failed: ' . $error->getMessage());

            return 'Stripe finalize failed: ' . $error->getMessage();
        }

        return '';
    }

    /**
     * Stripe's webhook "checkout.session.completed": the same as finish(), for a player who never came back.
     *
     * @param array<mixed> $session
     */
    public function completed(array $session): void
    {
        $userId = self::userId($session);
        if ($this->users->byId($userId) === null) {
            return;
        }
        $mode = $session['mode'] ?? '';
        if ($mode === 'payment') {
            $this->finishTopup($userId, $session);
            if (is_string($session['customer'] ?? null)) {
                $this->store->setStripeCustomer($userId, $session['customer']);
            }
        } elseif ($mode === 'setup' && $this->stripe->isConfigured()) {
            $this->rememberCard($userId, $session);
        }
    }

    /** @param array<mixed> $session */
    private function finishTopup(int $userId, array $session): string
    {
        $id = self::text($session['id'] ?? null);
        if ($id === '' || $this->store->topupClaimed($id)) {
            return 'Top-up already processed.';
        }
        if (($session['payment_status'] ?? '') !== 'paid') {
            return 'Payment is not completed yet.';
        }
        $metadata = is_array($session['metadata'] ?? null) ? $session['metadata'] : [];
        $credits = (int) self::text($metadata['amount_coins'] ?? null, '0');
        // One credit is one cent: what was paid must be what is credited.
        if ($credits < 1 || $credits > self::MAX_TOPUP || ($session['amount_total'] ?? null) !== $credits) {
            return 'Invalid top-up amount from Stripe session.';
        }
        if (!$this->store->claimTopup($id, $userId, $credits)) {
            return 'Top-up already processed.';
        }
        try {
            $this->users->changeCredits($userId, 'stripe', 0, $credits, "Stripe top-up ($credits credits)", Accounts::CREDIT_CAP) ?? throw new HttpException(500, 'The credits could not be added');
        } catch (Throwable $error) {
            $this->store->releaseTopup($id);
            throw $error;
        }
        $intent = $session['payment_intent'] ?? null;
        if (is_array($intent) && is_string($intent['payment_method'] ?? null)) {
            $this->setCard($userId, $intent['payment_method']);
        }

        return "Top-up successful: +$credits credits.";
    }

    /** @param array<mixed> $session a Checkout session that saved a card */
    private function rememberCard(int $userId, array $session): bool
    {
        $intent = self::text($session['setup_intent'] ?? null);
        try {
            $paymentMethod = $intent === '' ? '' : self::text($this->stripe->setupIntent($intent)['payment_method'] ?? null);
            if ($paymentMethod !== '') {
                $this->setCard($userId, $paymentMethod);
            }

            return $paymentMethod !== '';
        } catch (HttpException $error) {
            ($this->log)('[space] the saved card could not be read: ' . $error->getMessage());

            return false;
        }
    }

    private function setCard(int $userId, string $paymentMethod): void
    {
        $known = $this->store->stripeCustomer($userId);
        if ($known !== null) {
            $this->stripe->setDefaultCard($known['customer'], $paymentMethod);
            $this->store->setDefaultCard($userId, $paymentMethod);
        }
    }

    /**
     * @param User $user
     * @return string the account's Stripe customer, created on first use
     */
    private function customer(array $user): string
    {
        $known = $this->store->stripeCustomer($user['id']);
        if ($known !== null) {
            return $known['customer'];
        }
        $id = self::text($this->stripe->customer($user['email'])['id'] ?? null);
        if ($id === '') {
            throw new HttpException(502, 'Stripe customer is missing');
        }
        $this->store->setStripeCustomer($user['id'], $id);

        return $this->store->stripeCustomer($user['id'])['customer'] ?? $id;
    }

    /** @return array{string, string} where Checkout returns to after success and after cancelling */
    private function returnUrls(string $kind): array
    {
        $page = $this->siteUrl . self::PAGE;

        return ["$page?$kind=success&session_id={CHECKOUT_SESSION_ID}", "$page?$kind=cancel"];
    }

    /** @param array<mixed> $session */
    private static function url(array $session): string
    {
        $url = self::text($session['url'] ?? null);

        return str_starts_with($url, 'https://') ? $url : throw new HttpException(502, 'Stripe did not return a Checkout page');
    }

    /** @param array<mixed> $session */
    private static function userId(array $session): int
    {
        $metadata = is_array($session['metadata'] ?? null) ? $session['metadata'] : [];

        return (int) self::text($metadata['user_id'] ?? null, '0');
    }

    private static function text(mixed $value, string $default = ''): string
    {
        return is_string($value) || is_int($value) ? (string) $value : $default;
    }
}
