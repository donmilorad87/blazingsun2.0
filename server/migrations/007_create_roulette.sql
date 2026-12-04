-- The roulette (/games/roulette/): what an account played and the credits it added from the game, for the game's
-- own history panel. The players are the site's accounts (users); the credits themselves are in credit_transactions.
-- Every migration must be idempotent: they all run on every deploy.

-- One row per spin (event_type game) or top-up (credit, result_number "credit"). bets_json is JSON text:
-- {bets: [the bets as they were played], meta: {amount} for a top-up}.
CREATE TABLE IF NOT EXISTS space_roulette_history (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	event_type VARCHAR(8) NOT NULL,
	result_number VARCHAR(8) NOT NULL,
	total_stake BIGINT UNSIGNED NOT NULL,
	payout BIGINT UNSIGNED NOT NULL,
	bets_json MEDIUMTEXT NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	KEY space_roulette_history_user (user_id, id),
	CONSTRAINT space_roulette_history_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
