<?php

declare(strict_types=1);

namespace BlazingSun\Api\Content;

/**
 * A long text (terms, privacy policy) written in the admin as plain blocks separated by an empty line:
 *   "## Heading"            a heading
 *   lines starting "- "     a list
 *   anything else           a paragraph (single line breaks are kept)
 * Inside a block only <em> and <b> are allowed (RichText); "**bold**" is a shorthand for <b>.
 */
final class LongText
{
    /** Upper bound for blocks and lines (bounded loops); the validator limits the text length anyway. */
    private const int MAX_PARTS = 2000;

    public static function toHtml(string $text): string
    {
        $blocks = preg_split('/\R\s*\R/', trim($text), self::MAX_PARTS) ?: [];
        assert(count($blocks) <= self::MAX_PARTS, 'bounded number of blocks');
        $html = '';
        foreach ($blocks as $block) {
            $lines = array_map(trim(...), preg_split('/\R/', trim($block), self::MAX_PARTS) ?: []);
            if ($lines === [''] || $lines === []) {
                continue;
            }
            $isList = array_all($lines, static fn (string $line): bool => str_starts_with($line, '- '));
            $html .= match (true) {
                str_starts_with($lines[0], '## ') => '<h2>' . self::inline(substr(implode(' ', $lines), 3)) . "</h2>\n",
                $isList => "<ul>\n" . implode('', array_map(static fn (string $line): string => '<li>' . self::inline(substr($line, 2)) . "</li>\n", $lines)) . "</ul>\n",
                default => '<p>' . implode("<br>\n", array_map(self::inline(...), $lines)) . "</p>\n",
            };
        }

        return $html;
    }

    private static function inline(string $text): string
    {
        return (string) preg_replace('/\*\*(.+?)\*\*/', '<b>$1</b>', RichText::toHtml(trim($text)));
    }
}
