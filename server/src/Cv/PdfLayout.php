<?php

declare(strict_types=1);

namespace BlazingSun\Api\Cv;

use Closure;
use Dompdf\Canvas;
use Dompdf\FontMetrics;

/**
 * Lays a document out in columns that each run down the pages on their own (a CV's work experience beside its
 * skills), which an HTML to PDF conversion cannot do. Two passes: the columns measure and place everything first,
 * as drawing steps per page; render() then draws page after page, so no page is ever gone back to.
 *
 * Lengths are PDF points (1/72 inch); the page is A4, y grows downwards.
 */
final class PdfLayout
{
    public const float WIDTH = 595.28;

    public const float HEIGHT = 841.89;

    /** A CV is a few pages; a runaway layout stops here instead of filling the disk. */
    public const int MAX_PAGES = 40;

    /** @var list<list<Closure(Canvas): void>> page => drawing steps */
    private array $pages = [[]];

    /**
     * @param (Closure(Canvas): void)|null $background drawn first on every page (a sidebar's colour)
     * @param string $family a font of the PDF library with every letter of the site's languages: DejaVu Sans or Serif
     */
    public function __construct(private readonly Canvas $canvas, private readonly FontMetrics $fonts, private readonly ?Closure $background = null, private readonly string $family = 'DejaVu Sans')
    {
        if ($background !== null) {
            $this->pages[0][] = $background;
        }
    }

    /** $style is normal, bold or italic. */
    public function font(string $style): string
    {
        assert(in_array($style, ['normal', 'bold', 'italic'], true), "unknown font style $style");

        return (string) $this->fonts->getFont($this->family, $style);
    }

    public function widthOf(string $text, string $style, float $size): float
    {
        return $this->canvas->get_text_width($text, $this->font($style), $size);
    }

    public function lineHeight(string $style, float $size): float
    {
        return $this->canvas->get_font_height($this->font($style), $size);
    }

    /**
     * The text in lines no wider than $width: broken between words, and inside a word only when the word alone is
     * wider than the line (a long address).
     *
     * @return list<string>
     */
    public function wrap(string $text, float $width, string $style, float $size): array
    {
        assert($width > 0.0 && $size > 0.0, 'a line has a width and a font size');
        $lines = [];
        $line = '';
        foreach (preg_split('/\s+/u', trim($text)) ?: [] as $word) {
            $candidate = $line === '' ? $word : "$line $word";
            if ($this->widthOf($candidate, $style, $size) <= $width) {
                $line = $candidate;
                continue;
            }
            if ($line !== '') {
                $lines[] = $line;
            }
            $pieces = $this->breakWord($word, $width, $style, $size);
            $line = (string) array_pop($pieces);
            $lines = [...$lines, ...$pieces];
        }

        return $line === '' ? $lines : [...$lines, $line];
    }

    /** Adds a drawing step to a page, creating the pages up to it. */
    public function draw(int $page, Closure $step): void
    {
        assert($page >= 0, 'pages count from 0');
        if ($page >= self::MAX_PAGES) {
            throw new \LengthException('The CV is longer than ' . self::MAX_PAGES . ' pages');
        }
        for ($next = count($this->pages); $next <= $page; $next++) {
            $this->pages[] = $this->background === null ? [] : [$this->background];
        }
        $this->pages[$page][] = $step;
    }

    /** A drawing step under everything already on the first page: a band whose height the text on it decides. */
    public function under(Closure $step): void
    {
        array_unshift($this->pages[0], $step);
    }

    public function column(float $x, float $width, float $top, float $bottom, float $firstTop): PdfColumn
    {
        return new PdfColumn($this, $x, $width, $top, $bottom, $firstTop);
    }

    /** Draws every page, in order, on the canvas. */
    public function render(): void
    {
        foreach ($this->pages as $number => $steps) {
            if ($number > 0) {
                $this->canvas->new_page();
            }
            foreach ($steps as $step) {
                $step($this->canvas);
            }
        }
    }

    /**
     * A word wider than the line, cut into pieces that fit.
     *
     * @return non-empty-list<string>
     */
    private function breakWord(string $word, float $width, string $style, float $size): array
    {
        $pieces = [];
        $piece = '';
        foreach (mb_str_split($word) as $letter) {
            if ($piece !== '' && $this->widthOf($piece . $letter, $style, $size) > $width) {
                $pieces[] = $piece;
                $piece = '';
            }
            $piece .= $letter;
        }

        return [...$pieces, $piece];
    }
}
