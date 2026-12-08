import { test, expect } from '@playwright/test';

test( 'mines: the first click opens safe ground, flags count down, chord presses highlight and the level can change', async ( { page } ) => {
	await page.goto( '/games/mines/' );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	const cells = page.locator( '.mines__cell' );
	await expect( cells ).toHaveCount( 81 );
	await expect( page.locator( '[data-left]' ) ).toHaveText( '10' );

	// The first cell and its neighbours are never mines, so the first click always opens ground.
	const centre = page.locator( '.mines__cell[data-cell="40"]' );
	await centre.click();
	await expect( centre ).toHaveAttribute( 'data-state', 'open' );
	await expect( page.locator( '[data-board]' ) ).not.toHaveAttribute( 'data-over', 'lost' );
	await expect( page.locator( '[data-time]' ) ).not.toHaveText( '0', { timeout: 3000 } );

	// Right-click flags a hidden cell; F on the focused cell takes the flag off again.
	const hidden = page.locator( '.mines__cell[data-state="hidden"]' ).first();
	const target = await hidden.getAttribute( 'data-cell' );
	const flagged = page.locator( `.mines__cell[data-cell="${ target }"]` );
	await flagged.click( { button: 'right' } );
	await expect( flagged ).toHaveAttribute( 'data-state', 'flag' );
	await expect( flagged ).toHaveAttribute( 'aria-label', /flagged$/ );
	await expect( page.locator( '[data-left]' ) ).toHaveText( '9' );
	await flagged.focus();
	await page.keyboard.press( 'f' );
	await expect( flagged ).toHaveAttribute( 'data-state', 'hidden' );
	await expect( page.locator( '[data-left]' ) ).toHaveText( '10' );

	// Holding both buttons on an open number shows its hidden neighbours pressed; letting go clears that and flags nothing.
	const number = page.locator( '.mines__cell[data-state="open"]:not([data-count=""])' ).first();
	await number.hover();
	await page.mouse.down();
	await page.mouse.down( { button: 'right' } );
	await expect( page.locator( '.mines__cell[data-pressed]' ).first() ).toBeVisible();
	await page.mouse.up( { button: 'right' } );
	await page.mouse.up();
	await expect( page.locator( '.mines__cell[data-pressed]' ) ).toHaveCount( 0 );
	await expect( page.locator( '[data-left]' ) ).toHaveText( '10' );
	await expect( page.getByRole( 'button', { name: 'Flag mode' } ) ).toHaveCount( 0 );

	await page.getByRole( 'button', { name: 'Expert' } ).click();
	await expect( cells ).toHaveCount( 480 );
	await expect( page.locator( '[data-left]' ) ).toHaveText( '99' );
	await expect( page.locator( '[data-time]' ) ).toHaveText( '0' );

	// The level is remembered.
	await page.reload();
	await expect( cells ).toHaveCount( 480 );
	await expect( page.getByRole( 'button', { name: 'Expert' } ) ).toHaveAttribute( 'aria-pressed', 'true' );
} );

test( 'mines: arrow keys move the focus over the board', async ( { page } ) => {
	await page.goto( '/games/mines/' );
	await page.locator( '.mines__cell[data-cell="0"]' ).focus();
	await page.keyboard.press( 'ArrowRight' );
	await page.keyboard.press( 'ArrowDown' );
	await expect( page.locator( '.mines__cell[data-cell="10"]' ) ).toBeFocused();
	await page.keyboard.press( 'Enter' );
	await expect( page.locator( '.mines__cell[data-cell="10"]' ) ).toHaveAttribute( 'data-state', 'open' );
} );

test( 'mines: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'Mines', exact: true } ) ).toHaveAttribute( 'href', '/games/mines/' );
} );

// Phones, upright and sideways: the page never scrolls sideways (the board pans in its own frame), the controls stay
// on screen and big enough to tap, and Fit board shows the whole board at once.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 844, height: 390 } ] ) {
	test( `mines: expert is playable on a ${ viewport.width }×${ viewport.height } phone`, async ( { browser } ) => {
		const context = await browser.newContext( { viewport, hasTouch: true, isMobile: true } );
		const page = await context.newPage();
		await page.goto( '/games/mines/' );
		await page.getByRole( 'button', { name: 'Expert' } ).tap();
		await expect( page.locator( '.mines__cell' ) ).toHaveCount( 480 );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( viewport.width );
		await expect( page.locator( '.site-footer' ) ).toBeHidden();

		const frame = await page.locator( '.mines__scroll' ).boundingBox();
		expect( frame.y ).toBeGreaterThanOrEqual( 0 );
		expect( frame.y + frame.height ).toBeLessThanOrEqual( viewport.height );
		expect( frame.x + frame.width ).toBeLessThanOrEqual( viewport.width );
		for ( const name of [ 'New game', 'Fit board', 'Beginner', 'Intermediate', 'Expert', '← All games' ] ) {
			const control = page.getByRole( name.startsWith( '←' ) ? 'link' : 'button', { name, exact: true } );
			await expect( control ).toBeInViewport();
			expect( ( await control.boundingBox() ).height ).toBeGreaterThanOrEqual( 40 );
		}
		expect( ( await page.locator( '.mines__cell' ).first().boundingBox() ).width ).toBeGreaterThanOrEqual( 30 );

		// Upright, the wide expert board is drawn turned (16 across, 30 down); on its side it stays 30 across.
		const board = page.locator( '[data-board]' );
		const drawn = await board.boundingBox();
		expect( drawn.height > drawn.width ).toBe( viewport.height > viewport.width );

		const first = page.locator( '.mines__cell[data-cell="0"]' );
		await first.tap();
		await expect( first ).toHaveAttribute( 'data-state', 'open' );

		// A long press flags.
		const target = await page.locator( '.mines__cell[data-state="hidden"]' ).first().getAttribute( 'data-cell' );
		const flagged = page.locator( `.mines__cell[data-cell="${ target }"]` );
		await flagged.scrollIntoViewIfNeeded();
		const spot = await flagged.boundingBox();
		await flagged.dispatchEvent( 'pointerdown', { pointerType: 'touch', clientX: spot.x + 4, clientY: spot.y + 4 } );
		await expect( flagged ).toHaveAttribute( 'data-state', 'flag' );
		await flagged.dispatchEvent( 'pointerup', { pointerType: 'touch' } );
		await expect( page.locator( '[data-left]' ) ).toHaveText( '98' );

		// Fit board: the whole board inside its frame, no panning; the choice is remembered.
		await page.getByRole( 'button', { name: 'Fit board' } ).tap();
		await expect( page.getByRole( 'button', { name: 'Fit board' } ) ).toHaveAttribute( 'aria-pressed', 'true' );
		const fitted = await board.boundingBox();
		const room = await page.locator( '.mines__scroll' ).boundingBox();
		expect( fitted.width ).toBeLessThanOrEqual( room.width + 1 );
		expect( fitted.height ).toBeLessThanOrEqual( room.height + 1 );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( viewport.width );
		await page.reload();
		await expect( page.getByRole( 'button', { name: 'Fit board' } ) ).toHaveAttribute( 'aria-pressed', 'true' );
		await context.close();
	} );
}

test( 'mines: on a turned board the arrow keys follow what is seen', async ( { browser } ) => {
	const context = await browser.newContext( { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true } );
	const page = await context.newPage();
	await page.goto( '/games/mines/' );
	await page.getByRole( 'button', { name: 'Expert' } ).tap();
	await page.locator( '.mines__cell[data-cell="0"]' ).focus();
	// Down on screen is the next cell of the game's row; right is the game's next row.
	await page.keyboard.press( 'ArrowDown' );
	await expect( page.locator( '.mines__cell[data-cell="1"]' ) ).toBeFocused();
	await page.keyboard.press( 'ArrowRight' );
	await expect( page.locator( '.mines__cell[data-cell="31"]' ) ).toBeFocused();
	await context.close();
} );
