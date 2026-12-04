-- The database is used with plain SQL from the model classes (src/Models); the stored procedures of earlier
-- versions are removed. Every migration must be idempotent: they all run on every deploy.

DROP PROCEDURE IF EXISTS sp_page_visit_record;
-- statement-break
DROP PROCEDURE IF EXISTS sp_page_visit_total;
-- statement-break
DROP PROCEDURE IF EXISTS sp_meta_get;
-- statement-break
DROP PROCEDURE IF EXISTS sp_meta_set;
-- statement-break
DROP PROCEDURE IF EXISTS sp_media_create;
-- statement-break
DROP PROCEDURE IF EXISTS sp_media_list;
-- statement-break
DROP PROCEDURE IF EXISTS sp_language_list;
-- statement-break
DROP PROCEDURE IF EXISTS sp_language_save;
-- statement-break
DROP PROCEDURE IF EXISTS sp_language_delete;
-- statement-break
DROP PROCEDURE IF EXISTS sp_language_set_main;
-- statement-break
DROP PROCEDURE IF EXISTS sp_section_list;
-- statement-break
DROP PROCEDURE IF EXISTS sp_section_set_nav;
-- statement-break
DROP PROCEDURE IF EXISTS sp_item_list;
-- statement-break
DROP PROCEDURE IF EXISTS sp_item_create;
-- statement-break
DROP PROCEDURE IF EXISTS sp_item_set_order;
-- statement-break
DROP PROCEDURE IF EXISTS sp_item_delete;
-- statement-break
DROP PROCEDURE IF EXISTS sp_value_list;
-- statement-break
DROP PROCEDURE IF EXISTS sp_value_set;
-- statement-break
DROP PROCEDURE IF EXISTS sp_login_failure_count;
-- statement-break
DROP PROCEDURE IF EXISTS sp_login_failure_record;
-- statement-break
DROP PROCEDURE IF EXISTS sp_login_failure_clear;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_user_create;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_user_activate;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_user_by_username;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_user_by_id;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_credits_add;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_settle;
-- statement-break
DROP PROCEDURE IF EXISTS sp_bingo_user_delete_pending;
