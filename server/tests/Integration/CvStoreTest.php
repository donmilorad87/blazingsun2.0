<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Content\ContentEditor;
use BlazingSun\Api\Content\ContentSeeder;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Models\Users;

/** An account's CV lives in the home page's tables, and neither can touch the other's content. */
final class CvStoreTest extends DatabaseTestCase
{
    private ContentRepository $site;

    protected function setUp(): void
    {
        parent::setUp();
        $this->site = new ContentRepository($this->connection);
        (new ContentSeeder($this->site, dirname(__DIR__, 2) . '/content/seed.json'))->run();
        // Accounts 1 to 6: the tests' owners are 5 and 6.
        $users = new Users($this->connection);
        for ($number = 1; $number <= 6; $number++) {
            $users->create("user_$number", "user$number@example.test", 'hash', str_pad((string) $number, 64, '0'));
        }
    }

    private function editor(int $owner): ContentEditor
    {
        return new ContentEditor($this->site->forOwner($owner), static function (): void {
        }, Definitions::cvSections());
    }

    /** @return array<string, mixed> one job, as the editor's form sends it */
    private static function job(?int $id, string $title): array
    {
        return ['in_nav' => true, 'values' => [], 'groups' => ['items' => [[
            'id' => $id,
            'values' => ['period' => ['en' => '2020'], 'title' => ['en' => $title], 'company' => 'Acme', 'points' => ['en' => 'Built APIs']],
        ]]]];
    }

    public function testAnAccountsSectionsAndItemsAreItsOwn(): void
    {
        $before = $this->site->snapshot();
        $this->editor(5)->saveSection('experience', [...self::job(null, 'Developer'), 'in_nav' => !$before->nav['experience']]);
        $this->editor(5)->saveSection('about', ['in_nav' => true, 'values' => ['quote' => ['en' => 'Mine']], 'groups' => []]);

        $after = $this->site->snapshot();
        self::assertSame($before->values, $after->values, 'the home page has none of it');
        self::assertSame($before->items, $after->items);
        self::assertSame($before->nav, $after->nav, "an account never changes the site's menu");

        $own = $this->site->forOwner(5)->snapshot();
        [$id] = $own->itemIds('experience', 'items');
        self::assertCount(1, $own->items, 'only its own items');
        self::assertSame('Developer', $own->text("item:$id", 'title', 'en'));
        self::assertSame('Mine', $own->text('section:about', 'quote', 'en'));
        self::assertSame($before->text('header', 'name_dark', 'en'), $own->text('header', 'name_dark', 'en'), "the site's header is shared");
        self::assertSame([], $this->site->forOwner(6)->snapshot()->items, 'and nobody else has it');

        // Another account, and the home page's admin, cannot write, order or delete that item.
        foreach ([6, 0] as $other) {
            try {
                $this->editor($other)->saveSection('experience', self::job($id, 'Hacked'));
                self::fail("owner $other changed the item of owner 5");
            } catch (\Throwable $error) {
                self::assertStringNotContainsString('Hacked', (string) $this->site->forOwner(5)->snapshot()->text("item:$id", 'title', 'en'));
            }
        }
        $this->expectException(\LogicException::class);
        $this->site->forOwner(6)->deleteItem($id);
    }

    public function testAnAccountCannotWriteTheSitesSettings(): void
    {
        $this->expectException(\LogicException::class);
        $this->site->forOwner(5)->setValue('header', 'name_dark', 'en', 'Mine now');
    }

    public function testALanguageIsCopiedWhereItIsStillEmptyAndOnlyForItsOwner(): void
    {
        $this->editor(5)->saveSection('experience', self::job(null, 'Developer'));
        $this->editor(6)->saveSection('experience', self::job(null, 'Designer'));
        $own = $this->site->forOwner(5);
        [$id] = $own->snapshot()->itemIds('experience', 'items');
        $own->setValue("item:$id", 'period', 'fr', 'Depuis 2020');
        $site = $this->site->snapshot()->values;

        self::assertSame(2, $own->copyLanguage('en', 'fr'), 'title and points; the period is already translated');
        $copied = $own->snapshot();
        self::assertSame('Developer', $copied->values["item:$id"]['title']['fr']);
        self::assertSame('Depuis 2020', $copied->values["item:$id"]['period']['fr']);
        self::assertSame(0, $own->copyLanguage('en', 'fr'), 'nothing left to copy');
        self::assertSame($site, $this->site->snapshot()->values);
        [$other] = $this->site->forOwner(6)->snapshot()->itemIds('experience', 'items');
        self::assertArrayNotHasKey('fr', $this->site->forOwner(6)->snapshot()->values["item:$other"]['title']);
    }

    public function testAProfileIsStoredPerAccountAndListedForTheAdmin(): void
    {
        $profiles = new Profiles($this->connection);
        $ana = 5;

        self::assertSame(Profile::empty(), $profiles->of($ana));
        $profile = [...Profile::empty(), 'full_name' => 'Ana Đorđević', 'cv_published' => true];
        $profiles->save($ana, $profile);
        $profiles->save($ana, $profile);
        self::assertSame($profile, $profiles->of($ana));

        $accounts = array_column($profiles->accounts(), null, 'username');
        self::assertCount(6, $accounts);
        self::assertTrue($accounts['user_5']['cv_published']);
        self::assertFalse($accounts['user_6']['cv_published']);
        self::assertSame('user6@example.test', $accounts['user_6']['email']);
        self::assertArrayNotHasKey('password_hash', $accounts['user_6']);
    }
}
