import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';
const ROOM_PASSWORD = 'tajna';

/** A new, activated, logged-in account in its own browser, on the chess page. */
async function player( browser, username ) {
	const context = await browser.newContext();
	const email = `${ username }@example.test`;
	const post = async ( path, data ) => expect( ( await context.request.post( `/api/account/${ path }`, { data } ) ).ok(), path ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true, age: true } );
	await post( 'activate', { token: new URLSearchParams( mailedLink( email, 'activate' ).split( '?' )[ 1 ] ).get( 'activate' ) } );
	await post( 'login', { username, password: PASSWORD } );
	const page = await context.newPage();
	await page.goto( '/games/chess/' );
	return page;
}

async function join( page, room, password ) {
	const form = page.getByRole( 'region', { name: 'Join a game' } );
	await form.getByLabel( 'Room name' ).fill( room );
	await form.getByLabel( 'Room password' ).fill( password );
	await form.getByRole( 'button', { name: 'Join the game' } ).click();
}

/** Taps the piece on `from`, then the square `to`. */
async function move( page, from, to ) {
	await page.locator( `[data-square="${ from }"]` ).click();
	await page.locator( `[data-square="${ to }"]` ).click();
}

// One browser project only: registrations are limited per network and minute, and the other tests need theirs.
// That a third account is refused, and the rules themselves, are tested in server/tests/Unit/Chess*Test.php.
test( 'chess: two accounts play in a room with a password, the game waits for a player who lost the connection, and a rematch swaps the colours', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 90_000 );
	const stamp = `${ testInfo.project.name }_${ Date.now() % 100000 }`;
	const room = `Board ${ stamp }`;
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	const turn = ( page ) => page.locator( '[data-turn]' );

	// Visitors are sent to the login page, which leads back to the game.
	const visitor = await ( await browser.newContext() ).newPage();
	await visitor.goto( '/games/chess/' );
	await expect( visitor ).toHaveURL( /\/login\/\?next=\/games\/chess\/$/ );

	const create = ana.getByRole( 'region', { name: 'New game' } );
	await expect( ana.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	await create.getByLabel( 'Room name' ).fill( room );
	await create.getByLabel( 'Room password' ).fill( ROOM_PASSWORD );
	await create.getByRole( 'button', { name: 'Create the game' } ).click();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	// The room has its own address; reloaded, its player is back at the table without the password.
	const address = `/games/chess/${ encodeURIComponent( room ) }/`;
	await expect( ana ).toHaveURL( address );
	await ana.reload();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	await bob.goto( address );
	await expect( bob.getByRole( 'region', { name: 'Join a game' } ).getByLabel( 'Room name' ) ).toHaveValue( room );

	await join( bob, room, 'wrong' );
	await expect( bob.locator( '[data-status]' ) ).toHaveText( 'Wrong room password' );
	await join( bob, room, ROOM_PASSWORD );

	// The colours are drawn: white moves first, and sees its own pieces at the bottom.
	await expect( turn( ana ) ).not.toContainText( 'Waiting for the other player' );
	const [ white, black ] = await turn( ana ).textContent() === 'Your move.' ? [ ana, bob ] : [ bob, ana ];
	await expect( turn( white ) ).toHaveText( 'Your move.' );
	await expect( white.locator( '[data-board] > :last-child' ) ).toHaveAttribute( 'data-square', 'h1' );
	await expect( black.locator( '[data-board] > :last-child' ) ).toHaveAttribute( 'data-square', 'a8' );
	await expect( white.locator( '[data-square="e1"]' ) ).toHaveAttribute( 'aria-label', 'e1, white king' );

	// A tap on a piece marks where it may go; the other player's pieces cannot be picked.
	await black.locator( '[data-square="e7"]' ).click();
	await expect( black.locator( '.chess__square--target' ) ).toHaveCount( 0 );
	await white.locator( '[data-square="g1"]' ).click();
	await expect( white.locator( '.chess__square--target' ) ).toHaveCount( 2 ); // f3, h3

	// The other player hears of the move at once, on the connection the live hub feeds, without asking for it.
	const asked = [];
	black.on( 'request', ( request ) => request.url().includes( '/api/chess/state' ) && asked.push( request.url() ) );
	await move( white, 'f2', 'f3' );
	await expect( black.locator( '[data-square="f3"]' ) ).toHaveAttribute( 'aria-label', 'f3, white pawn', { timeout: 1500 } );
	expect( asked ).toEqual( [] );
	await expect( black.locator( '.chess__square--last' ) ).toHaveCount( 2 );
	await expect( black.locator( '[data-moves] li' ) ).toHaveText( [ 'f3' ] );
	await expect( turn( black ) ).toHaveText( 'Your move.' );

	// The black player loses the connection: the game waits, and goes on when they join the room again.
	await black.goto( '/games/' );
	await expect( turn( white ) ).toContainText( 'lost the connection', { timeout: 20_000 } );
	await black.goto( '/games/chess/' );
	await join( black, room, ROOM_PASSWORD );
	await expect( turn( white ) ).not.toContainText( 'lost the connection' );

	// Fool's mate.
	await move( black, 'e7', 'e5' );
	await expect( turn( white ) ).toHaveText( 'Your move.' );
	await move( white, 'g2', 'g4' );
	await expect( turn( black ) ).toHaveText( 'Your move.' );
	await move( black, 'd8', 'h4' );
	await expect( turn( black ) ).toHaveText( 'Checkmate. You win!' );
	await expect( turn( white ) ).toContainText( 'Checkmate.' );
	await expect( white.locator( '.chess__square--check' ) ).toHaveAttribute( 'data-square', 'e1' );
	await expect( white.locator( '[data-moves] li' ).last() ).toHaveText( 'g4Qh4#' );

	// A rematch swaps the colours.
	await white.getByRole( 'button', { name: 'Rematch' } ).click();
	await expect( turn( black ) ).toHaveText( 'Your move.' );
	await expect( black.locator( '[data-board] > :last-child' ) ).toHaveAttribute( 'data-square', 'h1' );
	await expect( white.locator( '[data-moves] li' ) ).toHaveCount( 0 );
} );

/** The opening position, a1 first (see ChessBoard.js), with the white knights' and pawns' first moves. */
const OPENING = `RNBQKBNRPPPPPPPP${ '.'.repeat( 32 ) }pppppppprnbqkbnr`;
const OPENING_MOVES = [ 'b1a3', 'b1c3', 'g1f3', 'g1h3', ...'abcdefgh'.split( '' ).flatMap( ( file ) => [ `${ file }2${ file }3`, `${ file }2${ file }4` ] ) ];

/** The page at the table of a game that has begun, with the server answered by the test (no accounts needed). */
async function mockedTable( page ) {
	const view = {
		you: 0,
		colour: 'w',
		paused: false,
		players: [ { name: 'ana', online: true, colour: 'w' }, { name: 'bob', online: true, colour: 'b' } ],
		game: { board: OPENING, turn: 'w', san: [], last: null, check: false, captured: '', status: 'play', winner: null, offer: null, moves: OPENING_MOVES },
	};
	await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
	await page.route( '**/api/chess/events**', ( route ) => route.abort() );
	await page.route( '**/api/chess/state**', ( route ) => route.fulfill( { json: view } ) );
	await page.route( '**/api/chess/act', ( route ) => route.fulfill( { json: { ...view, game: { ...view.game, board: OPENING.replace( 'RNBQKBNRPPPPPPPP', 'RNBQKB.RPPPPPPPP' ).replace( /^(.{21})\./, '$1N' ), san: [ 'Nf3' ], turn: 'b', moves: [] } } } ) );
	await page.goto( '/games/chess/Phone/' );
	await expect( page.locator( '[data-board]' ) ).toBeVisible();
}

/** The page is no wider than the screen, and `locator` lies wholly on the screen. */
async function onScreen( page, locator ) {
	expect( await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth ) ).toBeLessThanOrEqual( 0 );
	const box = await locator.boundingBox();
	const { width, height } = page.viewportSize();
	expect( box.x ).toBeGreaterThanOrEqual( 0 );
	expect( box.y ).toBeGreaterThanOrEqual( 0 );
	expect( box.x + box.width ).toBeLessThanOrEqual( width + 0.5 );
	expect( box.y + box.height ).toBeLessThanOrEqual( height + 0.5 );
	return box;
}

for ( const [ name, viewport ] of [ [ 'portrait 360×740', { width: 360, height: 740 } ], [ 'landscape 740×360', { width: 740, height: 360 } ], [ 'landscape 844×390', { width: 844, height: 390 } ] ] ) {
	test.describe( `chess on a phone, ${ name }`, () => {
		test.use( { viewport, isMobile: true, hasTouch: true } );

		test( 'the whole table fits the screen without rotating it, and a move is two taps', async ( { page } ) => {
			await mockedTable( page );
			const board = await onScreen( page, page.locator( '[data-board]' ) );
			// The board takes the narrow side of the screen, less a small margin.
			expect( Math.min( board.width, board.height ) ).toBeGreaterThanOrEqual( Math.min( viewport.width, viewport.height ) - 40 );
			expect( board.width ).toBeCloseTo( board.height, 0 );
			// Every square is as large as the others, and large enough to tap.
			const squares = await page.locator( '[data-square]' ).evaluateAll( ( all ) => all.map( ( square ) => square.getBoundingClientRect().height ) );
			expect( Math.max( ...squares ) - Math.min( ...squares ) ).toBeLessThan( 1 );
			expect( Math.min( ...squares ) ).toBeGreaterThanOrEqual( 38 );
			for ( const control of [ page.getByRole( 'button', { name: 'Leave' } ), page.getByRole( 'button', { name: 'Resign' } ), page.getByRole( 'button', { name: 'Offer a draw' } ) ] ) {
				const box = await onScreen( page, control );
				expect( box.height ).toBeGreaterThanOrEqual( 40 );
			}

			await page.locator( '[data-square="g1"]' ).tap();
			await expect( page.locator( '.chess__square--target' ) ).toHaveCount( 2 );
			await page.locator( '[data-square="f3"]' ).tap();
			await expect( page.locator( '[data-square="f3"]' ) ).toHaveAttribute( 'aria-label', 'f3, white knight' );
			await expect( page.locator( '[data-moves] li' ) ).toHaveText( [ 'Nf3' ] );
		} );

		test( 'the lobby\'s forms fit the screen', async ( { page } ) => {
			await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
			await page.goto( '/games/chess/' );
			const join = page.getByRole( 'region', { name: 'Join a game' } );
			await join.getByRole( 'button', { name: 'Join the game' } ).scrollIntoViewIfNeeded();
			await onScreen( page, join.getByRole( 'button', { name: 'Join the game' } ) );
		} );
	} );
}

// The board is a square of 64 equal squares on every screen, and the pieces are drawings the squares name.
for ( const viewport of [ { width: 360, height: 740 }, { width: 740, height: 360 }, { width: 1366, height: 800 }, { width: 1024, height: 1366 } ] ) {
	test( `chess: every square is square and as large as the others at ${ viewport.width }×${ viewport.height }`, async ( { page } ) => {
		await page.setViewportSize( viewport );
		await mockedTable( page );
		const boxes = await page.locator( '[data-square]' ).evaluateAll( ( all ) => all.map( ( square ) => square.getBoundingClientRect() ).map( ( { width, height } ) => ( { width, height } ) ) );
		expect( boxes ).toHaveLength( 64 );
		boxes.forEach( ( { width, height } ) => expect( Math.abs( width - height ) ).toBeLessThanOrEqual( 1 ) );
		const sizes = boxes.map( ( box ) => box.width );
		expect( Math.max( ...sizes ) - Math.min( ...sizes ) ).toBeLessThanOrEqual( 1 );
		const knight = page.locator( '[data-square="g1"]' );
		await expect( knight ).toHaveAttribute( 'aria-label', 'g1, white knight' );
		await expect( knight.locator( 'svg' ) ).toHaveAttribute( 'aria-hidden', 'true' );
		await expect( knight.locator( 'use' ) ).toHaveAttribute( 'href', '#chess-piece-n' );
	} );
}
