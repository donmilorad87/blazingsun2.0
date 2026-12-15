import { test, expect } from '@playwright/test';

test.beforeEach( async ( { page } ) => {
	// The PHP API is not running during E2E; answer the visit counter call so the page behaves like production.
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	page.errors = [];
	page.on( 'pageerror', ( error ) => page.errors.push( error.message ) );
	page.on( 'console', ( message ) => {
		if ( message.type() === 'error' ) {
			page.errors.push( message.text() );
		}
	} );
	await page.goto( '/' );
} );

test.afterEach( async ( { page } ) => {
	expect( page.errors, 'no JavaScript errors in the console' ).toEqual( [] );
} );

test( 'renders the hero and every section', async ( { page } ) => {
	await expect( page ).toHaveTitle( 'Milorad Đuković | Blazing Sun' );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Made by hand.' );
	// A showcase of the products and the games, not a CV.
	await expect( page.locator( '#products .products__card' ).first() ).toContainText( 'Chat' );
	await expect( page.locator( '#games .products__card' ) ).toHaveCount( 12 );
	await expect( page.locator( '#about, #stack, #experience, #projects, #cv-highlights, .site-nav__links' ) ).toHaveCount( 0 );
	// The contact box is the last section, under the products and the games.
	await expect( page.locator( 'main > section' ).last() ).toHaveAttribute( 'id', 'contact' );
	await expect( page.locator( '#contact .contact__link' ).first() ).toBeAttached();
	await expect( page.locator( '.site-footer__owner' ) ).toContainText( `© 2015 - ${ new Date().getFullYear() }` );
	await expect( page.locator( '.site-footer' ).getByRole( 'link' ) ).toHaveText( [ 'Terms and Conditions', 'Privacy Policy' ] );
} );

test( 'Person schema has a photo that is served from the site', async ( { page, request } ) => {
	const schema = JSON.parse( await page.locator( 'script[type="application/ld+json"]' ).textContent() );
	const person = schema[ '@graph' ].find( ( node ) => node[ '@type' ] === 'Person' );
	expect( person.image ).toBe( 'https://blazingsun.space/images/milorad-djukovic.jpg' );
	const response = await request.get( new URL( person.image ).pathname );
	expect( response.ok() ).toBe( true );
	expect( response.headers()[ 'content-type' ] ).toContain( 'image/jpeg' );
} );

test( 'every image loads', async ( { page } ) => {
	await page.waitForLoadState( 'load' );
	const broken = () => page.locator( 'img' ).evaluateAll(
		// Only displayed images: the other theme's pictures are lazy and intentionally not loaded.
		( images ) => images.filter( ( img ) => img.checkVisibility() && ( ! img.complete || img.naturalWidth === 0 ) ).map( ( img ) => img.src ),
	);
	// Asked until they are there: a lazy image (the moon) can still be on its way after the page's load event.
	await expect.poll( broken ).toEqual( [] );
} );

test( 'in-page nav links point at existing sections', async ( { page } ) => {
	const targets = await page.locator( 'a[href^="#"]' ).evaluateAll( ( links ) => links.map( ( link ) => link.getAttribute( 'href' ) ) );
	expect( targets.length ).toBeGreaterThan( 0 );
	for ( const target of targets ) {
		await expect( page.locator( target ), target ).toBeAttached();
	}
} );

test( 'theme toggle switches to Blazing Sun and remembers it', async ( { page } ) => {
	const toggle = page.getByRole( 'button', { name: 'Toggle between Blazing Sun and White Moon' } );
	await expect( page.locator( 'img.brand__logo:visible' ) ).toHaveAttribute( 'alt', 'White Moon logo' ); // the name beside it is hidden on a phone
	await expect( toggle ).toHaveAttribute( 'aria-pressed', 'false' );

	await toggle.click();
	await expect( page.locator( 'html' ) ).toHaveClass( /\blight\b/ );
	await expect( page.locator( 'img.brand__logo:visible' ) ).toHaveAttribute( 'alt', 'Blazing Sun logo' ); // the name beside it is hidden on a phone
	await expect.poll( () => page.locator( '.theme-orb:visible img' ).evaluate( ( img ) => img.currentSrc ) ).toMatch( /\/sun-\d+\.webp$/ );
	await expect( page.locator( '.sky--clouds' ) ).toBeVisible();
	await expect( page.locator( '.sky--stars' ) ).toBeHidden();
	// The stars are for the night only: in the light theme their canvas holds no bitmap. The clouds are in both.
	const canvasWidth = ( selector ) => page.locator( selector ).evaluate( ( canvas ) => canvas.width );
	await expect.poll( () => canvasWidth( '.sky--stars' ) ).toBe( 0 );

	await page.reload();
	await expect( page.locator( 'html' ) ).toHaveClass( /\blight\b/ );
	await expect( toggle ).toHaveAttribute( 'aria-pressed', 'true' );
} );

test( 'language picker links to each language’s own page', async ( { page } ) => {
	const current = page.locator( '.lang-picker__current' );
	await current.click();
	await expect( current ).toHaveAttribute( 'aria-expanded', 'true' );
	await expect( page.getByRole( 'link', { name: 'English' } ) ).toHaveAttribute( 'aria-current', 'page' );
	await page.getByRole( 'link', { name: 'Srpski' } ).click();

	await expect( page ).toHaveURL( /\/sr\/$/ );
	await expect( page.locator( 'html' ) ).toHaveAttribute( 'lang', 'sr' );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Napravljeno ručno.' );
	await expect( current ).toHaveAttribute( 'aria-label', 'Srpski' );
	await expect( page.locator( '#products a[href="/sr/chat/"]' ) ).toHaveText( 'Chat' );
} );

test( 'language menu closes with Escape and on outside click', async ( { page } ) => {
	const current = page.locator( '.lang-picker__current' );
	const menu = page.locator( '#lang-menu' );

	await current.click();
	await expect( menu ).toBeVisible();
	await page.keyboard.press( 'Escape' );
	await expect( menu ).toBeHidden();
	await expect( current ).toBeFocused();

	await current.click();
	await page.locator( 'h1' ).click();
	await expect( menu ).toBeHidden();
	await expect( current ).toHaveAttribute( 'aria-expanded', 'false' );
} );

test( 'has no horizontal scroll', async ( { page } ) => {
	const overflow = await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
	expect( overflow ).toBeLessThanOrEqual( 0 );
} );

test( 'service worker installs and caches the app shell', async ( { page } ) => {
	const cacheNames = await page.evaluate( async () => {
		await navigator.serviceWorker.ready;
		return caches.keys();
	} );
	expect( cacheNames.some( ( name ) => name.startsWith( 'blazing-sun-v' ) ) ).toBe( true );
} );
