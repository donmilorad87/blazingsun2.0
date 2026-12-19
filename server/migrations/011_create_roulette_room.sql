-- The Roulette Room (docs/roulette-room.md): four tables that play the same clock-driven rounds for everybody.
-- What each round threw, every bet of every player, and what each winning bet paid. The credits themselves are in
-- credit_transactions (kind roulette-room). Every migration must be idempotent: they all run on every deploy.

-- One row per round that somebody watched or bet on. result_number is drawn at the throw, never before, and is
-- written together with settled_at (the round's bets were paid in the same transaction).
CREATE TABLE IF NOT EXISTS room_roulette_rounds (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	table_key VARCHAR(16) NOT NULL,
	round_no INT UNSIGNED NOT NULL,
	result_number VARCHAR(3) NULL,
	thrown_at TIMESTAMP NULL,
	settled_at TIMESTAMP NULL,
	UNIQUE KEY room_roulette_rounds_round (table_key, round_no),
	KEY room_roulette_rounds_open (settled_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One row per placed bet. targets_json: the numbers it wins on (JSON list of strings); chip: what one of its
-- tokens is worth; stake: what it cost, taken from the player's credits when it was placed.
CREATE TABLE IF NOT EXISTS room_roulette_bets (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	round_id BIGINT UNSIGNED NOT NULL,
	user_id INT UNSIGNED NOT NULL,
	seat TINYINT UNSIGNED NOT NULL,
	bet_type VARCHAR(16) NOT NULL,
	bet_value VARCHAR(16) NULL,
	targets_json TEXT NOT NULL,
	tokens SMALLINT UNSIGNED NOT NULL,
	chip SMALLINT UNSIGNED NOT NULL,
	stake INT UNSIGNED NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	KEY room_roulette_bets_round (round_id),
	KEY room_roulette_bets_user (user_id, id),
	CONSTRAINT room_roulette_bets_round FOREIGN KEY (round_id) REFERENCES room_roulette_rounds (id) ON DELETE CASCADE,
	CONSTRAINT room_roulette_bets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One row per winning bet: amount is what it paid back (its stake with its payout, or half of it for la partage).
CREATE TABLE IF NOT EXISTS room_roulette_winnings (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	round_id BIGINT UNSIGNED NOT NULL,
	bet_id BIGINT UNSIGNED NOT NULL,
	user_id INT UNSIGNED NOT NULL,
	amount BIGINT UNSIGNED NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE KEY room_roulette_winnings_bet (bet_id),
	KEY room_roulette_winnings_round (round_id),
	KEY room_roulette_winnings_user (user_id, id),
	CONSTRAINT room_roulette_winnings_round FOREIGN KEY (round_id) REFERENCES room_roulette_rounds (id) ON DELETE CASCADE,
	CONSTRAINT room_roulette_winnings_bet FOREIGN KEY (bet_id) REFERENCES room_roulette_bets (id) ON DELETE CASCADE,
	CONSTRAINT room_roulette_winnings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Who sits where: 8 seats (0 to 7) at each table, an account at one seat at most. expires_at is Unix time: a seat
-- nobody renewed is free again.
CREATE TABLE IF NOT EXISTS room_roulette_seats (
	table_key VARCHAR(16) NOT NULL,
	seat TINYINT UNSIGNED NOT NULL,
	user_id INT UNSIGNED NOT NULL,
	figure VARCHAR(32) NOT NULL DEFAULT '',
	expires_at INT UNSIGNED NOT NULL,
	PRIMARY KEY (table_key, seat),
	UNIQUE KEY room_roulette_seats_user (user_id),
	CONSTRAINT room_roulette_seats_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
