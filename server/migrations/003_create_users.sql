-- Blazing Sun accounts (one login for the whole site), their play credits and the history of every credit change.
-- Every migration must be idempotent: they all run on every deploy.

-- The first version kept accounts in bingo_users; it was never deployed.
DROP TABLE IF EXISTS bingo_users;

-- statement-break
-- Passwords are argon2id hashes. activation_hash and reset_hash are sha256 hashes of the tokens sent by e-mail.
-- avatar is a file name in uploads/avatars (NULL: the placeholder picture). reset_expires is Unix time.
CREATE TABLE IF NOT EXISTS users (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	username VARCHAR(32) NOT NULL,
	email VARCHAR(254) NOT NULL,
	password_hash VARCHAR(255) NOT NULL,
	activation_hash CHAR(64) NULL,
	activated_at TIMESTAMP NULL,
	reset_hash CHAR(64) NULL,
	reset_expires INT UNSIGNED NOT NULL DEFAULT 0,
	avatar VARCHAR(64) NULL,
	credits BIGINT UNSIGNED NOT NULL DEFAULT 0,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE KEY users_username (username),
	UNIQUE KEY users_email (email),
	KEY users_activation (activation_hash),
	KEY users_reset (reset_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One row per change of a balance. kind: gift (welcome credits), add (the wallet's button), bingo (one draw).
-- amount is the change (negative when a draw lost more than it won); balance is the balance after it.
CREATE TABLE IF NOT EXISTS credit_transactions (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	kind VARCHAR(16) NOT NULL,
	amount BIGINT NOT NULL,
	balance BIGINT UNSIGNED NOT NULL,
	note VARCHAR(120) NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	KEY credit_transactions_user (user_id, id),
	CONSTRAINT credit_transactions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
