-- Collation: every table is declared utf8mb4_unicode_ci explicitly (the database default differs between hosts).
-- CMS content behind /adminportal: languages, the fixed page sections, their items, translated values and uploads.
-- Every migration must be idempotent: they all run on every deploy. Content itself is seeded once by
-- ContentSeeder (guarded by site_meta.content_seeded), never here, so deleted items don't come back.

CREATE TABLE IF NOT EXISTS site_meta (
	meta_key VARCHAR(64) NOT NULL PRIMARY KEY,
	meta_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- One uploaded (or seeded) image. path is the URL prefix; variants lists the generated files:
-- raster/animated: {"webp":[24,48],"fallback":"png","fallbackWidths":[24,48]} → {path}-{width}.{format}
-- svg:             {"svg":true}                                                → {path}.svg
CREATE TABLE IF NOT EXISTS media (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	kind VARCHAR(16) NOT NULL,
	path VARCHAR(255) NOT NULL,
	variants JSON NOT NULL,
	width INT UNSIGNED NOT NULL,
	height INT UNSIGNED NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
CREATE TABLE IF NOT EXISTS languages (
	iso2 CHAR(2) NOT NULL PRIMARY KEY,
	iso3 CHAR(3) NOT NULL,
	name VARCHAR(64) NOT NULL,
	flag_media_id INT UNSIGNED NULL,
	is_main TINYINT(1) NOT NULL DEFAULT 0,
	sort_order INT NOT NULL DEFAULT 0,
	UNIQUE KEY languages_iso3 (iso3),
	CONSTRAINT languages_flag FOREIGN KEY (flag_media_id) REFERENCES media (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- The page's sections are fixed (they can be edited, not added or removed).
CREATE TABLE IF NOT EXISTS sections (
	slug VARCHAR(32) NOT NULL PRIMARY KEY,
	sort_order INT NOT NULL,
	in_nav TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- INSERT IGNORE: a later deploy never resets the menu visibility chosen in the admin.
INSERT IGNORE INTO sections (slug, sort_order, in_nav) VALUES
	('hero', 0, 0),
	('about', 1, 1),
	('stack', 2, 1),
	('experience', 3, 1),
	('projects', 4, 1),
	('cv', 5, 0),
	('contact', 6, 1);

-- statement-break
-- A repeatable entry in a section (a card, a job, a contact link…). Its fields live in content_values (scope "item:{id}").
CREATE TABLE IF NOT EXISTS items (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	section_slug VARCHAR(32) NOT NULL,
	item_group VARCHAR(32) NOT NULL,
	sort_order INT NOT NULL DEFAULT 0,
	KEY items_order (section_slug, item_group, sort_order),
	CONSTRAINT items_section FOREIGN KEY (section_slug) REFERENCES sections (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Every editable value. scope: "section:{slug}", "item:{id}", "header", "footer" or "labels".
-- lang is the language's iso2, or '' for values that are not translated (URLs, numbers, image ids).
CREATE TABLE IF NOT EXISTS content_values (
	scope VARCHAR(64) NOT NULL,
	field VARCHAR(64) NOT NULL,
	lang VARCHAR(2) NOT NULL DEFAULT '',
	value TEXT NOT NULL,
	PRIMARY KEY (scope, field, lang)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Failed admin logins, for rate limiting by IP.
CREATE TABLE IF NOT EXISTS login_failures (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	ip VARCHAR(45) NOT NULL,
	failed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	KEY login_failures_ip (ip, failed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
