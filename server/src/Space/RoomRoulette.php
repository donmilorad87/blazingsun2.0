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
    /** The most one seat can stake in one round of a table, in credits (one account may play several seats). */
    public const int MAX_ROUND_STAKE = 100_000;

    /** Seats of the hall (of 32) one account may have chips on in rounds that are not settled yet. */
    public const int MAX_HELD_SEATS = 4;

    /** Bets in one request, and bet rows (chips of one worth on one field) of one seat in one round. */
    public const int MAX_REQUEST_BETS = 100;
    public const int MAX_ROUND_BETS = 500;

    /** credit_transactions.kind of everything the room takes and pays. */
    public const string CREDIT_KIND = 'roulette-room';

    /** Results of a table that the hall shows. */
    private const int RESULTS = 10;

    /**
     * Bet rows the state lists at most, over the four tables: 8 seats with chips on 60 fields each, at every table.
     * shortcut: beyond it the newest chips of other seats are missing from a state (logged; the events still tell
     * them, and the caller's own are always complete); list them per table when a full hall bets wider than that.
     */
    public const int HALL_BETS = 2000;

    /** Settled rounds are kept this long; then they go with their bets, FORGET_BATCH at a time (see forgetOld()). */
    public const int KEEP_DAYS = 30;
    public const int FORGET_BATCH = 50;
    public const int FORGET_BATCHES = 4;

    /** Rounds of one batch of settleDue(): what one request settles for others at most. */
    public const int SETTLE_BATCH = 20;

    /** The clock's constants as the pages get them, in seconds. */
    private const array CLOCK = ['bet' => RoomClock::BET_SEC, 'warning' => RoomClock::WARNING_SEC, 'lock' => RoomClock::LOCK_SEC, 'spin' => RoomClock::SPIN_SEC, 'rest' => RoomClock::REST_SEC, 'cycle' => RoomClock::CYCLE_SEC, 'shift' => RoomClock::SHIFT_SEC];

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
     * clock's constants, every table's round, last results, seats and chips, and the caller's credits, seat and bets
     * (of every table's running round, each with the table and seat it was placed from).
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
        $moments = self::moments($now);
        // One query for the chips of the whole hall; the caller's own bets are among them.
        $rounds = array_map(static fn (string $table, array $moment): array => [$table, $moment['round_no']], array_keys(RouletteGame::TABLES), $moments);
        $placed = $this->store->hallBets($rounds, self::HALL_BETS);
        $cut = count($placed) === self::HALL_BETS;
        if ($cut) {
            error_log(sprintf('[roulette-room] the state lists only the first %d bets of the running rounds', self::HALL_BETS));
        }
        // The list was cut: the caller's own bets are asked for by themselves.
        // shortcut: at most HALL_BETS of them (500 rows a seat, so 4 full seats); list them per seat if anyone plays more.
        $bets = $cut ? $this->store->hallBets($rounds, self::HALL_BETS, $user['id']) : array_values(array_filter($placed, static fn (array $bet): bool => $bet['user_id'] === $user['id']));
        $tables = [];
        foreach ($this->rounds($moments) as $round) {
            $table = $round['key'];
            $tables[] = $round + [
                'seats' => array_values(array_map(
                    static fn (array $seat): array => ['seat' => $seat['seat'], 'id' => $seat['id'], 'username' => $seat['username'], 'figure' => $seat['figure']],
                    array_filter($seats, static fn (array $seat): bool => $seat['table'] === $table),
                )),
                'bets' => self::chips($table, $round['round_no'], $placed),
            ];
        }

        return [
            'now_ms' => $now,
            'clock' => self::CLOCK,
            'limits' => ['chips' => RouletteGame::CHIPS, 'max_tokens' => RouletteGame::MAX_TOKENS, 'max_round_stake' => self::MAX_ROUND_STAKE],
            'tables' => $tables,
            // Read again: settling may just have paid the caller.
            'me' => ['id' => $user['id'], 'credits' => $this->users->byId($user['id'])['credits'] ?? $user['credits'], 'seat' => $mine, 'bets' => array_map(static fn (array $bet): array => ['table' => $bet['table'], 'seat' => $bet['seat']] + self::shown($bet), $bets)],
        ];
    }

    /**
     * What anybody may see of the hall, logged in or not (GET public): the server time, the clock's constants and
     * every table's round and last results. Nobody's name, seat, chips or credits, and it settles nothing: a
     * round's number is here once a player's request or the cron drew it.
     *
     * @return array{now_ms: int, clock: array<string, int>, tables: list<array<string, mixed>>}
     */
    public function feed(): array
    {
        $now = ($this->nowMs)();

        return ['now_ms' => $now, 'clock' => self::CLOCK, 'tables' => $this->rounds(self::moments($now))];
    }

    /**
     * @return list<array{round_no: int, phase: string, t_ms: int, starts_ms: int, throw_ms: int, ends_ms: int}> where each table's clock stands, in the tables' order
     */
    private static function moments(int $now): array
    {
        return array_map(static fn (int $index): array => RoomClock::at($index, $now), array_keys(array_keys(RouletteGame::TABLES)));
    }

    /**
     * Every table's running round and its last results, in the tables' order.
     *
     * @param list<array{round_no: int, phase: string, starts_ms: int, throw_ms: int, ends_ms: int}> $moments
     * @return list<array{key: string, wheel: string, round_no: int, phase: string, starts_ms: int, throw_ms: int, ends_ms: int, results: list<array{round_no: int, number: string, color: string}>}>
     */
    private function rounds(array $moments): array
    {
        assert(count($moments) === count(RouletteGame::TABLES), 'a moment per table');
        $results = $this->store->results(array_keys(RouletteGame::TABLES), self::RESULTS);
        $rounds = [];
        foreach (array_keys(RouletteGame::TABLES) as $index => $table) {
            $moment = $moments[$index];
            $rounds[] = [
                'key' => $table,
                'wheel' => RouletteGame::TABLES[$table],
                'round_no' => $moment['round_no'],
                'phase' => $moment['phase'],
                'starts_ms' => $moment['starts_ms'],
                'throw_ms' => $moment['throw_ms'],
                'ends_ms' => $moment['ends_ms'],
                'results' => array_map(static fn (array $result): array => $result + ['color' => RouletteGame::color($result['number'], self::wheel($table))], $results[$table]),
            ];
        }

        return $rounds;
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
     * Places bets on the running round from the seat the caller sits at, and takes their stake at once.
     *
     * @param User $user
     * @param mixed $raw the bets as the roulette's page sends them (RouletteGame::bets())
     * @return array{round_no: int, credits: int, stake: int, bets: list<array<string, mixed>>} stake, bets: all of the caller's in this round at this seat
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
            $this->lockSeat($user['id'], $table, $seat);
            $placed = $this->store->bets($roundId, [$user['id'], $seat]);
            // A seat with chips stays its owner's until the round is settled: one account must not hold the whole hall.
            if ($placed === [] && $this->store->heldSeats($user['id']) >= self::MAX_HELD_SEATS) {
                throw new HttpException(400, sprintf('You can have chips on at most %d seats at once.', self::MAX_HELD_SEATS));
            }
            self::checkLimits($placed, $bets);
            $note = sprintf('Roulette Room: staked %s at %s, round %d', number_format($stake), $table, $roundNo);
            $credits = $this->users->changeCredits($user['id'], self::CREDIT_KIND, $stake, 0, $note, Accounts::CREDIT_CAP) ?? throw new HttpException(400, 'Not enough credits for this bet.');
            foreach ($bets as $bet) {
                $this->store->addBet($roundId, $user['id'], $seat, $bet);
            }
            $all = $this->store->bets($roundId, [$user['id'], $seat]);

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
     * Takes the caller's bets of the seat they sit at off the running round and gives their stake back; only while
     * bets are open. What they placed from another seat stays there.
     *
     * @param User $user
     * @return array{round_no: int, credits: int, refunded: int}
     */
    public function clearBets(array $user, string $table): array
    {
        self::wheel($table);
        [$seat, $roundNo, $roundId] = $this->seatAndRound($user['id'], $table);

        $answer = $this->store->transaction(function () use ($user, $table, $seat, $roundNo, $roundId): array {
            $this->lockOpenRound($table, $roundNo, $roundId);
            $this->lockSeat($user['id'], $table, $seat);
            $refund = $this->store->clearBets($roundId, $user['id'], $seat);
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
     * @return array{table: string, round_no: int, number: string, color: string, won: int, seats: list<array{seat: int, won: int}>, credits: int, drawn: bool} seats: what each seat won; drawn: this call drew the number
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
        $seats = $this->store->won($roundId, $user['id']);

        return [
            'table' => $table,
            'round_no' => $roundNo,
            'number' => $settled['number'],
            'color' => RouletteGame::color($settled['number'], $wheel),
            'won' => array_sum(array_column($seats, 'won')),
            'seats' => $seats,
            'credits' => $this->users->byId($user['id'])['credits'] ?? $user['credits'],
            'drawn' => $settled['drawn'],
        ];
    }

    /**
     * Settles the rounds whose ball was thrown while nobody asked for the result: called by every request for the
     * state (one batch) and, every minute, by bin/room-roulette-settle.php (a few). Returns how many it settled.
     * A round that cannot be settled (its transaction was undone: nothing drawn, nothing paid) is logged and stays
     * open for the next run; the rounds behind it are settled all the same, and the batches go on past it.
     */
    public function settleDue(int $batches = 1): int
    {
        assert($batches > 0, 'a bounded number of batches');
        $now = ($this->nowMs)();
        $settled = 0;
        $afterId = 0;
        for ($batch = 0; $batch < $batches; $batch++) {
            // Oldest first; the only rounds that are not due yet are the tables' running ones, the newest.
            $rounds = $this->store->openRounds($afterId, self::SETTLE_BATCH);
            foreach ($rounds as $round) {
                $afterId = $round['id'];
                if ($now < RoomClock::throwMs(self::index($round['table']), $round['round_no'])) {
                    continue;
                }
                try {
                    $settled += (int) $this->settle($round['table'], $round['round_no'], $round['id'])['drawn'];
                } catch (\Throwable $error) {
                    // The class and place only: an SQL error's message can quote the data it was working on.
                    error_log(sprintf('[roulette-room] round %d of %s could not be settled: %s in %s:%d', $round['round_no'], $round['table'], $error::class, $error->getFile(), $error->getLine()));
                }
            }
            if (count($rounds) < self::SETTLE_BATCH) {
                break;
            }
        }

        return $settled;
    }

    /**
     * Forgets the rounds that were settled more than KEEP_DAYS days ago, and their bets: called every minute by
     * bin/room-roulette-settle.php, a few small batches a run. What they paid stays (room_roulette_winnings, with
     * the table, round and number written out), and so does every credit transaction. Returns how many rounds went.
     */
    public function forgetOld(): int
    {
        // A deploy runs the cron's new code a moment before it migrates, and a migration can stop halfway.
        if (!$this->store->keepsWinnings()) {
            error_log('[roulette-room] the winnings would not outlive their round: nothing is forgotten until migration 012 has run');

            return 0;
        }
        $forgotten = 0;
        for ($batch = 0; $batch < self::FORGET_BATCHES; $batch++) {
            $gone = $this->store->forgetRounds(self::KEEP_DAYS, self::FORGET_BATCH);
            $forgotten += $gone;
            if ($gone < self::FORGET_BATCH) {
                break;
            }
        }

        return $forgotten;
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
                    $this->store->addWinning(['id' => $roundId, 'table' => $table, 'round_no' => $roundNo, 'number' => $number], $stored['id'], $stored['user_id'], $amount);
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
     * The seat is still the caller's, and stays so until the transaction ends: standing up waits for it, so nobody
     * else sits down between the check and the chips (RoomHall::sit then sees them).
     */
    private function lockSeat(int $userId, string $table, int $seat): void
    {
        if ($this->store->seat($userId, intdiv(($this->nowMs)(), 1000), true) !== ['table' => $table, 'seat' => $seat]) {
            throw new HttpException(403, 'Take a seat at this table first.');
        }
    }

    /**
     * The limits of one seat in one round, over all of the requests that placed bets from it: chips on one field
     * (whatever the page calls the field and whatever the chips are worth), the number of bet rows and the total stake.
     *
     * @param list<StoredBet> $placed the seat's
     * @param list<Bet> $bets what is asked for now, from that seat
     */
    private static function checkLimits(array $placed, array $bets): void
    {
        $tokens = [];
        $rows = [];
        $stake = 0;
        foreach ([...$placed, ...$bets] as $bet) {
            $field = RoomRouletteStore::field($bet['type'], $bet['value'], $bet['targets']);
            $tokens[$field] = ($tokens[$field] ?? 0) + $bet['tokens'];
            $rows[($bet['chip'] ?? $bet['multiplier']) . '|' . $field] = true;
            $stake += $bet['stake'];
            if ($tokens[$field] > RouletteGame::MAX_TOKENS) {
                throw new HttpException(400, 'Maximum chips reached for one field.');
            }
        }
        if (count($rows) > self::MAX_ROUND_BETS) {
            throw new HttpException(400, 'Too many bets in this round.');
        }
        if ($stake > self::MAX_ROUND_STAKE) {
            throw new HttpException(400, sprintf('The most one seat can stake in a round is %s credits.', number_format(self::MAX_ROUND_STAKE)));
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
