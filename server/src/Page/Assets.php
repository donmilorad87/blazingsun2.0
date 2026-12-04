<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use RuntimeException;

/**
 * The <head> tags that load the Vite bundle for one entry: from dist/asset-manifest.json in production, or from
 * the Vite dev server while `npm run dev` runs (it writes its URL to the "hot" file and removes it on exit).
 */
final readonly class Assets
{
    /** How many chunks of one entry are looked at for stylesheets (far more than a page has). */
    private const int MAX_CHUNKS = 64;

    /**
     * @param list<string> $css
     * @param list<string> $js
     */
    private function __construct(
        public array $css,
        public array $js,
        public string $version,
    ) {
    }

    /** These tags followed by another entry's (a page that needs two bundles). */
    public function with(self $other): self
    {
        return new self(
            array_values(array_unique([...$this->css, ...$other->css])),
            array_values(array_unique([...$this->js, ...$other->js])),
            $this->version,
        );
    }

    public static function load(string $manifestFile, string $hotFile, string $entry): self
    {
        if (is_file($hotFile)) {
            $server = rtrim(trim((string) file_get_contents($hotFile)), '/');
            if (preg_match('~^https?://[a-z0-9.:\[\]-]+$~i', $server) === 1) {
                return new self([], ["$server/@vite/client", "$server/$entry"], 'dev');
            }
        }

        $json = is_file($manifestFile) ? file_get_contents($manifestFile) : false;
        if ($json === false) {
            throw new RuntimeException("Asset manifest not found: $manifestFile (run npm run build)");
        }
        $manifest = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
        $chunk = is_array($manifest) ? ($manifest[$entry] ?? null) : null;
        if (!is_array($chunk) || !is_string($chunk['file'] ?? null)) {
            throw new RuntimeException("Entry $entry is missing from $manifestFile");
        }
        // The entry's own stylesheets and those of the chunks it imports (a stylesheet shared by several entries
        // is listed with the chunk Vite moved it to).
        $css = [];
        $queue = [$entry];
        for ($index = 0; $index < count($queue) && $index < self::MAX_CHUNKS; $index++) {
            $part = $manifest[$queue[$index]] ?? [];
            $css = [...$css, ...array_filter(is_array($part['css'] ?? null) ? $part['css'] : [], is_string(...))];
            $queue = array_values(array_unique([...$queue, ...array_filter(is_array($part['imports'] ?? null) ? $part['imports'] : [], is_string(...))]));
        }
        $css = array_values(array_unique($css));

        return new self(
            array_map(static fn (string $file): string => "/$file", $css),
            ['/' . $chunk['file']],
            substr(hash('sha256', $json), 0, 12),
        );
    }
}
