<?php

declare(strict_types=1);

namespace BlazingSun\Api\Cv;

use BlazingSun\Api\Account\Avatars;

/**
 * The pictures of a CV's own page design: its header logo and its background (a photo or a small pattern that
 * repeats). Stored like the profile pictures (decoded and written again by GD, under a random name), but in their
 * own proportions, only made smaller when they are very big.
 */
final readonly class CvImages
{
    /** The longest side that is kept, in pixels. */
    private const int MAX_SIDE_PX = 1920;

    public function __construct(private string $directory)
    {
    }

    /** Stores the picture and returns its file name. */
    public function store(string $file): string
    {
        $source = Avatars::read($file);
        [$width, $height] = [imagesx($source), imagesy($source)];
        $scale = min(1.0, self::MAX_SIDE_PX / max($width, $height));
        $target = imagecreatetruecolor(max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale)));
        imagealphablending($target, false);
        imagesavealpha($target, true);
        imagecopyresampled($target, $source, 0, 0, 0, 0, imagesx($target), imagesy($target), $width, $height);

        return Avatars::write($target, $this->directory);
    }

    /** Removes a picture that is no longer used. A missing file is fine; anything that is not one of ours is left alone. */
    public function delete(string $name): void
    {
        $file = "{$this->directory}/$name";
        if (preg_match(Avatars::NAME, $name) === 1 && is_file($file) && !unlink($file)) {
            error_log("[cv] could not delete the old picture $file");
        }
    }

    /** The address the browser loads a picture from; null when there is none. */
    public static function url(string $name): ?string
    {
        return preg_match(Avatars::NAME, $name) !== 1 ? null : "/uploads/cv/$name";
    }
}
