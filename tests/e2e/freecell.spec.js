import { test, expect } from '@playwright/test';

test( 'freecell: a numbered deal, a card to a free cell, undo, and the game survives a reload', async ( { page } ) => {
	await page.goto( '/games/freecell/' );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );

	// Deal 1 is the classic layout: the first column ends with the six of spades.
	await page.getByLabel( 'Deal no.' ).fill( '1' );
	await page.getByRole( 'button', { name: 'Play' } ).click();
	await expect( page.locator( '[data-deal]' ) ).toHaveText( '1' );
	await expect( page.locator( '.freecell__column .freecell__card' ) ).toHaveCount( 52 );
	await expect( page.getByRole( 'button', { name: 'Undo' } ) ).toBeDisabled();

	await page.getByRole( 'button', { name: 'Six of spades', exact: true } ).click();
	await expect( page.getByRole( 'button', { name: 'Six of spades', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'true' );
	await page.getByRole( 'button', { name: 'Free cell 1, empty' } ).click();
	await expect( page.getByRole( 'button', { name: 'Free cell 1: Six of spades' } ) ).toBeVisible();
	await expect( page.locator( '[data-moves]' ) ).toHaveText( '1' );

	await page.reload();
	await expect( page.getByRole( 'button', { name: 'Free cell 1: Six of spades' } ) ).toBeVisible();
	await expect( page.locator( '[data-moves]' ) ).toHaveText( '1' );

	// Undo history lives only in memory, so make a fresh move to undo.
	await page.getByRole( 'button', { name: 'Free cell 1: Six of spades' } ).click();
	await page.getByRole( 'button', { name: 'Free cell 2, empty' } ).click();
	await page.getByRole( 'button', { name: 'Undo' } ).click();
	await expect( page.getByRole( 'button', { name: 'Free cell 1: Six of spades' } ) ).toBeVisible();

	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( page.locator( '[data-moves]' ) ).toHaveText( '0' );
	await expect( page.locator( '.freecell__column .freecell__card' ) ).toHaveCount( 52 );
} );

test( 'freecell: eight columns fit a 360px phone without sideways scrolling', async ( { page } ) => {
	await page.setViewportSize( { width: 360, height: 740 } );
	await page.goto( '/games/freecell/' );
	await expect( page.locator( '.freecell__column' ) ).toHaveCount( 8 );
	expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( 360 );
} );

test( 'freecell: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'FreeCell', exact: true } ) ).toHaveAttribute( 'href', '/games/freecell/' );
} );

// Phones, upright and on their side: the whole game fits the screen, nothing scrolls sideways, the site's footer
// is out of the way and every control and card can be tapped.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 844, height: 390 } ] ) {
	test( `freecell: playable on a ${ viewport.width }×${ viewport.height } phone`, async ( { browser } ) => {
		const context = await browser.newContext( { viewport, hasTouch: true, isMobile: true } );
		const page = await context.newPage();
		await page.goto( '/games/freecell/' );
		await page.getByLabel( 'Deal no.' ).fill( '1' );
		await page.getByRole( 'button', { name: 'Play' } ).tap();
		await expect( page.locator( '.freecell__column' ) ).toHaveCount( 8 );
		await expect( page.locator( '.site-footer' ) ).toBeHidden();

		const size = await page.evaluate( () => ( { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight } ) );
		expect( size.width ).toBeLessThanOrEqual( viewport.width );
		expect( size.height ).toBeLessThanOrEqual( viewport.height );

		for ( const name of [ 'Undo', 'New game', 'Play', 'Free cell 4, empty', 'Clubs foundation, empty' ] ) {
			const box = await page.getByRole( 'button', { name } ).boundingBox();
			expect( box.y + box.height ).toBeLessThanOrEqual( viewport.height );
			expect( box.x + box.width ).toBeLessThanOrEqual( viewport.width );
		}
		const undo = await page.getByRole( 'button', { name: 'Undo' } ).boundingBox();
		expect( undo.height ).toBeGreaterThanOrEqual( 40 );

		// Every column's last card is on screen, and a tap-tap move works.
		const lastCards = page.locator( '.freecell__column > :last-child' );
		for ( let i = 0; i < 8; i++ ) {
			await expect( lastCards.nth( i ) ).toBeInViewport( { ratio: 1 } );
		}
		await page.getByRole( 'button', { name: 'Six of spades', exact: true } ).tap();
		await page.getByRole( 'button', { name: 'Free cell 1, empty' } ).tap();
		await expect( page.getByRole( 'button', { name: 'Free cell 1: Six of spades' } ) ).toBeVisible();
		await expect( page.locator( '[data-moves]' ) ).toHaveText( '1' );
		await context.close();
	} );
}
