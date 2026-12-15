// Slot 0: the 2020 project, served unchanged under /legacy/slot-machine/ with its own PHP backend.
import { test, expect } from '@playwright/test';

test( 'the 2020 slot machine is the whole page (no frame, nothing of the site around it), spins, and its button returns to Blazing Sun', async ( { page } ) => {
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );

	await page.goto( '/products/' );
	await expect( page.locator( '.products__card a[href="/legacy/slot-machine/"]' ) ).toHaveText( 'Slot Machine' );
	await page.locator( '.products__card a[href="/legacy/slot-machine/"]' ).click();
	await expect( page ).toHaveURL( /\/legacy\/slot-machine\/$/ );
	await expect( page ).toHaveTitle( /Slot Mašina/ );
	await expect( page.locator( 'iframe, .site-header, .site-footer, .sky, .theme-orb, .back-to-top' ) ).toHaveCount( 0 );
	const game = page;

	const spin = page.waitForResponse( ( response ) => response.url().endsWith( '/legacy/slot-machine/controller.php' ) );
	await game.locator( '#pokreniIgru' ).click();
	const answer = await ( await spin ).json();
	expect( answer ).toHaveLength( 11 ); // five reels, the request, the verdict, win, credits, mini game, lines
	await expect( game.locator( '#odSpin' ) ).toHaveText( '1', { timeout: 20000 } ); // counted when the reels stop

	// Back leads to the page it was opened from; the game's own button to the site's home page.
	await page.goBack();
	await expect( page ).toHaveTitle( /^Products \| / );
	await page.goForward();
	await page.getByRole( 'link', { name: 'Return to Blazing Sun' } ).click();
	await expect( page.locator( '.hero h1' ) ).toBeVisible();
	await expect( page ).toHaveURL( /^[^#?]+:\d+\/$/ );
	expect( errors ).toEqual( [] );
} );

test( 'opened directly the slot machine is its own page and its logo loads the new site', async ( { page } ) => {
	await page.goto( '/legacy/slot-machine/' );
	await expect( page ).toHaveTitle( /Slot Mašina/ );
	await page.locator( 'header a:has(img)' ).click();
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
} );
