<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Database\Connection;

/**
 * CMS content tables: languages, sections, items, values, media and site_meta.
 *
 * One repository reads and writes the content of one owner: 0 is the home page (the admin's), any other number
 * the CV of that account. An account's snapshot has the site's languages, media and settings (header, footer,
 * labels: its page wears the site's frame) and its own sections and items, under the same scopes as the home page's,
 * so everything that reads a Content works for both. In the tables an account's section values are kept under
 * "user:{id}:section:{slug}" and its items are listed in item_owners.
 */
final readonly class ContentRepository
{
    /** The site's own scopes an account's page shows too (never written by an account). */
    private const string SITE_SCOPES = "'header', 'footer', 'labels', 'legal', 'gdpr'";

    public function __construct(private Connection $connection, private int $owner = 0)
    {
        assert($owner >= 0, 'an owner is an account id, or 0 for the home page');
    }

    /** The same tables, for another owner's content. */
    public function forOwner(int $owner): self
    {
        return new self($this->connection, $owner);
    }

    /** Loads everything of this owner (five queries; a page is a few hundred rows). */
    public function snapshot(): Content
    {
        $languages = array_map(static fn (array $row): array => [
            'iso2' => (string) $row['iso2'],
            'iso3' => (string) $row['iso3'],
            'name' => (string) $row['name'],
            'flag_media_id' => $row['flag_media_id'] === null ? null : (int) $row['flag_media_id'],
            'is_main' => (bool) $row['is_main'],
        ], $this->connection->select('SELECT iso2, iso3, name, flag_media_id, is_main FROM languages ORDER BY sort_order, iso2'));

        $nav = [];
        foreach ($this->connection->select('SELECT slug, in_nav FROM sections ORDER BY sort_order') as $row) {
            $nav[(string) $row['slug']] = (bool) $row['in_nav'];
        }

        $items = array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'section' => (string) $row['section_slug'],
            'group' => (string) $row['item_group'],
        ], $this->owner === 0
            ? $this->connection->select('SELECT id, section_slug, item_group FROM items WHERE id NOT IN (SELECT item_id FROM item_owners) ORDER BY section_slug, item_group, sort_order, id')
            : $this->connection->select('SELECT id, section_slug, item_group FROM items WHERE id IN (SELECT item_id FROM item_owners WHERE user_id = ?) ORDER BY section_slug, item_group, sort_order, id', [$this->owner]));

        $values = [];
        $prefix = $this->prefix();
        $rows = $this->owner === 0
            ? $this->connection->select("SELECT scope, field, lang, value FROM content_values WHERE scope NOT LIKE 'user:%' AND scope NOT IN (SELECT CONCAT('item:', item_id) FROM item_owners)")
            : $this->connection->select(
                'SELECT scope, field, lang, value FROM content_values WHERE scope IN (' . self::SITE_SCOPES . ") OR scope LIKE ? OR scope IN (SELECT CONCAT('item:', item_id) FROM item_owners WHERE user_id = ?)",
                [$prefix . '%', $this->owner],
            );
        foreach ($rows as $row) {
            $scope = (string) $row['scope'];
            if ($prefix !== '' && str_starts_with($scope, $prefix)) {
                $scope = substr($scope, strlen($prefix));
            }
            $values[$scope][(string) $row['field']][(string) $row['lang']] = (string) $row['value'];
        }

        $media = [];
        foreach ($this->connection->select('SELECT id, kind, path, variants, width, height FROM media ORDER BY id') as $row) {
            $variants = json_decode((string) $row['variants'], true, 8, JSON_THROW_ON_ERROR);
            $media[(int) $row['id']] = [
                'id' => (int) $row['id'],
                'kind' => (string) $row['kind'],
                'path' => (string) $row['path'],
                'variants' => is_array($variants) ? $variants : [],
                'width' => (int) $row['width'],
                'height' => (int) $row['height'],
            ];
        }

        return new Content($languages, $nav, $items, $values, $media);
    }

    public function setValue(string $scope, string $field, string $lang, string $value): void
    {
        $scope = $this->stored($scope);
        // An empty value is no value: the page then falls back to the main language.
        if ($value === '') {
            $this->connection->execute('DELETE FROM content_values WHERE scope = ? AND field = ? AND lang = ?', [$scope, $field, $lang]);

            return;
        }
        $this->connection->execute('INSERT INTO content_values (scope, field, lang, value) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [$scope, $field, $lang, $value]);
    }

    public function createItem(string $section, string $group, int $sortOrder): int
    {
        $this->connection->execute('INSERT INTO items (section_slug, item_group, sort_order) VALUES (?, ?, ?)', [$section, $group, $sortOrder]);
        $id = $this->connection->lastInsertId();
        if ($this->owner !== 0) {
            $this->connection->execute('INSERT INTO item_owners (item_id, user_id) VALUES (?, ?)', [$id, $this->owner]);
        }

        return $id;
    }

    public function setItemOrder(int $id, int $sortOrder): void
    {
        $this->assertOwns($id);
        $this->connection->execute('UPDATE items SET sort_order = ? WHERE id = ?', [$sortOrder, $id]);
    }

    public function deleteItem(int $id): void
    {
        $this->assertOwns($id);
        $this->connection->execute('DELETE FROM content_values WHERE scope = ?', [Content::itemScope($id)]);
        $this->connection->execute('DELETE FROM items WHERE id = ?', [$id]);
    }

    /** The site's menu is the home page's: an account's sections are never in it. */
    public function setNav(string $section, bool $inNav): void
    {
        if ($this->owner !== 0) {
            return;
        }
        $this->connection->execute('UPDATE sections SET in_nav = ? WHERE slug = ?', [$inNav ? 1 : 0, $section]);
    }

    public function saveLanguage(string $iso2, string $iso3, string $name, ?int $flagMediaId): void
    {
        if ($this->connection->scalar('SELECT 1 FROM languages WHERE iso2 = ?', [$iso2]) !== null) {
            $this->connection->execute('UPDATE languages SET iso3 = ?, name = ?, flag_media_id = ? WHERE iso2 = ?', [$iso3, $name, $flagMediaId, $iso2]);

            return;
        }
        // A new language goes last; the very first one becomes the main language.
        $this->connection->execute(
            'INSERT INTO languages (iso2, iso3, name, flag_media_id, is_main, sort_order) SELECT ?, ?, ?, ?, COUNT(*) = 0, COALESCE(MAX(sort_order), 0) + 1 FROM languages',
            [$iso2, $iso3, $name, $flagMediaId],
        );
    }

    public function deleteLanguage(string $iso2): void
    {
        if ($this->connection->scalar('SELECT is_main FROM languages WHERE iso2 = ?', [$iso2]) === 1) {
            throw new \LogicException('The main language cannot be deleted');
        }
        $this->connection->execute('DELETE FROM content_values WHERE lang = ?', [$iso2]);
        $this->connection->execute('DELETE FROM languages WHERE iso2 = ?', [$iso2]);
    }

    public function setMainLanguage(string $iso2): void
    {
        if ($this->connection->scalar('SELECT 1 FROM languages WHERE iso2 = ?', [$iso2]) === null) {
            throw new \LogicException('Unknown language');
        }
        $this->connection->execute('UPDATE languages SET is_main = (iso2 = ?)', [$iso2]);
    }

    /** @param array<string, mixed> $variants */
    public function createMedia(string $kind, string $path, array $variants, int $width, int $height): int
    {
        $this->connection->execute('INSERT INTO media (kind, path, variants, width, height) VALUES (?, ?, ?, ?, ?)', [$kind, $path, json_encode($variants, JSON_THROW_ON_ERROR), $width, $height]);

        return $this->connection->lastInsertId();
    }

    public function meta(string $key): ?string
    {
        $value = $this->connection->scalar('SELECT meta_value FROM site_meta WHERE meta_key = ?', [$key]);

        return $value === null ? null : (string) $value;
    }

    public function setMeta(string $key, string $value): void
    {
        $this->connection->execute('INSERT INTO site_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)', [$key, $value]);
    }

    /** Copies every text of $from that $to does not have yet, in this owner's sections and items. Returns how many. */
    public function copyLanguage(string $from, string $to): int
    {
        assert($from !== '' && $to !== '' && $from !== $to, 'two different languages');
        [$where, $params] = $this->owner === 0
            ? ["v.scope NOT LIKE 'user:%' AND v.scope NOT IN (SELECT CONCAT('item:', item_id) FROM item_owners)", []]
            : ["(v.scope LIKE ? OR v.scope IN (SELECT CONCAT('item:', item_id) FROM item_owners WHERE user_id = ?))", [$this->prefix() . '%', $this->owner]];

        return $this->connection->execute(
            "INSERT IGNORE INTO content_values (scope, field, lang, value) SELECT v.scope, v.field, ?, v.value FROM content_values v WHERE v.lang = ? AND $where",
            [$to, $from, ...$params],
        );
    }

    /** "user:{id}:" in front of an account's section scopes in the table; '' for the home page. */
    private function prefix(): string
    {
        return $this->owner === 0 ? '' : "user:{$this->owner}:";
    }

    /**
     * The scope as the table has it. An account writes its own sections, never the site's settings. Item scopes are
     * the same for every owner: whose item it is was checked when it was created or ordered (assertOwns), in the
     * same transaction, so the values of an item need no query each.
     */
    private function stored(string $scope): string
    {
        if ($this->owner === 0 || str_starts_with($scope, 'item:')) {
            return $scope;
        }
        if (!str_starts_with($scope, 'section:')) {
            throw new \LogicException("An account cannot write the site's $scope");
        }

        return $this->prefix() . $scope;
    }

    /** An item is changed by its owner only: the home page's by owner 0, an account's by that account. */
    private function assertOwns(int $id): void
    {
        $owner = (int) ($this->connection->scalar('SELECT user_id FROM item_owners WHERE item_id = ?', [$id]) ?? 0);
        if ($owner !== $this->owner) {
            throw new \LogicException("Item $id belongs to another owner");
        }
    }

    /**
     * @template T
     * @param callable(): T $work
     * @return T
     */
    public function transaction(callable $work): mixed
    {
        return $this->connection->transaction($work);
    }
}
