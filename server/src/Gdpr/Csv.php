<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

/** CSV for spreadsheets: UTF-8 with a BOM, CRLF lines, and no cell a spreadsheet would run as a formula. */
final class Csv
{
    /**
     * @param list<string> $header
     * @param list<list<string|int|float|bool|null>> $rows
     */
    public static function build(array $header, array $rows): string
    {
        $lines = [self::line($header)];
        foreach ($rows as $row) {
            $lines[] = self::line($row);
        }

        return "\u{FEFF}" . implode('', $lines);
    }

    /** @param list<string|int|float|bool|null> $cells */
    private static function line(array $cells): string
    {
        return implode(',', array_map(self::cell(...), $cells)) . "\r\n";
    }

    private static function cell(string|int|float|bool|null $value): string
    {
        $text = (string) $value;
        // Formula injection: = + - @ tab and CR start a formula in Excel, LibreOffice and Google Sheets.
        if ($text !== '' && str_contains("=+-@\t\r", $text[0])) {
            $text = "'" . $text;
        }

        return strpbrk($text, ",\"\r\n\t") === false ? $text : '"' . str_replace('"', '""', $text) . '"';
    }
}
