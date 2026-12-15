<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Space\Stripe;
use PHPUnit\Framework\TestCase;

final class StripeTest extends TestCase
{
    private const int NOW = 1_700_000_000;

    private static function header(string $payload, string $secret, int $time = self::NOW): string
    {
        return "t=$time,v1=" . hash_hmac('sha256', "$time.$payload", $secret);
    }

    public function testAWebhookSignatureIsAcceptedOnlyForTheSamePayloadSecretAndTime(): void
    {
        $payload = '{"id":"evt_test","type":"checkout.session.completed"}';
        $header = self::header($payload, 'whsec_right');

        self::assertTrue(Stripe::signed($payload, $header, 'whsec_right', self::NOW + 10));
        self::assertTrue(Stripe::signed($payload, 'v1=00,' . $header, 'whsec_right', self::NOW), 'any of several signatures');
        self::assertFalse(Stripe::signed($payload, $header, 'whsec_wrong', self::NOW));
        self::assertFalse(Stripe::signed($payload . ' ', $header, 'whsec_right', self::NOW));
        self::assertFalse(Stripe::signed($payload, $header, 'whsec_right', self::NOW + 301), 'too old');
        self::assertFalse(Stripe::signed($payload, $header, '', self::NOW));
        self::assertFalse(Stripe::signed($payload, null, 'whsec_right', self::NOW));
        self::assertFalse(Stripe::signed($payload, 'nonsense', 'whsec_right', self::NOW));
    }

    public function testRequestsAreFormEncodedAndAuthorised(): void
    {
        $sent = [];
        $stripe = new Stripe('sk_test_123', static function (string $method, string $url, array $headers, ?string $body) use (&$sent): array {
            $sent[] = [$method, $url, $headers, $body];

            return ['status' => 200, 'body' => '{"id":"cs_1","url":"https://checkout.stripe.com/c/pay/cs_1"}'];
        });

        self::assertTrue($stripe->isConfigured());
        self::assertTrue($stripe->isSandbox(), 'a test key');
        self::assertSame('https://checkout.stripe.com/c/pay/cs_1', $stripe->topupSession('cus_1', 7, 500, 'https://site.test/ok', 'https://site.test/no')['url']);
        [$method, $url, $headers, $body] = $sent[0];
        self::assertSame(['POST', 'https://api.stripe.com/v1/checkout/sessions'], [$method, $url]);
        self::assertContains('Authorization: Bearer sk_test_123', $headers);
        parse_str((string) $body, $form);
        self::assertSame(['mode' => 'payment', 'customer' => 'cus_1', 'metadata' => ['user_id' => '7', 'kind' => 'topup', 'amount_coins' => '500']], array_intersect_key($form, ['mode' => 0, 'customer' => 0, 'metadata' => 0]));
        self::assertStringContainsString('&line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=500&', (string) $body);

        $stripe->cards('cus 1');
        self::assertSame(['GET', 'https://api.stripe.com/v1/payment_methods?customer=cus+1&type=card', null], [$sent[1][0], $sent[1][1], $sent[1][3]]);
    }

    public function testAStripeErrorBecomesAnExceptionWithItsMessage(): void
    {
        $stripe = new Stripe('sk_test_123', static fn (): array => ['status' => 402, 'body' => '{"error":{"message":"Your card was declined."}}']);

        $this->expectException(HttpException::class);
        $this->expectExceptionMessage('Your card was declined.');
        $stripe->customer('a@example.test');
    }

    public function testWithoutASecretKeyNothingIsSent(): void
    {
        $stripe = new Stripe('', static fn (): array => self::fail('must not be called'));

        self::assertFalse($stripe->isConfigured());
        self::assertFalse($stripe->isSandbox());
        $this->expectException(HttpException::class);
        $stripe->customer('a@example.test');
    }
}
