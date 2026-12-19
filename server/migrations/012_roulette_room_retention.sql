-- The Roulette Room keeps less (docs/roulette-room.md): a seat's chips of one worth on one field of a round are one
-- bet row, and a settled round goes after 30 days with its bets, while what it paid stays readable by itself.
-- Every migration must be idempotent: they all run on every deploy. MySQL has no ADD COLUMN IF NOT EXISTS, so each
-- change of a table asks information_schema first and runs as a prepared statement (DO 0: nothing to do).

-- A winnings row knows its table, round and number itself.
SET @step = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_winnings' AND COLUMN_NAME = 'table_key') = 0,
	'ALTER TABLE room_roulette_winnings ADD COLUMN table_key VARCHAR(16) NULL, ADD COLUMN round_no INT UNSIGNED NULL, ADD COLUMN result_number VARCHAR(3) NULL',
	'DO 0');
-- statement-break
PREPARE step FROM @step;
-- statement-break
EXECUTE step;
-- statement-break
DEALLOCATE PREPARE step;
-- statement-break
UPDATE room_roulette_winnings w JOIN room_roulette_rounds r ON r.id = w.round_id
SET w.table_key = r.table_key, w.round_no = r.round_no, w.result_number = r.result_number
WHERE w.table_key IS NULL;

-- statement-break
-- It outlives its round and its bet: their ids become NULL instead of taking the row along.
SET @step = IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_winnings' AND CONSTRAINT_NAME = 'room_roulette_winnings_round' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1,
	'ALTER TABLE room_roulette_winnings DROP FOREIGN KEY room_roulette_winnings_round, DROP FOREIGN KEY room_roulette_winnings_bet, MODIFY round_id BIGINT UNSIGNED NULL, MODIFY bet_id BIGINT UNSIGNED NULL',
	'DO 0');
-- statement-break
PREPARE step FROM @step;
-- statement-break
EXECUTE step;
-- statement-break
DEALLOCATE PREPARE step;
-- statement-break
SET @step = IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_winnings' AND CONSTRAINT_NAME = 'room_roulette_winnings_round_kept' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0,
	'ALTER TABLE room_roulette_winnings ADD CONSTRAINT room_roulette_winnings_round_kept FOREIGN KEY (round_id) REFERENCES room_roulette_rounds (id) ON DELETE SET NULL, ADD CONSTRAINT room_roulette_winnings_bet_kept FOREIGN KEY (bet_id) REFERENCES room_roulette_bets (id) ON DELETE SET NULL',
	'DO 0');
-- statement-break
PREPARE step FROM @step;
-- statement-break
EXECUTE step;
-- statement-break
DEALLOCATE PREPARE step;

-- statement-break
-- field_key names the field a bet lies on: "type|value|numbers" (RoomRouletteStore::field()).
SET @step = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_bets' AND COLUMN_NAME = 'field_key') = 0,
	'ALTER TABLE room_roulette_bets ADD COLUMN field_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT \'\'',
	'DO 0');
-- statement-break
PREPARE step FROM @step;
-- statement-break
EXECUTE step;
-- statement-break
DEALLOCATE PREPARE step;

-- statement-break
-- The bets placed before: named, then merged, in one transaction (all of it or none; a second run finds nothing).
-- Their numbers stay in the order they were sent in. What a merged bet was paid stays in its winnings rows as it
-- was paid (the rows of the bets that go lose their bet_id), and no credits move.
START TRANSACTION;
-- statement-break
UPDATE room_roulette_bets
SET field_key = CONCAT(bet_type, '|', COALESCE(bet_value, ''), '|', REPLACE(REPLACE(REPLACE(REPLACE(targets_json, '[', ''), ']', ''), '"', ''), ' ', ''))
WHERE field_key = '';
-- statement-break
UPDATE room_roulette_bets kept
JOIN (
	SELECT MIN(id) AS id, SUM(tokens) AS tokens, SUM(stake) AS stake
	FROM room_roulette_bets GROUP BY round_id, user_id, seat, chip, field_key HAVING COUNT(*) > 1
) merged ON merged.id = kept.id
SET kept.tokens = merged.tokens, kept.stake = merged.stake;
-- statement-break
DELETE gone FROM room_roulette_bets gone
JOIN (
	SELECT MIN(id) AS id, round_id, user_id, seat, chip, field_key
	FROM room_roulette_bets GROUP BY round_id, user_id, seat, chip, field_key HAVING COUNT(*) > 1
) kept ON kept.round_id = gone.round_id AND kept.user_id = gone.user_id AND kept.seat = gone.seat AND kept.chip = gone.chip AND kept.field_key = gone.field_key AND kept.id <> gone.id;
-- statement-break
COMMIT;

-- statement-break
-- From here on the database itself keeps it to one row: placing again adds to it (RoomRouletteStore::addBet()).
SET @step = IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_bets' AND INDEX_NAME = 'room_roulette_bets_field') = 0,
	'ALTER TABLE room_roulette_bets ADD UNIQUE KEY room_roulette_bets_field (round_id, user_id, seat, chip, field_key)',
	'DO 0');
-- statement-break
PREPARE step FROM @step;
-- statement-break
EXECUTE step;
-- statement-break
DEALLOCATE PREPARE step;
