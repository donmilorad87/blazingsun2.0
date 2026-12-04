<?php

declare(strict_types=1);

namespace BlazingSun\Api\Account;

use BlazingSun\Api\Http\HttpException;
use GdImage;
use RuntimeException;

/**
 * Profile pictures: an uploaded image is decoded, cut to a centred square and written again as a new file, so
 * nothing of the upload itself (metadata, hidden content) is ever served. Files live in {uploads}/avatars.
 */
final readonly class Avatars
{
    public const int MAX_BYTES = 4 * 1024 * 1024;

    public const int SIZE_PX = 256;

    private const int MAX_PIXELS = 4096 * 4096;

    private const string NAME = '/^[0-9a-f]{24}\.(webp|png)$/';

    public function __construct(private string $directory)
    {
    }

    /** Stores the picture and returns its file name. */
    public function store(string $file): string
    {
        $size = is_file($file) ? filesize($file) : false;
        if ($size === false || $size === 0 || $size > self::MAX_BYTES) {
            throw new HttpException(422, 'Choose a picture of at most 4 MB');
        }
        $data = (string) file_get_contents($file);
        $info = getimagesizefromstring($data);
        if ($info === false || !in_array($info[2], [IMAGETYPE_PNG, IMAGETYPE_JPEG, IMAGETYPE_WEBP, IMAGETYPE_GIF], true)) {
            throw new HttpException(422, 'Upload a PNG, JPEG, WebP or GIF picture');
        }
        if ($info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > self::MAX_PIXELS) {
            throw new HttpException(422, 'Pictures can be at most 4096 × 4096 pixels');
        }
        $source = imagecreatefromstring($data);
        if (!$source instanceof GdImage) {
            throw new HttpException(422, 'The picture could not be read');
        }
        $side = min($info[0], $info[1]);
        $square = imagecreatetruecolor(self::SIZE_PX, self::SIZE_PX);
        imagealphablending($square, false);
        imagesavealpha($square, true);
        imagecopyresampled($square, $source, 0, 0, intdiv($info[0] - $side, 2), intdiv($info[1] - $side, 2), self::SIZE_PX, self::SIZE_PX, $side, $side);

        if (!is_dir($this->directory) && !mkdir($this->directory, 0755, true) && !is_dir($this->directory)) {
            throw new RuntimeException("Cannot create {$this->directory}");
        }
        // shortcut: hosts whose GD lacks WebP get a PNG instead (bigger file, same picture).
        $webp = function_exists('imagewebp') && (imagetypes() & IMG_WEBP) !== 0;
        $name = bin2hex(random_bytes(12)) . ($webp ? '.webp' : '.png');
        $written = $webp ? imagewebp($square, "{$this->directory}/$name", 84) : imagepng($square, "{$this->directory}/$name", 9);
        if (!$written) {
            throw new RuntimeException("Could not write the profile picture $name");
        }

        return $name;
    }

    /** Removes a picture that is no longer used. A missing file is fine; anything that is not one of ours is left alone. */
    public function delete(?string $name): void
    {
        if ($name === null || preg_match(self::NAME, $name) !== 1) {
            return;
        }
        $file = "{$this->directory}/$name";
        if (is_file($file) && !unlink($file)) {
            error_log("[account] could not delete the old profile picture $file");
        }
    }

    /** The address the browser loads a picture from; null for the placeholder. */
    public static function url(?string $name): ?string
    {
        return $name === null || preg_match(self::NAME, $name) !== 1 ? null : "/uploads/avatars/$name";
    }
}
