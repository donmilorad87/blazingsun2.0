<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Database\SqlMigrationRunner;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomClock;
use BlazingSun\Api\Space\RoomRoulette;

final class MigrationsTest extends DatabaseTestCase
{
    public function testMigrationsAreIdempotentAndCanRunOnEveryDeploy(): void
    {
        $applied = $this->migrator()->run();

        self::assertSame(['001_create_page_visits.sql', '002_create_content.sql', '003_create_users.sql', '004_drop_stored_procedures.sql', '005_create_old_blazing_sun.sql', '006_create_space.sql', '007_create_roulette.sql', '008_drop_hero_description_and_info.sql', '009_create_cv.sql', '010_create_gdpr.sql', '011_create_roulette_room.sql', '012_roulette_room_retention.sql'], $applied);
        self::assertSame($applied, $this->migrator()->run());
        // The seeded GDPR rows come once, however often the migrations run.
        self::assertSame(7, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_processing_activities'));
        self::assertSame(2, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_policies'));
        self::assertSame(64, strlen((string) $this->connection->scalar("SELECT value FROM gdpr_settings WHERE name = 'secret'")));
    }

    public function testTheRouletteRoomsEarlierBetsAreMergedPerFieldAndItsWinningsKeepTheirRound(): void
    {
        // The room's tables as the release before made them (before-012/: migration 011 as it was), with what was played on them:
        // a settled round whose player put chips on 17 three times and won, and a round that still takes bets.
        $pdo = $this->connection->pdo;
        $pdo->exec('DROP TABLE room_roulette_winnings, room_roulette_bets, room_roulette_seats, room_roulette_rounds');
        (new SqlMigrationRunner($this->connection, __DIR__ . '/before-012'))->run();
        self::assertSame('CASCADE', $this->connection->scalar("SELECT DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'room_roulette_winnings_round'"), 'the tables of the release before');
        $pdo->exec("INSERT INTO users (id, username, email, password_hash, credits) VALUES (1, 'player_one', 'one@example.test', 'hash', 500), (2, 'player_two', 'two@example.test', 'hash', 500)");
        $pdo->exec("INSERT INTO room_roulette_rounds (id, table_key, round_no, result_number, thrown_at, settled_at) VALUES (1, 'american', 10, '17', NOW(), NOW()), (2, 'mini', 11, NULL, NULL, NULL)");
        $pdo->exec(<<<'SQL'
            INSERT INTO room_roulette_bets (id, round_id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake) VALUES
            (1, 1, 1, 0, 'straight', NULL, '["17"]', 1, 10, 10),
            (2, 1, 1, 0, 'straight', NULL, '["17"]', 2, 10, 20),
            (3, 1, 1, 0, 'straight', NULL, '["17"]', 1, 5, 5),
            (4, 1, 2, 3, 'straight', NULL, '["17"]', 1, 10, 10),
            (5, 1, 1, 0, 'split', NULL, '["17","20"]', 1, 10, 10),
            (6, 2, 1, 2, 'color', 'red', '["1","3","5","7","9","11"]', 1, 5, 5),
            (7, 2, 1, 2, 'color', 'red', '["1","3","5","7","9","11"]', 3, 5, 15),
            (8, 2, 1, 2, 'color', 'black', '["2","4","6","8","10","12"]', 1, 5, 5),
            (9, 2, 1, 4, 'color', 'red', '["1","3","5","7","9","11"]', 1, 5, 5)
            SQL);
        $pdo->exec('INSERT INTO room_roulette_winnings (id, round_id, bet_id, user_id, amount) VALUES (1, 1, 1, 1, 360), (2, 1, 2, 1, 720), (3, 1, 3, 1, 180), (4, 1, 4, 2, 360), (5, 1, 5, 1, 180)');

        $this->migrator()->run();
        $bets = fn (): array => $this->connection->select('SELECT id, round_id, user_id, seat, bet_type, tokens, chip, stake FROM room_roulette_bets ORDER BY id');
        $winnings = fn (): array => $this->connection->select('SELECT id, round_id, bet_id, user_id, amount, table_key, round_no, result_number FROM room_roulette_winnings ORDER BY id');
        $merged = [
            ['id' => 1, 'round_id' => 1, 'user_id' => 1, 'seat' => 0, 'bet_type' => 'straight', 'tokens' => 3, 'chip' => 10, 'stake' => 30],
            ['id' => 3, 'round_id' => 1, 'user_id' => 1, 'seat' => 0, 'bet_type' => 'straight', 'tokens' => 1, 'chip' => 5, 'stake' => 5],
            ['id' => 4, 'round_id' => 1, 'user_id' => 2, 'seat' => 3, 'bet_type' => 'straight', 'tokens' => 1, 'chip' => 10, 'stake' => 10],
            ['id' => 5, 'round_id' => 1, 'user_id' => 1, 'seat' => 0, 'bet_type' => 'split', 'tokens' => 1, 'chip' => 10, 'stake' => 10],
            ['id' => 6, 'round_id' => 2, 'user_id' => 1, 'seat' => 2, 'bet_type' => 'color', 'tokens' => 4, 'chip' => 5, 'stake' => 20],
            ['id' => 8, 'round_id' => 2, 'user_id' => 1, 'seat' => 2, 'bet_type' => 'color', 'tokens' => 1, 'chip' => 5, 'stake' => 5],
            ['id' => 9, 'round_id' => 2, 'user_id' => 1, 'seat' => 4, 'bet_type' => 'color', 'tokens' => 1, 'chip' => 5, 'stake' => 5],
        ];
        self::assertSame($merged, $bets(), 'the chips of one worth that a seat put on one field are one row, with their sum');
        // What was paid stays as it was paid, row by row, and knows its round by itself.
        $round = ['table_key' => 'american', 'round_no' => 10, 'result_number' => '17'];
        $paid = [
            ['id' => 1, 'round_id' => 1, 'bet_id' => 1, 'user_id' => 1, 'amount' => 360] + $round,
            ['id' => 2, 'round_id' => 1, 'bet_id' => null, 'user_id' => 1, 'amount' => 720] + $round,
            ['id' => 3, 'round_id' => 1, 'bet_id' => 3, 'user_id' => 1, 'amount' => 180] + $round,
            ['id' => 4, 'round_id' => 1, 'bet_id' => 4, 'user_id' => 2, 'amount' => 360] + $round,
            ['id' => 5, 'round_id' => 1, 'bet_id' => 5, 'user_id' => 1, 'amount' => 180] + $round,
        ];
        self::assertSame($paid, $winnings());
        self::assertSame([500, 500], array_column($this->connection->select('SELECT credits FROM users ORDER BY id'), 'credits'), 'no credits move');

        // Every deploy runs it again: nothing is summed twice.
        $this->migrator()->run();
        self::assertSame([$merged, $paid], [$bets(), $winnings()]);
        // The merged rows are what the room now adds chips to: the round that still takes bets takes one more.
        $store = new RoomRouletteStore($this->connection);
        $store->addBet(2, 1, 2, ['type' => 'color', 'value' => 'red', 'targets' => ['1', '3', '5', '7', '9', '11'], 'tokens' => 1, 'multiplier' => 5, 'stake' => 5]);
        self::assertSame(['tokens' => 5, 'stake' => 25], $this->connection->select('SELECT tokens, stake FROM room_roulette_bets WHERE id = 6')[0]);
        self::assertSame(7, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_bets'));
        // A round that goes takes its bets along and leaves what it paid.
        $this->connection->execute('DELETE FROM room_roulette_rounds WHERE id = 1');
        self::assertSame([[null, null, 10], [null, null, 10], [null, null, 10], [null, null, 10], [null, null, 10]], array_map(static fn (array $row): array => [$row['round_id'], $row['bet_id'], $row['round_no']], $winnings()));
        self::assertSame([6, 8, 9], array_column($bets(), 'id'));
    }

    public function testTheNewCodeOnTheTablesOfTheReleaseBeforePaysNothingAndForgetsNothingUntilTheMigrationRan(): void
    {
        // A deploy: the every-minute cron (and the API, which stays reachable) runs the new code a moment before
        // migration 012 has run. A round that is due, with chips placed twice on red, and a settled one of 40 days ago.
        $pdo = $this->connection->pdo;
        $pdo->exec('DROP TABLE room_roulette_winnings, room_roulette_bets, room_roulette_seats, room_roulette_rounds');
        (new SqlMigrationRunner($this->connection, __DIR__ . '/before-012'))->run();
        $pdo->exec("INSERT INTO users (id, username, email, password_hash, credits) VALUES (1, 'player_one', 'one@example.test', 'hash', 500)");
        $pdo->exec("INSERT INTO room_roulette_rounds (id, table_key, round_no, result_number, thrown_at, settled_at) VALUES (1, 'american', 10, '17', NOW() - INTERVAL 40 DAY, NOW() - INTERVAL 40 DAY), (2, 'mini', 11, NULL, NULL, NULL)");
        $pdo->exec(<<<'SQL'
            INSERT INTO room_roulette_bets (id, round_id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake) VALUES
            (1, 1, 1, 0, 'straight', NULL, '["17"]', 1, 10, 10),
            (6, 2, 1, 2, 'color', 'red', '["1","3","5","7","9","11"]', 1, 5, 5),
            (7, 2, 1, 2, 'color', 'red', '["1","3","5","7","9","11"]', 3, 5, 15)
            SQL);
        $pdo->exec('INSERT INTO room_roulette_winnings (id, round_id, bet_id, user_id, amount) VALUES (1, 1, 1, 1, 360)');
        // The ball of the mini table's round 11 was thrown a second ago, and it lands on 5, which is red there.
        $room = new RoomRoulette(new RoomRouletteStore($this->connection), new Users($this->connection), static fn (): int => RoomClock::throwMs(3, 11) + 1000, static fn (): int => 1);
        $money = fn (): array => [
            (int) $this->connection->scalar('SELECT credits FROM users WHERE id = 1'),
            (int) $this->connection->scalar("SELECT COUNT(*) FROM credit_transactions WHERE user_id = 1 AND kind = 'roulette-room'"),
            (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_winnings'),
            (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_rounds WHERE settled_at IS NULL'),
            (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_rounds'),
        ];

        // The round's settlement is undone and logged, and nothing is forgotten while the winnings would go along.
        $log = $this->logged(function () use ($room, $money): void {
            self::assertSame(0, $room->settleDue());
            self::assertSame([500, 0, 1, 1, 2], $money(), 'settleDue: nothing paid, nothing settled');
            self::assertSame(0, $room->forgetOld());
            self::assertSame([500, 0, 1, 1, 2], $money(), 'forgetOld: nothing forgotten');
        });
        self::assertStringContainsString('round 11 of mini could not be settled: PDOException', $log);
        self::assertStringContainsString('nothing is forgotten until migration 012 has run', $log);

        $this->migrator()->run();
        self::assertSame(1, $room->settleDue(), 'the round is settled once the migration ran');
        self::assertSame(0, $room->settleDue());
        // The merged chips on red (20 credits) are paid once: 40.
        self::assertSame([540, 1, 2, 0, 2], $money());
        self::assertSame(1, $room->forgetOld(), 'the round of 40 days ago goes');
        self::assertSame([['id' => 1, 'round_id' => null, 'amount' => 360, 'round_no' => 10], ['id' => 2, 'round_id' => 2, 'amount' => 40, 'round_no' => 11]], $this->connection->select('SELECT id, round_id, amount, round_no FROM room_roulette_winnings ORDER BY id'), 'what it paid stays');
        self::assertSame([540, 1, 2, 0, 1], $money());
    }

    public function testAMigrationThatStoppedHalfwayLosesNoWinningsAndIsFinishedByTheNextRun(): void
    {
        // The tables of the release before, a round settled 40 days ago that paid 360, and a round that takes bets.
        $pdo = $this->connection->pdo;
        $pdo->exec('DROP TABLE room_roulette_winnings, room_roulette_bets, room_roulette_seats, room_roulette_rounds');
        (new SqlMigrationRunner($this->connection, __DIR__ . '/before-012'))->run();
        $pdo->exec("INSERT INTO users (id, username, email, password_hash, credits) VALUES (1, 'player_one', 'one@example.test', 'hash', 500)");
        $pdo->exec("INSERT INTO room_roulette_rounds (id, table_key, round_no, result_number, thrown_at, settled_at) VALUES (1, 'american', 10, '17', NOW() - INTERVAL 40 DAY, NOW() - INTERVAL 40 DAY), (2, 'mini', 11, NULL, NULL, NULL)");
        $pdo->exec("INSERT INTO room_roulette_bets (id, round_id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake) VALUES (1, 1, 1, 0, 'straight', NULL, '[\"17\"]', 1, 10, 10)");
        $pdo->exec('INSERT INTO room_roulette_winnings (id, round_id, bet_id, user_id, amount) VALUES (1, 1, 1, 1, 360)');
        $store = new RoomRouletteStore($this->connection);
        $room = new RoomRoulette($store, new Users($this->connection), static fn (): int => RoomClock::throwMs(3, 11) - 60_000, static fn (): int => 1);
        $statements = preg_split('/^\s*-- statement-break\s*$/m', (string) file_get_contents(dirname(__DIR__, 2) . '/migrations/012_roulette_room_retention.sql'));
        self::assertIsArray($statements);
        self::assertCount(26, $statements, 'migration 012 changed: check where this test stops it');
        $kept = fn (): array => [(int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_rounds'), (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_winnings')];

        // Stopped after each change of the winnings table: the winnings know their round but would still go with it
        // (statement 5), then nothing holds them to it at all (statement 9). The old round is not forgotten yet.
        $log = $this->logged(function () use ($pdo, $statements, $room, $kept): void {
            foreach ([5 => 1, 9 => 6] as $stop => $from) {
                for ($index = $from; $index <= $stop; $index++) {
                    $pdo->exec($statements[$index - 1]);
                }
                self::assertSame(0, $room->forgetOld(), "stopped after statement $stop");
                self::assertSame([2, 1], $kept(), "stopped after statement $stop: the round and what it paid are there");
            }
        });
        self::assertSame(2, substr_count($log, 'nothing is forgotten until migration 012 has run'), $log);

        // Stopped before the bets got their unique key (statement 17): chips placed twice on a field are two rows.
        for ($index = 10; $index <= 17; $index++) {
            $pdo->exec($statements[$index - 1]);
        }
        $red = ['type' => 'color', 'value' => 'red', 'targets' => ['1', '3', '5', '7', '9', '11'], 'tokens' => 1, 'multiplier' => 5, 'stake' => 5];
        $store->addBet(2, 1, 2, $red);
        $store->addBet(2, 1, 2, ['tokens' => 2, 'stake' => 10] + $red);
        self::assertSame(2, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_bets WHERE round_id = 2'));

        // The next deploy runs the migration again and finishes it: the chips are one row with their sum, the old
        // round goes, and what it paid stays.
        $this->migrator()->run();
        self::assertSame([['tokens' => 3, 'stake' => 15]], $this->connection->select('SELECT tokens, stake FROM room_roulette_bets WHERE round_id = 2'));
        self::assertSame(1, $room->forgetOld());
        self::assertSame([1, 1], $kept());
        self::assertSame([['round_id' => null, 'bet_id' => null, 'amount' => 360, 'table_key' => 'american', 'round_no' => 10, 'result_number' => '17']], $this->connection->select('SELECT round_id, bet_id, amount, table_key, round_no, result_number FROM room_roulette_winnings'));
        self::assertSame(500, (int) $this->connection->scalar('SELECT credits FROM users WHERE id = 1'), 'no credits move');
    }

    public function testCreatesTheTablesAndRemovesTheStoredProceduresOfEarlierVersions(): void
    {
        $pdo = $this->connection->pdo;
        // An existing database still has procedures; the migrations drop them.
        $pdo->exec('CREATE PROCEDURE sp_page_visit_total() SELECT 1');
        $this->migrator()->run();

        $routines = $pdo->query('SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()');
        self::assertNotFalse($routines);
        self::assertSame([], $routines->fetchAll(\PDO::FETCH_COLUMN));
        self::assertNotFalse($pdo->query('SELECT visit_date, visits FROM page_visits LIMIT 1'));
        self::assertNotFalse($pdo->query('SELECT scope, field, lang, value FROM content_values LIMIT 1'));
        self::assertNotFalse($pdo->query('SELECT username, credits, avatar FROM users LIMIT 1'));
        self::assertNotFalse($pdo->query('SELECT user_id, kind, amount, balance FROM credit_transactions LIMIT 1'));
    }
}
