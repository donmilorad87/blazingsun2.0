# Roulette Room — server API

The multiplayer roulette hall: 4 tables, 8 seats each, the same clock-driven rounds for everybody. The server decides
everything (phase, result, what a bet costs and pays); the page only asks. Code: `server/src/Space/RoomClock.php`
(the clock), `server/src/Space/RoomRoulette.php` (rounds and money), `server/src/Models/RoomRouletteStore.php` (SQL),
`server/src/Controllers/RouletteRoomController.php` (HTTP), migration `011_create_roulette_room.sql`.
Tests: `npm run test:groups -- roulette-room`.

Not built yet (card #15): `POST sit`, `POST stand`, `POST move`, `GET events` (SSE) and hub events with a payload.
Until then a seat exists only as a row in `room_roulette_seats`, and the hub only says "the hall changed".

## Tables and clock

| index | `key` | `wheel` | pockets |
|---|---|---|---|
| 0 | `american` | `american` | 0, 00, 1–36 |
| 1 | `french` | `french` | 0, 1–36 |
| 2 | `triple-zero` | `triple` | 0, 00, 000, 1–36 |
| 3 | `mini` | `mini` | 0, 1–12 |

The order is `RouletteGame::TABLES`. A round lasts 145 s; table *i* runs 30 s after table *i − 1*.
With `t` = seconds into the round (`round_no = floor((now − EPOCH − i·30) / 145)`, `EPOCH = 1700000000`):

| `t` | `phase` | bets |
|---|---|---|
| 0 – 114 | `betting` | open |
| 114 – 119 | `warning` ("ball in 5 seconds") | open |
| 119 – 120 | `locked` | closed |
| 120 – 140 | `spinning` (the ball is thrown at 120: `throw_ms`) | closed |
| 140 – 145 | `result` | closed |

The page computes its clock offset from `now_ms` and derives the phases itself from `starts_ms` and `clock`; the
server checks every request against its own time. Numbers are strings (`"0"` and `"00"` are two pockets).

## Endpoints

All under `/api/roulette-room/`, JSON in and out, for the logged-in account (session cookie; `401 {"error"}` without
one). Writes from another origin are refused with 403 (`Sec-Fetch-Site`), as everywhere in this API.
Errors are `{"error": "message"}` with the status below.

### `GET state`

Also settles the rounds that became due (see Settlement).

```json
{
  "now_ms": 1797550000000,
  "clock": {"bet": 120, "warning": 114, "lock": 119, "spin": 20, "rest": 5, "cycle": 145, "shift": 30},
  "limits": {"chips": [1, 2, 5, 10, 20, 30, 50, 100, 200, 500], "max_tokens": 16, "max_round_stake": 100000},
  "tables": [
    {
      "key": "american", "wheel": "american",
      "round_no": 670001, "phase": "betting",
      "starts_ms": 1797549950000, "throw_ms": 1797550070000, "ends_ms": 1797550095000,
      "results": [{"round_no": 670000, "number": "17", "color": "black"}],
      "seats": [{"seat": 0, "username": "player_one", "figure": "astronaut"}]
    }
  ],
  "me": {
    "credits": 99990,
    "seat": {"table": "american", "seat": 0},
    "bets": [{"type": "straight", "value": null, "targets": ["17"], "tokens": 1, "chip": 10, "stake": 10}]
  }
}
```

`tables` always has the four tables in index order. `results`: the last 10, newest first. `seats`: the taken ones.
`me.seat` is `null` without a seat; `me.bets` are the caller's bets in the running round of the table they sit at.

### `POST bets`

Body `{"table": "american", "bets": [bet, …]}`. A bet is what the single-player roulette page sends
(`RouletteGame::bets()`), validated with the table's wheel:

```json
{"type": "straight", "key": "straight-17", "tokens": 1, "multiplier": 10, "targets": ["17"]}
{"type": "color", "key": "color-red", "tokens": 2, "multiplier": 5, "value": "red"}
```

`type`: `straight split street corner line basket column dozen color parity range sector` (no `basket`/`dozen` on
the mini wheel). `multiplier` is the chip's worth (one of `limits.chips`), `tokens` the number of chips, `key` any
name of the field (required, not stored). Outside bets carry `value` (`col1`–`col3`, `1st12 2nd12 3rd12`,
`red black`, `odd even`, `low high`). On the French table a `sector` with `value` `voisins tiers orphelins zero`
is the classic racetrack bet and is stored, and returned, as `type: "zone"`.

The stake is taken from the credits at once. The bets are added to the caller's earlier bets of the round. Answer:

```json
{"round_no": 670001, "credits": 99980, "stake": 20, "bets": [ …all of the caller's bets in this round… ]}
```

| status | when |
|---|---|
| 400 | a bet the rules refuse, more than 100 bets in the request or 500 in the round, more than 16 chips on one field (over all requests), more than 100,000 credits staked in the round, not enough credits |
| 403 | the caller has no (unexpired) seat at this table — the seat is always the caller's own, a `seat` in the body is ignored |
| 404 | no such table |
| 409 | `Bets are closed for this round.` (`t ≥ 119`) |
| 429 | more than 60 `bets` + `bets/clear` requests in a minute |

Nothing is placed and nothing is taken when a request is refused.

### `POST bets/clear`

Body `{"table": "american"}`. Removes the caller's bets of the running round and refunds their stake; only while
bets are open (same 403/404/409/429 as `bets`). Answer `{"round_no": 670001, "credits": 100000, "refunded": 20}`.

### `GET result?table=american&round=670001`

What the round threw, and what it paid the caller. The first request at or after `throw_ms` draws the number
(`random_int`) and settles the round; every other request gets the same number.

```json
{"table": "american", "round_no": 670001, "number": "0", "color": "green", "won": 396, "credits": 100379}
```

`won` is what the caller's bets paid back in total (stakes included), `0` without a winning bet.

| status | when |
|---|---|
| 409 | `The ball has not been thrown yet.` (the running round before `throw_ms`, or a later round) |
| 404 | no such table, or an earlier round nobody watched or bet on |
| 422 | `round` is not a number |

## Money rules

- **Bet:** in one transaction, behind the round's row lock: the clock is read again, the limits are checked over all
  of the player's bets in the round, the stake is debited (`credit_transactions.kind = roulette-room`) and one row
  per bet goes into `room_roulette_bets`.
- **Settlement:** in one transaction, behind the same lock: the number is drawn, each winning bet gets one row in
  `room_roulette_winnings` (stake + payout as `RouletteGame::winnings()`, or half the stake for la partage on the
  mini wheel), each winner gets one credit transaction for the round, and the round gets `result_number`,
  `thrown_at` and `settled_at`. A round that has a number is never settled again.
- **Rounds nobody watched** are settled by the next `GET state` and, every minute, by
  `server/bin/room-roulette-settle.php`, which the hub keepalive cron runs (`scripts/hub-keepalive.sh`).
- A round's row exists once somebody bet on it or asked for its result at the throw.

## Live hub

`bets`, `bets/clear`, a newly drawn result and the settle task publish to the topic
`Hub::topic('roulette-room', 'hall')` (`RouletteRoomController::topic()`). The message carries no data yet: a
listener asks `GET state` again.
