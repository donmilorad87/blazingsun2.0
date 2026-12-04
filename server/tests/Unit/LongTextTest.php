<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Content\LongText;
use PHPUnit\Framework\TestCase;

final class LongTextTest extends TestCase
{
    public function testBlocksBecomeHeadingsParagraphsAndLists(): void
    {
        $text = "Intro line\nsecond line\n\n## Accounts\n\n- one\n- **two** and <em>more</em>\n\n\n\nLast.";

        self::assertSame(
            "<p>Intro line<br>\nsecond line</p>\n<h2>Accounts</h2>\n<ul>\n<li>one</li>\n<li><b>two</b> and <em>more</em></li>\n</ul>\n<p>Last.</p>\n",
            LongText::toHtml($text),
        );
    }

    public function testEverythingElseIsEscaped(): void
    {
        $html = LongText::toHtml("## <script>alert(1)</script>\r\n\r\n<a href=\"x\" onclick=\"y\">link</a> & more\n\n- <img src=x>");

        self::assertStringNotContainsString('<script', $html);
        self::assertStringNotContainsString('<a ', $html);
        self::assertStringNotContainsString('<img', $html);
        self::assertStringContainsString('<h2>&lt;script&gt;alert(1)&lt;/script&gt;</h2>', $html);
        self::assertStringContainsString('&amp; more', $html);
    }

    public function testAnEmptyTextIsEmpty(): void
    {
        self::assertSame('', LongText::toHtml(" \n\n "));
    }
}
