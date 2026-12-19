<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\RoomRouletteStore;
use Closure;

/**
 * The rounds and the money of the Roulette Room (docs/roulette-room.md): four tables (RouletteGame::TABLES) that
 * play the same clock-driven rounds (RoomClock) for everybody. The server decides everything: a bet is checked
 * with the table's wheel and taken from the player's credits at once, the number is drawn when the ball is thrown
 * and never before, and a round is settled exactly once, in the transaction that draws it.
 *
 * @phpstan-import-type Bet from RouletteGame
 * @phpstan-import-type User from UserStore
 * @phpstan-import-type StoredBet from RoomRouletteStore
 * @phpstan-import-type HallBet from RoomRouletteStore
 */
final readonly class RoomRoulette
{
    /** The most one player can stake in one round of a table, in credits. */
    public const int MAX_ROUND_STAKE = 100_000;

    /** Bets in one request, and of one player in one round. */
    public const int MAX_REQUEST_BETS = 100;
    public const int MAX_ROUND_BETS = 500;

    /** credit_transactions.kind of everything the room takes and pays. */
    public const string CREDIT_KIND = 'roulette-room';

    /** Results of a table that the hall shows. */
    private const int RESULTS = 10;

    /** Bets the state lists at most: every seat of every table with a full round. */
    private const int HALL_BETS = 4 * RoomHall::SEATS * self::MAX_ROUND_BETS;

    /** Rounds one request settles for others at most (see settleDue()). */
    private const int SETTLE_BATCH = 20;

    /**
     * @param Closure(): int $nowMs the server time, Unix milliseconds
     * @param Closure(int, int): int $randomInt
     * @param Closure(array<string, mixed>): void|null $tell hands an event (RoomEvents) to the pages in the hall
     */
    public function __construct(
        private RoomRouletteStore $store,
        private UserStore $users,
        private Closure $nowMs,
        private Closure $randomInt,
        private ?Closure $tell = null,
    ) {
    }

    /**
     * The hall as the caller sees it: the server time (the page works out how far its own clock is off), the
     * clock's constants, every table's round, last results, seats and chips, and the caller's credits, seat and bets.
     *
     * @param User $user
     * @return array<string, mixed>
     */
    public function state(array $user): array
    {
        $this->settleDue();
        $now = ($this->nowMs)();
        $seats = $this->store->seats(intdiv($now, 1000));
        $mine = $this->store->seat($user['id'], intdiv($now, 1000));
        $moments = array_map(static fn (int $index): array => RoomClock::at($index, $now), array_keys(array_keys(RouletteGame::TABLES)));
        // One query for the chips of the whole hall; the caller's own bets are among them.
        $placed = $this->store->hallBets(array_map(static fn (string $table, array $moment): array => [$table, $moment['round_no']], array_keys(RouletteGame::TABLES), $moments), self::HALL_BETS);
        if (count($placed) === self::HALL_BETS) {
            error_log(sprintf('[roulette-room] the state lists only the first %d bets of the running rounds', self::HALL_BETS));
        }
        $bets = array_values(array_filter($placed, static fn (array $bet): bool => $mine !== null && $bet['table'] === $mine['table'] && $bet['user_id'] === $user['id']));
        $tables = [];
        foreach (array_keys(RouletteGame::TABLES) as $index => $table) {
            $moment = $moments[$index];
            $tables[] = [
                'key' => $table,
                'wheel' => RouletteGame::TABLES[$table],
                'round_no' => $moment['round_no'],
                'phase' => $moment['phase'],
                'starts_ms' => $moment['starts_ms'],
                'throw_ms' => $moment['throw_ms'],
                'ends_ms' => $moment['ends_ms'],
                'results' => array_map(static fn (array $result): array => $result + ['color' => RouletteGame::color($result['number'], self::wheel($table))], $this->store->results($table, self::RESULTS)),
                'seats' => array_values(array_map(
                    static fn (array $seat): array => ['seat' => $seat['seat'], 'id' => $seat['id'], 'username' => $seat['username'], 'figure' => $seat['figure']],
                    array_filter($seats, static fn (array $seat): bool => $seat['table'] === $table),
                )),
                'bets' => self::chips($table, $moment['round_no'], $placed),
            ];
        }

        return [
            'now_ms' => $now,
            'clock' => ['bet' => RoomClock::BET_SEC, 'warning' => RoomClock::WARNING_SEC, 'lock' => RoomClock::LOCK_SEC, 'spin' => RoomClock::SPIN_SEC, 'rest' => RoomClock::REST_SEC, 'cycle' => RoomClock::CYCLE_SEC, 'shift' => RoomClock::SHIFT_SEC],
            'limits' => ['chips' => RouletteGame::CHIPS, 'max_tokens' => RouletteGame::MAX_TOKENS, 'max_round_stake' => self::MAX_ROUND_STAKE],
            'tables' => $tables,
            // Read again: settling may just have paid the caller.
            'me' => ['id' => $user['id'], 'credits' => $this->users->byId($user['id'])['credits'] ?? $user['credits'], 'seat' => $mine, 'bets' => array_map(self::shown(...), $bets)],
        ];
    }

    /**
     * The chips on a table as the hall's `bets` events told them: one entry per seat and account, in the order
     * they first placed chips. Never a stake or a balance.
     *
     * @param list<HallBet> $placed the bets of the hall's running rounds
     * @return list<array{e: 'bets', table: string, seat: int, id: int, round_no: int, bets: list<array{type: string, value: string|null, targets: list<string>, tokens: int, chip: int}>}>
     */
    private static function chips(string $table, int $roundNo, array $placed): array
    {
        assert(isset(RouletteGame::TABLES[$table]) && $roundNo >= 0, 'a round of a table of the hall');
        $seats = [];
        foreach ($placed as $bet) {
            if ($bet['table'] !== $table) {
                continue;
            }
            $seats[$bet['seat'] . '|' . $bet['user_id']] ??= ['e' => 'bets', 'table' => $table, 'seat' => $bet['seat'], 'id' => $bet['user_id'], 'round_no' => $roundNo, 'bets' => []];
            $seats[$bet['seat'] . '|' . $bet['user_id']]['bets'][] = ['type' => $bet['type'], 'value' => $bet['value'], 'targets' => $bet['targets'], 'tokens' => $bet['tokens'], 'chip' => $bet['chip']];
        }

        return array_values($seats);
    }

    /**
     * Places bets on the running round of the table the caller sits at, and takes their stake at once.
     *
     * @param User $user
     * @param mixed $raw the bets as the roulette's page sends them (RouletteGame::bets())
     * @return array{round_no: int, credits: int, stake: int, bets: list<array<string, mixed>>} stake, bets: all of the caller's in this round
     */
    public function placeBets(array $user, string $table, mixed $raw): array
    {
        $bets = RouletteGame::bets($raw, self::wheel($table));
        if (count($bets) > self::MAX_REQUEST_BETS) {
            throw new HttpException(400, 'Too many bets in one request.');
        }
        $stake = RouletteGame::stake($bets);
        assert($stake > 0, 'every bet costs something');
        [$seat, $roundNo, $roundId] = $this->seatAndRound($user['id'], $table);

        $answer = $this->store->transaction(function () use ($user, $table, $bets, $stake, $seat, $roundNo, $roundId): array {
            $this->lockOpenRound($table, $roundNo, $roundId);
            $placed = $this->store->bets($roundId, $user['id']);
            self::checkLimits($placed, $bets);
            $note = sprintf('Roulette Room: staked %s at %s, round %d', number_format($stake), $table, $roundNo);
            $credits = $this->users->changeCredits($user['id'], self::CREDIT_KIND, $stake, 0, $note, Accounts::CREDIT_CAP) ?? throw new HttpException(400, 'Not enough credits for this bet.');
            foreach ($bets as $bet) {
                $this->store->addBet($roundId, $user['id'], $seat, $bet);
            }
            $all = $this->store->bets($roundId, $user['id']);

            return ['round_no' => $roundNo, 'credits' => $credits, 'stake' => array_sum(array_column($all, 'stake')), 'bets' => array_map(self::shown(...), $all)];
        });
        // Told once the bets are in for good: the chips, never what they left of the credits.
        $chips = array_map(static fn (array $bet): array => ['type' => $bet['type'], 'value' => $bet['value'], 'targets' => $bet['targets'], 'tokens' => $bet['tokens'], 'chip' => $bet['multiplier']], $bets);
        foreach (RoomEvents::bets($table, $seat, $user['id'], $roundNo, $chips) as $event) {
            $this->tell($event);
        }

        return $answer;
    }

    /**
     * Takes the caller's bets off the running round and gives their stake back; only while bets are open.
     *
     * @param User $user
     * @return array{round_no: int, credits: int, refunded: int}
     */
    public function clearBets(array $user, string $table): array
    {
        self::wheel($table);
        [$seat, $roundNo, $roundId] = $this->seatAndRound($user['id'], $table);

        $answer = $this->store->transaction(function () use ($user, $table, $roundNo, $roundId): array {
            $this->lockOpenRound($table, $roundNo, $roundId);
            $refund = $this->store->clearBets($roundId, $user['id']);
            if ($refund === 0) {
                return ['round_no' => $roundNo, 'credits' => $this->users->byId($user['id'])['credits'] ?? $user['credits'], 'refunded' => 0];
            }
            $note = sprintf('Roulette Room: bets taken back at %s, round %d', $table, $roundNo);
            $credits = $this->users->changeCredits($user['id'], self::CREDIT_KIND, 0, $refund, $note, Accounts::CREDIT_CAP) ?? throw new \RuntimeException("Account {$user['id']} is gone, its bets were not refunded");

            return ['round_no' => $roundNo, 'credits' => $credits, 'refunded' => $refund];
        });
        if ($answer['refunded'] > 0) {
            $this->tell(['e' => 'clear', 'table' => $table, 'seat' => $seat, 'id' => $user['id'], 'round_no' => $roundNo]);
        }

        return $answer;
    }

    /**
     * What a round threw and what it paid the caller. Draws the number and settles the round if that has not
     * happened yet; refuses while the ball has not been thrown.
     *
     * @param User $user
     * @return array{table: string, round_no: int, number: string, color: string, won: int, credits: int, drawn: bool} drawn: this call drew the number
     */
    public function result(array $user, string $table, int $roundNo): array
    {
        $wheel = self::wheel($table);
        $index = self::index($table);
        $now = RoomClock::at($index, ($this->nowMs)());
        if ($roundNo < 0) {
            throw new HttpException(422, 'Invalid round.');
        }
        if ($roundNo > $now['round_no'] || ($roundNo === $now['round_no'] && $now['t_ms'] < RoomClock::BET_SEC * 1000)) {
            throw new HttpException(409, 'The ball has not been thrown yet.');
        }
        // The running round is made for whoever watches it; an older one exists only if somebody was there.
        $roundId = $roundNo === $now['round_no'] ? $this->store->round($table, $roundNo) : $this->store->roundId($table, $roundNo);
        if ($roundId === null) {
            throw new HttpException(404, 'Nobody played this round.');
        }
        $settled = $this->settle($table, $roundNo, $roundId);

        return [
            'table' => $table,
            'round_no' => $roundNo,
            'number' => $settled['number'],
            'color' => RouletteGame::color($settled['number'], $wheel),
            'won' => $this->store->won($roundId, $user['id']),
            'credits' => $this->users->byId($user['id'])['credits'] ?? $user['credits'],
            'drawn' => $settled['drawn'],
        ];
    }

    /**
     * Settles the rounds whose ball was thrown while nobody asked for the result: called by every request for the
     * state and, every minute, by bin/room-roulette-settle.php. Returns how many it settled (a batch at most).
     */
    public function settleDue(): int
    {
        $now = ($this->nowMs)();
        $settled = 0;
        // Oldest first; the only rounds that are not due yet are the tables' running ones, the newest.
        foreach ($this->store->openRounds(self::SETTLE_BATCH) as $round) {
            if ($now < RoomClock::throwMs(self::index($round['table']), $round['round_no'])) {
                continue;
            }
            $roundId = $this->store->roundId($round['table'], $round['round_no']);
            if ($roundId !== null && $this->settle($round['table'], $round['round_no'], $roundId)['drawn']) {
                $settled++;
            }
        }

        return $settled;
    }

    /**
     * Draws a round's number and pays its bets, once: in one transaction, behind the round's lock. A second call
     * (at the same time or later) finds the number and changes nothing. The caller checked that the ball was thrown.
     *
     * @return array{number: string, drawn: bool}
     */
    private function settle(string $table, int $roundNo, int $roundId): array
    {
        $wheel = self::wheel($table);
        assert(($this->nowMs)() >= RoomClock::throwMs(self::index($table), $roundNo), 'no number before the throw');

        $settled = $this->store->transaction(function () use ($table, $roundNo, $roundId, $wheel): array {
            $known = $this->store->lockRound($roundId);
            if ($known !== null) {
                return ['number' => $known, 'drawn' => false];
            }
            $number = $wheel[($this->randomInt)(0, count($wheel) - 1)];
            $totals = [];
            foreach ($this->store->bets($roundId) as $stored) {
                $amount = RouletteGame::winnings([self::bet($stored, $wheel)], $number);
                if ($amount > 0) {
                    $this->store->addWinning($roundId, $stored['id'], $stored['user_id'], $amount);
                    $totals[$stored['user_id']] = ($totals[$stored['user_id']] ?? 0) + $amount;
                }
            }
            foreach ($totals as $userId => $amount) {
                $note = sprintf('Roulette Room: won %s at %s, round %d', number_format($amount), $table, $roundNo);
                if ($this->users->changeCredits($userId, self::CREDIT_KIND, 0, $amount, $note, Accounts::CREDIT_CAP) === null) {
                    throw new \RuntimeException("Account $userId is gone, round $roundNo of $table was not settled");
                }
            }
            $this->store->finish($roundId, $number);

            return ['number' => $number, 'drawn' => true];
        });
        if ($settled['drawn']) {
            $this->tell(['e' => 'result', 'table' => $table, 'round_no' => $roundNo, 'number' => $settled['number'], 'color' => RouletteGame::color($settled['number'], $wheel)]);
        }

        return $settled;
    }

    /** @param array<string, mixed> $event */
    private function tell(array $event): void
    {
        if ($this->tell !== null) {
            ($this->tell)($event);
        }
    }

    /**
     * The caller's seat at the table and the table's running round, which exists from now on.
     *
     * @return array{int, int, int} seat, round number, round id
     */
    private function seatAndRound(int $userId, string $table): array
    {
        $now = ($this->nowMs)();
        $seat = $this->store->seat($userId, intdiv($now, 1000));
        if ($seat === null || $seat['table'] !== $table) {
            throw new HttpException(403, 'Take a seat at this table first.');
        }
        $moment = RoomClock::at(self::index($table), $now);
        if (!RoomClock::open($moment)) {
            throw new HttpException(409, 'Bets are closed for this round.');
        }

        return [$seat['seat'], $moment['round_no'], $this->store->round($table, $moment['round_no'])];
    }

    /**
     * Locks the round and makes sure it still takes bets: the clock is read again behind the lock, because the
     * request may have waited there past the lock time, and a round with a number takes nothing.
     */
    private function lockOpenRound(string $table, int $roundNo, int $roundId): void
    {
        $number = $this->store->lockRound($roundId);
        $moment = RoomClock::at(self::index($table), ($this->nowMs)());
        if ($number !== null || $moment['round_no'] !== $roundNo || !RoomClock::open($moment)) {
            throw new HttpException(409, 'Bets are closed for this round.');
        }
    }

    /**
     * The limits of one player in one round, over all of the requests that placed bets: chips on one field (whatever
     * the page calls the field), the number of bets and the total stake.
     *
     * @param list<StoredBet> $placed
     * @param list<Bet> $bets
     */
    private static function checkLimits(array $placed, array $bets): void
    {
        if (count($placed) + count($bets) > self::MAX_ROUND_BETS) {
            throw new HttpException(400, 'Too many bets in this round.');
        }
        $tokens = [];
        $stake = 0;
        foreach ([...$placed, ...$bets] as $bet) {
            $targets = $bet['targets'];
            sort($targets);
            $field = $bet['type'] . '|' . ($bet['value'] ?? '') . '|' . implode(',', $targets);
            $tokens[$field] = ($tokens[$field] ?? 0) + $bet['tokens'];
            $stake += $bet['stake'];
            if ($tokens[$field] > RouletteGame::MAX_TOKENS) {
                throw new HttpException(400, 'Maximum chips reached for one field.');
            }
        }
        if ($stake > self::MAX_ROUND_STAKE) {
            throw new HttpException(400, sprintf('The most one player can stake in a round is %s credits.', number_format(self::MAX_ROUND_STAKE)));
        }
    }

    /**
     * A stored bet as RouletteGame pays it: checked again with its wheel, which gives it its odds.
     *
     * @param StoredBet $stored
     * @param list<string> $wheel
     * @return Bet
     */
    private static function bet(array $stored, array $wheel): array
    {
        // A zone of the French racetrack was sent, and is read again, as the sector with its name.
        $item = ['type' => $stored['type'] === 'zone' ? 'sector' : $stored['type'], 'key' => 'stored', 'tokens' => $stored['tokens'], 'multiplier' => $stored['chip'], 'targets' => $stored['targets']];
        $bet = RouletteGame::bets([$stored['value'] === null ? $item : $item + ['value' => $stored['value']]], $wheel)[0];
        if ($bet['stake'] !== $stored['stake']) {
            throw new \RuntimeException("Bet {$stored['id']} does not cost what was taken for it");
        }

        return $bet;
    }

    /**
     * @param StoredBet $bet
     * @return array{type: string, value: string|null, targets: list<string>, tokens: int, chip: int, stake: int} a bet as its player sees it
     */
    private static function shown(array $bet): array
    {
        return ['type' => $bet['type'], 'value' => $bet['value'], 'targets' => $bet['targets'], 'tokens' => $bet['tokens'], 'chip' => $bet['chip'], 'stake' => $bet['stake']];
    }

    /** The table's place in the hall (RoomClock shifts each table by it). */
    private static function index(string $table): int
    {
        $index = array_search($table, array_keys(RouletteGame::TABLES), true);

        return is_int($index) ? $index : throw new HttpException(404, 'No such table.');
    }

    /** @return list<string> the wheel of a table of the hall */
    private static function wheel(string $table): array
    {
        return RouletteGame::wheel(RouletteGame::TABLES[$table] ?? throw new HttpException(404, 'No such table.'));
    }
}
