-- GDPR (docs/ADMIN_PORTAL.md, "GDPR"): proof of cookie consent, data-subject requests, the Art. 30 register, breaches, versioned
-- policies and their acceptances, the extra profile fields, and the module's settings.
-- Every migration must be idempotent: they all run on every deploy (so: new tables, no ALTER TABLE).
-- Times are Unix seconds (INT UNSIGNED), written by the PHP clock, so deadlines are computed and tested in one place.

-- The module's settings as one JSON document (name 'settings'), the server's signing secret for consent ids
-- (name 'secret', made here once, never sent to a browser) and the summary of the last retention run.
CREATE TABLE IF NOT EXISTS gdpr_settings (
	name VARCHAR(32) NOT NULL PRIMARY KEY,
	value MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
INSERT IGNORE INTO gdpr_settings (name, value) VALUES ('secret', SHA2(RANDOM_BYTES(32), 256));

-- statement-break
-- One row per cookie decision (Art. 7(1) proof). No foreign key: an erased account's rows stay, anonymised.
CREATE TABLE IF NOT EXISTS gdpr_consents (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	consent_id CHAR(36) NOT NULL,
	user_id INT UNSIGNED NULL,
	action VARCHAR(16) NOT NULL,
	services JSON NOT NULL,
	categories JSON NOT NULL,
	consent_version INT UNSIGNED NOT NULL,
	policy_version INT UNSIGNED NULL,
	banner_hash CHAR(64) NOT NULL,
	locale VARCHAR(8) NOT NULL DEFAULT '',
	page VARCHAR(255) NOT NULL DEFAULT '',
	ip VARCHAR(45) NULL,
	user_agent VARCHAR(255) NOT NULL DEFAULT '',
	created_at INT UNSIGNED NOT NULL,
	KEY gdpr_consents_consent (consent_id),
	KEY gdpr_consents_user (user_id),
	KEY gdpr_consents_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Data-subject requests (Art. 12, 15-22). verify_token_hash: sha256 of the e-mailed token, NULL once used.
CREATE TABLE IF NOT EXISTS gdpr_requests (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	uuid CHAR(36) NOT NULL,
	type VARCHAR(16) NOT NULL,
	status VARCHAR(16) NOT NULL,
	user_id INT UNSIGNED NULL,
	email VARCHAR(254) NOT NULL,
	name VARCHAR(120) NOT NULL DEFAULT '',
	details TEXT NOT NULL,
	verify_token_hash CHAR(64) NULL,
	verified_at INT UNSIGNED NULL,
	received_at INT UNSIGNED NULL,
	due_at INT UNSIGNED NULL,
	extended_until INT UNSIGNED NULL,
	extension_reason TEXT NULL,
	completed_at INT UNSIGNED NULL,
	response TEXT NULL,
	handled_by VARCHAR(64) NULL,
	created_at INT UNSIGNED NOT NULL,
	updated_at INT UNSIGNED NOT NULL,
	UNIQUE KEY gdpr_requests_uuid (uuid),
	KEY gdpr_requests_status (status),
	KEY gdpr_requests_email (email),
	KEY gdpr_requests_user (user_id),
	KEY gdpr_requests_token (verify_token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- The audit trail of a request. actor: the admin's name, "subject" or "system".
CREATE TABLE IF NOT EXISTS gdpr_request_events (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	request_id INT UNSIGNED NOT NULL,
	actor VARCHAR(64) NOT NULL,
	event VARCHAR(32) NOT NULL,
	note TEXT NOT NULL,
	created_at INT UNSIGNED NOT NULL,
	KEY gdpr_request_events_request (request_id, id),
	CONSTRAINT gdpr_request_events_request FOREIGN KEY (request_id) REFERENCES gdpr_requests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Records of processing activities (Art. 30).
CREATE TABLE IF NOT EXISTS gdpr_processing_activities (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	name VARCHAR(120) NOT NULL,
	purpose TEXT NOT NULL,
	legal_basis VARCHAR(24) NOT NULL,
	legitimate_interest TEXT NOT NULL,
	data_subjects TEXT NOT NULL,
	data_categories TEXT NOT NULL,
	special_categories TINYINT(1) NOT NULL DEFAULT 0,
	special_categories_note TEXT NOT NULL,
	recipients TEXT NOT NULL,
	third_country_transfers TEXT NOT NULL,
	transfer_safeguards TEXT NOT NULL,
	retention TEXT NOT NULL,
	security_measures TEXT NOT NULL,
	role VARCHAR(12) NOT NULL DEFAULT 'controller',
	created_at INT UNSIGNED NOT NULL,
	updated_at INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- The site's own activities, seeded once (the marker row keeps an activity the admin deleted from coming back).
INSERT INTO gdpr_processing_activities (name, purpose, legal_basis, legitimate_interest, data_subjects, data_categories, special_categories, special_categories_note, recipients, third_country_transfers, transfer_safeguards, retention, security_measures, role, created_at, updated_at)
	SELECT 'Accounts', 'One login for the site: registration, activation, login, settings, play credits.', 'contract', '', 'Registered users', 'Username, e-mail address, password hash, profile picture, credits and their history, registration and acceptance dates', 0, '', 'Hosting provider', 'None', '', 'Until the account is deleted (self-service, or after inactivity when enabled)', 'Argon2id password hashes, hashed tokens, HTTPS, SameSite=Strict session cookie, rate limits', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'CVs and content', 'The CV page and PDF an account builds, and its portfolio images.', 'contract', '', 'Registered users', 'Name, job title, contact details, socials, experience, education, skills, images', 0, '', 'Visitors of a published CV', 'None', '', 'Until the account is deleted', 'Private until published by its owner; escaped output', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'Contact', 'Answering e-mails and phone calls from the contact box.', 'legitimate_interests', 'Answering people who write to us.', 'People who contact us', 'Name, e-mail address, phone number, message', 0, '', 'E-mail provider', 'None', '', 'As long as the conversation needs it, at most 2 years', 'Provider account with two-factor login', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'Cookie consent log', 'Proof of the cookie choices visitors made (Art. 7(1)).', 'legal_obligation', '', 'Visitors', 'Consent id, choices, anonymised IP address, browser, page, time', 0, '', 'None', 'None', '', '24 months, then deleted (anonymised when the account is erased)', 'IP addresses anonymised on arrival; signed consent ids', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'Server logs', 'Keeping the site running and secure.', 'legitimate_interests', 'Detecting errors and attacks.', 'Visitors', 'IP address, address requested, browser, time', 0, '', 'Hosting provider', 'None', '', 'As kept by the hosting provider (rotated)', 'Access limited to the administrator', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'E-mails', 'Account e-mails (activation, password) and answers to privacy requests.', 'contract', '', 'Registered users, people making privacy requests', 'E-mail address, username or name, the message', 0, '', 'E-mail provider', 'None', '', 'As kept by the e-mail provider', 'TLS to the mail server', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded')
	UNION ALL
	SELECT 'Payments', 'Buying play credits in the wallet of Blazing Sun in Space.', 'contract', '', 'Registered users who buy credits', 'Stripe customer id, payment session, amount', 0, '', 'Stripe', 'United States', 'EU-U.S. Data Privacy Framework, standard contractual clauses', 'As long as the law requires for payment records', 'Card data never reaches this site (Stripe Checkout)', 'controller', UNIX_TIMESTAMP(), UNIX_TIMESTAMP() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM gdpr_settings WHERE name = 'activities_seeded');

-- statement-break
INSERT IGNORE INTO gdpr_settings (name, value) VALUES ('activities_seeded', '1');

-- statement-break
-- Personal data breaches (Art. 33/34). Times are Unix seconds; authority_deadline = detected_at + 72 h.
CREATE TABLE IF NOT EXISTS gdpr_breaches (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	uuid CHAR(36) NOT NULL,
	title VARCHAR(200) NOT NULL,
	detected_at INT UNSIGNED NOT NULL,
	occurred_at INT UNSIGNED NULL,
	description TEXT NOT NULL,
	data_categories TEXT NOT NULL,
	subjects_count INT UNSIGNED NOT NULL DEFAULT 0,
	records_count INT UNSIGNED NOT NULL DEFAULT 0,
	consequences TEXT NOT NULL,
	measures TEXT NOT NULL,
	risk VARCHAR(8) NOT NULL,
	authority_deadline INT UNSIGNED NOT NULL,
	authority_notified_at INT UNSIGNED NULL,
	authority_reference VARCHAR(120) NOT NULL DEFAULT '',
	delay_reason TEXT NOT NULL,
	subjects_notified_at INT UNSIGNED NULL,
	status VARCHAR(12) NOT NULL,
	created_by VARCHAR(64) NOT NULL,
	created_at INT UNSIGNED NOT NULL,
	updated_at INT UNSIGNED NOT NULL,
	UNIQUE KEY gdpr_breaches_uuid (uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Versioned documents. Version 1 of the privacy policy and the terms are the pages written in the admin.
CREATE TABLE IF NOT EXISTS gdpr_policies (
	id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	document VARCHAR(8) NOT NULL,
	version INT UNSIGNED NOT NULL,
	title VARCHAR(200) NOT NULL,
	summary_of_changes TEXT NOT NULL,
	url VARCHAR(255) NOT NULL DEFAULT '',
	body MEDIUMTEXT NOT NULL,
	published_at INT UNSIGNED NOT NULL,
	requires_reconsent TINYINT(1) NOT NULL DEFAULT 0,
	UNIQUE KEY gdpr_policies_version (document, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
INSERT IGNORE INTO gdpr_policies (document, version, title, summary_of_changes, url, body, published_at, requires_reconsent) VALUES
	('privacy', 1, 'Privacy Policy', 'First version.', '/privacy/', '', UNIX_TIMESTAMP(), 0),
	('terms', 1, 'Terms and Conditions', 'First version.', '/terms/', '', UNIX_TIMESTAMP(), 0);

-- statement-break
-- Acceptances of the terms and the privacy policy (at registration and after a re-consent notice).
CREATE TABLE IF NOT EXISTS gdpr_acceptances (
	id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
	user_id INT UNSIGNED NOT NULL,
	document VARCHAR(8) NOT NULL,
	version INT UNSIGNED NOT NULL,
	accepted_at INT UNSIGNED NOT NULL,
	ip VARCHAR(45) NULL,
	user_agent VARCHAR(255) NOT NULL DEFAULT '',
	KEY gdpr_acceptances_user (user_id, document, version),
	CONSTRAINT gdpr_acceptances_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- statement-break
-- Profile fields the CV profile (user_profiles) does not have, the marketing opt-in, and what the inactive-account
-- retention needs: the last login and when the warning was sent. full_name and phone live in user_profiles.
CREATE TABLE IF NOT EXISTS gdpr_user_details (
	user_id INT UNSIGNED NOT NULL PRIMARY KEY,
	address VARCHAR(255) NOT NULL DEFAULT '',
	info TEXT NOT NULL,
	marketing_opt_in TINYINT(1) NOT NULL DEFAULT 0,
	marketing_opt_in_at INT UNSIGNED NULL,
	last_seen_at INT UNSIGNED NULL,
	inactive_warned_at INT UNSIGNED NULL,
	CONSTRAINT gdpr_user_details_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
