<?php

declare(strict_types=1);

namespace BlazingSun\Api\Cv;

use Dompdf\Canvas;

/**
 * One column of a PdfLayout: a cursor that moves down its own strip of the page and on to the next page when what
 * comes next does not fit. Everything it places becomes a drawing step of the page it landed on.
 *
 * Colours are red, green and blue from 0 to 1.
 *
 * @phpstan-type Colour array{float, float, float}
 */
final class PdfColumn
{
    public const float LEADING = 1.22;

    public int $page = 0;

    public float $y;

    public function __construct(
        private readonly PdfLayout $layout,
        public readonly float $x,
        public readonly float $width,
        private readonly float $top,
        private readonly float $bottom,
        float $firstTop,
    ) {
        assert($width > 0.0 && $bottom > $top && $firstTop < $bottom, 'a column has room');
        $this->y = $firstTop;
    }

    /** Moves to the next page unless $height still fits on this one. */
    public function need(float $height): void
    {
        if ($this->y + $height > $this->bottom && $this->y > $this->top) {
            $this->page++;
            $this->y = $this->top;
        }
    }

    public function space(float $height): void
    {
        $this->y = min($this->y + $height, $this->bottom);
    }

    /**
     * A paragraph. Each line is kept whole; the paragraph may run on to the next page.
     *
     * @param Colour $colour
     * @param 'left'|'right'|'center' $align
     */
    public function text(string $text, float $size, string $style, array $colour, float $indent = 0.0, string $align = 'left', ?string $link = null): void
    {
        if (trim($text) === '') {
            return;
        }
        $height = $this->layout->lineHeight($style, $size) * self::LEADING;
        $font = $this->layout->font($style);
        foreach ($this->layout->wrap($text, $this->width - $indent, $style, $size) as $line) {
            $this->need($height);
            $lineWidth = $this->layout->widthOf($line, $style, $size);
            $x = match ($align) {
                'right' => $this->x + $this->width - $lineWidth,
                'center' => $this->x + ($this->width - $lineWidth) / 2,
                default => $this->x + $indent,
            };
            $y = $this->y;
            $this->layout->draw($this->page, static function (Canvas $canvas) use ($x, $y, $line, $font, $size, $colour, $link, $lineWidth, $height): void {
                $canvas->text($x, $y, $line, $font, $size, $colour);
                if ($link !== null) {
                    $canvas->add_link($link, $x, $y, $lineWidth, $height);
                }
            });
            $this->y += $height;
        }
    }

    /**
     * A title with something at the right end of its line (a job and its dates). The title wraps before the dates.
     *
     * @param Colour $colour
     * @param Colour $rightColour
     */
    public function pair(string $left, float $size, string $right, float $rightSize, array $colour, array $rightColour): void
    {
        $rightWidth = $right === '' ? 0.0 : $this->layout->widthOf($right, 'normal', $rightSize) + 8.0;
        $height = $this->layout->lineHeight('normal', $size) * self::LEADING;
        $this->need($height * 2.5); // a title stays with what it is the title of
        if ($right !== '') {
            $x = $this->x + $this->width - $rightWidth + 8.0;
            $y = $this->y + ($size - $rightSize) * 0.9;
            $page = $this->page;
            $font = $this->layout->font('normal');
            $this->layout->draw($page, static fn (Canvas $canvas) => $canvas->text($x, $y, $right, $font, $rightSize, $rightColour));
        }
        $whole = $this->width;
        $narrow = new self($this->layout, $this->x, max($whole - $rightWidth, $whole / 2), $this->top, $this->bottom, $this->y);
        $narrow->page = $this->page;
        $narrow->text($left, $size, 'normal', $colour);
        [$this->page, $this->y] = [$narrow->page, $narrow->y];
    }

    /**
     * A point of a list: a dot (a ring for a point under a point) and its text beside it.
     *
     * @param Colour $colour
     */
    public function bullet(string $text, float $size, array $colour, bool $sub = false): void
    {
        $indent = $size * ($sub ? 2.5 : 1.3);
        $height = $this->layout->lineHeight('normal', $size) * self::LEADING;
        $this->need($height);
        $x = $this->x + $indent - $size * 0.75;
        $y = $this->y + $height * 0.5;
        $radius = $size * 0.17;
        $this->layout->draw($this->page, static fn (Canvas $canvas) => $canvas->circle($x, $y, $radius, $colour, 0.5, [], !$sub));
        $this->text($text, $size, 'normal', $colour, $indent);
    }

    /**
     * A level from 0 to 10 as ten slanted segments, the first $level of them filled.
     *
     * @param Colour $on
     * @param Colour $off
     */
    public function bar(int $level, array $on, array $off, float $height = 5.0): void
    {
        assert($level >= 0 && $level <= 10, 'a level from 0 to 10');
        $this->need($height + 4.0);
        $step = $this->width / 10;
        $slant = $height * 0.7;
        $y = $this->y + 1.0;
        for ($segment = 0; $segment < 10; $segment++) {
            $left = $this->x + $segment * $step;
            $right = $left + $step * 0.86;
            $points = [$left + $slant, $y, $right + $slant, $y, $right, $y + $height, $left, $y + $height];
            $colour = $segment < $level ? $on : $off;
            $this->layout->draw($this->page, static fn (Canvas $canvas) => $canvas->polygon($points, $colour, null, [], true));
        }
        $this->y += $height + 4.0;
    }

    /** A picture as wide as the column (never bigger than itself or higher than $maxHeight), optionally a link. */
    public function picture(string $file, float $maxHeight, ?string $link = null): void
    {
        $size = getimagesize($file);
        if ($size === false || $size[0] < 1 || $size[1] < 1) {
            error_log("[cv] not a picture, left out of the PDF: $file");

            return;
        }
        $scale = min($this->width / $size[0], $maxHeight / $size[1], 1.0);
        [$width, $height, $x, $page] = [$size[0] * $scale, $size[1] * $scale, $this->x, $this->page];
        $this->need($height + 4.0);
        [$y, $page] = [$this->y + 2.0, $this->page];
        $this->layout->draw($page, static function (Canvas $canvas) use ($file, $x, $y, $width, $height, $link): void {
            $canvas->image($file, $x, $y, $width, $height);
            if ($link !== null) {
                $canvas->add_link($link, $x, $y, $width, $height);
            }
        });
        $this->y += $height + 4.0;
    }

    /**
     * A section's heading with a thin line: to the right of it, or under it.
     *
     * @param Colour $colour
     * @param Colour $ruleColour
     */
    public function heading(string $text, float $size, array $colour, array $ruleColour, bool $ruleBelow = false): void
    {
        $height = $this->layout->lineHeight('bold', $size) * self::LEADING;
        $this->need($height * 3.5); // a heading stays with the start of its section
        $y = $this->y;
        $from = $ruleBelow ? $this->x : $this->x + $this->layout->widthOf($text, 'bold', $size) + 8.0;
        $to = $this->x + $this->width;
        $ruleY = $ruleBelow ? $y + $height + 1.0 : $y + $height * 0.55;
        if ($to > $from) {
            $this->layout->draw($this->page, static fn (Canvas $canvas) => $canvas->line($from, $ruleY, $to, $ruleY, $ruleColour, 0.5));
        }
        $this->text($text, $size, 'bold', $colour);
        $this->space($ruleBelow ? 5.0 : 2.0);
    }
}
