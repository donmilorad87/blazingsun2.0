<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Platform;
use PHPUnit\Framework\TestCase;

final class PlatformTest extends TestCase
{
    public function testTheExtensionsAreTheOnesComposerRequires(): void
    {
        $composer = json_decode((string) file_get_contents(dirname(__DIR__, 2) . '/composer.json'), true, flags: JSON_THROW_ON_ERROR);
        $required = [];
        foreach (array_keys($composer['require']) as $name) {
            if (str_starts_with((string) $name, 'ext-')) {
                $required[] = substr((string) $name, 4);
            }
        }
        sort($required);
        $declared = Platform::EXTENSIONS;
        sort($declared);
        self::assertSame($required, $declared);
    }

    public function testThisPhpHasEverythingTheSiteNeeds(): void
    {
        self::assertSame(['GIF' => IMG_GIF, 'JPEG' => IMG_JPG, 'PNG' => IMG_PNG, 'WEBP' => IMG_WEBP], Platform::IMAGE_TYPES);
        self::assertSame([], Platform::missing());
    }

    public function testReportsMissingExtensionsAndImageFormats(): void
    {
        self::assertSame(['extension: no-such-ext'], Platform::missing(['gd', 'no-such-ext'], []));
        self::assertSame(['GD format: NOPE'], Platform::missing([], ['WEBP' => IMG_WEBP, 'NOPE' => 0]));
    }

    public function testAGdWithoutTheExtensionReportsEveryFormat(): void
    {
        self::assertSame(['extension: gd', 'GD format: WEBP'], Platform::missing(['gd'], ['WEBP' => IMG_WEBP], loaded: []));
    }
}
