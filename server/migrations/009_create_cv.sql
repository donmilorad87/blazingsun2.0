-- The CV of an account (/cv/{username}/): the same content tables as the home page, per account.
-- Every migration must be idempotent: they all run on every deploy (so: new tables, no ALTER TABLE).

-- Three sections only a CV has. Never in the home page's menu.
INSERT IGNORE INTO sections (slug, sort_order, in_nav) VALUES
	('skills', 7, 0),
	('portfolio', 9, 0),
	('education', 8, 0);

-- statement-break
-- Whose item it is. An item without a row here belongs to the home page. An account's own section values live in
-- content_values under the scope "user:{id}:section:{slug}" (see ContentRepository).
-- No cascade from users: an item that lost its row here would show up on the home page, so deleting an account that
-- has a CV must delete its items first (pending accounts, the only ones deleted today, have none).
CREATE TABLE IF NOT EXISTS item_owners (
	item_id INT UNSIGNED NOT NULL PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	KEY item_owners_user (user_id),
	CONSTRAINT item_owners_item FOREIGN KEY (item_id) REFERENCES items (id) ON DELETE CASCADE,
	CONSTRAINT item_owners_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- What an account says about itself in its settings (name, phone, socials…) and its CV's template and visibility:
-- one JSON document, validated by Account\Profile on every save.
CREATE TABLE IF NOT EXISTS user_profiles (
	user_id INT UNSIGNED NOT NULL PRIMARY KEY,
	data JSON NOT NULL,
	CONSTRAINT user_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
