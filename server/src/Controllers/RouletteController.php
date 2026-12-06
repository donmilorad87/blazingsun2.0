<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Models\SpaceStore;
use BlazingSun\Api\Space\RouletteGame;
use Closure;

/**
 * API of the roulette (/games/roulette/). The game's page was written for WordPress's admin-ajax.php and is kept as
 * it was: it posts form fields {action, nonce, …} to one address and expects {success: true, data} or
 * {success: false, data: {message}}. The player is the logged-in Blazing Sun account and the game is played with
 * its credits. Like the other games, the SameSite=Strict session cookie is the CSRF protection (the nonce is unused).
 *
 * @phpstan-import-type Bet from RouletteGame
 * @phpstan-import-type User from UserStore
 */
final readonly class RouletteController
{
    /** Rows of the game's history panel. */
    public const int HISTORY_ROWS = 16;

    /** @param Closure(int, int): int $randomInt */
    public function __construct(
        private Accounts $accounts,
        private UserStore $users,
        private SpaceStore $store,
        private Closure $randomInt,
    ) {
    }

    /** POST /api/space/games/roulette action=bonusfinder_mini_games_{add_credits | place_bet | spin | history} */
    public function play(Request $request): JsonResponse
    {
        try {
            $user = $this->accounts->require();
            $form = $request->form;
            $data = match ($form['action'] ?? null) {
                'bonusfinder_mini_games_add_credits' => $this->addCredits($user['id'], $form['amount'] ?? null),
                'bonusfinder_mini_games_place_bet' => $this->placeBet($user['credits'], $form),
                'bonusfinder_mini_games_spin' => $this->spin($user, $form),
                'bonusfinder_mini_games_history' => $this->history($user['id'], $form['page'] ?? null),
                default => throw new HttpException(400, 'Invalid action'),
            };

            return new JsonResponse(200, ['success' => true, 'data' => $data]);
        } catch (HttpException $error) {
            return new JsonResponse($error->getCode(), ['success' => false, 'data' => ['message' => $error->getMessage()]]);
        }
    }

    /**
     * The game's "add credits" button: free play credits, like the wallet's button and never more than it gives.
     *
     * @return array{credits: int}
     */
    private function addCredits(int $userId, mixed $amount): array
    {
        $amount = is_string($amount) && ctype_digit($amount) && strlen($amount) <= 9 ? (int) $amount : 0;
        if ($amount < 1 || $amount > Accounts::GIFT_CREDITS) {
            throw new HttpException(400, 'Invalid credit amount.');
        }
        $credits = $this->users->changeCredits($userId, 'add', 0, $amount, 'Credits added', Accounts::CREDIT_CAP) ?? throw new HttpException(401, 'Please log in');
        $this->store->saveRoulette($userId, SpaceStore::ROULETTE_CREDIT, 0, $amount, ['bets' => [], 'meta' => ['amount' => $amount]]);

        return ['credits' => $credits];
    }

    /**
     * Checks the bets before the wheel is spun; nothing is taken yet.
     *
     * @param array<string, mixed> $form
     * @return array<string, mixed>
     */
    private function placeBet(int $credits, array $form): array
    {
        [$bets, , $stake] = self::stakes($form);
        if ($stake > $credits) {
            throw new HttpException(400, 'Not enough credits for this bet.');
        }

        return ['bets' => $bets, 'total' => $stake, 'credits' => $credits, 'maxTokens' => RouletteGame::MAX_TOKENS, 'chipMultipliers' => RouletteGame::CHIPS];
    }

    /**
     * One spin: takes the stake, spins the wheel, pays the winning bets.
     *
     * @param User $user
     * @param array<string, mixed> $form
     * @return array<string, mixed>
     */
    private function spin(array $user, array $form): array
    {
        [$bets, $multiplier, $stake] = self::stakes($form);
        if ($stake > $user['credits']) {
            throw new HttpException(400, 'Not enough credits to spin.');
        }
        $wheel = RouletteGame::wheel($form['wheel'] ?? null);
        $number = $wheel[($this->randomInt)(0, count($wheel) - 1)];
        $winnings = RouletteGame::winnings($bets, $number) * $multiplier;
        $note = sprintf('Roulette: staked %s, won %s', number_format($stake), number_format($winnings));
        $credits = $this->users->changeCredits($user['id'], 'roulette', $stake, $winnings, $note, Accounts::CREDIT_CAP) ?? throw new HttpException(400, 'Not enough credits to spin.');
        $this->store->saveRoulette($user['id'], $number, $stake, $winnings, ['bets' => $bets, 'meta' => ['bet_multiplier' => $multiplier, 'wheel' => self::wheelName($form)]]);

        return [
            'number' => $number,
            'color' => RouletteGame::color($number, $wheel),
            'parity' => RouletteGame::parity($number),
            'winnings' => $winnings,
            'credits' => $credits,
            'bets' => $bets,
            'afterDeduct' => $user['credits'] - $stake,
            'bet_multiplier' => $multiplier,
        ];
    }

    /** @return array<string, mixed> one page of what the account played; a page past the end is the last one */
    private function history(int $userId, mixed $page): array
    {
        $paged = SpaceController::paged(fn (int $limit, int $offset): array => $this->store->rouletteHistory($userId, $limit, $offset), $page, self::HISTORY_ROWS);

        return ['rows' => $paged['items'], 'total' => $paged['total'], 'page' => $paged['page'], 'total_pages' => $paged['total_pages']];
    }

    /** @param array<string, mixed> $form */
    private static function wheelName(array $form): string
    {
        $name = $form['wheel'] ?? null;

        return in_array($name, ['french', 'triple', 'mini'], true) ? $name : 'american';
    }

    /**
     * The bets of a request with what they cost: the form fields bets (JSON), betMultiplier (x1 to x5) and wheel
     * (Roulette 4's french, triple or mini table, otherwise the American wheel).
     *
     * @param array<string, mixed> $form
     * @return array{list<Bet>, int, int} bets, bet multiplier, total stake
     */
    private static function stakes(array $form): array
    {
        $raw = $form['bets'] ?? null;
        if (!is_string($raw) || $raw === '') {
            throw new HttpException(400, 'Bets payload is required.');
        }
        $bets = RouletteGame::bets(json_decode($raw, true, 8), RouletteGame::wheel($form['wheel'] ?? null));
        $multiplier = RouletteGame::betMultiplier($form['betMultiplier'] ?? null);

        return [$bets, $multiplier, RouletteGame::stake($bets) * $multiplier];
    }
}
