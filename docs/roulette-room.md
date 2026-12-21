# Roulette Room — server API

The multiplayer roulette hall: 4 tables, 8 seats each, the same clock-driven rounds for everybody. The server decides
everything (phase, result, what a bet costs and pays); the page only asks. Code: `server/src/Space/RoomClock.php`
(the clock), `server/src/Space/RoomRoulette.php` (rounds and money), `server/src/Space/RoomHall.php` (seats and
positions), `server/src/Space/RoomEvents.php` (the live events), `server/src/Models/RoomRouletteStore.php` (SQL),
`server/src/Controllers/RouletteRoomController.php` (HTTP), migrations `011_create_roulette_room.sql` and
`012_roulette_room_retention.sql`.
Tests: `npm run test:groups -- roulette-room`.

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

## The rooms

The hall is the first of six rooms (and a hidden seventh) (`src/room/roomData.js` `ROOMS`, `RoomHall::ROOMS`; metres, x right, z towards
the viewer, all 6.5 m high, ceilings in tiers down to 5.3 m). Models only: nothing is played outside the roulette room yet.

| key | name | x | z | doors (3 m × 2.8 m, mahogany frames) | counter |
|---|---|---|---|---|---|
| `roulette` | Roulette Room | −22 … 22 | −16 … 16 | z = −16 at x = 0 → tombola; z = 16 at x = 0 → cards; x = 22 at z = −4 → games | east wall, 5 m, 1 man |
| `tombola` | Tombola & Computers | −22 … 22 | −56 … −16 | x = 22 at z = −42 → lobby | west wall, 9 m, 3 women |
| `sports` | Sports Betting | 22 … 46 | 16 … 46 | z = 16 at x = 34 → games; x = 22 at z = 31 → cards | east wall (opposite the card room's door), 7 m, 2 women |
| `cards` | Card Games | −22 … 22 | 16 … 46 | x = 22 at z = 31 → sports | north wall, 5 m, 1 man |
| `lobby` | Lobby | 22 … 46 | −56 … −16 | x = 22 at z = −42 → tombola; z = −16 at x = 34 → games | none (sofas, chandeliers) |
| `games` | Game Room | 22 … 46 | −16 … 16 | x = 22 at z = −4 → roulette; z = −16 → lobby; z = 16 → sports (both at x = 34) | none (6 chess, 4 domino, 4 jamb tables, bookcases) |
| `duct` | Ventilation duct (0.8 m high, `crawl`) | −44 … −22 | 30.5 … 31.5 | grilles (0.8 × 0.7 m) at x = −22 → cards and x = −44 → secret | none |
| `secret` | Secret Room | −54 … −44 | 25 … 37 | through the duct only | none (a private poker table, a safe, sofas) |

**The duct and the secret room.** A grille low in the card room's west wall opens into a steel duct 22 m long and
0.8 m high that leads to a hidden room with a private poker table and a safe. Only a crawling figure gets in: the pose
`crawl` (Ctrl and Alt held, or the Crawl button on a touch screen; Ctrl alone crouches) lets the walk pass the grilles
(`CRAWL_FLOOR` leaves out their `grille` colliders), in the duct one can only crawl, a peer's move into the duct
without `crawl` is put back on the nearest floor (`intoRooms( …, crawling )`), and the server takes a position in a
duct (`RoomHall::DUCTS`) only with the pose `crawl` (422 otherwise). The free camera of a visitor stays out.

The doors make a ring: roulette → tombola → lobby → games → sports → cards → roulette, and the game room has a door to
the roulette room too (its counter moved 2.5 m south for it). Entering the sports room from the card room one faces
east: the counter is ahead, the game room's door on the left (north).

The server takes a position on the floor of any room (the rectangles, their lines included) and refuses one off them; the walls, the doors and the counters are the page's colliders (`COLLIDERS`: circles and boxes), so a figure
goes from room to room only through a door. `state.hall.rooms` lists the rectangles as `[min x, max x, min z, max z]`.
The page draws a room only when the camera is in it or sees it through a door (`roomsSeen`), each room's static
shapes merged into one mesh: one draw call per material per room. The furniture (`src/room/roomFurniture.js`
`FURNITURE`, built by `roomProps.js`): 25 slot machines in the roulette room; 45 computer desks (three blocks of 3 × 5), the tombola drum and
its number board in the tombola room; 8 televisions and 8 low tables with four chairs each in sports; six seating groups (two sofas over a coffee table) under five chandeliers in the lobby; 3 blackjack, 3 poker and a craps
table in cards; palms by the doors and in the corners, smaller plants by the walls. Every piece on the floor is a box
of its `FOOTPRINT` in `FLOOR`, the colliders a walker goes round.

**Lights and shadows** (`src/room/roomShadows.js`). Every room has its lights in `ROOM_LIGHTS` (`roomRooms.js`): the
signs over the roulettes, the card room's chandeliers, one light in the middle of every coffer's cove, and the wall
sconces. What stands in a room (`roomOccluders`: the roulettes and stools as cylinders, counters, workers and furniture
as boxes, plants' leaves half see-through) casts shadows from all of them, baked once when the page builds the rooms:
the floor gets a map of its brightness (10 cm a texel, soft edges, darker close round everything's foot), every other
corner under the props' height its paint darkened. The people cast theirs on the floor of the eye's room in every
picture, from the two strongest casting lights near the camera (signs, chandeliers, or coves where a room has neither),
each drawn from its light looking down into one channel of a map; the second light fades out as a third comes as close,
so shadows do not jump. The step down of slow frames takes the map from 1024 to 512 texels and one light, then leaves
only the soft blob at everybody's feet (`QUALITY` in `RoomRenderer.js`).

## Endpoints

All under `/api/roulette-room/`, JSON in and out, for the logged-in account (session cookie; `401 {"error"}` without
one), except [`GET public`](#get-public), which anybody may ask. Writes from another origin are refused with 403 (`Sec-Fetch-Site`), as everywhere in this API.
Errors are `{"error": "message"}` with the status below.

### `GET state`

Also settles the rounds that became due (see Settlement). 429: more than 120 `state` + `result` requests of the
account in a minute.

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
      "seats": [{"seat": 0, "id": 12, "username": "player_one", "figure": "male"}],
      "bets": [{"e": "bets", "table": "american", "seat": 0, "id": 12, "round_no": 670001,
                "bets": [{"type": "straight", "value": null, "targets": ["17"], "tokens": 1, "chip": 10}]}]
    }
  ],
  "me": {
    "id": 12,
    "credits": 99990,
    "seat": {"table": "american", "seat": 0},
    "bets": [{"table": "american", "seat": 0, "type": "straight", "value": null, "targets": ["17"], "tokens": 1, "chip": 10, "stake": 10}]
  },
  "hall": {
    "min_x": -22, "max_x": 22, "min_z": -16, "max_z": 16,
    "seats": 8, "figures": ["male", "female"], "seat_ttl": 30, "heartbeat": 5, "moves_per_sec": 5, "max_people": 20
  }
}
```

`tables` always has the four tables in index order. `results`: the last 10, newest first. `seats`: the taken ones.
`me.seat` is `null` without a seat; `me.bets` are the caller's bets in the running rounds of every table, each with
the `table` and `seat` it was placed from (also after standing up). **A bet belongs to its seat**: one account may
have chips on several seats in one round (it sits at one at a time and bets only from that one); they stay and are
settled on the seat they were placed from, and a page draws each on its own seat's board.
`id` is the account's id: the same number the live events carry (`me.id` tells a page which events are its own).
`bets`: the chips on the table in its running round, one entry per seat and account, each exactly a `bets` event
of the [live events](#live-events) (a page hands them to the code that takes the event): everything that seat
placed in the round, with the seat the chips were placed from (they stay there when their owner stands up).
Never a stake or a balance: only `me` carries money, and only the caller's.

**Chips are merged** (since migration 012), here, in `me.bets` and in the answer of `POST bets`: a seat's chips of
one worth on one field are **one bet** whose `tokens` (and `stake`) are their sum, however many requests placed
them; chips of another worth on the same field are a second bet beside it. The bets come in the order their field
first got chips. The state is bounded: at most 2,000 bets over the four tables (`RoomRoulette::HALL_BETS`; beyond
that the newest chips of other seats are left out and the server logs it), and `me.bets` is always complete.
`hall`: the floor in metres (centred on 0, as `src/room/roomData.js` draws it) and the limits of the seats and moves
below. The state does not list who walks in the hall: a page learns that from the events (everybody's `pos`
arrives within `heartbeat` seconds).

### `POST bets`

Body `{"table": "american", "bets": [bet, …]}`. A bet is what the single-player roulette page sends
(`RouletteGame::bets()`), validated with the table's wheel:

```json
{"type": "straight", "key": "straight-17", "tokens": 1, "multiplier": 10, "targets": ["17"]}
{"type": "color", "key": "color-red", "tokens": 2, "multiplier": 5, "value": "red"}
```

`type`: `straight split street corner line basket column dozen color parity range sector` (no `basket`/`dozen` on
the mini wheel). `multiplier` is the chip's worth (one of `limits.chips`), `tokens` the number of chips, `key` any
name of the field (required, not stored). Only outside bets and the French zones are read by a `value`: on any other
bet a `value` is ignored and comes back as `null`. Outside bets carry `value` (`col1`–`col3`, `1st12 2nd12 3rd12`,
`red black`, `odd even`, `low high`). On the French table a `sector` with `value` `voisins tiers orphelins zero`
is the classic racetrack bet and is stored, and returned, as `type: "zone"`.

The stake is taken from the credits at once. The chips are added to the caller's earlier ones of the round: more
chips of the same worth on a field make that bet bigger (see "Chips are merged" above), they do not make a new one.
Answer:

```json
{"round_no": 670001, "credits": 99980, "stake": 20, "bets": [ …all of the caller's bets in this round from this seat… ]}
```

| status | when |
|---|---|
| 400 | a bet the rules refuse, more than 100 bets in the request or 500 different bets (field and chip worth) of the seat in the round, more than 16 chips on one field of the seat (over all requests and chip worths), more than 100,000 credits staked from the seat in the round, chips on a 5th seat while the account has chips on 4 seats of unsettled rounds (`You can have chips on at most 4 seats at once.`), not enough credits (the account's, over all seats) |
| 403 | the caller has no (unexpired) seat at this table — the seat is always the caller's own, a `seat` in the body is ignored |
| 404 | no such table |
| 409 | `Bets are closed for this round.` (`t ≥ 119`) |
| 429 | more than 60 `bets` + `bets/clear` requests in a minute |

Nothing is placed and nothing is taken when a request is refused.

### `POST bets/clear`

Body `{"table": "american"}`. Removes the caller's bets of the running round **from the seat they sit at** (their
chips on other seats stay) and refunds their stake; only while bets are open (same 403/404/409/429 as `bets`). Answer `{"round_no": 670001, "credits": 100000, "refunded": 20}`.

### `GET result?table=american&round=670001`

What the round threw, and what it paid the caller. The first request at or after `throw_ms` draws the number
(`random_int`) and settles the round; every other request gets the same number.

```json
{"table": "american", "round_no": 670001, "number": "0", "color": "green", "won": 396, "seats": [{"seat": 0, "won": 396}], "credits": 100379}
```

`won` is what the caller's bets paid back in total (stakes included), `0` without a winning bet; `seats` splits it
by the seat the winning chips lay at (only seats that won).

| status | when |
|---|---|
| 409 | `The ball has not been thrown yet.` (the running round before `throw_ms`, or a later round) |
| 404 | no such table, or an earlier round nobody watched or bet on, or one that was settled more than 30 days ago (see Money rules) |
| 422 | `round` is not a number |
| 429 | more than 120 `state` + `result` requests in a minute |

### `GET public`

For anybody, logged in or not: the clocks and the last results, so a visitor's page can show the wheels turn and
land. No session is read, nothing is settled, and nothing of any account is in it (no names, seats, chips, credits).

```json
{
  "now_ms": 1797550000000,
  "clock": {"bet": 120, "warning": 114, "lock": 119, "spin": 20, "rest": 5, "cycle": 145, "shift": 30},
  "tables": [
    {"key": "american", "wheel": "american", "round_no": 670001, "phase": "betting",
     "starts_ms": 1797549950000, "throw_ms": 1797550070000, "ends_ms": 1797550095000,
     "results": [{"round_no": 670000, "number": "17", "color": "black"}]}
  ]
}
```

The fields are those of `GET state` (the four tables in index order, the last 10 results, newest first). The answer
carries `Cache-Control: public, max-age=2`. How a page uses it:

- It asks **once when it opens** and then **once per table and round**, a moment after that table's `throw_ms`
  (about every 36 s in all): the clock needs no asking, a page derives every phase from `now_ms`, `starts_ms` and `clock`.
- A round has a number only if somebody played or watched it: the number is drawn by a logged-in player's
  `GET result` at the throw, or by the cron within a minute, never by this request. `results[0].round_no` tells
  whether the round that was just thrown is there yet; if not, the page asks again a few seconds later, or lets the
  wheel turn without landing. As for the players' pages, nothing of a result is shown before `throw_ms + spin`.
- No stream: a visitor never holds a PHP process (`GET events` stays for logged-in accounts).

| status | when |
|---|---|
| 429 | more than 30 requests in a minute from one address |

### `POST sit`

Body `{"table": "american", "seat": 3, "figure": "male"}`: `seat` 0–7 (a number), `figure` `male` or `female`.
Takes the seat if it is free. Answer `{"table": "american", "seat": 3, "figure": "male", "expires_in": 30}`, and the
hall hears `sit`. Sitting down again on one's own seat is fine (200, nothing is told).

A seat lives for 30 s after its owner's last heartbeat (`POST move`, below); then it is free again without an event:
the state no longer lists it, and a page drops a seated player it has not heard a `pos` from for 30 s.

| status | when |
|---|---|
| 404 | no such table |
| 409 | `This seat is taken.` — of two requests for one seat exactly one wins (the table's primary key decides) |
| 409 | `Stand up from your seat first.` — an account has one seat in the hall |
| 409 | `This seat holds another player's chips until their round is settled.` — a seat with another account's chips of an unsettled round stays theirs (sitting down settles due rounds first) |
| 422 | `seat` or `figure` is not one of the above |
| 429 | more than 60 `sit` + `stand` + `bets` + `bets/clear` requests in a minute |

### `POST stand`

No body. Frees the caller's seat; answer `{"ok": true}` (also without a seat), and the hall hears `stand`.
**Bets on the running round stay**: they were paid for, and they are settled with the round like every other bet.
Without a seat they cannot be cleared (`bets/clear` answers 403), and the same holds for a seat that expired; sitting
down at that seat again (it stays the owner's until the round is settled) makes them clearable again.

### `POST move`

Body `{"x": 1.25, "z": -3.5, "dir": 1.57, "figure": "female", "pose": "run"}`: where the caller's figure stands
(metres, on the floor of one of `hall.rooms`, see [The rooms](#the-rooms)), where it looks (radians, −π to π) and what it does: `pose` is `stand`, `run`, `crouch` or
`jump` (`RoomHall::POSES`, as `src/room/roomWalk.js` has them; a page plays a jump's arc itself, the height is never
sent). `figure` and `pose` are optional (`male`, `stand` when missing). Nothing is stored in the database: the
position is checked, rounded to the centimetre and told to the hall as `pos`. **A move goes no further than a run
carries, and through the doors**: from the session's last move it is walked along the shortest way whose legs
cross the rooms' walls only through their openings (`RoomHall::DOORS`, the duct's grilles included), and cut to
`MAX_PACE` (7 m/s; a run is 6.4) times the time since, at most `PACE_MS` (1 s: standing still saves up no way for a
leap), plus `PACE_SLACK` (1.5 m, for requests that bunch up on the way). Ending on a wall's line outside an opening, or
cut short in the duct by a figure that does not crawl (unless it was in the duct already), it stays where it was. The
spots a view's button puts one on (each room's entry, each table's front) and the entrance (x −3 to 3 at z = 13) are
taken where they are, from anywhere: a leap there is seen as a leap. Any other first move of a session is walked from
the entrance. Answer `{"ok": true, "seated": true}`;
`seated: false` tells a page that thought it sat that its seat is gone.

A page sends it while its figure moves, at most 5 times a second, and **every 5 seconds when it stands or sits
still**: this is the caller's presence in the hall and the heartbeat that keeps their seat (the seat's row is
written once in 10 s, however many moves come; nothing else is written).

| status | when |
|---|---|
| 422 | `Invalid position.` — a coordinate that is not a number or a point on no room's floor, a `dir` beyond ±3.15; `Invalid figure.`; `Invalid pose.` |
| 429 | more than 6 moves within a second in this session (refused and bad moves count) — the move is dropped, send the next one |

A position can only ever be the sender's own: the event carries the id and name of the session's account.

### `GET events`

The hall's live stream (server-sent events, `EventSource`). Every `data:` line is one event of the list under
[Live events](#live-events), exactly as it happened and in the order it happened; a comment line (`: ping`) comes
every two seconds. One answer stays open for 240 s, then the browser opens the next one by itself (`retry: 1000`).
It ends sooner when the account logs out (in any of its sessions): the logout is told to the hall's topic as
`{"e":"logout","id":…}`, which ends that account's streams and reaches no page (it is passed on as a ping).

The stream keeps nothing and replays nothing: a page **opens the stream first, then asks `GET state`**, and asks
`state` again after every reconnect (events of the gap are lost otherwise).

| status | when |
|---|---|
| 401 | not logged in |
| 409 | `The hall is full.` — 20 streams are open, or this account holds 2 already (each tab is one; `RoomHall::MAX_STREAMS`) |
| 503 | `The live hub is not running.` — the page asks `GET state` now and then instead (every few seconds), and tries the stream again later |

`EventSource` does not show the status of a refused stream: a page that needs to tell "full" from "down" asks with
`fetch` once, or simply falls back to asking `state`.

## Moves peer to peer

Where the figures walk also goes straight from page to page over WebRTC data channels (`src/room/RoomMesh.js`),
which take far more moves than the hub (20 a second, a heartbeat every second when still) and drop a late move
instead of waiting for it. Nothing else does: seats, bets, money and results only ever go through the endpoints
above. The server introduces the pages to each other (the signalling of the video chat: `src/chat/PeerMesh.js`,
`src/chat/Signaling.js`, room files of `ChatRooms` kind `hall`) and hands out the ICE servers
(`RoomMeshController`, `IceServers`).

| endpoint | what |
|---|---|
| `POST mesh/enter` | joins the mesh: `{"peer": "<16 hex>"}`, this page's peer id (kept in the session). 409 when 20 accounts are in it, or this account is in it from 2 tabs already |
| `GET mesh/poll` | `{"peers": [{"id": "<peer>", "nick": "34"}], "signals": [{"from": "<peer>", "data": "…"}], "messages": []}`: the other accounts' peers (never one's own other tab) with the **account id the server put on them** in `nick`, and the offers/answers waiting for this page (each once). 410: this page is no longer in the mesh (enter again). A page asks every 4 s |
| `POST mesh/signal` | `{"to": "<peer>", "data": "<offer or answer, at most 8000 bytes>"}`: always sent as the caller's own peer. `{"ok": false}` when `to` left a moment ago, 422 for a bad `to` or `data` |
| `POST mesh/leave` | the page is closed |
| `GET ice` | `{"iceServers": [{"urls": ["turn:…"], "username": …, "credential": …}]}` for `RTCPeerConnection`, only for a page of this session that is in the mesh (else 403: `enter` comes first), `[]` without a TURN server (no STUN: the LAN only); with an own TURN server (`webrtc.turn_urls`, `webrtc.turn_secret`: coturn's `use-auth-secret`) one-hour credentials of the TURN REST API (`username` `"<expiry>:<account id>"`, `credential` base64(HMAC-SHA1(secret, username))), which win over Cloudflare; or, with a Cloudflare Realtime TURN key in the config (`webrtc.turn_key_id`, `webrtc.turn_api_token`; the deploy writes them from `TURN_KEY_ID` / `TURN_KEY_API_TOKEN`), credentials minted for this request that last an hour (`IceServers::TTL_SEC`). The API token never leaves the server; when Cloudflare fails the answer is `[]` and the cause is logged. `Cache-Control: no-store` |

All of them need the login (401) and are limited per account and minute (429): `enter` 10, `poll` 40, `signal`
120, `ice` 10 (`RoomMeshController::LIMITS`). A page may have at most 20 offers or answers waiting for the others
(`ChatRooms::MAX_PEERS`), the hall 100 in all, and the hall's mesh has a room budget of its own, apart from the chat's.

**A move over a channel** is `["m", seq, x, z, dir, figure, pose]` (`figure`: the index in `male, female`; `pose`:
the index in `stand, run, crouch, jump`). A pose change is sent at once (within 50 ms), like a step. A page takes
it only from a channel it opened with a listed peer, and moves **the account the server named for that peer** with
it, whatever the move says; it keeps the move inside the hall's floor and `dir` within ±3.15, takes at most 30 a
second from one peer (more are dropped) and only a `seq` higher than the last one of that peer (the channel is
unordered and does not resend: the newest move wins).

**The hub stays the fallback.** A page still sends its heartbeat (`POST move`) every 5 s, which keeps its seat and
tells everybody it is there. It sends every move there too while somebody in the hall has no open channel to it
(being connected, could not connect, or not in the mesh), and while its own mesh does not run (it tries again every
15 s). A `pos` from the hub about somebody whose channel is open only tells their name and figure, not their place.
**No peer learns a page's address.** Any logged-in account can join the mesh, and a STUN server (or a TURN server
used as one) would put each page's public address into the offers the others read. So the page (`privateIce()` in
`src/room/RoomMesh.js`) keeps only the TURN servers of the `ice` answer and connects only through them
(`iceTransportPolicy: 'relay'`); without a TURN server it uses no STUN either and reaches only pages on the same LAN
(host addresses, which browsers hide behind mDNS names), and everybody else's moves come through the hub.
With `?fps` in the address, the frame meter shows the channels, how they go (`via host`: straight over the LAN,
`relay`: through the TURN server), their round trip and how many moves of the others came which way; `?relay` forces
the TURN server as well (it is already the only way whenever one is configured). With `?fps`, `&scale=1` (or 0.85,
0.7, 0.6, 0.5) draws the hall at that part of its full size for good, without the step down of slow frames: a size is
measured as it is, and the meter adds the graphics card's own time a frame, in all and for each part
(`gpu … ms (light …, wood …)`, WebGL 2 timer queries over 60 frames: not changed by other load on the computer);
`&off=glass,light,depth` (names of materials, `KIND` in `roomGeometry.js`, `depth` for the
depth pass or `shadows` for the people's shadow map) leaves those out of every picture, to find what a picture costs.

**Local TURN server:** `docker compose up -d coturn` (official `coturn/coturn` image, host network, UDP/TCP 3478 and
relay ports 49160–49200/udp, relaying only to 192.168.0.x and only over UDP: `--no-tcp-relay` keeps the host's
TCP services out of reach, since the host itself must stay an allowed peer). It and the PHP container share `TURN_SECRET` from `.env`
(gitignored; make one with `openssl rand -hex 32`) and are reached at `TURN_HOST` (default 192.168.0.109); the PHP
container must be recreated after `.env` changes (`docker compose up -d php`).

## Money rules

- **Bet:** in one transaction, behind the round's row lock: the clock is read again, the limits are checked over all
  of the player's bets in the round, the stake is debited (`credit_transactions.kind = roulette-room`) and the chips
  go into `room_roulette_bets`: one row per seat, field and chip worth (`field_key`,
  `RoomRouletteStore::field()`; the table's unique key adds the tokens and the stake of chips placed again to the
  row). Taking them back refunds the rows' stakes, which is exactly what was debited.
- **Settlement:** in one transaction, behind the same lock: the number is drawn, each winning bet gets one row in
  `room_roulette_winnings` (stake + payout as `RouletteGame::winnings()`, or half the stake for la partage on the
  mini wheel), each winner gets one credit transaction for the round, and the round gets `result_number`,
  `thrown_at` and `settled_at`. A round that has a number is never settled again. A merged row pays what its chips
  paid as rows of their own; the one difference is la partage, which is half of the row's whole stake rounded down
  once (two single chips of 5 placed one after the other give 5 back, not 2 + 2): never less than before.
- **Retention:** a settled round is kept for 30 days (`RoomRoulette::KEEP_DAYS`). Then the settle cron deletes it
  and its bets, at most 200 rounds a minute in batches of 50. What it paid stays: the rows of
  `room_roulette_winnings` carry `table_key`, `round_no` and `result_number` themselves and only lose their
  `round_id` and `bet_id`, and `credit_transactions` is never touched. The privacy export lists the bets that are
  still kept and every winning.
- **Rounds nobody watched** are settled by the next `GET state` and, every minute, by
  `server/bin/room-roulette-settle.php`, which the hub keepalive cron runs (`scripts/hub-keepalive.sh`).
- A round's row exists once somebody bet on it or asked for its result at the throw.
- **Requests at the same moment** are decided by the database, and `server/tests/Integration/RoomRaceTest.php`
  races them for real (each request in a process and a connection of its own, let go together): two requests for one
  round's result, or one and the settle cron, give one number and one payout; two bets of one account that together
  cost more than its credits, or overfill a field, are not both taken; of two accounts reaching for one seat one sits.

## Live events

Everything that changes in the hall is published to one topic of the live hub
(`RouletteRoomController::topic()` = `Hub::topic('roulette-room', 'hall')`) as one line of JSON of at most
2000 bytes, and `GET events` passes the lines on. The kind is in `e`; `id` is always an account id. No event
carries credits, a stake or a balance.

| `e` | when | shape |
|---|---|---|
| `sit` | a seat was taken | `{"e":"sit","table":"american","seat":3,"id":12,"nick":"player_one","figure":"male"}` |
| `stand` | a seat was freed by its owner (not when it expires) | `{"e":"stand","table":"american","seat":3,"id":12}` |
| `bets` | a seat placed chips (only the new ones) | `{"e":"bets","table":"american","seat":3,"id":12,"round_no":670001,"bets":[{"type":"straight","value":null,"targets":["17"],"tokens":1,"chip":10}]}` |
| `clear` | a seat took all of its chips of the round back | `{"e":"clear","table":"american","seat":3,"id":12,"round_no":670001}` |
| `result` | a round's number was drawn (once per round, by whoever asked first or by the cron) | `{"e":"result","table":"american","round_no":670001,"number":"17","color":"black"}` |
| `pos` | somebody sent `move` | `{"e":"pos","id":12,"nick":"player_one","figure":"male","pose":"stand","x":1.25,"z":-3.5,"dir":1.57}` |

- `bets` of one request arrive as one event or, when they are many, as several in a row (each within the hub's
  2000 bytes); a page adds them to the seat's chips of that `round_no` and drops chips of an older round.
- `result` can come a moment after `throw_ms` (when the first page asks `GET result`) or up to a minute later for a table nobody watches. What the caller won is in `GET result`, never in an event.
- `pos` is a page's only way to know who walks in the hall: a figure nobody heard from for 15 s (three missed
  heartbeats) has left. `nick` is the account's username: **a page must write it as text** (`textContent`), never as HTML.
- The order of the events is the order in which the server published them (the hub is one process). Events are not
  numbered and not kept: see `GET events` for what a page does after a gap.

## Limits and what they rest on

- **People:** the hub lets 20 listeners onto the hall's topic (`GET /listen?…&max=20`, decided inside the hub, so
  two requests cannot both take the last place), and 2 of them per account (`&who=…&per=2`, `RoomHall::MAX_STREAMS`),
  so one account's tabs cannot fill the hall. The number is `RoomHall::MAX_PEOPLE`; the hosting plan has 40 PHP
  workers for all the account's sites (hPanel, 2026-12-20), and the hall may hold half. Each stream holds one PHP process for up to 240 s.
- **Moves:** counted per session in the session itself (no database write, no lock held while the hub is spoken to);
  an account logged in from two browsers has two counters.
- **Hub down:** every write still works and is stored; only the events are missing (logged by `Hub`), and pages
  fall back to `GET state`.
