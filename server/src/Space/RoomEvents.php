<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Live\Hub;

/**
 * What the Roulette Room tells the pages in the hall through the live hub (docs/roulette-room.md): every event is
 * one line of JSON with its kind in "e" (sit, stand, bets, clear, result, pos). No event carries a balance. One more,
 * logout, is for the server alone: it ends that account's streams and is passed on to no page.
 *
 * @phpstan-type ToldBet array{type: string, value: string|null, targets: list<string>, tokens: int, chip: int}
 */
final class RoomEvents
{
    /** What the bets of one message may take of the hub's 2000 bytes: the rest is for the event around them. */
    private const int BETS_BYTES = 1800;

    /**
     * An event as the line the hub passes on. JSON writes a line break inside a text as \n, so whatever a name
     * holds, the event stays one line of the stream.
     *
     * @param array<string, mixed> $event
     */
    public static function line(array $event): string
    {
        $line = json_encode($event, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        assert(strpbrk($line, "\r\n") === false && strlen($line) <= Hub::MAX_MESSAGE_BYTES, 'one line the hub takes');

        return $line;
    }

    /**
     * The bets a seat just placed, as one event or, when they are many, as several the hub takes.
     *
     * @param list<ToldBet> $bets
     * @return list<array{e: 'bets', table: string, seat: int, id: int, round_no: int, bets: list<ToldBet>}>
     */
    public static function bets(string $table, int $seat, int $userId, int $roundNo, array $bets): array
    {
        assert($seat >= 0 && count($bets) <= RoomRoulette::MAX_REQUEST_BETS, 'the bets of one request');
        $events = [];
        $chunk = [];
        $bytes = 0;
        foreach ($bets as $bet) {
            $size = strlen(json_encode($bet, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)) + 1;
            if ($chunk !== [] && $bytes + $size > self::BETS_BYTES) {
                $events[] = ['e' => 'bets', 'table' => $table, 'seat' => $seat, 'id' => $userId, 'round_no' => $roundNo, 'bets' => $chunk];
                $chunk = [];
                $bytes = 0;
            }
            $chunk[] = $bet;
            $bytes += $size;
        }
        if ($chunk !== []) {
            $events[] = ['e' => 'bets', 'table' => $table, 'seat' => $seat, 'id' => $userId, 'round_no' => $roundNo, 'bets' => $chunk];
        }

        return $events;
    }

    /** @return array{e: 'logout', id: int} the account logged out: its streams end */
    public static function logout(int $userId): array
    {
        assert($userId > 0, 'an account');

        return ['e' => 'logout', 'id' => $userId];
    }

    /** Whether this line of the hub ends the stream of the account: it logged out (in any of its sessions). */
    public static function endsStreamOf(string $hubLine, int $userId): bool
    {
        assert($userId > 0, 'an account');

        return trim($hubLine) === 'data: ' . self::line(self::logout($userId));
    }

    /**
     * What a page's stream gets for one line of the hub: an event of the hall as it is, nothing for the empty line
     * that ends it, and a ping for everything else (the hub's own ping: writing is how PHP notices a page that left).
     */
    public static function relay(string $hubLine): string
    {
        $line = trim($hubLine);
        assert(strpbrk($line, "\r\n") === false, 'fgets() gives one line');

        return match (true) {
            $line === '' => '',
            str_starts_with($line, 'data: {"e":"logout"') => ": ping\n\n",
            str_starts_with($line, 'data: {') => $line . "\n\n",
            default => ": ping\n\n",
        };
    }
}
