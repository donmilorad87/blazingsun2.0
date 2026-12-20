import { test, expect } from '@playwright/test';

/** Marks the open document: the mark survives in-page visits and is gone after a real page load. */
const mark = ( page ) => page.evaluate( () => ( window.sameDocument = true ) );
const isSameDocument = ( page ) => page.evaluate( () => window.sameDocument === true );

const openProducts = async ( page, name ) => {
	await page.getByRole( 'button', { name: 'Products' } ).click();
	await page.locator( '#products-menu' ).getByRole( 'link', { name, exact: true } ).click();
};

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
} );

test( 'pages change without a reload, with the address, title, header and history following', async ( { page } ) => {
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	const documents = [];
	page.on( 'request', ( request ) => request.resourceType() === 'document' && documents.push( request.url() ) );
	await page.goto( '/' );
	const homeTitle = await page.title();
	await mark( page );
	const heading = page.getByRole( 'heading', { level: 1 } );

	// Home → Products: the page of all products, marked in the menu.
	await openProducts( page, 'All products' );
	await expect( page ).toHaveURL( /\/products\/$/ );
	await expect( heading ).toHaveText( 'Products' );
	await expect( page ).toHaveTitle( /^Products \| / );
	await expect( page.locator( '#products-menu' ) ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Products' } ) ).toHaveAttribute( 'aria-expanded', 'false' );
	await expect( page.locator( '#products-menu [aria-current="page"]' ) ).toHaveText( 'All products' );
	await expect( page.locator( '#lang-menu a[hreflang="sr"]' ) ).toHaveAttribute( 'href', '/sr/products/' );
	// Products on their own address are ordinary links that open a new tab.
	await expect( page.locator( 'main' ).getByRole( 'link', { name: 'Talkila' } ) ).toHaveAttribute( 'target', '_blank' );
	await expect( page.locator( 'main' ).getByRole( 'link', { name: 'Talkila' } ) ).toHaveAttribute( 'href', 'https://talkila.blazingsun.space/' );

	// Products → Chat: the chat bundle is loaded on demand and its app starts.
	await page.locator( 'main' ).getByRole( 'link', { name: 'Chat', exact: true } ).click();
	await expect( page ).toHaveURL( /\/chat\/$/ );
	await expect( heading ).toHaveText( 'Private chat rooms' );
	await expect( page.getByRole( 'button', { name: 'Continue' } ) ).toBeVisible();
	await expect( page ).toHaveTitle( /^Chat \| / );

	// Chat → Video chat → Bingo → Log in: every app mounts once.
	await openProducts( page, 'Video chat' );
	await expect( heading ).toHaveText( 'Private video rooms' );
	await expect( page.getByRole( 'button', { name: 'Continue' } ) ).toHaveCount( 1 );
	// Bingo is a game: its link is in the Games menu.
	await page.getByRole( 'button', { name: 'Games' } ).click();
	await page.locator( '#games-menu' ).getByRole( 'link', { name: 'Bingo', exact: true } ).click();
	// A game needs the account: a visitor lands on the login page, which leads back to the game afterwards.
	await expect( page ).toHaveURL( /\/login\/\?next=\/games\/bingo\/$/ );
	await expect( page.getByRole( 'button', { name: 'Log in' } ) ).toHaveCount( 1 );

	// Back and Forward walk the same pages.
	await page.goBack();
	await expect( heading ).toHaveText( 'Private video rooms' );
	await page.goBack();
	await expect( page ).toHaveURL( /\/chat\/$/ );
	await expect( heading ).toHaveText( 'Private chat rooms' );
	await expect( page.getByRole( 'button', { name: 'Continue' } ) ).toHaveCount( 1 );
	await page.goForward();
	await expect( heading ).toHaveText( 'Private video rooms' );
	await page.goBack();
	await page.goBack();
	await expect( heading ).toHaveText( 'Products' );
	await page.goBack();
	await expect( page ).toHaveURL( /\/$/ );
	await expect( page ).toHaveTitle( homeTitle );
	await expect( page.locator( '.hero h1' ) ).toBeVisible();
	await expect( page.locator( '#games .products__card' ) ).toHaveCount( 13 );

	// A menu link from another page opens the home page at that section.
	await page.goForward();
	await expect( heading ).toHaveText( 'Products' );
	await page.locator( '.site-footer a[href$="/terms/"]' ).click();
	await expect( page ).toHaveURL( /\/terms\/$/ );
	await page.locator( '.site-header .brand' ).click();
	await expect( page ).toHaveURL( /^[^#]+\d\/#top$/ );
	await expect( page.locator( '.hero h1' ) ).toBeVisible();
	await expect( page.locator( '.site-header .brand' ) ).toHaveAttribute( 'href', '#top' );

	expect( await isSameDocument( page ) ).toBe( true );
	expect( documents ).toHaveLength( 1 );
	expect( errors ).toEqual( [] );
} );

test( 'Back restores the scroll position and a section link lands on its section', async ( { page } ) => {
	await page.goto( '/' );
	await mark( page );
	await page.locator( '.hero a[href="#games"]' ).click();
	await expect( page ).toHaveURL( /^[^#]+\d\/#games$/ );
	await expect( page.locator( '#games' ) ).toBeInViewport();
	// The link glides to its section: read the position once the glide has ended (two looks, the same place).
	const settled = async () => {
		const first = await page.evaluate( () => window.scrollY );
		await page.waitForTimeout( 150 );
		return first > 300 && first === await page.evaluate( () => window.scrollY );
	};
	await expect.poll( settled ).toBe( true );
	const scrolled = await page.evaluate( () => window.scrollY );
	expect( scrolled ).toBeGreaterThan( 300 );

	await page.locator( '.site-footer a[href$="/terms/"]' ).click();
	await expect( page ).toHaveURL( /\/terms\/$/ );
	await expect.poll( () => page.evaluate( () => window.scrollY ) ).toBe( 0 );
	await page.goBack();
	await expect( page.locator( '#games' ) ).toBeInViewport();
	// Back returns to where the page was when the link was clicked: the position the router saved then, not the one
	// read above (on a slow runner the glide can pause past the two looks and go on). Within the 20px by which a not
	// yet revealed block (shifted down) lengthens the page.
	const saved = await page.evaluate( () => window.history.state?.scrollY );
	expect( saved ).toBeGreaterThan( 300 );
	await expect.poll( () => page.evaluate( () => window.scrollY ).then( ( y ) => Math.abs( y - saved ) <= 20 ) ).toBe( true );
	expect( await isSameDocument( page ) ).toBe( true );
} );

test( 'another language, a new tab and pages outside the app load normally', async ( { page, context } ) => {
	await page.goto( '/products/' );
	await mark( page );

	// The whole header is translated: a real page load.
	await page.locator( '.lang-picker__current' ).click();
	await page.locator( '#lang-menu a[hreflang="sr"]' ).click();
	await expect( page ).toHaveURL( /\/sr\/products\/$/ );
	await expect( page.locator( 'html' ) ).toHaveAttribute( 'lang', 'sr' );
	expect( await isSameDocument( page ) ).toBe( false );

	// Ctrl+click is the browser's: a new tab, this one stays.
	await mark( page );
	const [ tab ] = await Promise.all( [
		context.waitForEvent( 'page' ),
		page.locator( 'main' ).getByRole( 'link', { name: 'Snow', exact: true } ).click( { modifiers: [ 'ControlOrMeta' ] } ),
	] );
	await expect( tab ).toHaveURL( /\/sr\/snow\/$/ );
	await expect( page ).toHaveURL( /\/sr\/products\/$/ );
	expect( await isSameDocument( page ) ).toBe( true );
} );
