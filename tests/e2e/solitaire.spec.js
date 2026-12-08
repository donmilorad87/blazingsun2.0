import { test, expect } from '@playwright/test';

/** A deal every test can reason about: the game is put in localStorage before the page loads. */
function fixedDeal() {
	const card = ( suit, rank, up ) => ( { suit, rank, up } );
	// Column 1: the ace of spades; column 2: a hidden card under the black queen; column 3: the red king.
	const tableau = [
		[ card( 0, 1, true ) ],
		[ card( 3, 5, false ), card( 0, 12, true ) ],
		[ card( 1, 13, true ) ],
		[], [], [], [],
	];
	const used = new Set( [ '0-1', '3-5', '0-12', '1-13' ] );
	const stock = [];
	for ( let suit = 0; suit < 4; suit++ ) {
		for ( let rank = 1; rank <= 13; rank++ ) {
			if ( ! used.has( `${ suit }-${ rank }` ) ) {
				stock.push( card( suit, rank, false ) );
			}
		}
	}
	const initial = structuredClone( { tableau, stock } );
	return { tableau, foundations: [ [], [], [], [] ], stock, waste: [], moves: 0, initial };
}

/** Puts a game in localStorage before the first load only (a reload keeps what the page saved). */
async function seed( page, deal, key = 'solitaire-game' ) {
	await page.addInitScript( ( [ name, value ] ) => {
		if ( ! sessionStorage.getItem( 'seeded' ) ) {
			localStorage.setItem( name, JSON.stringify( value ) );
			sessionStorage.setItem( 'seeded', '1' );
		}
	}, [ key, deal ] );
}

/** The fixed deal with the whole stock turned onto the waste. */
function turnedDeal( extra ) {
	const deal = fixedDeal();
	deal.waste = deal.stock.reverse().map( ( c ) => ( { ...c, up: true } ) );
	deal.stock = [];
	return { ...deal, ...extra };
}

const openOptions = ( page ) => page.locator( 'summary', { hasText: 'Options' } ).click();
const tableLabels = ( page ) => page.locator( '[data-table] [aria-label]' ).evaluateAll( ( elements ) => elements.map( ( e ) => e.getAttribute( 'aria-label' ) ) );

test( 'solitaire: draw, move a run, send a card home, undo, and the game survives a reload', async ( { page } ) => {
	await seed( page, fixedDeal() );
	await page.goto( '/games/solitaire/' );
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	const moves = page.locator( '[data-moves]' );

	await expect( page.getByRole( 'heading', { level: 2, name: 'Solitaire' } ) ).toBeVisible();
	await page.getByRole( 'button', { name: /^Stock, 48 cards/ } ).click();
	await expect( page.getByRole( 'button', { name: /^Waste, 1 card: / } ) ).toBeVisible();
	await expect( moves ).toHaveText( '1' );

	// Click to select the queen, click the king's column to place it; the card below turns face up.
	await page.getByRole( 'button', { name: 'queen of spades', exact: true } ).click();
	await expect( page.getByRole( 'button', { name: 'queen of spades', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'true' );
	await page.getByRole( 'button', { name: 'king of hearts', exact: true } ).click();
	await expect( page.getByRole( 'group', { name: 'Column 3' } ).getByRole( 'button' ) ).toHaveCount( 2 );
	await expect( page.getByRole( 'button', { name: '5 of clubs', exact: true } ) ).toBeVisible();
	await expect( moves ).toHaveText( '2' );

	// The keyboard way to a foundation.
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).focus();
	await page.keyboard.press( 'f' );
	await expect( page.getByRole( 'button', { name: 'Spades foundation, 1 card: ace of spades' } ) ).toBeVisible();
	await expect( page.getByRole( 'button', { name: 'Column 1, empty' } ) ).toBeVisible();

	await page.getByRole( 'button', { name: 'Undo' } ).click();
	await expect( page.getByRole( 'button', { name: 'ace of spades', exact: true } ) ).toBeVisible();
	await expect( moves ).toHaveText( '2' );

	// Right-click: a card that cannot go home says so; the ace goes.
	await page.getByRole( 'button', { name: '5 of clubs', exact: true } ).click( { button: 'right' } );
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'The 5 of clubs cannot go to its foundation yet.' );
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).click( { button: 'right' } );
	await expect( page.getByRole( 'button', { name: /^Spades foundation, 1 card/ } ) ).toBeVisible();
	await page.getByRole( 'button', { name: 'Undo' } ).click();

	// Double-click works too (the first click selects, the second sends it home).
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).dblclick();
	await expect( page.getByRole( 'button', { name: /^Spades foundation, 1 card/ } ) ).toBeVisible();

	await page.reload();
	await expect( page.getByRole( 'button', { name: /^Spades foundation, 1 card/ } ) ).toBeVisible();
	await expect( page.getByRole( 'button', { name: '5 of clubs', exact: true } ) ).toBeVisible();
	await expect( moves ).toHaveText( '3' );

	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( moves ).toHaveText( '0' );
	await expect( page.getByRole( 'button', { name: /^Stock, 24 cards/ } ) ).toBeVisible();
	await expect( page.locator( '.solitaire__column' ) ).toHaveCount( 7 );
} );

test( 'solitaire: draw three fans three cards, only the top plays, and the choice is remembered', async ( { page } ) => {
	await page.goto( '/games/solitaire/' );
	await openOptions( page );
	await page.getByRole( 'radio', { name: '3 cards' } ).check();
	await expect( page.getByRole( 'button', { name: /^Stock, 24 cards: draw 3/ } ) ).toBeVisible();
	await page.getByRole( 'button', { name: /^Stock, 24 cards/ } ).click();
	await expect( page.getByRole( 'button', { name: /^Waste, 3 cards: / } ) ).toBeVisible();
	await expect( page.getByRole( 'img', { name: /^Under the waste top: / } ) ).toHaveCount( 2 );
	await expect( page.getByRole( 'button', { name: /^Stock, 21 cards/ } ) ).toBeVisible();

	// A game in progress keeps its mode; the next new game uses the remembered choice.
	await page.getByRole( 'radio', { name: '1 card' } ).check();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Drawing 1 card from your next new game.' );
	await page.getByRole( 'radio', { name: '3 cards' } ).check();
	await page.reload();
	await openOptions( page );
	await expect( page.getByRole( 'radio', { name: '3 cards' } ) ).toBeChecked();
	await expect( page.getByRole( 'button', { name: /^Waste, 3 cards: / } ) ).toBeVisible();
	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( page.getByRole( 'button', { name: /^Stock, 24 cards: draw 3/ } ) ).toBeVisible();
} );

test( 'solitaire: a game saved under the old name is kept', async ( { page } ) => {
	const { initial, ...legacy } = fixedDeal();
	expect( initial ).toBeTruthy();
	await seed( page, legacy, 'klondike-game' );
	await page.goto( '/games/solitaire/' );
	await expect( page.getByRole( 'button', { name: 'king of hearts', exact: true } ) ).toBeVisible();
	await expect( page.getByRole( 'button', { name: /^Stock, 48 cards: draw 1/ } ) ).toBeVisible();
	// Saved before the starting layout was kept: it cannot be reset, only replaced by a new game.
	await expect( page.getByRole( 'button', { name: 'Reset game' } ) ).toBeDisabled();
} );

test( 'solitaire: the waste is a stack as thick as its cards; under the top card the next one shows', async ( { page } ) => {
	await seed( page, fixedDeal() );
	await page.goto( '/games/solitaire/' );
	const stock = page.getByRole( 'button', { name: /^Stock, / } );
	await expect( stock ).toHaveClass( /solitaire__stack--6/ );
	await stock.click();
	const kingOfClubs = page.getByRole( 'button', { name: 'Waste, 1 card: king of clubs' } );
	await expect( kingOfClubs ).toHaveClass( /solitaire__stack--0/ );
	await stock.click();
	const queen = page.getByRole( 'button', { name: 'Waste, 2 cards: queen of clubs' } );
	await expect( queen ).toHaveClass( /solitaire__stack--1/ );

	await queen.click();
	await page.getByRole( 'button', { name: 'king of hearts', exact: true } ).click();
	await expect( kingOfClubs ).toBeVisible();
	await expect( kingOfClubs ).toHaveClass( /solitaire__stack--0/ );

	// Foundations stack up too.
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).click( { button: 'right' } );
	await expect( page.getByRole( 'button', { name: 'Spades foundation, 1 card: ace of spades' } ) ).toHaveClass( /solitaire__stack--0/ );
} );

test( 'solitaire: reset game deals the same layout again', async ( { page } ) => {
	await seed( page, fixedDeal() );
	await page.goto( '/games/solitaire/' );
	const dealt = await tableLabels( page );
	await page.getByRole( 'button', { name: /^Stock, / } ).click();
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).click( { button: 'right' } );
	await expect( page.locator( '[data-moves]' ) ).toHaveText( '2' );
	expect( await tableLabels( page ) ).not.toEqual( dealt );

	await page.getByRole( 'button', { name: 'Reset game' } ).click();
	await expect( page.locator( '[data-moves]' ) ).toHaveText( '0' );
	expect( await tableLabels( page ) ).toEqual( dealt );
	await expect( page.getByRole( 'button', { name: 'Undo' } ) ).toBeDisabled();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Same deal again.' );

	// It still works after a reload.
	await page.getByRole( 'button', { name: /^Stock, / } ).click();
	await page.reload();
	await page.getByRole( 'button', { name: 'Reset game' } ).click();
	expect( await tableLabels( page ) ).toEqual( dealt );
} );

test( 'solitaire: options hold the draw and Vegas choices; Vegas scores in dollars into a bank', async ( { page } ) => {
	await seed( page, { ...fixedDeal(), vegas: true, score: -52 } );
	await page.goto( '/games/solitaire/' );
	await expect( page.getByRole( 'radio', { name: '1 card' } ) ).toBeHidden();
	await openOptions( page );
	await expect( page.getByRole( 'checkbox', { name: 'Vegas mode' } ) ).toBeChecked();
	await page.getByRole( 'button', { name: 'Reset bank' } ).click();
	const score = page.locator( '[data-score]' );
	const bank = page.locator( '[data-bank]' );
	await expect( score ).toHaveText( '−$52' );
	await expect( bank ).toHaveText( '$0' );
	await expect( page.getByRole( 'button', { name: /^Stock, 48 cards: draw 1, last pass/ } ) ).toBeVisible();

	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).click( { button: 'right' } );
	await expect( score ).toHaveText( '−$47' );
	await expect( bank ).toHaveText( '$5' );
	await page.getByRole( 'button', { name: 'Undo' } ).click();
	await expect( score ).toHaveText( '−$52' );
	await page.getByRole( 'button', { name: 'ace of spades', exact: true } ).click( { button: 'right' } );

	// The played game goes into the bank; the next one costs $52 again (Reset game too).
	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( score ).toHaveText( '−$52' );
	await expect( bank ).toHaveText( '−$47' );
	await page.getByRole( 'button', { name: /^Stock, 24 cards/ } ).click();
	await page.getByRole( 'button', { name: 'Reset game (−$52)' } ).click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Same deal again, as a new Vegas game: −$52.' );
	await expect( bank ).toHaveText( '−$99' );
	await page.reload();
	await expect( bank ).toHaveText( '−$99' );

	// Switching back to standard mid-game applies from the next new game.
	await page.getByRole( 'button', { name: /^Stock, 24 cards/ } ).click();
	await openOptions( page );
	await page.getByRole( 'checkbox', { name: 'Vegas mode' } ).uncheck();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Standard scoring from your next new game.' );
	await page.getByRole( 'button', { name: 'New game' } ).click();
	await expect( score ).toBeHidden();
	await expect( bank ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Reset game' } ) ).toBeVisible();
} );

test( 'solitaire: Vegas limits the passes through the stock', async ( { page } ) => {
	await seed( page, turnedDeal( { vegas: true, score: -52, drawCount: 3 } ) );
	await page.goto( '/games/solitaire/' );
	const recycle = page.getByRole( 'button', { name: 'Stock empty: turn the waste over, 2 more passes' } );
	await recycle.click();
	await expect( page.getByRole( 'button', { name: 'Stock, 48 cards: draw 3, 1 more pass' } ) ).toBeVisible();
	await expect( page.locator( '.solitaire__passes' ) ).toHaveText( '↻1' );
} );

test( 'solitaire: Vegas draw one has a single pass, then no more passes', async ( { page } ) => {
	await seed( page, turnedDeal( { vegas: true, score: -52 } ) );
	await page.goto( '/games/solitaire/' );
	const spent = page.getByRole( 'button', { name: 'Stock empty: no more passes' } );
	await expect( spent ).toHaveText( 'No more passes' );
	await spent.click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'No more passes through the stock.' );
	await expect( page.getByRole( 'button', { name: /^Waste, 48 cards/ } ) ).toBeVisible();
} );

test( 'solitaire: the last cards play themselves out and the game is won', async ( { page } ) => {
	await page.addInitScript( () => {
		const foundations = [ 0, 1, 2, 3 ].map( ( suit ) => Array.from( { length: 13 }, ( _, i ) => ( { suit, rank: i + 1, up: true } ) ) );
		const tableau = [ [ foundations[ 0 ].pop() ], [ foundations[ 1 ].pop() ], [], [], [], [], [] ];
		localStorage.setItem( 'solitaire-game', JSON.stringify( { tableau, foundations, stock: [], waste: [], moves: 40 } ) );
	} );
	await page.goto( '/games/solitaire/' );
	await expect( page.locator( '[data-status]' ) ).toHaveText( /Solved in 42 moves/ );
	await expect( page.locator( '.solitaire__game--won' ) ).toBeVisible();
} );

test( 'solitaire: the games page lists it', async ( { page } ) => {
	await page.goto( '/games/' );
	await expect( page.getByRole( 'link', { name: 'Solitaire', exact: true } ) ).toHaveAttribute( 'href', '/games/solitaire/' );
} );

/** The fixed deal with a long last column: six face-down cards under a run from the king of spades down to the two. */
function deepDeal() {
	const deal = fixedDeal();
	const run = [];
	for ( let rank = 13; rank >= 2; rank-- ) {
		const suit = rank % 2 ? 0 : 1;
		const at = deal.stock.findIndex( ( c ) => c.suit === suit && c.rank === rank );
		if ( at >= 0 ) {
			run.push( { ...deal.stock.splice( at, 1 )[ 0 ], up: true } );
		}
	}
	deal.tableau[ 6 ] = [ ...deal.stock.splice( 0, 6 ), ...run ];
	deal.initial = null;
	return deal;
}

// Phones, upright and on their side (no rotation asked for): the game fits the screen, nothing scrolls sideways,
// the site's header and footer are out of the way, the controls are big enough to tap and a long column fits.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 844, height: 390 } ] ) {
	test( `solitaire: playable on a ${ viewport.width }×${ viewport.height } phone`, async ( { browser } ) => {
		const context = await browser.newContext( { viewport, hasTouch: true, isMobile: true } );
		const page = await context.newPage();
		await seed( page, deepDeal() );
		await page.goto( '/games/solitaire/' );
		await expect( page.locator( '.solitaire__column' ) ).toHaveCount( 7 );
		await expect( page.locator( '.site-footer' ) ).toBeHidden();
		await expect( page.locator( '.site-header' ) ).toBeHidden();

		const size = await page.evaluate( () => ( { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight } ) );
		expect( size.width ).toBeLessThanOrEqual( viewport.width );
		expect( size.height ).toBeLessThanOrEqual( viewport.height );

		for ( const control of [ page.getByRole( 'button', { name: 'Undo' } ), page.getByRole( 'button', { name: 'New game' } ), page.locator( 'summary', { hasText: 'Options' } ) ] ) {
			await expect( control ).toBeInViewport( { ratio: 1 } );
			expect( ( await control.boundingBox() ).height ).toBeGreaterThanOrEqual( 40 );
		}
		await expect( page.getByRole( 'button', { name: 'Clubs foundation, empty' } ) ).toBeInViewport( { ratio: 1 } );

		// The long column fits the table without scrolling it, and its fanned cards each show a strip to tap.
		const table = await page.locator( '[data-table]' ).evaluate( ( element ) => ( { scroll: element.scrollHeight, client: element.clientHeight } ) );
		expect( table.scroll ).toBeLessThanOrEqual( table.client + 1 );
		await expect( page.locator( '.solitaire__column > :last-child' ).last() ).toBeInViewport( { ratio: 1 } );
		const king = await page.getByRole( 'button', { name: 'king of spades', exact: true } ).boundingBox();
		const queen = await page.getByRole( 'button', { name: 'queen of hearts', exact: true } ).boundingBox();
		expect( queen.y - king.y ).toBeGreaterThanOrEqual( 14 );

		// Tap-tap plays: draw, then the queen of spades onto the king of hearts.
		await page.getByRole( 'button', { name: /^Stock, / } ).tap();
		await expect( page.locator( '[data-moves]' ) ).toHaveText( '1' );
		await page.getByRole( 'button', { name: 'queen of spades', exact: true } ).tap();
		await page.getByRole( 'button', { name: 'king of hearts', exact: true } ).tap();
		await expect( page.locator( '[data-status]' ) ).toHaveText( 'Queen of spades moved.' );
		await expect( page.locator( '[data-moves]' ) ).toHaveText( '2' );

		// The options open and their choices can be tapped.
		await openOptions( page );
		await page.getByLabel( '3 cards' ).tap();
		await expect( page.getByLabel( '3 cards' ) ).toBeChecked();
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( viewport.width );
		await context.close();
	} );
}
