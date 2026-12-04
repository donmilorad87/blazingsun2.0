-- Blazing Sun in Space (/space/): the slot machine's spins with their mini game, and the Stripe side of the wallet.
-- The players are the site's accounts (users) and the game is played with their credits (credit_transactions).
-- Every migration must be idempotent: they all run on every deploy.

-- One row per spin. The *_json columns are JSON text as the game produced it. mini_game_triggered with
-- mini_game_mode NULL: the spin opened a mini game that was not played yet; playing it fills the mini_game_* columns.
CREATE TABLE IF NOT EXISTS space_spins (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	reels_json VARCHAR(64) NOT NULL,
	grid_json VARCHAR(255) NULL,
	active_lines_json VARCHAR(32) NOT NULL,
	winning_lines_json TEXT NOT NULL,
	reward_mode VARCHAR(8) NOT NULL,
	game_type VARCHAR(16) NOT NULL,
	bet_per_line BIGINT UNSIGNED NOT NULL,
	total_bet BIGINT UNSIGNED NOT NULL,
	total_payout BIGINT UNSIGNED NOT NULL,
	net_result BIGINT NOT NULL,
	joker_position TINYINT UNSIGNED NULL,
	joker_cost BIGINT UNSIGNED NOT NULL DEFAULT 0,
	mini_game_triggered TINYINT(1) NOT NULL DEFAULT 0,
	mini_game_mode VARCHAR(8) NULL,
	mini_game_played_json TEXT NULL,
	mini_game_drawn_json VARCHAR(64) NULL,
	mini_game_total_bet BIGINT UNSIGNED NULL,
	mini_game_total_payout BIGINT UNSIGNED NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	KEY space_spins_user (user_id, id),
	CONSTRAINT space_spins_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- The Stripe customer of an account and the card it pays with by default.
CREATE TABLE IF NOT EXISTS space_stripe_customers (
	user_id INT UNSIGNED NOT NULL PRIMARY KEY,
	customer_id VARCHAR(64) NOT NULL,
	default_payment_method VARCHAR(64) NULL,
	CONSTRAINT space_stripe_customers_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One row per paid Stripe Checkout session: a top-up is credited only once, however often Stripe reports it.
CREATE TABLE IF NOT EXISTS space_topups (
	session_id VARCHAR(128) NOT NULL PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	credits INT UNSIGNED NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT space_topups_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
