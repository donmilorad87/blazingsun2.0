<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/** Page visit counter: one row per day in page_visits, so the total is the sum. */
final readonly class PageVisit
{
    public function __construct(private Connection $connection)
    {
    }

    /** Counts one visit and returns the new all-time total. */
    public function record(): int
    {
        $this->connection->execute('INSERT INTO page_visits (visit_date, visits) VALUES (CURRENT_DATE(), 1) ON DUPLICATE KEY UPDATE visits = visits + 1');

        return $this->total();
    }

    public function total(): int
    {
        return (int) $this->connection->scalar('SELECT COALESCE(SUM(visits), 0) FROM page_visits');
    }
}
