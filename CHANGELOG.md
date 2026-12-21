# Changelog

All notable changes to Blazing Sun (blazingsun.space). Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versions: [SemVer](https://semver.org/). Newest first.

## [Unreleased]

## [1.2.31] - 2026-12-21
### Added
- Roulette Room: at the figure's eyes the mouse wheel magnifies the view up to 4 times, to watch a board up close; out again it comes back to normal, then behind the figure.
- Roulette Room, Game Room: the four domino tables are played with our dominoes game. Each has two chairs for its players and two for anybody who sits down to watch. Whoever sits first on a player's chair of a free table sets its password, the set (double-4 to double-16) and the points that lose; the friend on the other player's chair needs that password, and nobody else can play there. Everybody in the room sees the game on the table: the dominoes laid with their pips, each hand as standing tiles whose faces nobody sees. A watcher's chair looks down at the board from close by. A table whose players have both been away for a minute is free again. The others see who sits at which table.
- Roulette Room, Game Room: the six chess tables are played with our chess game, the same way: four chairs each (two players', two to watch from), the first player sets the table's password and the clock, and everybody in the room sees every piece on its square of the 3D board and the chess clock on the table with both times.
- Chess: a game can be played on a clock (1 to 60 minutes each, with 0 to 30 seconds added at every press), chosen with the password; the server keeps both times. After a move the player presses the clock (the Press the clock button), and only then may the other side move; whose time runs out loses, unless the other side has nothing left to mate with (a draw), and a game on a clock does not wait for a player who is away. Without a clock the game is as before.
### Security
- Roulette Room, Game Room: one account sits as a player at one domino table and one chess table of the hall at a time, so nobody can hold all of them.
- Roulette Room: the server lets a figure's position cross a wall only through a door (the duct's grilles too), a figure that stood still saves up no more than a second's run, and a session's first position is the entrance or a view button's spot; the view buttons' leaps are taken as leaps only to their own spots.
### Changed
- Roulette Room: every room has its own luxurious chairs in its own colour: carved armchairs with tufted emerald backs under a carved crest at the tombola's computers, gilded armchairs in ruby velvet with a tapestry in the card room, carved thrones with lions' heads in violet at the secret room's private table, tufted oxblood captain's swivel chairs in the game room and navy club swivel chairs in the sports room. A walnut bar stool in green leather stands before every slot machine, and four tufted cognac leather wingback armchairs stand round each of the lobby's coffee tables instead of its sofas. The walls have raised panels in gold mouldings, fluted pilasters with gilded capitals and a crown of carved dentils; every carpet has a richer pattern and a border of lozenges between gold lines round its room.
- Roulette Room: once a wheel stands still after the ball lies, its inner ring lifts, the ball rolls in under it and is gone, and the ring comes down again (as on the other roulettes); the pockets have no trapdoors any more. Every page shows it at the same moment of the round; the number stays on the terminal and in the history.
### Fixed
- Roulette Room, Game Room: the chess boards no longer flicker in stripes: every square lies 1 mm over the board with a thin brass gap round it.
- Roulette Room: a seat's betting table shows only the chips placed from that seat; the other seats' chips (one's own of another seat too) are on their own seats' boards, not beside one's own.
- Roulette Room and chat: a peer-to-peer connection that failed or dropped is made again (after 10 s) while the other page is still there, instead of never; the hall gives a connection 45 s to open, so slow pages still connect.

## [1.2.30] - 2026-12-21
### Added
- Roulette Room: a Game Room in the middle of the floor, between the lobby and the sports betting room and with a door to the roulette room: six chess tables with a game under way, four domino tables and four jamb tables with dice, a cup and score pads, bookcases, a cream and charcoal carpet in large squares, an oxblood ceiling with amber light and six chandeliers; models only, no game yet. It has its own view button, Games.
- Roulette Room: a ventilation duct behind a grille low in the card room's west wall leads to a secret room with a private poker table, a safe and sofas under a deep golden dome. One gets in only crawling: hold Ctrl and Alt to crawl on all fours (Ctrl alone still crouches), or use the new Crawl button on a touch screen; in the duct one can only crawl, and the server refuses a position in it from anyone who does not.
- Roulette Room: a Lobby, with its own carpet of gold-ringed art deco fans on teal and black, a ceiling of five grand coffers in four tiers with champagne light, five gold chandeliers, six seating groups of leather sofas round coffee tables and palms; it has its own view button.
### Security
- Twig upgraded to 3.32.1 (security fixes of the template engine).
### Changed
- Roulette Room, tombola room: a third block of computers in the middle, 45 in all, with aisles from the door to the drum on both sides of it.
- Roulette Room: the dark beam along the top of every wall stands 15 cm out from the wall, with its gold edge along its front.
- Roulette Room: every room has its own colours: dark wood walls in its own tone (mahogany in the roulette room, walnut in the tombola room, wenge in sports, rosewood in the card room, teak in the lobby) and its own ceiling paint (warm mahogany, deep green, navy, aubergine, ivory) under its own cove light.
- Roulette Room: the rooms form a ring of doors: roulette, tombola, lobby, sports betting, cards and back to roulette. The sports betting room moved beside the card room; its counter stands opposite the card room's door and its high tables with bar stools became low tables with four chairs each.
- Roulette Room, card room: the poker tables are for any poker, not Texas Hold'em: nine numbered places at the chairs, the dealer's place and chip tray. The carpet's card suits are sharp, on aubergine and black instead of the roulette room's red.
- Roulette Room: bunny hops: Space held jumps again at each landing, and a press just before landing is kept.
- Roulette Room: walking, the mouse wheel brings the camera nearer or further behind the figure; all the way in it looks from the figure's eyes, and out again from behind.
- Roulette Room: chips stay on the seat they were placed from. After moving to another seat (or table) your earlier chips stay on the old seat's board and are settled there, and you can play several seats in the same round. Limits count per seat, your credits are shared by all of them, "Clear" takes back only the chips of the seat you sit at, and a seat that still holds another player's chips can't be taken until their round is settled.
- Roulette Room: one account can have chips on at most 4 seats of the hall at once (until their rounds are settled), so nobody can keep all the seats from the other players.
- Roulette Room: while you play only your credits are on the screen (seated, also the betting terminal). Escape opens a menu with everything else: the views, your figure, Sit down / Stand up, About this hall and the way back; the mouse is let go and the camera stops following it. Escape again or Resume closes it (Resume takes the mouse back); on a touch screen a small Menu button opens it. E now both sits down and stands up; Escape no longer stands up.

## [1.2.29] - 2026-12-21
### Added
- Roulette Room: shadows that follow the lights. Every room has real light sources (the signs over the roulettes, the card room's chandeliers, the coves of the ceilings and the wall sconces), and the slot machines, tables, stools, counters, desks and plants cast soft shadows from all of them onto the floor and onto each other, with darker floor close round their feet. The players' and visitors' figures cast real shadows on the floor from the strongest lights near the camera, which turn and stretch as they walk past a lamp; on slow graphics the shadows get simpler, and at the lowest step only the soft shadow at their feet stays.

## [1.2.28] - 2026-12-21
### Added
- Roulette Room: the casino floor has three more rooms, reached through framed doors: Tombola & Computers behind the roulette room, Sports Betting beside it, and Card Games in front. Every room has dark mahogany walls with gold rails, framed panels and lamps (the roulette room's walls too), its own carpet (the roulette room keeps its red and gold; deep green with gold rings, dark blue with pitch lines, burgundy and black with card suits) and a ceiling in tiers of mahogany with gold on every step, a band of light along each step (gold, emerald, sapphire, ruby) and small stars in its recesses; gold chandeliers hang in the card room. Each room has a counter with its staff (one man, three women, two women, one man); nothing is sold there yet. One walks between the rooms only through the doors, the view buttons have Tombola, Sports and Cards, and the server takes positions in all of the rooms.
- Roulette Room: the rooms are furnished: 25 slot machines along the roulette room's walls, 30 computer desks, the tombola drum and its board of numbers in the tombola room, 8 televisions and high tables in the sports room, 3 blackjack, 3 poker and a craps table in the card room, palms by every door and in the corners and smaller plants along the walls. One walks round all of it; each room is still drawn with one call for each of its materials.
- Roulette Room: the walls glow round gold sconces with two lit shades on every pilaster, and the wainscot's panels are framed in gold; the sports room's eight screens are large (about 2.2 by 1.25 metres of picture, brighter) and a second row of high tables with bar stools stands along its counter.
### Changed
- Roulette Room: drawn faster: everything opaque is first drawn for its depth only, so that each pixel is shaded once, the large faces of the walls and ceilings use the cheapest material, and the first picture readies every room so that no room's first sight stalls.
- Roulette Room: the furniture for the new casino rooms, in the hall's mahogany, brass and leather: slot machines with lit reels and a glowing jackpot topper, computer desks, a gold-and-glass tombola drum with its lit board of the numbers 1 to 90, televisions showing a match in gold frames, counters of any length, blackjack, poker and craps tables with their felt layouts and chairs, high tables with bar stools, door frames, and potted palms, monsteras, snake plants and topiaries.

### Changed
- Roulette Room: nothing on the page can be selected or dragged: a click, a drag or a long press never marks text or pictures by accident.
- Roulette Room on a phone: at a seat the betting table is no longer turned; it stands upright as on the single roulettes, scaled to fit the screen's width. Two fingers zoom it (up to 3x) and one finger drags it while zoomed; on a computer the mouse wheel over the table zooms it round the pointer. A tap still bets on the field under the finger at every zoom (a drag or a pinch never bets), and a double tap off the fields or the new Fit table button shows the whole table again.

## [1.2.27] - 2026-12-21
### Added
- Roulette Room: Space jumps, holding Shift runs (about twice as fast), and holding Ctrl or pressing C crouches (C again stands up; Ctrl+W still closes the tab, so walk crouched with the up arrow). On touch screens the stick runs when pushed all the way, with Jump and Crouch buttons beside it. The other players see the figure jump, run and crouch.
- Roulette Room: every seat's terminal shows that player's chips to everybody in the hall, as stacks of the roulette's own chips on their fields; they come and go as the server takes or clears the bets and are gone when the round ends. One's own seat keeps its live board.
- Roulette Room: your own figure is drawn, seated too (seen from your own eyes it has no head in the way), and V switches to a view over your shoulder where you see yourself sitting at the table (walking as well); the choice is kept while you are in the hall.
### Changed
- Roulette Room: the server no longer passes on a move further than a run could carry since the last one; a jump to a table with the view buttons is seen by players on the fallback connection as a run there.
### Security
- Chat and Roulette Room: one page can keep only a fair share of a room's waiting connection requests, so it cannot block the others from connecting.
- Roulette Room: the hall's peer connections have a room budget of their own, so many open chat rooms no longer keep players from connecting to each other.
- Roulette Room: relay (TURN) credentials go only to pages that are in the hall's peer connections, and last one hour instead of four.
- Roulette Room: when an account is deleted by an admin or for inactivity, its open hall pages are disconnected at once, as on logout.
- Local development: the TURN server relays only UDP, so it cannot be used to reach the development machine's own TCP services.
### Removed
- Roulette Room: the unused public STUN server setting; the pages connect through the relay or on the local network only.

## [1.2.26] - 2026-12-20
### Added
- Roulette Room: the players' pages tell each other where they walk directly over WebRTC (peer to peer, up to 20 a second instead of 5), so the others' figures follow sooner and the server handles fewer requests. The server only introduces the pages, and a page can move only its own account's figure. Where two pages cannot connect directly, their moves still go through the server as before. Seats, bets and money stay on the server.
- Roulette Room, local development: a TURN server (coturn) runs in Docker beside the site, so the direct connections can also be tested through a relay on the LAN; the server gives each player one-hour credentials for it and never the shared secret. `?fps&relay` in the address forces the relay and the frame meter shows which way the connections go.
### Security
- Roulette Room: a round that cannot be settled no longer holds up the others. It is written to the log and stays open, the rounds behind it are drawn and paid as usual, and the hall keeps answering.
- Roulette Room: rounds older than 30 days are deleted only when the database keeps what they paid, so a database update that stopped halfway cannot lose any winnings.
- Roulette Room: logging out ends the hall's live stream of that account within a few seconds, instead of up to four minutes later.
- Roulette Room: an account may ask the hall's state and the round results 120 times a minute; past that it is asked to wait a moment.
- Roulette Room: the direct connections between players' pages no longer show other players a page's internet address. They go only through the site's relay server when it has one, and otherwise reach only pages on the same local network (the others' moves come through the server as before).
### Changed
- Roulettes and Roulette Room: the 3D wheel is drawn with a separate shader program for each of its materials (wood, gold, ball, felt and so on), so each part runs only its own material's code and a graphics card has less to keep in flight. The picture is the same.
- Roulette Room: every terminal of every table shows that roulette's own betting table, the same as on the single roulettes, at all times and also for visitors (it was a simpler painted layout everywhere but at one's own seat). It is drawn once per table when the hall opens, so the hall draws no more than before.
- Roulette Room on a phone: at a seat the betting table lies turned a quarter, long side up the screen, and is seen from straight above while bets are taken, so its numbers are about twice as large (40 px apart on a 412 px wide phone, were about 21) and a finger near a number's middle bets on that number. While the ball rolls the view goes to the wheel.
- Roulette Room: the visitors' feed and the hall's state read the last results of all four tables at once, so a request costs the database less.
### Fixed
- Roulette Room: a wheel seen from about 5 m no longer flickers between its detailed and its far shape while one stands at that distance.
- Roulette Room: screen readers no longer hear that the browser cannot show the hall when it does.
- Roulette Room: a page opened while the ball rolls no longer shows the credits as 0 before it knows them (a dash until then), and what a round paid shows as soon as the ball lies in its pocket instead of up to four seconds later.
- Roulette Room: a state of the hall that was asked just before one sat down or stood up, and answered after, no longer undoes it: the seat stays taken (or given up) and the keyboard's focus stays on Stand up.

## [1.2.25] - 2026-12-20
### Changed
- Roulette Room: a seated player bets on the roulette's own table, the same one as on the single roulettes (the numbers, the bets between them, the racetrack with its zones, the same chips): it lies on the seat's terminal in the hall and is bet on by clicking it. The panel of buttons over the view is gone; the bars with the chips, the stake, the credits and Clear stay. The American, triple-zero and mini tables have their racetrack zones now too. Every field is still reached with the keyboard and read by a screen reader, and the focused field is lit on the table. As before, only chips the server accepted are shown.
- Roulette Room: every table's wheel is the single roulette's wheel of its kind (the same model, pocket order, materials and saved physics), and its ball rolls by the same physics. It comes to rest on the round's number at the same moment on every page, also on one opened while the ball rolls.

## [1.2.24] - 2026-12-20
### Added
- Roulette Room: everybody in the hall has a soft shadow at their feet, so the figures stand on the carpet and no longer seem to float.
- Roulette Room: the hall's bar always shows the account's credits, the same credits as everywhere on Blazing Sun.
- Roulette Room is in the Games menu and on the Games page.
- Roulette Room: `?fps` in the page's address shows a frame meter: milliseconds a frame (average and worst), frames a second, draw calls and the size the hall is drawn at.
- Roulette Room: visitors who are not logged in see the rounds too: every table's wheel spins and its ball lands on the round's number, at the same moment as for the players (from the public feed of clocks and results; no live stream is held for a visitor).
- Roulette Room: the betting terminal has the bets between the numbers: a split on the border of two numbers, a corner where four meet, a street and a line at the table's edge, and round the zeros their splits, the trios and the first four (the top line 0-00-1-2-3 on the American and triple-zero tables). They are points on the layout, large enough for a finger on a phone, show one's own chips and the other players', light up when they win, and are named for screen readers ("Split 8 and 11"). On the French table the four zones lie in the oval of the racetrack, in its order, and light up when one of their numbers wins. With the keyboard each part of the layout is one stop of the Tab key and the arrow keys go through its fields.
- Roulette Room: sitting down opens the table's betting terminal over the view of the wheel: the layout of that wheel (with the racetrack zones on the French table), the chips, Clear, the stake and the credits. Only what the server accepted is shown, a refusal is said in plain words, and the other seats' chips are marked on the layout. The round follows the server's clock for everybody: a countdown, the warning "The ball is thrown in 5 seconds", the board locked a second before the throw and open again with the next round. At the throw every page spins the same wheel and a ball rolls under the glass dome into the round's number, also on a page opened in the middle of the spin; then the number and its colour, the winnings, the new credits and the table's last numbers are shown and the winning fields light up. Standing up closes the terminal; bets already placed stay and are settled with the round.
- Roulette Room: a click in the hall takes the mouse, which then looks round with no button held, as in a first-person game; Escape gives it back, and sitting down frees it for the terminal. Touch screens keep dragging.
- Roulette Room: the man and the woman are smooth figures now (a rounded head, a trunk and limbs that taper, soft shading) instead of boxes, in the same poses.
- Roulette Room: a bet the server refuses because the round has closed also sets the page's clock right again, and the terminal fits low windows and phones without its bars overlapping.
- Roulette Room: a public, read-only feed of the tables' clocks and last results (`GET /api/roulette-room/public`), for visitors who are not logged in: no account data, cacheable for two seconds, 30 requests a minute per address. API: `docs/roulette-room.md`.
### Changed
- Roulette Room: the mouse looks round as soon as it moves over the hall, with no click and no button held; a click still takes it, so that it turns without an end.
- Roulette Room: a frame of the hall costs the graphics card much less, for the same picture: every material (carpet, paint, wood, brass, glass and the rest) is shaded by a program that works out only what that material shows, and what stands behind the tables and the people is no longer shaded. Where the frames still stay slow for a couple of seconds, the hall is drawn with fewer pixels, a step at a time and never under half the size, and goes back up when the machine keeps up.
- Roulette Room: the hall lets in 20 pages at once (it was 40) and two per account (it was three). Each open page holds one of the 40 PHP workers the hosting plan gives all the sites together, so a full hall can no longer take them all.
- Roulette Room: a player's chips of one worth on one field are kept, and shown, as one bet with their sum instead of one bet per click; the limits, what a bet costs, what taking it back refunds and what it pays stay the same. On the mini wheel la partage is now half of everything on the field rounded down once, so chips placed one by one are never paid less than chips placed together.
- Roulette Room: a round is kept for 30 days after it was settled, then it and its bets are deleted (a few at a time, by the every-minute task). Winnings and the credits history are kept, and the data export still lists every winning with its table, round and number.
- Roulette Room: the hall's state lists a bounded number of chips, and always all of the caller's own.
- CI: every push to master is tested to the end. A newer push no longer cancels the waiting run of the commit before it (each run on master has its own concurrency group); deploys still run one at a time.
### Fixed
- Roulette Room: while the ball rolls, a player's credits no longer jump to what the round paid when the page is reloaded or fetches the hall's state again; the number, the winnings and the new credits all show when the ball lies.

## [1.2.23] - 2026-12-19
### Security
- Roulette Room: the limit of 16 chips on one field holds for every way a bet can be written, and a bet keeps only the details the rules read.
- Roulette Room: one account can hold at most 3 of the hall's 40 live streams, so its tabs cannot keep other players out.
### Added
- Roulette Room: a logged-in player is in the hall as a figure, a man or a woman as chosen (remembered for the next visit), and walks it with W, A, S, D or the arrow keys, with the camera following, or with an on-screen stick on touch screens. The other players are seen walking and sitting, each with their name; next to a free stool E (or the Sit down button) takes the seat, and Escape (or Stand up) gives it up. Visitors who are not logged in still look round with the free camera.
- The account's data export (privacy page and download) includes its Roulette Room bets, winnings and seat.

## [1.2.22] - 2026-12-19
### Added
- Roulette Room, server side (not linked from the site yet): four tables play the same clock-driven rounds for everybody, each round's number is drawn once at the throw, every player's bets are recorded and taken from their credits at once, and each round is paid out exactly once, with the winnings kept per player. API: `docs/roulette-room.md`.
- Roulette Room seats and live hall (server side): players sit down at one of 8 seats per table (a seat is freed 30 seconds after its owner goes silent), everybody's position, seat changes, chips and results reach the other players at once over one live stream, and the hall takes 40 people at a time.
- Roulette Room (`/games/roulette-room/`, not in the menus yet): a 3D hall with four eight-seat electronic roulettes (French, American, triple-zero and mini), each with its wheel under a glass dome, to walk through with the keyboard, by dragging, or with the buttons that fly to a table. Without WebGL the page describes the hall in words.
- Roulette Room: a player who walks in during a round sees the chips every seat has already placed in it (the hall's state lists them; never anybody's stake or balance).
### Fixed
- Roulette Room: two players reaching for a seat at the very moment its owner stands up no longer risk a server error for one of them; one sits, the other is told the seat is taken.
### Changed
- A deploy and the every-minute keepalive can no longer start the live hub twice at the same moment: the keepalive skips while a deploy starts it, and the deploy waits up to 30 seconds for a running keepalive.
- The every-minute hub keepalive also settles Roulette Room rounds that nobody was watching, so a bet is paid within about a minute of the throw.

## [1.2.21] - 2026-12-19
### Changed
- The live hub is restarted within a minute when it stops: every deploy now installs the keepalive that the host runs every minute, and that keepalive replaces a hub process that no longer answers.

## [1.2.20] - 2026-12-18
### Added
- `/api/health` reports whether the live hub answers (`"hub": "ok"` or `"down"`).
### Changed
- A deploy, and the ten-minute hub check, now fail when the live hub does not run (the site itself stays up), instead of only warning: a release can no longer go out green with the hub down.
### Fixed
- The live hub starts again after a deploy (the host forbids `php -r`, which stopped the start script).

## [1.2.19] - 2026-12-18
### Security
- A chat room accepts at most 10 messages in 5 seconds from one person.
### Changed
- The live hub that passes on game moves at once runs on the host's own PHP (Swoole) instead of a downloaded Node.js: same behaviour and limits, nothing extra to install on the host.
- Chat messages, and who joins or leaves a room, arrive at once instead of within a second; while the live hub is down the chat asks once a second as before.

## [1.2.18] - 2026-12-18
### Changed
- The BS Ticket Buddy page describes v1.1.0: tickets in English by default, the editable or regenerated proposal before Create, and the reference templates and PDF guides.

## [1.2.17] - 2026-12-18
### Added
- BS Ticket Buddy page (/ticket-buddy/, also in Serbian): the Slack app that writes Jira issues with AI, how it works in three steps, and a link to its source on GitHub. It is in the Products menu and on /products/.

## [1.2.16] - 2026-12-18
### Added
- Remote Control page with downloads for Windows, macOS, Linux, Android and iPhone, and its version history.
### Changed
- CI runs only the test groups named in a `[test: …]` flag in the commit message or pull request title; without a flag, and on release tags, every group runs.

## [1.2.15] - 2026-12-18
### Security
- Writes from another site, including the other blazingsun.space subdomains, are refused (cross-site request check).
- Chat rooms lock for 10 minutes after 10 wrong passwords, like the game rooms.
- Registering with an e-mail that already has an account answers like a success and tells the owner by e-mail, so the form no longer reveals who has an account.
- Home-page contact links accept only real web addresses.
### Fixed
- The Geo Galerija link opens geogallery.blazingsun.space.
### Changed
- `npm run lint` runs every linter, including PHP syntax checks and PHPStan, and CI's lint job runs it.
- The repository no longer carries 711 MB of unused experiment files, so CI checks out faster.

## [1.2.14] - 2026-12-18
### Added
- GDPR: cookie consent with a signed cookie and consent log, a privacy page with data export and erasure, privacy requests from guests, GDPR screens in the admin portal and a daily retention task.
### Fixed
- Deploys never touch the other product sites on the server, and maintenance mode applies only to blazingsun.space.
### Changed
- Tests are split into feature groups that can run alone, locally and in CI.

## [1.2.13] - 2026-12-16
### Changed
- Redeploy without code changes.

## [1.2.12] - 2026-12-16
### Changed
- Redeploy without code changes.

## [1.2.11] - 2026-12-16
### Changed
- More reliable end-to-end tests for hover effects, images and the orb path.

## [1.2.10] - 2026-12-15
### Changed
- Form inputs are less transparent and easier to read; style updates.

## [1.2.9] - 2026-12-15
### Changed
- Contact links use the primary button's colour; glass and theme updates.

## [1.2.8] - 2026-12-15
### Changed
- The home page shows the banner, products, games and contact box; the footer shows the site's line, with a CV page showing its owner's footer.
- Admin portal screens have their own addresses (`/adminportal/{screen}/`), and only the banner and contact box are edited there.
### Fixed
- The 2019 legacy project finds the site's API and sends its activation e-mail from its new address.

## [1.2.7] - 2026-12-15
### Added
- A painted sky: seeded clouds from clear to full cover, sunbeams, shooting stars and a moon glow that follows its phase; the sky is remembered between pages and a theme change plays as a time lapse.
- Weather page: forecast, chart, air quality, and a tile map with layers, zoom and full screen.
- CV pages with an editor; the wallet as a tab of the settings.
- Legacy projects at `/legacy/blazing-sun/` and `/legacy/slot-machine/`, with redirects from the old addresses.
### Changed
- Pages with and without a scrollbar are laid out alike; Blazing Sun in Space is dark only.

## [1.2.6] - 2026-12-10
### Changed
- Glass effect tuning.

## [1.2.5] - 2026-12-10
### Changed
- The roulettes have new wheel and ball physics, a game HUD and admin settings; a flat disco ball on the snow page.

## [1.2.4] - 2026-12-09
### Changed
- A deploy first checks that the server's PHP has every extension and image format the site needs, and stops before changing the site if not.

## [1.2.3] - 2026-12-08
### Added
- New games: Klondike, Spider and FreeCell solitaire, Hearts, Chess, Jamb, Lines and Mines.
### Changed
- Better ball physics and dominoes.

## [1.2.2] - 2026-12-06
### Changed
- Redeploy without code changes.

## [1.2.1] - 2026-12-06
### Changed
- Redeploy without code changes.

## [1.2.0] - 2026-12-06
### Changed
- Release of 1.1.14 under a new minor version, without code changes.

## [1.1.14] - 2026-12-06
### Added
- Dominoes, Roulette 4 and the live hub for real-time multiplayer.

## [1.1.13] - 2026-12-05
### Changed
- The roulettes of 1.1.12, released again from master.
- Licensed under PolyForm Noncommercial 1.0.0.

## [1.1.12] - 2026-12-05
### Added
- Roulette, Roulette 2 and Roulette 3.

## [1.1.11] - 2026-12-04
### Changed
- Redeploy without code changes.

## [1.1.10] - 2026-12-04
### Fixed
- Registration says so when the confirmation e-mail cannot be sent.

## [1.1.9] - 2026-12-04
### Changed
- Tests check that the other theme's orb image is not loaded before the entrance animation ends.

## [1.1.8] - 2026-12-04
### Fixed
- The server's PHP DOM extension is declared as a requirement.

## [1.1.7] - 2026-12-04
### Added
- Snow page: a record player with an equalizer, a disco ball and control panel settings.

## [1.1.6] - 2026-12-03
### Added
- Chat and video chat pages (WebRTC), with the history stored encrypted in the browser.

## [1.1.5] - 2026-11-26
### Changed
- Redeploy without code changes.

## [1.1.4] - 2026-11-26
### Added
- Admin portal with login throttling, a content editor and image uploads (SVGs are sanitised); the page is rendered by the server from that content and cached.
- Maintenance page during deploys.
### Changed
- Deploys go over SSH.

## [1.1.3] - 2026-11-19
### Added
- The profile photo is part of the page's Person schema for search engines.

## [1.1.2] - 2026-11-18
### Changed
- Redeploy without code changes.

## [1.1.1] - 2026-11-18
### Changed
- Contact links get a glass hover without a border colour change.

## [1.1.0] - 2026-11-18
### Fixed
- Glass menu, centred timeline dots, quote font, about card, and clouds drawn over the sun.

## [1.0.2] - 2026-12-06
### Changed
- This tag was created by mistake on the 1.2.2 release commit; it is the same code as 1.2.2.

## [1.0.0] - 2026-11-18
### Added
- First release: a one-page portfolio with the White Moon (dark) and Blazing Sun (light) themes, English, Serbian and French, star and cloud backgrounds, and offline support.
- A PHP 8.5 API with a visit counter, a health check and protected database migrations.
- Release tags deploy after linting, PHPUnit, PHPStan, a build and Playwright tests pass.

[Unreleased]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.31...HEAD
[1.2.31]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.30...v1.2.31
[1.2.30]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.29...v1.2.30
[1.2.29]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.28...v1.2.29
[1.2.28]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.27...v1.2.28
[1.2.27]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.26...v1.2.27
[1.2.26]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.25...v1.2.26
[1.2.25]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.24...v1.2.25
[1.2.24]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.23...v1.2.24
[1.2.23]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.22...v1.2.23
[1.2.22]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.21...v1.2.22
[1.2.21]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.20...v1.2.21
[1.2.20]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.19...v1.2.20
[1.2.19]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.18...v1.2.19
[1.2.18]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.17...v1.2.18
[1.2.17]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.16...v1.2.17
[1.2.16]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.15...v1.2.16
[1.2.15]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.14...v1.2.15
[1.2.14]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.13...v1.2.14
[1.2.13]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.12...v1.2.13
[1.2.12]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.11...v1.2.12
[1.2.11]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.10...v1.2.11
[1.2.10]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.9...v1.2.10
[1.2.9]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.8...v1.2.9
[1.2.8]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.7...v1.2.8
[1.2.7]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.6...v1.2.7
[1.2.6]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.5...v1.2.6
[1.2.5]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.4...v1.2.5
[1.2.4]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.3...v1.2.4
[1.2.3]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.14...v1.2.0
[1.1.14]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.13...v1.1.14
[1.1.13]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.11...v1.1.13
[1.1.12]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.11...v1.1.12
[1.1.11]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.10...v1.1.11
[1.1.10]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.9...v1.1.10
[1.1.9]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.8...v1.1.9
[1.1.8]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.7...v1.1.8
[1.1.7]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.6...v1.1.7
[1.1.6]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.5...v1.1.6
[1.1.5]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.4...v1.1.5
[1.1.4]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.0.0...v1.1.0
[1.0.2]: https://github.com/donmilorad87/blazingsun2.0/compare/v1.0.0...v1.0.2
[1.0.0]: https://github.com/donmilorad87/blazingsun2.0/releases/tag/v1.0.0
