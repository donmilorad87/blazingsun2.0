<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The few calls of the Stripe API the wallet needs (Checkout for top-ups and for saving a card, saved cards),
 * made directly over HTTPS: no SDK. A failed call is an HttpException with Stripe's own message.
 *
 * @phpstan-type Reply array{status: int, body: string}
 */
final readonly class Stripe
{
    private const string API = 'https://api.stripe.com/v1';

    private const int TIMEOUT_SECONDS = 20;

    /** @param Closure(string, string, list<string>, string|null): Reply $http method, URL, header lines, body */
    public function __construct(private string $secret, private Closure $http)
    {
    }

    /**
     * Sends a request with PHP's own HTTPS stream (the certificate is checked by default).
     *
     * @param list<string> $headers
     * @return Reply
     */
    public static function send(string $method, string $url, array $headers, ?string $body): array
    {
        $context = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $headers), 'content' => $body ?? '', 'timeout' => self::TIMEOUT_SECONDS, 'ignore_errors' => true]]);
        $reply = @file_get_contents($url, false, $context);
        $status = preg_match('~^HTTP/\S+ (\d{3})~', http_get_last_response_headers()[0] ?? '', $match) === 1 ? (int) $match[1] : 0;
        if ($reply === false || $status === 0) {
            throw new HttpException(502, 'Stripe could not be reached');
        }

        return ['status' => $status, 'body' => $reply];
    }

    public function isConfigured(): bool
    {
        return str_starts_with($this->secret, 'sk_');
    }

    /** Stripe's sandbox (a test key): only its test cards pay, and no money moves. */
    public function isSandbox(): bool
    {
        return str_starts_with($this->secret, 'sk_test_');
    }

    /** @return array<string, mixed> */
    public function customer(string $email): array
    {
        return $this->request('POST', '/customers', ['email' => $email]);
    }

    /**
     * A Checkout page that sells $credits play credits for $credits cents and remembers the card.
     *
     * @return array<string, mixed>
     */
    public function topupSession(string $customer, int $userId, int $credits, string $successUrl, string $cancelUrl): array
    {
        return $this->request('POST', '/checkout/sessions', [
            'mode' => 'payment',
            'customer' => $customer,
            'payment_method_types' => ['card'],
            'line_items' => [['price_data' => ['currency' => 'usd', 'product_data' => ['name' => 'Blazing Sun Credits'], 'unit_amount' => $credits], 'quantity' => 1]],
            'metadata' => ['user_id' => $userId, 'kind' => 'topup', 'amount_coins' => $credits],
            'payment_intent_data' => ['setup_future_usage' => 'off_session'],
            'success_url' => $successUrl,
            'cancel_url' => $cancelUrl,
        ]);
    }

    /**
     * A Checkout page that only saves a card.
     *
     * @return array<string, mixed>
     */
    public function setupSession(string $customer, int $userId, string $successUrl, string $cancelUrl): array
    {
        return $this->request('POST', '/checkout/sessions', [
            'mode' => 'setup',
            'customer' => $customer,
            'payment_method_types' => ['card'],
            'metadata' => ['user_id' => $userId, 'kind' => 'setup'],
            'success_url' => $successUrl,
            'cancel_url' => $cancelUrl,
        ]);
    }

    /** @return array<string, mixed> the session with its payment intent */
    public function session(string $id): array
    {
        return $this->request('GET', '/checkout/sessions/' . rawurlencode($id), ['expand' => ['payment_intent']]);
    }

    /** @return array<string, mixed> */
    public function setupIntent(string $id): array
    {
        return $this->request('GET', '/setup_intents/' . rawurlencode($id));
    }

    /** @return list<array<string, mixed>> the customer's saved cards */
    public function cards(string $customer): array
    {
        $cards = $this->request('GET', '/payment_methods', ['customer' => $customer, 'type' => 'card'])['data'] ?? [];

        return is_array($cards) ? array_values(array_filter($cards, is_array(...))) : [];
    }

    /** $paymentMethod '' clears the default card. */
    public function setDefaultCard(string $customer, string $paymentMethod): void
    {
        $this->request('POST', '/customers/' . rawurlencode($customer), ['invoice_settings' => ['default_payment_method' => $paymentMethod]]);
    }

    public function detachCard(string $paymentMethod): void
    {
        $this->request('POST', '/payment_methods/' . rawurlencode($paymentMethod) . '/detach');
    }

    /**
     * Whether a webhook body was signed by Stripe with $secret (header "Stripe-Signature: t=…,v1=…") within
     * $tolerance seconds of $now.
     */
    public static function signed(string $payload, ?string $header, string $secret, int $now, int $tolerance = 300): bool
    {
        if ($secret === '' || $header === null || preg_match('/(?:^|,)\s*t=(\d{1,12})(?:,|$)/', $header, $time) !== 1 || abs($now - (int) $time[1]) > $tolerance) {
            return false;
        }
        $expected = hash_hmac('sha256', $time[1] . '.' . $payload, $secret);
        preg_match_all('/(?:^|,)\s*v1=([0-9a-f]{64})(?=,|$)/', $header, $signatures);
        foreach ($signatures[1] as $signature) {
            if (hash_equals($expected, $signature)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param array<string, mixed> $params form fields (POST) or the query string (GET)
     * @return array<string, mixed>
     */
    private function request(string $method, string $endpoint, array $params = []): array
    {
        assert(in_array($method, ['GET', 'POST'], true), 'GET or POST');
        if (!$this->isConfigured()) {
            throw new HttpException(503, 'Stripe is not configured. Check STRIPE_SECRET.');
        }
        $encoded = http_build_query($params);
        $post = $method === 'POST';
        $headers = ['Authorization: Bearer ' . $this->secret, ...($post ? ['Content-Type: application/x-www-form-urlencoded'] : [])];
        $reply = ($this->http)($method, self::API . $endpoint . ($post || $encoded === '' ? '' : "?$encoded"), $headers, $post ? $encoded : null);
        $data = json_decode($reply['body'], true, 64);
        if (!is_array($data)) {
            throw new HttpException(502, "Stripe API returned non-object response ({$reply['status']})");
        }
        if ($reply['status'] < 200 || $reply['status'] >= 300) {
            $message = is_array($data['error'] ?? null) && is_string($data['error']['message'] ?? null) ? $data['error']['message'] : "Stripe API error ({$reply['status']})";
            throw new HttpException(502, $message);
        }

        return $data;
    }
}
