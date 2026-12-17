import { test, expect } from '@playwright/test';

test( 'lines: a new game, an orb moves to a free cell and the game survives a reload', async ( { page } ) => {
	await page.goto( '/games/lines/' );
	const orbs = page.locator( '.orbs__cell:not([data-colour="0"])' );
	await expect( orbs ).toHaveCount( 3 );
	await expect( page.locator( '[data-next] .orbs__orb' ) ).toHaveCount( 3 );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );

	// Moving an orb to a free cell drops three more (three in a row cannot clear five).
	const from = orbs.first();
	await from.click();
	await expect( from ).toHaveAttribute( 'aria-selected', 'true' );
	const free = page.locator( '.orbs__cell[data-colour="0"]' ).first();
	const target = await free.getAttribute( 'data-cell' );
	await free.click();
	await expect( page.locator( `.orbs__cell[data-cell="${ target }"]` ) ).not.toHaveAttribute( 'data-colour', '0' );
	await expect( orbs ).toHaveCount( 6 );

	const board = await page.locator( '.orbs__cell' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.dataset.colour ) );
	await page.reload();
	await expect( page.locator( '.orbs__cell' ) ).toHaveCount( 81 );
	expect( await page.locator( '.orbs__cell' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.dataset.colour ) ) ).toEqual( board );

	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( orbs ).toHaveCount( 3 );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '0' );
} );

test( 'lines: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'Lines', exact: true } ) ).toHaveAttribute( 'href', '/games/lines/' );
} );

test( 'lines: the options show where the next orbs land and change the colours', async ( { page } ) => {
	await page.goto( '/games/lines/' );
	const previews = page.locator( '.orbs__cell[data-colour="0"]:not([data-preview="0"])' );
	await expect( previews ).toHaveCount( 3 );

	await page.locator( 'main' ).getByText( 'Options' ).click();
	const toggle = page.getByLabel( 'Show where the next three orbs will land (small orbs)' );
	await expect( toggle ).toBeChecked();
	await toggle.uncheck();
	await expect( previews ).toHaveCount( 0 );

	await page.getByLabel( 'Colour 1', { exact: true } ).fill( '#123456' );
	const colourOne = () => page.locator( '[data-lines]' ).evaluate( ( root ) => root.style.getPropertyValue( '--orb-1' ) );
	expect( await colourOne() ).toBe( '#123456' );

	// Both choices are kept for the next visit.
	await page.reload();
	await expect( previews ).toHaveCount( 0 );
	expect( await colourOne() ).toBe( '#123456' );
	await page.locator( 'main' ).getByText( 'Options' ).click();
	await page.getByRole( 'button', { name: 'Default colours' } ).click();
	expect( await colourOne() ).toBe( '#ffb020' );
} );

test( 'lines: the clock runs from the first move, and a game saved in IndexedDB loads back after a new game', async ( { page } ) => {
	await page.goto( '/games/lines/' );
	const time = page.locator( '[data-time]' );
	await expect( time ).toHaveText( '0:00' );
	const colours = () => page.locator( '.orbs__cell' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.dataset.colour ) );

	// The clock waits for the first move.
	await page.waitForTimeout( 1200 );
	await expect( time ).toHaveText( '0:00' );
	await page.locator( '.orbs__cell:not([data-colour="0"])' ).first().click();
	await page.locator( '.orbs__cell[data-colour="0"]' ).first().click();
	await expect( page.locator( '.orbs__cell:not([data-colour="0"])' ) ).toHaveCount( 6 );
	await expect( time ).not.toHaveText( '0:00', { timeout: 3000 } );

	await page.getByText( 'Saved games', { exact: true } ).click();
	await page.getByLabel( 'Name' ).fill( 'My <b>first</b> game' );
	await page.getByRole( 'button', { name: 'Save game' } ).click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Saved as "My <b>first</b> game".' );
	const saved = page.locator( '[data-save-list] li' );
	await expect( saved ).toHaveCount( 1 );
	await expect( saved.locator( 'strong' ) ).toHaveText( 'My <b>first</b> game' );
	const board = await colours();

	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( time ).toHaveText( '0:00' );
	// Saves outlive a reload.
	await page.reload();
	await page.getByText( 'Saved games', { exact: true } ).click();
	await page.getByRole( 'button', { name: 'Load "My <b>first</b> game"' } ).click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Loaded "My <b>first</b> game".' );
	expect( await colours() ).toEqual( board );
	await expect( time ).not.toHaveText( '0:00' );

	await page.getByRole( 'button', { name: 'Delete "My <b>first</b> game"' } ).click();
	await expect( saved ).toHaveText( 'No saved games yet.' );
} );

test( 'lines: the covered-orb choices show only with the small orbs and are remembered', async ( { page } ) => {
	await page.goto( '/games/lines/' );
	await page.locator( 'main' ).getByText( 'Options', { exact: true } ).click();
	const choices = page.getByRole( 'group', { name: /When an orb is moved onto a small orb/ } );
	await expect( choices ).toBeVisible();
	await expect( choices.getByLabel( 'appears where the moved orb came from' ) ).toBeChecked();
	await choices.getByLabel( 'does not appear at all' ).check();

	await page.getByLabel( 'Show where the next three orbs will land (small orbs)' ).uncheck();
	await expect( choices ).toBeHidden();
	await page.getByLabel( 'Show where the next three orbs will land (small orbs)' ).check();
	await page.reload();
	await page.locator( 'main' ).getByText( 'Options', { exact: true } ).click();
	await expect( page.getByLabel( 'does not appear at all' ) ).toBeChecked();
} );

test( 'lines: undo takes the last move back', async ( { page } ) => {
	await page.goto( '/games/lines/' );
	const undo = page.getByRole( 'button', { name: 'Undo' } );
	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( undo ).toBeDisabled();
	const colours = () => page.locator( '.orbs__cell' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.dataset.colour ) );
	const before = await colours();

	await page.locator( '.orbs__cell:not([data-colour="0"])' ).first().click();
	await page.locator( '.orbs__cell[data-colour="0"]' ).first().click();
	await expect( page.locator( '.orbs__cell:not([data-colour="0"])' ) ).toHaveCount( 6 );
	await expect( undo ).toBeEnabled();

	await undo.click();
	await expect.poll( colours ).toEqual( before );
	await expect( undo ).toBeDisabled();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Move undone.' );
} );

test( 'lines: a completed line stays in view, bursts, and only then is gone', async ( { page } ) => {
	// Four colour-1 orbs in the top row and a fifth one in the middle of the board.
	const board = new Array( 81 ).fill( 0 );
	for ( const cell of [ 0, 1, 2, 3, 40 ] ) {
		board[ cell ] = 1;
	}
	await page.addInitScript( ( game ) => {
		if ( ! sessionStorage.getItem( 'seeded' ) ) {
			sessionStorage.setItem( 'seeded', '1' );
			localStorage.setItem( 'orbs-game', JSON.stringify( game ) );
		}
	}, { board, next: [ 2, 3, 4 ], nextCells: [ 70, 71, 72 ], score: 0, seconds: 0 } );
	await page.goto( '/games/lines/' );
	const cell = ( index ) => page.locator( `.orbs__cell[data-cell="${ index }"]` );
	await cell( 40 ).click();
	await cell( 4 ).click();
	// The orb hops along its path; the line is not complete (and nothing bursts) until it arrives.
	await expect( page.locator( '.orbs__cell[data-hop]' ) ).toHaveCount( 1 );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '0' );

	await expect( page.locator( '.orbs__cell[data-burst]' ) ).toHaveCount( 5 );
	await expect( cell( 0 ) ).toHaveAttribute( 'data-colour', '1' );
	await expect( page.locator( '.orbs__cell[data-burst]' ) ).toHaveCount( 0 );
	await expect( page.locator( '.orbs__cell:not([data-colour="0"])' ) ).toHaveCount( 0 );
	await expect( page.locator( '[data-score]' ) ).toHaveText( '10' );
} );

// Phones, upright and sideways: no sideways scrolling, the whole board on screen, its buttons big enough to tap.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 844, height: 390 } ] ) {
	test( `lines: playable on a ${ viewport.width }×${ viewport.height } phone`, async ( { browser } ) => {
		const context = await browser.newContext( { viewport, hasTouch: true, isMobile: true } );
		const page = await context.newPage();
		await page.goto( '/games/lines/' );
		await expect( page.locator( '.orbs__cell' ) ).toHaveCount( 81 );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( viewport.width );
		// The site's footer would cover the board: the game has the whole screen.
		await expect( page.locator( '.site-footer' ) ).toBeHidden();

		const board = await page.locator( '[data-board]' ).boundingBox();
		expect( board.y ).toBeGreaterThanOrEqual( 0 );
		expect( board.y + board.height ).toBeLessThanOrEqual( viewport.height );
		expect( ( await page.locator( '.orbs__cell' ).first().boundingBox() ).width ).toBeGreaterThanOrEqual( 30 );
		for ( const name of [ 'Undo', 'New game' ] ) {
			const button = page.getByRole( 'button', { name } );
			await expect( button ).toBeInViewport();
			expect( ( await button.boundingBox() ).height ).toBeGreaterThanOrEqual( 40 );
		}

		await page.locator( '.orbs__cell:not([data-colour="0"])' ).first().tap();
		await page.locator( '.orbs__cell[data-colour="0"]' ).first().tap();
		await expect( page.locator( '.orbs__cell:not([data-colour="0"])' ) ).toHaveCount( 6 );
		await page.getByRole( 'button', { name: 'New game' } ).tap();
		await expect( page.locator( '.orbs__cell:not([data-colour="0"])' ) ).toHaveCount( 3 );
		await context.close();
	} );
}
