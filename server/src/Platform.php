<?php

declare(strict_types=1);

namespace BlazingSun\Api;

/**
 * What the server's PHP must have, checked before a deploy (bin/check-platform.php over SSH) and before the E2E tests.
 * EXTENSIONS mirrors the ext-* entries of composer.json (a unit test keeps them equal).
 */
final class Platform
{
    public const array EXTENSIONS = ['ctype', 'dom', 'gd', 'json', 'mbstring', 'pdo', 'pdo_mysql', 'uri'];

    /**
     * GD formats used by uploads and profile pictures, as name => IMG_* bit. Literal bits, since the IMG_* constants
     * do not exist without GD.
     */
    public const array IMAGE_TYPES = ['GIF' => 1, 'JPEG' => 2, 'PNG' => 4, 'WEBP' => 32];

    /**
     * @param list<string> $extensions
     * @param array<string, int> $imageTypes
     * @param list<string>|null $loaded the loaded extensions (null: this PHP's)
     * @return list<string> what is missing, empty when everything is there
     */
    public static function missing(array $extensions = self::EXTENSIONS, array $imageTypes = self::IMAGE_TYPES, ?array $loaded = null): array
    {
        $loaded = array_map(strtolower(...), $loaded ?? get_loaded_extensions());
        $missing = [];
        foreach ($extensions as $extension) {
            if (!in_array(strtolower($extension), $loaded, true)) {
                $missing[] = "extension: $extension";
            }
        }
        $supported = in_array('gd', $loaded, true) && function_exists('imagetypes') ? imagetypes() : 0;
        foreach ($imageTypes as $name => $bit) {
            if ($bit === 0 || ($supported & $bit) === 0) {
                $missing[] = "GD format: $name";
            }
        }

        return $missing;
    }
}
