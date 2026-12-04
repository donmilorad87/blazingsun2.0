-- Blazing Sun Old (/old/, the 2019 project kept as it was, see old/README.md). Its own two tables, used only by
-- old/controller.php. The 2019 repository has no schema: this one is rebuilt from the queries in that file.
CREATE TABLE IF NOT EXISTS korisnik (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    username VARCHAR(191) NOT NULL,
    email VARCHAR(254) NOT NULL,
    pass TEXT NOT NULL,
    hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    active TINYINT UNSIGNED NOT NULL DEFAULT 0,
    token TEXT NULL,
    stranica VARCHAR(64) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY korisnik_username (username),
    KEY korisnik_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- statement-break
-- The app's pages. A logged-in user (level 1) may open a page whose level is lower.
CREATE TABLE IF NOT EXISTS stranica (
    ime VARCHAR(64) NOT NULL,
    nivoPristupa INT NOT NULL DEFAULT 0,
    hash VARCHAR(64) NOT NULL,
    PRIMARY KEY (ime)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- statement-break
INSERT IGNORE INTO stranica (ime, nivoPristupa, hash) VALUES
    ('naslovna', 0, SHA2('naslovna', 256)),
    ('bingo', 0, SHA2('bingo', 256)),
    ('privacy-policy', 0, SHA2('privacy-policy', 256));
