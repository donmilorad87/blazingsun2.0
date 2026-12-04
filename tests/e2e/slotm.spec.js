// Slot Machine Old: the 2020 project, served unchanged under /slotm/ with its own PHP backend.
import { test, expect } from '@playwright/test';

test( 'the 2020 slot machine opens in a frame without a reload, spins, and its logo shows the new home page', async ( { page, isMobile } ) => {
	test.skip( isMobile, 'on a narrow window the old projects load as their own page' );
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );

	await page.goto( '/products/' );
	await page.evaluate( () => ( window.sameDocument = true ) );
	await page.locator( '.products__card a[href="/slotm/"]' ).click();
	await expect( page ).toHaveURL( /\/slotm\/$/ );
	await expect( page ).toHaveTitle( 'Slot Machine Old' );
	const game = page.frameLocator( 'iframe.old-frame' );

	const spin = page.waitForResponse( ( response ) => response.url().endsWith( '/slotm/controller.php' ) );
	await game.locator( '#pokreniIgru' ).click();
	const answer = await ( await spin ).json();
	expect( answer ).toHaveLength( 11 ); // five reels, the request, the verdict, win, credits, mini game, lines
	await expect( game.locator( '#odSpin' ) ).toHaveText( '1', { timeout: 20000 } ); // counted when the reels stop

	// Back closes the frame: the page underneath was never unloaded. Forward opens it again.
	await page.goBack();
	await expect( page.locator( 'iframe.old-frame' ) ).toHaveCount( 0 );
	await expect( page ).toHaveTitle( /^Products \| / );
	await page.goForward();
	await game.locator( 'header a' ).first().click();
	await expect( page.locator( '.hero h1' ) ).toBeVisible();
	await expect( page ).toHaveURL( /^[^#?]+:\d+\/$/ );
	expect( await page.evaluate( () => window.sameDocument === true ) ).toBe( true );
	expect( errors ).toEqual( [] );
} );

test( 'opened directly the slot machine is its own page and its logo loads the new site', async ( { page } ) => {
	await page.goto( '/slotm/' );
	await expect( page ).toHaveTitle( /Slot Mašina/ );
	await page.locator( 'header a' ).first().click();
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
} );
