import { test, expect } from '@playwright/test';

test( 'hearts: pass three cards, play a legal card, and the game survives a reload', async ( { page } ) => {
	await page.goto( '/games/hearts/' );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	const hand = page.locator( '[data-cards] .hearts__card' );
	await expect( hand ).toHaveCount( 13 );
	for ( const name of [ 'West', 'North', 'East' ] ) {
		await expect( page.locator( '.hearts__name', { hasText: name } ) ).toBeVisible();
	}

	// Pass: the button waits for exactly three cards.
	const passButton = page.locator( '[data-action="pass"]' );
	await expect( passButton ).toBeDisabled();
	for ( let i = 0; i < 3; i++ ) {
		await hand.nth( i ).click();
		await expect( hand.nth( i ) ).toHaveAttribute( 'aria-pressed', 'true' );
	}
	await expect( passButton ).toBeEnabled();
	await passButton.click();
	await expect( page.locator( '[data-status]' ) ).toContainText( 'passed you' );

	// Wait for your turn, then play the first legal card; the others are disabled.
	const legal = page.locator( '[data-cards][data-mode="play"] .hearts__card:not(:disabled)' );
	await expect( legal.first() ).toBeVisible( { timeout: 10_000 } );
	const playable = await legal.count();
	expect( playable ).toBeGreaterThan( 0 );
	expect( await page.locator( '[data-cards] .hearts__card:disabled' ).count() ).toBe( 13 - playable );
	await legal.first().click();
	await expect( page.locator( '[data-status]' ) ).toContainText( 'You play the' );
	await expect( hand ).toHaveCount( 12 );

	await page.reload();
	await expect( hand ).toHaveCount( 12 );

	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( hand ).toHaveCount( 13 );
	await expect( page.locator( '[data-action="pass"]' ) ).toBeVisible();
} );

for ( const width of [ 360, 412 ] ) {
	test( `hearts: on a ${ width }px phone the 13-card hand fits and every card can be tapped`, async ( { page } ) => {
		await page.setViewportSize( { width, height: 800 } );
		await page.goto( '/games/hearts/' );
		await expect( page.locator( '[data-cards] .hearts__card' ) ).toHaveCount( 13 );
		const cards = page.locator( '[data-cards] .hearts__card' );
		for ( let i = 0; i < 13; i++ ) {
			// A trial click fails when another element (an overlapping card) would receive the tap.
			// Measured before the trial click: a hovered card lifts a little on desktop.
			const box = await cards.nth( i ).boundingBox();
			await cards.nth( i ).click( { trial: true, timeout: 2000 } );
			expect( box.width ).toBeGreaterThanOrEqual( 40 );
			expect( box.y + box.height ).toBeLessThanOrEqual( 800 ); // both rows on screen
		}
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( width );
	} );
}

// Landscape phones and the 650-1000px range: one row of 13 cards with no overlap, all of it on screen without scrolling.
for ( const { width, height } of [ { width: 740, height: 360 }, { width: 844, height: 390 }, { width: 800, height: 1000 } ] ) {
	test( `hearts: at ${ width }x${ height } the hand is one row on screen and every card can be tapped`, async ( { page } ) => {
		await page.setViewportSize( { width, height } );
		await page.goto( '/games/hearts/' );
		const cards = page.locator( '[data-cards] .hearts__card' );
		await expect( cards ).toHaveCount( 13 );
		const first = await cards.first().boundingBox();
		for ( let i = 0; i < 13; i++ ) {
			// Measured before the trial click: a hovered card lifts a little on desktop.
			const box = await cards.nth( i ).boundingBox();
			await cards.nth( i ).click( { trial: true, timeout: 2000 } );
			expect( box.width ).toBeGreaterThanOrEqual( 40 );
			expect( box.y ).toBe( first.y );
			expect( box.y + box.height ).toBeLessThanOrEqual( height ); // reachable without scrolling
		}
		await expect( page.locator( '[data-action="pass"]' ) ).toBeInViewport();
		await expect( page.getByRole( 'button', { name: 'New game' } ) ).toBeInViewport();
		await expect( page.getByRole( 'link', { name: '← All games' } ) ).toBeInViewport();
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( width );
	} );
}

test( 'hearts: on a phone the site header and footer make way for the game, and the pass works by tapping', async ( { browser } ) => {
	const context = await browser.newContext( { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true } );
	const page = await context.newPage();
	await page.goto( '/games/hearts/' );
	await expect( page.locator( '.site-header' ) ).toBeHidden();
	await expect( page.locator( '.site-footer' ) ).toBeHidden();
	const hand = page.locator( '[data-cards] .hearts__card' );
	await expect( hand.last() ).toBeInViewport();
	for ( let i = 0; i < 3; i++ ) {
		await hand.nth( i * 4 ).tap();
	}
	await page.locator( '[data-action="pass"]' ).tap();
	await expect( page.locator( '[data-status]' ) ).toContainText( 'passed you' );
	await context.close();
} );

test( 'hearts: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'Hearts', exact: true } ) ).toHaveAttribute( 'href', '/games/hearts/' );
} );
