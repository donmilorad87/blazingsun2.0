<?php

declare(strict_types=1);

// CLI for local development (never deployed): fills an account's CV and profile from a JSON file, through the same
// validation as the CV editor and the settings page.
//   php bin/import-cv.php <username> <file.json>
// File: {"profile": {…as the settings send it…}, "sections": {"<slug>": {"values": {field: text}, "items": [{field: text}]}}}
// A translated field is given as one text: it becomes the text of the main language.

use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Content\ContentEditor;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Page\PageCache;

$root = dirname(__DIR__);
require $root . '/src/autoload.php';

if ($argc !== 3 || !is_file($argv[2])) {
    fwrite(STDERR, "Usage: php bin/import-cv.php <username> <file.json>\n");
    exit(1);
}
$config = Config::fromFile(getenv('BLAZINGSUN_API_CONFIG') ?: $root . '/config/config.php');
$connection = new Connection($config);
$user = (new Users($connection))->byUsername($argv[1]);
if ($user === null) {
    fwrite(STDERR, "No account named {$argv[1]}\n");
    exit(1);
}
$data = json_decode((string) file_get_contents($argv[2]), true, 16, JSON_THROW_ON_ERROR);
$repository = new ContentRepository($connection, $user['id']);
$main = $repository->snapshot()->mainLanguage();
$definitions = Definitions::cvSections();
$cache = new PageCache($config->path('cache', $root . '/storage/cache'));
$editor = new ContentEditor($repository, $cache->clear(...), $definitions);

/** Wraps the texts of translated fields as {main language: text}. */
$values = static function (array $fields, array $input) use ($main): array {
    $types = array_column($fields, 'type', 'name');
    $out = [];
    foreach ($input as $name => $value) {
        $out[$name] = Definitions::isTranslated($types[$name] ?? 'plain') ? [$main => $value] : $value;
    }

    return $out;
};

try {
    // A file without a profile leaves the account's as it is.
    if (isset($data['profile'])) {
        (new Profiles($connection))->save($user['id'], Profile::validate($data['profile']));
    }
    foreach ($data['sections'] ?? [] as $slug => $section) {
        $definition = $definitions[$slug] ?? throw new RuntimeException("Unknown section $slug");
        $editor->saveSection($slug, [
            'values' => $values($definition['fields'], $section['values'] ?? []),
            // A section without items (the headline, the summary) has no groups at all.
            'groups' => $definition['groups'] === [] ? [] : ['items' => array_map(static fn (array $item): array => ['values' => $values($definition['groups']['items']['fields'], $item)], $section['items'] ?? [])],
        ]);
        printf("%s: %d items\n", $slug, count($section['items'] ?? []));
    }
} catch (ValidationException $error) {
    fwrite(STDERR, "Not valid:\n" . json_encode($error->errors, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n");
    exit(1);
}
echo "Imported the CV of {$user['username']}\n";
