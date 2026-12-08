import { test, expect } from '@playwright/test';

test( 'spider: a deal, an undo, picking a card and the game surviving a reload', async ( { page } ) => {
	await page.goto( '/games/spider/' );
	const faceUp = page.locator( 'button.spider__card' );
	const faceDown = page.locator( '.spider__card--down' );
	await expect( faceUp ).toHaveCount( 10 );
	await expect( faceDown ).toHaveCount( 44 );
	await expect( page.locator( '.spider__column' ) ).toHaveCount( 10 );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '500' );
	await expect( page.getByRole( 'button', { name: 'Undo' } ) ).toBeDisabled();

	// Picking a card marks it; picking it again puts it back.
	const first = faceUp.first();
	await first.click();
	await expect( first ).toHaveAttribute( 'aria-label', /, picked$/ );
	await first.click();
	await expect( faceUp.first() ).not.toHaveAttribute( 'aria-label', /picked/ );

	await page.locator( '[data-deal]' ).click();
	await expect( faceUp ).toHaveCount( 20 );
	await expect( page.locator( '[data-deal]' ) ).toHaveText( 'Deal (4)' );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '499' );

	const labels = await faceUp.evaluateAll( ( cards ) => cards.map( ( card ) => card.getAttribute( 'aria-label' ) ) );
	await page.reload();
	await expect( faceUp ).toHaveCount( 20 );
	expect( await faceUp.evaluateAll( ( cards ) => cards.map( ( card ) => card.getAttribute( 'aria-label' ) ) ) ).toEqual( labels );

	// Undo history lives in memory only, so after the reload there is nothing to undo; a new deal can be undone.
	await page.locator( '[data-deal]' ).click();
	await page.getByRole( 'button', { name: 'Undo' } ).click();
	await expect( faceUp ).toHaveCount( 20 );
	await expect( page.locator( '[data-deal]' ) ).toHaveText( 'Deal (4)' );

	await page.getByLabel( 'Suits' ).selectOption( '4' );
	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( faceUp ).toHaveCount( 10 );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '500' );
	await expect( page.locator( '[data-status]' ) ).toContainText( '4 suits' );
} );

test( 'spider: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'Spider', exact: true } ) ).toHaveAttribute( 'href', '/games/spider/' );
} );

// Phones, upright and sideways: no sideways scrolling, no site footer over the table, every button and card strip tappable.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 844, height: 390 } ] ) {
	test( `spider: playable on a ${ viewport.width }×${ viewport.height } phone`, async ( { browser } ) => {
		const context = await browser.newContext( { viewport, hasTouch: true, isMobile: true } );
		const page = await context.newPage();
		await page.goto( '/games/spider/' );
		const faceUp = page.locator( 'button.spider__card' );
		await expect( faceUp ).toHaveCount( 10 );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( viewport.width );
		await expect( page.locator( '.site-footer' ) ).toBeHidden();
		await expect( page.locator( '.site-header' ) ).toBeHidden();
		await expect( page.getByRole( 'link', { name: '← All games' } ) ).toBeInViewport();

		const table = await page.locator( '[data-table]' ).boundingBox();
		expect( table.x ).toBeGreaterThanOrEqual( 0 );
		expect( table.x + table.width ).toBeLessThanOrEqual( viewport.width );
		expect( table.y ).toBeLessThan( viewport.height / 2 );
		expect( ( await faceUp.first().boundingBox() ).width ).toBeGreaterThanOrEqual( 28 );
		for ( const name of [ 'New game', 'Undo', 'Hint', /^Deal a card/ ] ) {
			const button = page.getByRole( 'button', { name } );
			await expect( button ).toBeInViewport();
			expect( ( await button.boundingBox() ).height ).toBeGreaterThanOrEqual( 40 );
		}

		// After a deal each column shows two face-up cards: the lower one is covered but for its top strip, which must still be the one hit.
		await page.getByRole( 'button', { name: /^Deal a card/ } ).tap();
		await expect( faceUp ).toHaveCount( 20 );
		const strips = await page.locator( '.spider__column' ).evaluateAll( ( columns ) => columns.map( ( column ) => {
			const card = column.querySelector( 'button.spider__card' );
			const box = card.getBoundingClientRect();
			return {
				height: card.nextElementSibling.getBoundingClientRect().y - box.y,
				hit: document.elementFromPoint( box.x + box.width / 2, box.y + 6 )?.closest( 'button' ) === card,
			};
		} ) );
		for ( const strip of strips ) {
			expect( strip.height ).toBeGreaterThanOrEqual( 18 );
			expect( strip.hit ).toBe( true );
		}
		const top = page.locator( '.spider__column' ).first().locator( 'button.spider__card' ).last();
		await top.tap();
		await expect( top ).toHaveAttribute( 'aria-label', /, picked$/ );
		await top.tap();
		await expect( top ).not.toHaveAttribute( 'aria-label', /picked/ );
		await page.getByRole( 'button', { name: 'Undo' } ).tap();
		await expect( faceUp ).toHaveCount( 10 );
		await context.close();
	} );
}
