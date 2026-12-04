-- Page visit counter: one row per day, so the total is SUM(visits) and daily history comes for free.
-- Every migration must be idempotent: they all run on every deploy.

CREATE TABLE IF NOT EXISTS page_visits (
	visit_date DATE NOT NULL PRIMARY KEY,
	visits INT UNSIGNED NOT NULL DEFAULT 0,
	updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
