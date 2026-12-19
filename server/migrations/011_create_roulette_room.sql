-- The Roulette Room (docs/roulette-room.md): four tables that play the same clock-driven rounds for everybody.
-- What each round threw, every bet of every player, and what each winning bet paid. The credits themselves are in
-- credit_transactions (kind roulette-room). Every migration must be idempotent: they all run on every deploy.
-- A database made by an earlier release has these tables without what is marked "012" below; migration
-- 012_roulette_room_retention.sql brings it there (and merges its bets). Keep the two files in step.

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
-- One row per seat, field and chip worth (012: field_key and the unique key; placing again adds tokens and stake to
-- the row). targets_json: the numbers it wins on (JSON list of strings); chip: what one of its tokens is worth;
-- stake: what it cost, taken from the player's credits when it was placed; field_key: RoomRouletteStore::field().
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
	field_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
	UNIQUE KEY room_roulette_bets_field (round_id, user_id, seat, chip, field_key),
	KEY room_roulette_bets_round (round_id),
	KEY room_roulette_bets_user (user_id, id),
	CONSTRAINT room_roulette_bets_round FOREIGN KEY (round_id) REFERENCES room_roulette_rounds (id) ON DELETE CASCADE,
	CONSTRAINT room_roulette_bets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One row per winning bet: amount is what it paid back (its stake with its payout, or half of it for la partage).
-- 012: it outlives its round and its bet (their ids become NULL when they are forgotten after 30 days), with the
-- round's table, number and result written out.
CREATE TABLE IF NOT EXISTS room_roulette_winnings (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	round_id BIGINT UNSIGNED NULL,
	bet_id BIGINT UNSIGNED NULL,
	user_id INT UNSIGNED NOT NULL,
	amount BIGINT UNSIGNED NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	table_key VARCHAR(16) NULL,
	round_no INT UNSIGNED NULL,
	result_number VARCHAR(3) NULL,
	UNIQUE KEY room_roulette_winnings_bet (bet_id),
	KEY room_roulette_winnings_round (round_id),
	KEY room_roulette_winnings_user (user_id, id),
	CONSTRAINT room_roulette_winnings_round_kept FOREIGN KEY (round_id) REFERENCES room_roulette_rounds (id) ON DELETE SET NULL,
	CONSTRAINT room_roulette_winnings_bet_kept FOREIGN KEY (bet_id) REFERENCES room_roulette_bets (id) ON DELETE SET NULL,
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
