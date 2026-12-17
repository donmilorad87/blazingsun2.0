<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

/**
 * A ZIP archive of a few small text files, stored without compression (the PHP of the host and of the Docker image
 * has no zip extension; a data export is a few kilobytes). Format: PKWARE APPNOTE 6.3, sections 4.3.7, 4.3.12, 4.3.16.
 */
final class Zip
{
    public const int MAX_FILES = 20;

    /** @param array<string, string> $files name => contents; names are plain ASCII file names */
    public static function build(array $files): string
    {
        assert(count($files) <= self::MAX_FILES, 'a handful of files');
        $local = '';
        $directory = '';
        // 1 January 1980 00:00, the earliest DOS date: the export's own JSON says when it was made.
        [$time, $date] = [0, 0x21];
        foreach ($files as $name => $contents) {
            assert(preg_match('/^[A-Za-z0-9._-]+$/', $name) === 1, 'a safe file name');
            $crc = crc32($contents);
            $size = strlen($contents);
            $offset = strlen($local);
            $local .= pack('VvvvvvVVVvv', 0x04034b50, 20, 0x0800, 0, $time, $date, $crc, $size, $size, strlen($name), 0) . $name . $contents;
            $directory .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, 0, $time, $date, $crc, $size, $size, strlen($name), 0, 0, 0, 0, 0, $offset) . $name;
        }
        $count = count($files);

        return $local . $directory . pack('VvvvvVVv', 0x06054b50, 0, 0, $count, $count, strlen($directory), strlen($local), 0);
    }
}
