<?php

declare(strict_types=1);

namespace BlazingSun\Api\Cv;

use BlazingSun\Api\Content\Definitions;
use Dompdf\Canvas;
use Dompdf\Dompdf;
use Dompdf\Options;

/**
 * An account's CV as a PDF, in one of the templates of Definitions::CV_TEMPLATES. Every template shows the same
 * CvData; they differ in where the columns are, the sizes and the colours.
 *
 * @phpstan-import-type Cv from CvData
 * @phpstan-import-type CvSection from CvData
 * @phpstan-import-type Colour from PdfColumn
 * @phpstan-type Look array{size: float, ink: Colour, soft: Colour, accent: Colour, link: Colour, rule: Colour, off: Colour, ruleBelow: bool, inlineSkills: bool, gap: float}
 */
final class CvPdf
{
    private const float MARGIN = 38.0;

    private const array NAVY = [0.05, 0.13, 0.36];

    private const array BLUE = [0.22, 0.49, 0.75];

    private const array INK = [0.08, 0.08, 0.1];

    private const array SOFT = [0.36, 0.38, 0.42];

    private const array RULE = [0.82, 0.84, 0.88];

    private const array WHITE = [1.0, 1.0, 1.0];

    /** The light strip of the "aside" template. */
    private const array PALE = [0.93, 0.94, 0.96];

    /** Width of a sidebar's strip. */
    private const float STRIP = 190.0;

    /** Labels of a project's lines. */
    private const array PROJECT_LINES = ['text' => '', 'role' => 'Role: ', 'tech' => 'Technologies: '];

    /**
     * @param Cv $cv
     * @param string|null $photo the profile picture's file, when the account has one
     * @param string $cache a writable folder for the PDF library's font files
     * @return string the PDF
     */
    public static function render(array $cv, string $template, ?string $photo, string $cache): string
    {
        assert(isset(Definitions::CV_TEMPLATES[$template]), "unknown template $template");
        if (!is_dir($cache) && !mkdir($cache, 0755, true) && !is_dir($cache)) {
            throw new \RuntimeException("Cannot create $cache");
        }
        // Nothing is fetched and nothing runs: the document is drawn here, not converted from a page.
        $options = new Options(['isRemoteEnabled' => false, 'isPhpEnabled' => false, 'isJavascriptEnabled' => false, 'fontCache' => $cache, 'tempDir' => $cache]);
        $pdf = new Dompdf($options);
        $pdf->setPaper('A4');
        $pdf->loadHtml('<html><head><meta charset="utf-8"><title>' . htmlspecialchars($cv['name'], ENT_QUOTES) . '</title></head><body></body></html>');
        $pdf->render();
        $canvas = $pdf->getCanvas();
        $canvas->add_info('Title', trim($cv['name'] . ' - ' . $cv['job_title'], ' -'));
        $canvas->add_info('Author', $cv['name']);
        $photo = $photo !== null && is_file($photo) ? $photo : null;

        $background = match ($template) {
            'sidebar' => static fn (Canvas $page) => $page->filled_rectangle(0.0, 0.0, self::STRIP, PdfLayout::HEIGHT, self::NAVY),
            'aside' => static fn (Canvas $page) => $page->filled_rectangle(PdfLayout::WIDTH - self::STRIP, 0.0, self::STRIP, PdfLayout::HEIGHT, self::PALE),
            default => null,
        };
        $layout = new PdfLayout($canvas, $pdf->getFontMetrics(), $background, $template === 'elegant' ? 'DejaVu Serif' : 'DejaVu Sans');
        match ($template) {
            'modern' => self::modern($layout, $cv, $photo, [0.0, 0.42, 0.45]),
            'elegant' => self::modern($layout, $cv, $photo, [0.45, 0.1, 0.16]),
            'sidebar' => self::sidebar($layout, $cv, $photo, false),
            'aside' => self::sidebar($layout, $cv, $photo, true),
            'compact' => self::compact($layout, $cv, $photo),
            'banner' => self::banner($layout, $cv, $photo),
            'split' => self::classic($layout, $cv, $photo, self::look(8.2, [0.05, 0.4, 0.28], true), true),
            default => self::classic($layout, $cv, $photo, self::look(8.2, self::NAVY), false),
        };
        $layout->render();

        return (string) $pdf->output();
    }

    /**
     * @param Colour $accent
     * @return Look
     */
    private static function look(float $size, array $accent, bool $ruleBelow = false, bool $inlineSkills = false, float $gap = 9.0): array
    {
        return ['size' => $size, 'ink' => self::INK, 'soft' => self::SOFT, 'accent' => $accent, 'link' => self::BLUE, 'rule' => self::RULE, 'off' => self::RULE, 'ruleBelow' => $ruleBelow, 'inlineSkills' => $inlineSkills, 'gap' => $gap];
    }

    /**
     * The first template: the name and contact lines over two columns, the work in the wide one, the skills in the
     * narrow one (on the right, or first on the left: "split").
     *
     * @param Cv $cv
     * @param Look $look
     */
    private static function classic(PdfLayout $layout, array $cv, ?string $photo, array $look, bool $skillsFirst): void
    {
        $full = PdfLayout::WIDTH - 2 * self::MARGIN;
        $head = $layout->column(self::MARGIN, $full - ($photo === null ? 0.0 : 110.0), self::MARGIN, PdfLayout::HEIGHT - self::MARGIN, self::MARGIN);
        $head->text($cv['name'], 25.0, 'bold', $look['accent']);
        $head->text($cv['job_title'], 13.5, 'normal', self::INK);
        $head->space(2.0);
        self::contact($head, $cv, $look, true);
        if ($photo !== null) {
            $layout->draw(0, static fn (Canvas $canvas) => $canvas->image($photo, PdfLayout::WIDTH - self::MARGIN - 96.0, self::MARGIN - 4.0, 96.0, 96.0));
        }
        self::columns($layout, $cv, $look, max($head->y + 10.0, $photo === null ? 0.0 : self::MARGIN + 100.0), $skillsFirst);
    }

    /**
     * A dark band across the top of the first page with the name, the contact lines and the picture; two columns
     * under it.
     *
     * @param Cv $cv
     */
    private static function banner(PdfLayout $layout, array $cv, ?string $photo): void
    {
        $look = self::look(8.4, self::NAVY, true);
        $light = [0.82, 0.86, 0.94];
        $full = PdfLayout::WIDTH - 2 * self::MARGIN;
        $head = $layout->column(self::MARGIN, $full - ($photo === null ? 0.0 : 100.0), self::MARGIN, PdfLayout::HEIGHT - self::MARGIN, 28.0);
        $head->text($cv['name'], 25.0, 'bold', self::WHITE);
        $head->text($cv['job_title'], 13.0, 'normal', $light);
        $head->space(2.0);
        self::contact($head, $cv, [...$look, 'soft' => $light, 'link' => self::WHITE], true);
        $bottom = max($head->y + 14.0, $photo === null ? 0.0 : 126.0);
        // Under the text: its height is only known now.
        $layout->under(static fn (Canvas $canvas) => $canvas->filled_rectangle(0.0, 0.0, PdfLayout::WIDTH, $bottom, self::NAVY));
        if ($photo !== null) {
            $layout->draw(0, static fn (Canvas $canvas) => $canvas->image($photo, PdfLayout::WIDTH - self::MARGIN - 84.0, 28.0, 84.0, 84.0));
        }
        self::columns($layout, $cv, $look, $bottom + 18.0, false);
    }

    /**
     * The two columns under a head: the wide one with the work, the narrow one with the skills and the portfolio
     * (linked images) under them. Without skills and portfolio the wide one takes the whole width.
     *
     * @param Cv $cv
     * @param Look $look
     */
    private static function columns(PdfLayout $layout, array $cv, array $look, float $top, bool $skillsFirst): void
    {
        $full = PdfLayout::WIDTH - 2 * self::MARGIN;
        $skills = self::only($cv, ['skills', 'portfolio']);
        $wide = $layout->column(self::MARGIN + ($skillsFirst && $skills !== [] ? $full * 0.335 : 0.0), $skills === [] ? $full : $full * 0.665, self::MARGIN, PdfLayout::HEIGHT - self::MARGIN, $top);
        self::summary($wide, $cv, $look);
        self::sections($wide, self::only($cv, ['experience', 'education', 'cv', 'projects', 'stack']), $look);
        if ($skills !== []) {
            $narrow = $layout->column(self::MARGIN + ($skillsFirst ? 0.0 : $full * 0.7), $full * 0.3, self::MARGIN, PdfLayout::HEIGHT - self::MARGIN, $top);
            self::sections($narrow, $skills, $look);
        }
    }

    /**
     * One column, the name in the middle, headings with a line under them ("elegant": the same in a serif font).
     *
     * @param Cv $cv
     * @param Colour $teal the accent colour
     */
    private static function modern(PdfLayout $layout, array $cv, ?string $photo, array $teal): void
    {
        $look = [...self::look(9.0, $teal, true, true, 11.0), 'link' => $teal];
        $margin = 48.0;
        $column = $layout->column($margin, PdfLayout::WIDTH - 2 * $margin, $margin, PdfLayout::HEIGHT - $margin, $margin);
        if ($photo !== null) {
            $layout->draw(0, static fn (Canvas $canvas) => $canvas->image($photo, (PdfLayout::WIDTH - 72.0) / 2, 40.0, 72.0, 72.0));
            $column->space(76.0);
        }
        $column->text($cv['name'], 24.0, 'bold', self::INK, 0.0, 'center');
        $column->text($cv['job_title'], 12.0, 'normal', $teal, 0.0, 'center');
        $column->space(3.0);
        self::contact($column, $cv, $look, true, 'center');
        $column->space(8.0);
        self::summary($column, $cv, $look);
        self::sections($column, self::only($cv, ['experience', 'skills', 'portfolio', 'education', 'cv', 'projects', 'stack']), $look);
    }

    /**
     * A strip with the picture, the contact lines and the skills, everything else beside it: a dark strip on the
     * left, or ("aside") a light one on the right.
     *
     * @param Cv $cv
     */
    private static function sidebar(PdfLayout $layout, array $cv, ?string $photo, bool $lightRight): void
    {
        $light = [0.8, 0.84, 0.93];
        $side = $lightRight
            ? [...self::look(7.8, self::NAVY, true), 'rule' => [0.76, 0.79, 0.85], 'off' => [0.82, 0.84, 0.88]]
            : [...self::look(7.8, self::WHITE, true), 'ink' => self::WHITE, 'soft' => $light, 'link' => $light, 'rule' => [0.3, 0.38, 0.6], 'off' => [0.25, 0.33, 0.55]];
        $stripX = $lightRight ? PdfLayout::WIDTH - self::STRIP : 0.0;
        $mainX = $lightRight ? 34.0 : self::STRIP + 20.0;
        $strip = $layout->column($stripX + 20.0, 150.0, 30.0, PdfLayout::HEIGHT - 30.0, 30.0);
        if ($photo !== null) {
            $layout->draw(0, static fn (Canvas $canvas) => $canvas->image($photo, $stripX + 45.0, 30.0, 100.0, 100.0));
            $strip->space(112.0);
        }
        $strip->heading('Contact', 10.0, $side['accent'], $side['rule'], true);
        self::contact($strip, $cv, $side, false);
        $strip->space(10.0);
        self::sections($strip, self::only($cv, ['skills', 'portfolio']), $side);

        $look = self::look(8.6, self::NAVY, true);
        $main = $layout->column($mainX, PdfLayout::WIDTH - self::STRIP - 54.0, 34.0, PdfLayout::HEIGHT - 34.0, 34.0);
        $main->text($cv['name'], 23.0, 'bold', self::NAVY);
        $main->text($cv['job_title'], 12.0, 'normal', self::SOFT);
        $main->space(10.0);
        self::summary($main, $cv, $look);
        self::sections($main, self::only($cv, ['experience', 'education', 'cv', 'projects', 'stack']), $look);
    }

    /**
     * Everything small and close together in one column, without the picture: the fewest pages.
     *
     * @param Cv $cv
     */
    private static function compact(PdfLayout $layout, array $cv, ?string $photo): void
    {
        $look = self::look(7.4, self::INK, true, true, 6.0);
        $margin = 30.0;
        $column = $layout->column($margin, PdfLayout::WIDTH - 2 * $margin, $margin, PdfLayout::HEIGHT - $margin, $margin);
        if ($photo !== null) {
            // A small picture in the top right corner; the name and contact lines are short enough to pass beside it.
            $layout->draw(0, static fn (Canvas $canvas) => $canvas->image($photo, PdfLayout::WIDTH - $margin - 40.0, $margin - 4.0, 40.0, 40.0));
        }
        $column->text($cv['name'] . ($cv['job_title'] === '' ? '' : ' · ' . $cv['job_title']), 14.0, 'bold', self::INK);
        self::contact($column, $cv, $look, true);
        $column->space(4.0);
        self::summary($column, $cv, $look);
        self::sections($column, self::only($cv, ['experience', 'skills', 'portfolio', 'education', 'cv', 'projects', 'stack']), $look);
    }

    /**
     * Where and how to reach the person: on one line ("a | b | c") or one under the other, then the links.
     *
     * @param Cv $cv
     * @param Look $look
     * @param 'left'|'center' $align
     */
    private static function contact(PdfColumn $column, array $cv, array $look, bool $inline, string $align = 'left'): void
    {
        $facts = array_values(array_filter([...$cv['facts'], $cv['phone'], $cv['email']], static fn (string $fact): bool => $fact !== ''));
        if ($inline) {
            $column->text(implode('  |  ', $facts), $look['size'], 'normal', $look['soft'], 0.0, $align);
        } else {
            foreach ($facts as $fact) {
                $column->text($fact, $look['size'], 'normal', $look['soft']);
            }
        }
        foreach ([...$cv['socials'], ...array_map(static fn (array $link): array => ['text' => $link['label'], 'url' => $link['url']], $cv['links'])] as $link) {
            $column->text($link['text'], $look['size'], 'normal', $look['link'], 0.0, $align, $link['url']);
        }
    }

    /**
     * @param Cv $cv
     * @param Look $look
     */
    private static function summary(PdfColumn $column, array $cv, array $look): void
    {
        // A cover letter takes the place of everything under the head: each template draws it in its own look.
        if (isset($cv['letter'])) {
            self::letter($column, $cv, $look);

            return;
        }
        foreach ([$cv['headline'], $cv['summary']] as $text) {
            if ($text !== '') {
                $column->text($text, $look['size'] + 0.6, 'italic', $look['soft']);
                $column->space($look['gap']);
            }
        }
    }

    /**
     * The cover letter: date, who it is to, subject, greeting, paragraphs, closing and the name.
     *
     * @param Cv $cv
     * @param Look $look
     */
    private static function letter(PdfColumn $column, array $cv, array $look): void
    {
        $letter = $cv['letter'] ?? null;
        assert($letter !== null, 'called for a cover letter only');
        $size = max($look['size'] + 1.6, 10.0);
        $column->space(14.0);
        $column->text($letter['date'], $size, 'normal', $look['soft'], 0.0, 'right');
        $column->space(6.0);
        foreach ($letter['recipient'] as $line) {
            $column->text($line, $size, 'normal', $look['ink']);
        }
        $column->space(16.0);
        $column->text($letter['subject'], $size + 1.0, 'bold', $look['accent']);
        $column->space(10.0);
        $column->text($letter['greeting'], $size, 'normal', $look['ink']);
        $column->space(8.0);
        foreach ($letter['paragraphs'] as $paragraph) {
            $column->text($paragraph, $size, 'normal', $look['ink']);
            $column->space(8.0);
        }
        $column->space(8.0);
        $column->text($letter['closing'], $size, 'normal', $look['ink']);
        $column->space(4.0);
        $column->text($cv['name'], $size, 'bold', $look['ink']);
    }

    /**
     * @param Cv $cv
     * @param list<string> $slugs in the order they are shown
     * @return list<CvSection>
     */
    private static function only(array $cv, array $slugs): array
    {
        $bySlug = array_column($cv['sections'], null, 'slug');

        return array_values(array_filter(array_map(static fn (string $slug): ?array => $bySlug[$slug] ?? null, $slugs)));
    }

    /**
     * @param list<CvSection> $sections
     * @param Look $look
     */
    private static function sections(PdfColumn $column, array $sections, array $look): void
    {
        foreach ($sections as $section) {
            // The cards of "Expanded CV" (language skills, social skills…) are each a small section of their own.
            if ($section['slug'] !== 'cv') {
                $column->heading($section['title'], $look['size'] + 3.0, $look['accent'], $look['rule'], $look['ruleBelow']);
                $column->text($section['description'], $look['size'], 'normal', $look['soft']);
            }
            foreach ($section['items'] as $item) {
                match ($section['slug']) {
                    'experience', 'education' => self::job($column, $item, $look),
                    'skills' => self::skill($column, $item, $look),
                    'projects' => self::project($column, $item, $look),
                    'portfolio' => self::work($column, $item, $look),
                    'cv' => self::card($column, $item, $look),
                    default => self::titled($column, $item, $look),
                };
            }
            $column->space($look['gap']);
        }
    }

    /**
     * A job or a school: what and when, where, then what was done there.
     *
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function job(PdfColumn $column, array $item, array $look): void
    {
        $column->pair((string) $item['title'], $look['size'] + 2.6, (string) $item['period'], $look['size'] + 1.6, $look['ink'], $look['soft']);
        $column->text((string) ($item['company'] ?? $item['school'] ?? ''), $look['size'] + 2.2, 'normal', $look['link']);
        $column->text((string) $item['text'], $look['size'], 'normal', $look['ink']);
        foreach ($item['points'] ?? [] as $point) {
            $column->bullet($point['text'], $look['size'], $look['ink'], $point['sub']);
        }
        $column->space($look['gap']);
    }

    /**
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function skill(PdfColumn $column, array $item, array $look): void
    {
        $level = (int) $item['level'];
        if ($look['inlineSkills']) {
            $points = implode(' · ', array_column($item['points'], 'text'));
            $column->text($item['title'] . ($level > 0 ? " ($level/10)" : '') . ($points === '' ? '' : ': ' . $points), $look['size'], 'normal', $look['ink']);

            return;
        }
        $column->need(30.0);
        $column->text((string) $item['title'], $look['size'] + 2.0, 'normal', $look['soft']);
        if ($level > 0) {
            $column->bar($level, $look['accent'], $look['off']);
        }
        foreach ($item['points'] as $point) {
            $column->bullet($point['text'], $look['size'], $look['ink'], $point['sub']);
        }
        $column->space($look['gap'] * 0.7);
    }

    /**
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function work(PdfColumn $column, array $item, array $look): void
    {
        $url = str_starts_with((string) $item['url'], 'https://') ? (string) $item['url'] : null;
        // The picture with its title under it, as a caption.
        if (is_file((string) $item['image_file'])) {
            $column->picture((string) $item['image_file'], 110.0, $url);
        }
        $column->text((string) $item['title'], $look['size'] + 0.8, 'bold', $url === null ? $look['ink'] : $look['link'], 0.0, 'left', $url);
        $column->space($look['gap']);
    }

    /**
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function project(PdfColumn $column, array $item, array $look): void
    {
        $logo = is_file((string) $item['image_file']);
        $column->need($logo ? 72.0 : 36.0); // the logo stays with its project
        $category = (string) $item['category'];
        if ($logo) {
            $column->picture((string) $item['image_file'], 30.0);
        }
        $column->text($item['name'] . ($category === '' ? '' : "  ·  $category"), $look['size'] + 0.8, 'bold', $look['ink']);
        foreach (self::PROJECT_LINES as $field => $label) {
            if ($item[$field] !== '') {
                $column->text($label . $item[$field], $look['size'], 'normal', $look['ink']);
            }
        }
        foreach (['url', 'repo'] as $field) {
            $url = (string) $item[$field];
            if (str_starts_with($url, 'http')) {
                $column->text($url, $look['size'], 'normal', $look['link'], 0.0, 'left', $url);
            }
        }
        $column->space($look['gap']);
    }

    /**
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function card(PdfColumn $column, array $item, array $look): void
    {
        $column->heading((string) $item['title'], $look['size'] + 3.0, $look['accent'], $look['rule'], $look['ruleBelow']);
        $column->text((string) $item['text'], $look['size'], 'normal', $look['ink']);
        $column->space($look['gap']);
    }

    /**
     * @param array<string, mixed> $item
     * @param Look $look
     */
    private static function titled(PdfColumn $column, array $item, array $look): void
    {
        $column->need(24.0);
        $column->text((string) $item['title'], $look['size'] + 0.8, 'bold', $look['ink']);
        $column->text((string) $item['text'], $look['size'], 'normal', $look['ink']);
        $column->space($look['gap'] * 0.6);
    }
}
