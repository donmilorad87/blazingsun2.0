<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Cv\CvData;
use BlazingSun\Api\Cv\CvPdf;
use PHPUnit\Framework\TestCase;

/** An account's profile, its CV as data and as a PDF. */
final class CvTest extends TestCase
{
    private const array USER = ['id' => 5, 'username' => 'ana_dev', 'email' => 'ana@example.test', 'password_hash' => 'x', 'active' => true, 'credits' => 0, 'avatar' => null];

    /** @return array<string, mixed> */
    private static function input(): array
    {
        return [
            'full_name' => '  Ana Đorđević ', 'job_title' => 'Engineer', 'birth_date' => '', 'city' => 'Čačak', 'country' => 'Serbia',
            'phone' => '+381 62 123 4567', 'show_email' => true, 'cv_template' => 'modern', 'cv_published' => true,
            'socials' => [['network' => 'github', 'url' => 'https://github.com/ana/'], ['network' => 'website', 'url' => 'https://www.ana.example']],
        ];
    }

    private static function content(): Content
    {
        $languages = [
            ['iso2' => 'en', 'iso3' => 'eng', 'name' => 'English', 'flag_media_id' => null, 'is_main' => true],
            ['iso2' => 'sr', 'iso3' => 'srp', 'name' => 'Srpski', 'flag_media_id' => null, 'is_main' => false],
        ];
        $items = [
            ['id' => 1, 'section' => 'experience', 'group' => 'items'],
            ['id' => 2, 'section' => 'skills', 'group' => 'items'],
            ['id' => 3, 'section' => 'projects', 'group' => 'items'],
            ['id' => 4, 'section' => 'cv', 'group' => 'items'],
        ];

        return new Content($languages, [], $items, [
            'section:about' => ['quote' => ['en' => 'I build things.']],
            'section:experience' => ['title' => ['en' => 'Work', 'sr' => 'Posao']],
            'item:1' => ['period' => ['en' => '2020 - now'], 'title' => ['en' => 'Developer', 'sr' => 'Programer'], 'company' => ['' => 'Acme <b>'], 'points' => ['en' => "Built APIs\n\n- in PHP\n  Shipped them"]],
            'item:2' => ['title' => ['en' => 'PHP'], 'level' => ['' => '8'], 'text' => ['en' => "Laravel\n- Eloquent"]],
            'item:3' => ['name' => ['en' => 'Shop'], 'url' => ['' => 'https://shop.example/'], 'tech' => ['' => 'PHP, SQL']],
            'item:4' => ['title' => ['en' => 'Languages'], 'text' => ['en' => 'Serbian, English']],
        ], []);
    }

    public function testAProjectsLogoAndAPortfoliosImageAreGivenToThePageAndThePdf(): void
    {
        $media = [7 => ['id' => 7, 'kind' => 'raster', 'path' => '/uploads/media/abc', 'variants' => ['fallback' => 'png', 'fallbackWidths' => [320, 640]], 'width' => 640, 'height' => 480]];
        $content = new Content([['iso2' => 'en', 'iso3' => 'eng', 'name' => 'English', 'flag_media_id' => null, 'is_main' => true]], [], [
            ['id' => 1, 'section' => 'projects', 'group' => 'items'], ['id' => 2, 'section' => 'projects', 'group' => 'items'], ['id' => 3, 'section' => 'portfolio', 'group' => 'items'],
        ], [
            'item:1' => ['name' => ['en' => 'Shop'], 'image' => ['' => '7']],
            'item:2' => ['name' => ['en' => 'Blog'], 'image' => ['' => '99']],
            'item:3' => ['title' => ['en' => 'Site'], 'image' => ['' => '7']],
        ], $media);

        $sections = array_column(CvData::build(self::USER, Profile::validate(self::input()), $content, 'en')['sections'], 'items', 'slug');

        self::assertSame([true, '/uploads/media/abc-640.png', 'item:1'], [$sections['projects'][0]['image'], $sections['projects'][0]['image_file'], $sections['projects'][0]['scope']]);
        self::assertSame([false, ''], [$sections['projects'][1]['image'], $sections['projects'][1]['image_file']], 'an image that does not exist');
        self::assertSame('/uploads/media/abc-640.png', $sections['portfolio'][0]['image_file']);
    }

    public function testOnlyWebPhoneAndMailAddressesBecomeContactLinks(): void
    {
        $items = [];
        $values = [];
        foreach ([['link', 'javascript:alert(1)'], ['link', 'https://ana.example/'], ['link', 'data:text/html,x'], ['email', 'ana@example.com'], ['phone', '+381 62 1'], ['link', 'http://plain.example/']] as $index => [$type, $value]) {
            $items[] = ['id' => $index + 1, 'section' => 'contact', 'group' => 'items'];
            $values['item:' . ($index + 1)] = ['type' => ['' => $type], 'value' => ['' => $value], 'label' => ['en' => "Link $index"]];
        }
        $content = new Content([['iso2' => 'en', 'iso3' => 'eng', 'name' => 'English', 'flag_media_id' => null, 'is_main' => true]], [], $items, $values, []);

        $links = CvData::build(self::USER, Profile::validate(self::input()), $content, 'en')['links'];

        self::assertSame(['https://ana.example/', 'mailto:ana@example.com', 'tel:+381621'], array_column($links, 'url'));
    }

    public function testAProfileIsTrimmedAndKeepsOnlyWhatItKnows(): void
    {
        $profile = Profile::validate([...self::input(), 'is_admin' => true]);

        self::assertSame('Ana Đorđević', $profile['full_name']);
        self::assertSame('modern', $profile['cv_template']);
        self::assertTrue($profile['cv_published']);
        self::assertCount(2, $profile['socials']);
        self::assertArrayNotHasKey('is_admin', $profile);
        self::assertFalse(Profile::empty()['cv_published'], 'a CV is private until its owner publishes it');
        self::assertSame(Profile::empty(), Profile::fromStored(['phone' => 'not a phone']), 'a stored profile that is not valid is shown as empty');
        self::assertSame('Ana', Profile::fromStored(['full_name' => 'Ana'])['full_name'], 'a field added later is simply empty');
    }

    public function testAProfileRejectsWhatCouldNotStandOnAPublicPage(): void
    {
        try {
            Profile::validate([
                ...self::input(), 'full_name' => str_repeat('a', 81), 'phone' => 'call me', 'cv_template' => 'fancy', 'cv_published' => 'yes',
                'socials' => [['network' => 'github', 'url' => 'javascript:alert(1)'], ['network' => 'myspace', 'url' => 'https://a.example'], ['network' => 'x', 'url' => 'http://x.com/a']],
            ]);
            self::fail('expected a ValidationException');
        } catch (ValidationException $error) {
            self::assertSame(['full_name', 'phone', 'cv_published', 'cv_template', 'socials.0.url', 'socials.1.network', 'socials.2.url'], array_keys($error->errors));
        }

        $this->expectException(ValidationException::class);
        Profile::validate([...self::input(), 'socials' => array_fill(0, Profile::MAX_SOCIALS + 1, ['network' => 'x', 'url' => 'https://x.com/a'])]);
    }

    public function testPointsAreOnePerLineAndADashPutsThemUnderThePointAbove(): void
    {
        self::assertSame([
            ['text' => 'Built APIs', 'sub' => false],
            ['text' => 'in PHP', 'sub' => true],
            ['text' => 'Shipped them', 'sub' => false],
        ], CvData::points("Built APIs\n\n- in PHP\n  Shipped them"));
        self::assertSame([['text' => 'first', 'sub' => false]], CvData::points('- first'), 'nothing above it: an ordinary point');
        self::assertSame([], CvData::points(" \n-\n"));
    }

    public function testTheCvIsBuiltFromTheAccountItsProfileAndItsContent(): void
    {
        $cv = CvData::build(self::USER, Profile::validate(self::input()), self::content(), 'sr');

        self::assertSame('Ana Đorđević', $cv['name']);
        self::assertSame('ana@example.test', $cv['email']);
        self::assertSame(['Čačak', 'Serbia'], $cv['facts']);
        self::assertSame('github.com/ana', $cv['socials'][0]['text']);
        self::assertSame('I build things.', $cv['summary'], 'no Serbian text: the main language');
        self::assertSame(['experience', 'skills', 'cv', 'projects'], array_column($cv['sections'], 'slug'), 'only sections with items, in CV order');
        self::assertSame('Posao', $cv['sections'][0]['title']);
        self::assertSame('Skills', $cv['sections'][1]['title'], 'no title: the name of the section');
        self::assertSame('Programer', $cv['sections'][0]['items'][0]['title']);
        self::assertSame('Acme <b>', $cv['sections'][0]['items'][0]['company'], 'plain data: the page and the PDF escape it');
        self::assertSame(8, $cv['sections'][1]['items'][0]['level']);
        self::assertTrue($cv['sections'][1]['items'][0]['points'][1]['sub']);

        $hidden = CvData::build(self::USER, Profile::empty(), self::content(), 'en');
        self::assertSame(['ana_dev', '', false], [$hidden['name'], $hidden['email'], $hidden['published']]);
    }

    public function testEveryTemplateDrawsThePdfAndALongCvRunsOverPages(): void
    {
        $cache = sys_get_temp_dir() . '/blazing-cv-pdf-' . bin2hex(random_bytes(4));
        $cv = CvData::build(self::USER, Profile::validate(self::input()), self::content(), 'en');
        $job = $cv['sections'][0]['items'][0];
        $job['points'] = array_fill(0, 12, ['text' => 'Development and prototyping of web applications with a focus on performance.', 'sub' => false]);
        $cv['sections'][0]['items'] = array_fill(0, 12, $job);

        mkdir($cache);
        $picture = imagecreatetruecolor(64, 64);
        imagewebp($picture, "$cache/photo.webp");

        foreach (array_keys(Definitions::CV_TEMPLATES) as $template) {
            $pdf = CvPdf::render($cv, $template, null, $cache);
            self::assertStringStartsWith('%PDF-', $pdf, $template);
            self::assertStringNotContainsString('/Subtype /Image', $pdf, "$template: no picture, none drawn");
            self::assertStringContainsString('/Subtype /Image', CvPdf::render($cv, $template, "$cache/photo.webp", $cache), "$template: the profile picture");
            self::assertGreaterThan(1, preg_match_all('~/Type /Page\b~', $pdf), "$template: more than one page");
        }
        array_map('unlink', glob("$cache/*") ?: []);
        rmdir($cache);
    }

    public function testACvHasItsOwnSectionsAndTheHomePageKeepsIts(): void
    {
        self::assertSame(['hero', 'contact'], array_keys(Definitions::sections()), 'the home page is a showcase: only its banner and its contact box are written in the admin');
        self::assertSame([], Definitions::sections()['hero']['groups'], 'the banner\'s buttons lead to the products and the games');
        $cv = Definitions::cvSections();
        self::assertSame(['experience', 'skills', 'portfolio', 'education', 'projects', 'cv', 'stack', 'about', 'hero', 'contact', 'letter'], array_keys($cv));
        self::assertContains('points', array_column($cv['experience']['groups']['items']['fields'], 'name'));
        foreach ($cv as $section) {
            self::assertSame([], array_filter($section['fields'], static fn (array $field): bool => $field['required']), 'a CV section has no required heading');
        }
    }

    public function testThePageDesignKeepsOnlyChoicesThatExistAndSafeLinks(): void
    {
        $page = Profile::validate([...self::input(), 'cv_page' => [
            'header' => 'own', 'label' => ' Ana · CV ', 'logo' => '0123456789abcdef01234567.webp',
            'links' => [['label' => 'Work', 'url' => '#experience'], ['label' => 'Blog', 'url' => 'https://ana.example/blog']],
            'footer' => 'own', 'footer_text' => 'Made by hand', 'background' => 'image', 'image' => '0123456789abcdef01234567.png', 'tile' => false,
            'languages' => ['en', 'sr', 'en'],
        ]])['cv_page'];

        self::assertSame('Ana · CV', $page['label']);
        self::assertSame(['en', 'sr'], $page['languages']);
        self::assertCount(2, $page['links']);
        self::assertFalse($page['tile']);
        self::assertSame(Profile::emptyPage(), Profile::validate(self::input())['cv_page'], 'nothing chosen: the site\'s own design');
        self::assertSame(Profile::emptyPage(), Profile::fromStored(['full_name' => 'Ana'])['cv_page'], 'a profile stored before the design existed');
        self::assertFalse(CvData::ownPage(Profile::emptyPage()));

        $chosen = Profile::validate([...self::input(), 'letter_template' => 'elegant', 'cv_page' => ['layout' => 'sidebar']]);
        self::assertSame(['elegant', 'sidebar'], [$chosen['letter_template'], $chosen['cv_page']['layout']]);
        self::assertSame(['classic', 'site'], [Profile::fromStored(['full_name' => 'Ana'])['letter_template'], Profile::emptyPage()['layout']], 'stored before the choices existed');
        try {
            Profile::validate([...self::input(), 'letter_template' => 'fancy', 'cv_page' => ['layout' => 'fancy']]);
            self::fail('unknown templates are refused');
        } catch (ValidationException $error) {
            self::assertSame(['letter_template', 'cv_page.layout'], array_keys($error->errors));
        }
        self::assertTrue(CvData::ownPage([...Profile::emptyPage(), 'header' => 'off']));

        try {
            Profile::validate([...self::input(), 'cv_page' => [
                'header' => 'fancy', 'logo' => '../../etc/passwd', 'image' => 'https://evil.example/x.png', 'tile' => 'yes', 'languages' => ['english'],
                'links' => [['label' => 'Bad', 'url' => 'javascript:alert(1)'], ['label' => '', 'url' => '#top'], ['label' => 'Http', 'url' => 'http://a.example']],
            ]]);
            self::fail('expected a ValidationException');
        } catch (ValidationException $error) {
            self::assertSame(['cv_page.header', 'cv_page.logo', 'cv_page.image', 'cv_page.tile', 'cv_page.languages', 'cv_page.links.0.url', 'cv_page.links.1.label', 'cv_page.links.2.url'], array_keys($error->errors));
        }
    }

    public function testACvIsOfferedInItsChosenLanguagesAndAlwaysInTheMainOne(): void
    {
        $content = self::content();

        self::assertSame(['en', 'sr'], array_column(CvData::languages($content, []), 'iso2'), 'none chosen: all');
        self::assertSame(['en'], array_column(CvData::languages($content, ['en']), 'iso2'));
        self::assertSame(['en', 'sr'], array_column(CvData::languages($content, ['sr']), 'iso2'), 'the main language stays');
    }

    public function testAPictureOfThePageDesignKeepsItsProportionsUnderARandomName(): void
    {
        $directory = sys_get_temp_dir() . '/blazing-cv-images-' . bin2hex(random_bytes(4));
        $source = "$directory-source.png";
        imagepng(imagecreatetruecolor(4000, 1000), $source);
        $images = new \BlazingSun\Api\Cv\CvImages($directory);

        $name = $images->store($source);
        self::assertMatchesRegularExpression('/^[0-9a-f]{24}\.(webp|png)$/', $name);
        self::assertSame([1920, 480], array_slice((array) getimagesize("$directory/$name"), 0, 2), 'made smaller, never cropped');
        self::assertSame("/uploads/cv/$name", \BlazingSun\Api\Cv\CvImages::url($name));
        self::assertNull(\BlazingSun\Api\Cv\CvImages::url('../secret.png'));

        file_put_contents($source, '<?php echo 1;');
        try {
            $images->store($source);
            self::fail('expected an HttpException');
        } catch (\BlazingSun\Api\Http\HttpException $error) {
            self::assertSame(422, $error->getCode());
        }
        $images->delete('../' . basename($source));
        self::assertFileExists($source, 'only its own pictures are ever deleted');
        $images->delete($name);
        self::assertFileDoesNotExist("$directory/$name");
        unlink($source);
        rmdir($directory);
    }

    public function testACoverLetterIsDrawnInEveryTemplateInsteadOfTheCv(): void
    {
        $content = new Content(self::content()->languages, [], [], ['section:letter' => [
            'recipient' => ['en' => "Ms Smith\n\n  Acme Ltd  \nLondon"], 'subject' => ['en' => 'Application'], 'greeting' => ['en' => 'Dear Ms Smith,'],
            'body' => ['en' => "First paragraph,\nstill the first.\n\n\nSecond paragraph."], 'closing' => ['en' => 'Kind regards,'],
        ]], []);
        $letter = CvData::letter($content, 'sr');

        self::assertSame(['Ms Smith', 'Acme Ltd', 'London'], $letter['recipient']);
        self::assertSame(['First paragraph, still the first.', 'Second paragraph.'], $letter['paragraphs'], 'no Serbian text: the main language');
        self::assertSame([], CvData::letter(self::content(), 'en')['paragraphs'], 'nothing written yet');

        $cache = sys_get_temp_dir() . '/blazing-letter-pdf-' . bin2hex(random_bytes(4));
        $cv = [...CvData::build(self::USER, Profile::validate(self::input()), self::content(), 'en'), 'sections' => [], 'letter' => $letter];
        foreach (array_keys(Definitions::CV_TEMPLATES) as $template) {
            $pdf = CvPdf::render($cv, $template, null, $cache);
            self::assertStringStartsWith('%PDF-', $pdf, $template);
            self::assertSame(1, preg_match_all('~/Type /Page\b~', $pdf), "$template: a letter of one page");
        }
        array_map('unlink', glob("$cache/*") ?: []);
        rmdir($cache);
    }
}
