<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use BlazingSun\Api\Gdpr\GdprPage;
use BlazingSun\Api\View\Templates;

/**
 * Renders templates/page.html.twig for one PageView. With the GDPR module (null in tests that do not need it) the
 * page gets the cookie banner and has what needs consent held back.
 */
final readonly class PageRenderer
{
    public function __construct(private Templates $templates, private ?GdprPage $gdpr = null)
    {
    }

    public function render(PageView $view): string
    {
        $html = $this->templates->render('page.html.twig', ['view' => $view, 'gdpr' => $this->gdpr?->view($view)]);

        return $this->gdpr === null ? $html : $this->gdpr->block($html, $view);
    }
}
