<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

final class MigrationsTest extends DatabaseTestCase
{
    public function testMigrationsAreIdempotentAndCanRunOnEveryDeploy(): void
    {
        $applied = $this->migrator()->run();

        self::assertSame(['001_create_page_visits.sql', '002_create_content.sql', '003_create_users.sql', '004_drop_stored_procedures.sql', '005_create_old_blazing_sun.sql', '006_create_space.sql', '007_create_roulette.sql', '008_drop_hero_description_and_info.sql', '009_create_cv.sql', '010_create_gdpr.sql', '011_create_roulette_room.sql'], $applied);
        self::assertSame($applied, $this->migrator()->run());
        // The seeded GDPR rows come once, however often the migrations run.
        self::assertSame(7, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_processing_activities'));
        self::assertSame(2, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_policies'));
        self::assertSame(64, strlen((string) $this->connection->scalar("SELECT value FROM gdpr_settings WHERE name = 'secret'")));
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
