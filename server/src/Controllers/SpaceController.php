<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Bingo\BingoGame;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Models\SpaceStore;
use BlazingSun\Api\Space\MiniGame;
use BlazingSun\Api\Space\SlotGame;
use BlazingSun\Api\Space\Stripe;
use BlazingSun\Api\Space\Wallet;
use Closure;

/**
 * API of Blazing Sun in Space (/space/): the slot machine with its mini game and the wallet. The player is the
 * logged-in Blazing Sun account and the game is played with its credits. The answers keep the shape the game's
 * own scripts expect: {success: true, data} or {success: false, message}.
 */
final readonly class SpaceController
{
    /** Rows per page: the game's own history panel, the history API and the wallet. */
    private const int PANEL_ROWS = 16;

    private const int PAGE_ROWS = 20;

    /**
     * @param Closure(int, int): int $randomInt
     * @param Closure(): int $clock current Unix time
     */
    public function __construct(
        private Accounts $accounts,
        private UserStore $users,
        private SpaceStore $store,
        private Wallet $wallet,
        private Closure $randomInt,
        private string $webhookSecret,
        private Closure $clock,
    ) {
    }

    /** POST /api/space/games/slot-machine {action: slot_spin | slot_minigame | slot_history | slot_stats, …} */
    public function game(Request $request): JsonResponse
    {
        return $this->answer(function () use ($request): array {
            $payload = $request->json();
            $action = $payload['action'] ?? null;
            // A visitor sees the machine (no spins yet: no account has id 0); playing needs the account.
            $user = in_array($action, ['slot_history', 'slot_stats'], true) ? $this->accounts->current() ?? ['id' => 0, 'credits' => 0] : $this->accounts->require();

            return match ($action) {
                'slot_spin' => $this->spin($user['id'], $user['credits'], $payload),
                'slot_minigame' => $this->miniGame($user['id'], $user['credits'], $payload),
                'slot_history' => $this->history($user['id'], $payload['page'] ?? 1, self::PANEL_ROWS),
                'slot_stats' => $this->store->stats($user['id']),
                default => throw new HttpException(400, 'Invalid action'),
            };
        });
    }

    /** GET /api/space/games/slot-machine/history?page= */
    public function spins(Request $request): JsonResponse
    {
        return $this->answer(fn (): array => $this->history($this->accounts->current()['id'] ?? 0, $request->query('page'), self::PAGE_ROWS));
    }

    /**
     * GET /api/space/wallet?session_id=&topup=&setup= — what the wallet page (/settings/wallet/) shows. A player who is back
     * from Checkout has the top-up credited or the card remembered first (once: Wallet::finish).
     */
    public function wallet(Request $request): JsonResponse
    {
        return $this->answer(function () use ($request): array {
            $user = $this->accounts->require();
            $flash = $this->wallet->finish($user, $request->query('session_id'), $request->query('topup'), $request->query('setup'));

            return [
                'flash' => $flash,
                // Read again: the top-up just finished changed the balance.
                'balance_coins' => $this->accounts->current()['credits'] ?? $user['credits'],
                'cards' => $this->wallet->cards($user['id']),
                'stripe_configured' => $this->wallet->isConfigured(),
                'stripe_sandbox' => $this->wallet->isSandbox(),
            ];
        });
    }

    /** GET /api/space/wallet/balance */
    public function balance(Request $request): JsonResponse
    {
        return $this->answer(fn (): array => ['balance_coins' => $this->accounts->require()['credits']]);
    }

    /** GET /api/space/wallet/transactions?page= */
    public function transactions(Request $request): JsonResponse
    {
        return $this->answer(function () use ($request): array {
            $page = self::paged(fn (int $limit, int $offset): array => $this->store->transactions($this->accounts->require()['id'], $limit, $offset), $request->query('page'), self::PAGE_ROWS);

            return [...$page, 'transactions' => $page['items']];
        });
    }

    /** POST /api/space/wallet/create-checkout-session {amountCoins} */
    public function checkout(Request $request): JsonResponse
    {
        return $this->answer(function () use ($request): array {
            $amount = $request->json()['amountCoins'] ?? 0;

            return ['url' => $this->wallet->topupUrl($this->accounts->require(), is_int($amount) ? $amount : 0)];
        });
    }

    /** POST /api/space/wallet/create-setup-session */
    public function setup(Request $request): JsonResponse
    {
        return $this->answer(fn (): array => ['url' => $this->wallet->setupUrl($this->accounts->require())]);
    }

    /** POST /api/space/wallet/remove-card {paymentMethodId} */
    public function removeCard(Request $request): JsonResponse
    {
        return $this->answer(function () use ($request): array {
            $id = $request->json()['paymentMethodId'] ?? null;
            if (!is_string($id) || preg_match('/^pm_\w{1,120}$/', $id) !== 1) {
                throw new HttpException(400, 'paymentMethodId is required');
            }
            $this->wallet->removeCard($this->accounts->require()['id'], $id);

            return ['removed' => true];
        });
    }

    /** POST /api/space/wallet/stripe/webhook — called by Stripe, proven by its signature over the raw body. */
    public function webhook(Request $request): JsonResponse
    {
        if ($this->webhookSecret === '') {
            return new JsonResponse(503, ['success' => false, 'message' => 'STRIPE_WEBHOOK_SECRET is not configured']);
        }
        if (!Stripe::signed($request->body(), $request->header('Stripe-Signature'), $this->webhookSecret, ($this->clock)())) {
            return new JsonResponse(400, ['success' => false, 'message' => 'Invalid Stripe signature']);
        }
        $event = $request->json();
        $session = is_array($event['data'] ?? null) ? ($event['data']['object'] ?? null) : null;
        if (($event['type'] ?? '') === 'checkout.session.completed' && is_array($session)) {
            $this->wallet->completed($session);
        }

        return new JsonResponse(200, ['success' => true, 'received' => true]);
    }

    /**
     * One spin: takes the bet, spins, pays the winning lines.
     *
     * @param array<mixed> $payload
     * @return array{result: list<mixed>}
     */
    private function spin(int $userId, int $credits, array $payload): array
    {
        $request = SlotGame::request($payload);
        if (!SlotGame::jokerIsValid($request)) {
            throw new HttpException(400, 'Invalid joker state for current bet');
        }
        $bet = SlotGame::totalBet($request);
        if ($bet > $credits) {
            throw new HttpException(400, 'Insufficient balance');
        }
        $result = SlotGame::spin($request, SlotGame::reels($this->randomInt), $this->randomInt);
        $note = sprintf('Slot machine: staked %s, won %s', number_format($bet), number_format($result['totalPayout']));
        $balance = $this->users->changeCredits($userId, 'slot', $bet, $result['totalPayout'], $note, Accounts::CREDIT_CAP) ?? throw new HttpException(400, 'Insufficient balance');
        $this->store->saveSpin($userId, $request, $result, $bet);

        return ['result' => SlotGame::answer($result, $request, $balance)];
    }

    /**
     * One draw of the mini game: takes the tickets' stakes, draws twelve numbers, pays the tickets.
     *
     * @param array<mixed> $payload
     * @return array<string, mixed>
     */
    private function miniGame(int $userId, int $credits, array $payload): array
    {
        $tickets = MiniGame::tickets($payload, $credits);
        $coinValue = MiniGame::coinValue($payload);
        $result = MiniGame::settle($tickets, $coinValue, BingoGame::draw($this->randomInt));
        $note = sprintf('Mini game: staked %s, won %s', number_format($result['totalBet']), number_format($result['totalPayout']));
        $balance = $this->users->changeCredits($userId, 'minigame', $result['totalBet'], $result['totalPayout'], $note, Accounts::CREDIT_CAP) ?? throw new HttpException(400, 'Insufficient balance');
        $this->store->attachMiniGame($userId, ['tickets' => $tickets, 'coin_value' => $coinValue, 'ticket_results' => $result['ticketResults']], $result['drawnNumbers'], $result['totalBet'], $result['totalPayout']);

        return [
            'drawn_numbers' => $result['drawnNumbers'],
            'ticket_results' => $result['ticketResults'],
            'total_bet' => $result['totalBet'],
            'total_payout' => $result['totalPayout'],
            'net_result' => $result['netResult'],
            'new_balance' => $balance,
        ];
    }

    /** @return array<string, mixed> one page of the account's spins */
    private function history(int $userId, mixed $page, int $rows): array
    {
        $paged = self::paged(fn (int $limit, int $offset): array => $this->store->spins($userId, $limit, $offset), $page, $rows);

        return [...$paged, 'history' => $paged['items']];
    }

    /**
     * A page of a list; a page past the end becomes the last one.
     *
     * @param Closure(int, int): array{total: int, items: list<array<string, mixed>>} $load limit, offset
     * @return array{total: int, items: list<array<string, mixed>>, page: int, total_pages: int, has_more: bool}
     */
    public static function paged(Closure $load, mixed $page, int $rows): array
    {
        assert($rows > 0, 'rows per page');
        $page = min(max(1, is_numeric($page) ? (int) $page : 1), 1_000_000);
        $list = $load($rows, ($page - 1) * $rows);
        $pages = max(1, (int) ceil($list['total'] / $rows));
        if ($page > $pages) {
            $page = $pages;
            $list = $load($rows, ($page - 1) * $rows);
        }

        return [...$list, 'page' => $page, 'total_pages' => $pages, 'has_more' => $page < $pages];
    }

    /** @param Closure(): array<string, mixed> $work */
    private function answer(Closure $work): JsonResponse
    {
        try {
            return new JsonResponse(200, ['success' => true, 'data' => $work()]);
        } catch (HttpException $error) {
            return new JsonResponse($error->getCode(), ['success' => false, 'message' => $error->getMessage()]);
        } catch (\JsonException) {
            return new JsonResponse(400, ['success' => false, 'message' => 'The request body must be JSON']);
        }
    }
}
