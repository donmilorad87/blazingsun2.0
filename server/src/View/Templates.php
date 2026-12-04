<?php

declare(strict_types=1);

namespace BlazingSun\Api\View;

use Twig\Environment;
use Twig\Loader\FilesystemLoader;

/**
 * The Twig templates in server/templates (the page and the e-mails). Everything a template prints is HTML-escaped
 * unless the code handed it over as markup on purpose (Twig\Markup), and a misspelled variable is an error.
 */
final readonly class Templates
{
    private Environment $twig;

    /** @param string|null $cacheDir where compiled templates are kept (null: compiled on every request, for tests) */
    public function __construct(string $templateDir, ?string $cacheDir = null)
    {
        $this->twig = new Environment(new FilesystemLoader($templateDir), [
            'cache' => $cacheDir ?? false,
            // Recompile when a template file changed, so a deploy needs no cache clearing.
            'auto_reload' => true,
            'strict_variables' => true,
            'autoescape' => 'html',
        ]);
    }

    /** @param array<string, mixed> $variables */
    public function render(string $template, array $variables = []): string
    {
        return $this->twig->render($template, $variables);
    }

    /**
     * One named block of a template (e.g. an e-mail's subject), as plain text.
     *
     * @param array<string, mixed> $variables
     */
    public function block(string $template, string $block, array $variables = []): string
    {
        return trim(html_entity_decode($this->twig->load($template)->renderBlock($block, $variables), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }
}
