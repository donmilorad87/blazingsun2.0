<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Database\Connection;

/** CMS content tables: languages, sections, items, values, media and site_meta. */
final readonly class ContentRepository
{
    public function __construct(private Connection $connection)
    {
    }

    /** Loads everything (five queries; the whole site is a few hundred rows). */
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
        ], $this->connection->select('SELECT id, section_slug, item_group FROM items ORDER BY section_slug, item_group, sort_order, id'));

        $values = [];
        foreach ($this->connection->select('SELECT scope, field, lang, value FROM content_values') as $row) {
            $values[(string) $row['scope']][(string) $row['field']][(string) $row['lang']] = (string) $row['value'];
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

        return $this->connection->lastInsertId();
    }

    public function setItemOrder(int $id, int $sortOrder): void
    {
        $this->connection->execute('UPDATE items SET sort_order = ? WHERE id = ?', [$sortOrder, $id]);
    }

    public function deleteItem(int $id): void
    {
        $this->connection->execute('DELETE FROM content_values WHERE scope = ?', [Content::itemScope($id)]);
        $this->connection->execute('DELETE FROM items WHERE id = ?', [$id]);
    }

    public function setNav(string $section, bool $inNav): void
    {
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
