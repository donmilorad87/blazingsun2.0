<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use BlazingSun\Api\View\Templates;


/** Renders templates/page.html.twig for one PageView. */
final readonly class PageRenderer
{
    public function __construct(private Templates $templates)
    {
    }

    public function render(PageView $view): string
    {
        return $this->templates->render('page.html.twig', ['view' => $view]);
    }
}
