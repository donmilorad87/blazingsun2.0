<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Bingo\BingoGame;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use Closure;

/** API of the bingo game (/games/bingo/): the rules and the draw. The player is the logged-in Blazing Sun account. */
final readonly class BingoController
{
    /** @param Closure(int, int): int $randomInt */
    public function __construct(private Accounts $accounts, private UserStore $users, private Closure $randomInt)
    {
    }

    /** GET /api/bingo/session — the logged-in player (or null) and the rules of the game. */
    public function session(Request $request): JsonResponse
    {
        return new JsonResponse(200, ['user' => AccountController::publicUser($this->accounts->current()), 'rules' => self::rules()]);
    }

    /** POST /api/bingo/play {tickets: [{numbers, stake}]} — one draw: takes the stakes, draws, pays the winning tickets. */
    public function play(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $tickets = BingoGame::tickets($request->json()['tickets'] ?? null);
        $drawn = BingoGame::draw($this->randomInt);
        $results = BingoGame::settle($tickets, $drawn);
        $stake = (int) array_sum(array_column($tickets, 'stake'));
        $win = (int) array_sum(array_column($results, 'win'));
        $note = sprintf('Bingo: staked %s, won %s', number_format($stake), number_format($win));
        $credits = $this->users->changeCredits($user['id'], 'bingo', $stake, $win, $note, Accounts::CREDIT_CAP);
        if ($credits === null) {
            throw new HttpException(409, 'You do not have enough credits for these stakes');
        }

        return new JsonResponse(200, ['drawn' => $drawn, 'tickets' => $results, 'credits' => $credits]);
    }

    /** @return array<string, mixed> */
    private static function rules(): array
    {
        $odds = [];
        for ($picks = 1; $picks <= BingoGame::MAX_PICKS; $picks++) {
            $odds[] = BingoGame::oddsHundredths($picks);
        }

        return [
            'numbers' => BingoGame::NUMBERS,
            'drawn' => BingoGame::DRAWN,
            'maxTickets' => BingoGame::MAX_TICKETS,
            'maxPicks' => BingoGame::MAX_PICKS,
            'maxStake' => BingoGame::MAX_STAKE,
            'oddsHundredths' => $odds,
                    ];
    }
}
