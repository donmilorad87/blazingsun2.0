<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSubjects;
use Closure;

/**
 * The registry of exporters and erasers (§4): what the site keeps about a person, as one export (the profile's
 * "My data", its ZIP download, and the admin's export for a request), and the erasure of all of it.
 *
 * Export document: {schema: "gdpr-export/1", exported_at, subject: {id, email}, groups: [{key, label, items: [{field: value}]}]}
 *
 * @phpstan-type Group array{key: string, label: string, items: list<array<string, string>>}
 * @phpstan-type Export array{schema: string, exported_at: string, subject: array{id: int|null, email: string}, groups: list<Group>}
 */
final readonly class PersonalData
{
    public const string SCHEMA = 'gdpr-export/1';

    /**
     * @param Closure(): int $clock
     * @param Closure(int): void|null $erased told the account that was erased (its live streams end with it, as at a logout)
     */
    public function __construct(
        private GdprSubjects $subjects,
        private GdprConsents $consents,
        private GdprRequests $requests,
        private GdprRecords $records,
        private Avatars $avatars,
        private Closure $clock,
        private ?Closure $erased = null,
    ) {
    }

    /**
     * Every group the exporters return. Without an account (a guest's request) only what is kept by e-mail address.
     *
     * @return Export
     */
    public function export(?int $userId, string $email): array
    {
        $groups = [];
        if ($userId !== null) {
            foreach ($this->subjects->rows($userId) as $key => $group) {
                $groups[] = ['key' => $key, 'label' => $group['label'], 'items' => $group['rows']];
            }
            array_splice($groups, 1, 0, [['key' => 'profile', 'label' => 'Profile', 'items' => $this->profile($userId)]]);
            $groups[] = ['key' => 'consents', 'label' => 'Cookie consents', 'items' => array_map(static fn (array $row): array => [
                'consent_id' => $row['consent_id'], 'action' => $row['action'], 'services' => implode(', ', $row['services']),
                'categories' => implode(', ', $row['categories']), 'consent_version' => (string) $row['consent_version'],
                'page' => $row['page'], 'ip' => (string) $row['ip'], 'user_agent' => $row['user_agent'], 'time' => self::time($row['created_at']),
            ], $this->consents->forUser($userId))];
            $groups[] = ['key' => 'acceptances', 'label' => 'Accepted policies', 'items' => array_map(static fn (array $row): array => [
                'document' => $row['document'], 'version' => (string) $row['version'], 'accepted_at' => self::time($row['accepted_at']), 'ip' => (string) $row['ip'], 'user_agent' => $row['user_agent'],
            ], $this->records->acceptances($userId))];
        }
        $groups[] = ['key' => 'requests', 'label' => 'Privacy requests', 'items' => array_map(static fn (array $row): array => [
            'reference' => $row['uuid'], 'type' => $row['type'], 'status' => $row['status'], 'email' => $row['email'], 'name' => $row['name'], 'details' => $row['details'],
            'received_at' => self::time($row['received_at']), 'completed_at' => self::time($row['completed_at']), 'response' => $row['response'],
        ], $this->requests->forSubject($userId, $email))];

        return ['schema' => self::SCHEMA, 'exported_at' => gmdate('c', ($this->clock)()), 'subject' => ['id' => $userId, 'email' => $email], 'groups' => $groups];
    }

    /**
     * The export as a ZIP: the JSON (machine-readable, Art. 20) and an HTML page to read it (escaped text only).
     *
     * @param Export $export
     */
    public function zip(array $export): string
    {
        return Zip::build([
            // Invalid UTF-8 in a stored value becomes U+FFFD instead of failing the whole export; other errors throw.
            'my-data.json' => json_encode($export, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'my-data.html' => self::html($export),
        ]);
    }

    /** Erases an account and its data (every registered eraser); its consent proof stays, anonymised. */
    public function erase(int $userId): void
    {
        $avatar = $this->subjects->delete($userId);
        $this->avatars->delete($avatar);
        if ($this->erased !== null) {
            ($this->erased)($userId);
        }
    }

    /** @return list<array<string, string>> the profile document's fields, plus the GDPR details, as one item */
    private function profile(int $userId): array
    {
        $item = [];
        $stored = json_decode($this->subjects->profileJson($userId) ?? '{}', true, 8);
        foreach (is_array($stored) ? $stored : [] as $field => $value) {
            $item[(string) $field] = is_scalar($value) ? (string) $value : (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }
        $details = $this->records->details($userId);
        $item['address'] = $details['address'];
        $item['info'] = $details['info'];
        $item['marketing_opt_in'] = $details['marketing_opt_in'] ? 'yes' : 'no';
        $item['marketing_opt_in_at'] = self::time($details['marketing_opt_in_at']);
        $item['last_login'] = self::time($details['last_seen_at']);

        return [$item];
    }

    /** @param Export $export */
    private static function html(array $export): string
    {
        $e = static fn (string $text): string => htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
        $html = "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Your data at Blazing Sun</title>"
            . '<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;max-width:60rem}dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;border-bottom:1px solid #ccc;padding-bottom:.5rem}dt{font-weight:600}dd{margin:0;white-space:pre-wrap;word-break:break-word}</style>'
            . '</head><body><h1>Your data at Blazing Sun</h1><p>Exported ' . $e($export['exported_at']) . ' for ' . $e($export['subject']['email']) . '.</p>';
        foreach ($export['groups'] as $group) {
            $html .= '<h2>' . $e($group['label']) . ' (' . count($group['items']) . ')</h2>';
            foreach ($group['items'] as $item) {
                $html .= '<dl>';
                foreach ($item as $field => $value) {
                    $html .= '<dt>' . $e((string) $field) . '</dt><dd>' . $e($value) . '</dd>';
                }
                $html .= '</dl>';
            }
        }

        return $html . "</body></html>\n";
    }

    private static function time(?int $time): string
    {
        return $time === null ? '' : gmdate('c', $time);
    }
}
