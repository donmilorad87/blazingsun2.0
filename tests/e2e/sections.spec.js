import { test, expect } from '@playwright/test';

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.goto( '/' );
} );

const chooseLanguage = async ( page, name ) => {
	await page.locator( '.lang-picker__current' ).click();
	const before = page.url();
	await page.getByRole( 'link', { name } ).click();
	// A language is another address: wait for it (the load state alone can still be the old page's).
	await page.waitForURL( ( url ) => url.href !== before, { waitUntil: 'domcontentloaded' } );
};

test( 'the expanded CV section is translated (Serbian and French)', async ( { page } ) => {
	const section = page.locator( '#cv-highlights' );

	await chooseLanguage( page, 'Srpski' );
	await expect( section.locator( 'h2' ) ).toHaveText( 'Više od tehnologija.' );
	await expect( section.locator( '.eyebrow' ) ).toHaveText( '05 / Prošireni CV' );
	await expect( section.locator( '.cv-card h3' ).first() ).toHaveText( 'AI inženjering' );
	await expect( section.locator( '.cv-card h3' ).nth( 3 ) ).toHaveText( 'Obrazovanje' );

	await chooseLanguage( page, 'Français' );
	await expect( section.locator( 'h2' ) ).toHaveText( 'Plus qu’une stack.' );
	await expect( section.locator( '.cv-card h3' ).nth( 3 ) ).toHaveText( 'Formation' );

	await chooseLanguage( page, 'English' );
	await expect( section.locator( 'h2' ) ).toHaveText( 'More than a stack.' );
} );

test( 'the sun crosses the sky from the first section to the last, with no numbers', async ( { page } ) => {
	const suns = await page.locator( 'main section .section-head .eyebrow, #contact .eyebrow' )
		.evaluateAll( ( eyebrows ) => eyebrows.map( ( el ) => ( {
			x: Number( el.querySelector( '.eyebrow__sun circle' ).getAttribute( 'cx' ) ),
			numbered: /^\d/.test( el.textContent.trim() ),
		} ) ) );
	expect( suns ).toHaveLength( 6 );
	expect( suns.every( ( sun ) => ! sun.numbered ) ).toBe( true );
	expect( suns.map( ( sun ) => sun.x ) ).toEqual( [ ...suns.map( ( sun ) => sun.x ) ].sort( ( a, b ) => a - b ) );
} );

test( 'section links scroll smoothly to their section', async ( { page } ) => {
	await page.locator( '.hero .btn--ghost' ).click(); // Explore projects
	await page.waitForTimeout( 120 );
	const midway = await page.evaluate( () => window.scrollY );
	const target = await page.locator( '#projects' ).evaluate( ( el ) => el.getBoundingClientRect().top + window.scrollY );
	expect( midway ).toBeGreaterThan( 0 );
	expect( midway ).toBeLessThan( target - 50 ); // still on its way, not jumped
	await expect( page ).toHaveURL( /#projects$/ );
	await expect.poll( () => page.locator( '#projects' ).evaluate( ( el ) => Math.round( el.getBoundingClientRect().top ) ) ).toBeLessThan( 120 );
} );

test( 'every section description sits below its title, left-aligned with it', async ( { page } ) => {
	const heads = await page.locator( '.section-head' ).evaluateAll( ( list ) => list.map( ( head ) => {
		const title = head.querySelector( 'h2' ).getBoundingClientRect();
		const text = head.querySelector( ':scope > p' ).getBoundingClientRect();
		return { below: text.top >= title.bottom, sameLeft: Math.abs( text.left - title.left ) < 1 };
	} ) );
	expect( heads.length ).toBe( 5 );
	for ( const head of heads ) {
		expect( head ).toEqual( { below: true, sameLeft: true } );
	}
} );

test( 'the hero banner reads naturally in every language', async ( { page } ) => {
	const hero = {
		title: page.locator( '.hero h1' ),
		primary: page.locator( '.hero .btn--primary' ),
		secondary: page.locator( '.hero .btn--ghost' ),
	};

	await expect( hero.title ).toHaveText( 'Made by hand.' );
	await expect( hero.title.locator( 'em' ) ).toHaveText( 'hand' );
	await expect( page.locator( '.hero__lead, .hero__available' ) ).toHaveCount( 0 );

	await chooseLanguage( page, 'Srpski' );
	await expect( page.locator( '.hero .eyebrow' ) ).toHaveCount( 0 );
	await expect( hero.title ).toHaveText( 'Napravljeno ručno.' );
	await expect( hero.title.locator( 'em' ) ).toHaveText( 'ručno' );
	await expect( hero.primary ).toHaveText( 'Sarađujmo ↗' );
	await expect( hero.secondary ).toHaveText( 'Pogledajte projekte' );

	await chooseLanguage( page, 'Français' );
	await expect( hero.title ).toHaveText( 'Fait main.' );
	await expect( hero.title.locator( 'em' ) ).toHaveText( 'main' );
	await expect( hero.primary ).toHaveText( 'Travaillons ensemble ↗' );
	await expect( hero.secondary ).toHaveText( 'Découvrir les projets' );
} );

for ( const height of [ 900, 1200 ] ) {
	test( `desktop ${ height }px tall: the hero fills the screen between header and footer, content vertically centred (also in French)`, async ( { page, isMobile } ) => {
		test.skip( isMobile, 'desktop layout only' );
		await page.setViewportSize( { width: 1440, height } );
		const measure = () => page.evaluate( () => {
			const box = ( selector ) => document.querySelector( selector ).getBoundingClientRect();
			const header = box( '.site-header' );
			const footer = box( '.site-footer' );
			const hero = box( '.hero' );
			const grid = box( '.hero__grid' );
			return {
				heroTop: Math.round( hero.top - header.bottom ),
				heroFillsGap: Math.round( hero.height - ( window.innerHeight - header.height - footer.height ) ),
				// "|| 0": half a pixel above the centre rounds to -0, which is not equal to 0.
				gridOffCentre: Math.round( ( grid.top + ( grid.height / 2 ) ) - ( hero.top + ( hero.height / 2 ) ) ) || 0,
			};
		} );
		expect( await measure() ).toEqual( { heroTop: 0, heroFillsGap: 0, gridOffCentre: 0 } );

		await chooseLanguage( page, 'Français' );
		expect( await measure() ).toEqual( { heroTop: 0, heroFillsGap: 0, gridOffCentre: 0 } );
	} );
}
