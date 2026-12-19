<?php

declare(strict_types=1);

namespace BlazingSun\Api\Database;

use BlazingSun\Api\Config\Config;
use PDO;

/** Lazily opens one PDO connection per request, so routes that don't need the database never connect. */
final class Connection
{
    /** SQLSTATE of a transaction that was rolled back to end a deadlock. */
    private const string DEADLOCK = '40001';
    private const int DEADLOCK_ATTEMPTS = 3;

    private ?PDO $handle = null;

    /** Connects on first access (PHP 8.4 property hook). */
    public PDO $pdo {
        get => $this->handle ??= new PDO($this->config->dsn(), $this->config->dbUser(), $this->config->dbPassword(), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }

    public function __construct(private readonly Config $config)
    {
    }

    /**
     * Runs a SELECT with positional "?" parameters and returns its rows. Values never go into the SQL text.
     *
     * @param list<string|int|null> $params
     * @return list<array<string, mixed>>
     */
    public function select(string $sql, array $params = []): array
    {
        /** @var list<array<string, mixed>> $rows */
        $rows = $this->statement($sql, $params)->fetchAll();

        return $rows;
    }

    /**
     * The first column of the first row, or null when there is no row.
     *
     * @param list<string|int|null> $params
     */
    public function scalar(string $sql, array $params = []): mixed
    {
        $value = $this->statement($sql, $params)->fetchColumn();

        return $value === false ? null : $value;
    }

    /**
     * Runs an INSERT, UPDATE or DELETE and returns the number of rows it changed.
     *
     * @param list<string|int|null> $params
     */
    public function execute(string $sql, array $params = []): int
    {
        return $this->statement($sql, $params)->rowCount();
    }

    /** The id the last INSERT generated. */
    public function lastInsertId(): int
    {
        return (int) $this->pdo->lastInsertId();
    }

    /** @param list<string|int|null> $params */
    private function statement(string $sql, array $params): \PDOStatement
    {
        assert(substr_count($sql, '?') === count($params), 'one value per placeholder');
        $statement = $this->pdo->prepare($sql);
        foreach ($params as $index => $value) {
            $statement->bindValue($index + 1, $value, match (true) {
                is_int($value) => PDO::PARAM_INT,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            });
        }
        $statement->execute();

        return $statement;
    }

    /**
     * Runs $work in a transaction: committed if it returns, rolled back (and rethrown) if it throws. A transaction
     * the database gave up to end a deadlock with another one (two registrations in the same instant) changed
     * nothing and is run again, a few times at most. So $work must do nothing but database work.
     * Called inside a transaction, $work joins it: the outer one commits or rolls back everything (a bet's debit
     * with its rows).
     *
     * @template T
     * @param callable(): T $work
     * @return T
     */
    public function transaction(callable $work): mixed
    {
        if ($this->pdo->inTransaction()) {
            return $work();
        }
        for ($attempt = 1; ; $attempt++) {
            $this->pdo->beginTransaction();
            try {
                $result = $work();
                $this->pdo->commit();

                return $result;
            } catch (\Throwable $error) {
                $this->pdo->rollBack();
                if (!$error instanceof \PDOException || $error->getCode() !== self::DEADLOCK || $attempt === self::DEADLOCK_ATTEMPTS) {
                    throw $error;
                }
                error_log(sprintf('[db] deadlock, running the transaction again (attempt %d)', $attempt));
            }
        }
    }
}
