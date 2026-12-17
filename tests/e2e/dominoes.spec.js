import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';
const ROOM_PASSWORD = 'tajna';

/** A new, activated, logged-in account in its own browser, on the dominoes page. */
async function player( browser, username ) {
	const context = await browser.newContext();
	const email = `${ username }@example.test`;
	const post = async ( path, data ) => expect( ( await context.request.post( `/api/account/${ path }`, { data } ) ).ok(), path ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true, age: true } );
	await post( 'activate', { token: new URLSearchParams( mailedLink( email, 'activate' ).split( '?' )[ 1 ] ).get( 'activate' ) } );
	await post( 'login', { username, password: PASSWORD } );
	const page = await context.newPage();
	await page.goto( '/games/dominoes/' );
	return page;
}

async function join( page, room, password ) {
	const form = page.getByRole( 'region', { name: 'Join a game' } );
	await form.getByLabel( 'Room name' ).fill( room );
	await form.getByLabel( 'Room password' ).fill( password );
	await form.getByRole( 'button', { name: 'Join the game' } ).click();
}

// One browser project only: registrations are limited per network and minute, and the other tests need theirs.
// That a third account is refused is tested in server/tests/Unit/DominoRoomsTest.php.
test( 'dominoes: two accounts play in a room with a password, and the game waits for a player who lost the connection', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 90_000 );
	// New accounts and a new room on every run (the test database may be reused).
	const stamp = `${ testInfo.project.name }_${ Date.now() % 100000 }`;
	const room = `Table ${ stamp }`;
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	const hand = ( page ) => page.locator( '[data-hand] button' );
	const turn = ( page ) => page.locator( '[data-turn]' );

	// Visitors are sent to the login page, which leads back to the game.
	const visitor = await ( await browser.newContext() ).newPage();
	await visitor.goto( '/games/dominoes/' );
	await expect( visitor ).toHaveURL( /\/login\/\?next=\/games\/dominoes\/$/ );

	const create = ana.getByRole( 'region', { name: 'New game' } );
	await expect( create.getByLabel( 'Dominoes' ) ).toHaveValue( '6' );
	await expect( create.getByLabel( 'Dominoes' ).locator( 'option' ) ).toHaveCount( 13 ); // 4:4 … 16:16
	await create.getByLabel( 'Room name' ).fill( room );
	await create.getByLabel( 'Room password' ).fill( ROOM_PASSWORD );
	await expect( create.getByLabel( 'Whoever reaches this many points loses' ) ).toHaveValue( '101' );
	// The game has the whole window: the site's header and footer are not on this page.
	await expect( ana.locator( '.site-header' ) ).toBeHidden();
	await expect( ana.locator( '.site-footer' ) ).toBeHidden();
	await expect( ana.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '/games/' );
	await create.getByRole( 'button', { name: 'Create the game' } ).click();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	// The room has its own address; reloaded, its player is back at the table without the password.
	const address = `/games/dominoes/${ encodeURIComponent( room ) }/`;
	await expect( ana ).toHaveURL( address );
	await ana.reload();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	// Anybody else gets the lobby with the room's name filled in.
	await bob.goto( address );
	await expect( bob.getByRole( 'region', { name: 'Join a game' } ).getByLabel( 'Room name' ) ).toHaveValue( room );

	await join( bob, room, 'wrong' );
	await expect( bob.locator( '[data-status]' ) ).toHaveText( 'Wrong room password' );
	await join( bob, room, ROOM_PASSWORD );

	// Eight dominoes each; the other player's are seen from the back.
	for ( const page of [ ana, bob ] ) {
		await expect( page.locator( '[data-score]' ) ).toContainText( '0 : 0' );
		await expect( page.locator( '[data-score]' ) ).toContainText( '101 loses' );
		await expect( hand( page ) ).toHaveCount( 10 );
		await expect( page.locator( '[data-opponent] .domino--back' ) ).toHaveCount( 10 );
		await expect( page.locator( '[data-count]' ) ).toHaveText( 'Pile: 8' );
		await expect( page.locator( '[data-pile] > *' ) ).toHaveCount( 2 ); // stacks of five: 5 + 3
	}
	const [ opener, other ] = await turn( ana ).textContent() === 'You open this round.' ? [ ana, bob ] : [ bob, ana ];
	await expect( turn( opener ) ).toHaveText( 'You open this round.' );
	await expect( hand( other ).and( other.locator( ':enabled' ) ) ).toHaveCount( 0 );
	// A tap turns the domino by a quarter; dragged to the table it lies there as it was held.
	const first = hand( opener ).and( opener.locator( ':enabled' ) ).first();
	await expect( first.locator( '.domino' ) ).toHaveClass( /domino--upright/ );
	await first.click();
	await expect( first.locator( '.domino' ) ).not.toHaveClass( /domino--upright/ );
	// The other player hears of the move at once, on the connection the live hub feeds, without asking for it.
	const asked = [];
	other.on( 'request', ( request ) => request.url().includes( '/api/dominoes/state' ) && asked.push( request.url() ) );
	await first.dragTo( opener.locator( '[data-board]' ) );
	await expect( other.locator( '[data-board] .domino' ) ).toHaveCount( 1, { timeout: 1500 } );
	expect( asked ).toEqual( [] );
	for ( const page of [ opener, other ] ) {
		await expect( page.locator( '[data-board] .domino' ) ).toHaveCount( 1 );
		await expect( page.locator( '[data-board] .domino' ) ).not.toHaveClass( /domino--upright/ );
		await expect( page.locator( '.dominoes__end' ) ).toHaveCount( 2 );
	}
	// The table is moved by dragging it, and the Center button brings the domino back to its middle.
	const middle = async () => {
		const [ table, domino ] = await Promise.all( [ opener.locator( '[data-board]' ).boundingBox(), opener.locator( '[data-board] .domino' ).boundingBox() ] );
		return Math.abs( ( domino.x + domino.width / 2 ) - ( table.x + table.width / 2 ) );
	};
	const felt = await opener.locator( '[data-board]' ).boundingBox();
	await opener.mouse.move( felt.x + 60, felt.y + 60 );
	await opener.mouse.down();
	await opener.mouse.move( felt.x + 260, felt.y + 60, { steps: 4 } );
	await opener.mouse.up();
	expect( await middle() ).toBeGreaterThan( 150 );
	await opener.getByRole( 'button', { name: 'Center the table' } ).click();
	expect( await middle() ).toBeLessThan( 45 );
	// The mouse wheel zooms the table around the pointer; Center brings back the size it was dealt at.
	const width = async () => ( await opener.locator( '[data-board] .domino' ).boundingBox() ).width;
	const dealt = await width();
	await opener.mouse.move( felt.x + felt.width / 2, felt.y + felt.height / 2 );
	await opener.mouse.wheel( 0, -300 );
	await expect.poll( width ).toBeGreaterThan( dealt * 1.05 );
	// One notch back, and two more out.
	for ( let notch = 0; notch < 3; notch++ ) {
		await opener.mouse.wheel( 0, 300 );
	}
	await expect.poll( width ).toBeLessThan( dealt * 0.95 );
	await opener.getByRole( 'button', { name: 'Center the table' } ).click();
	await expect.poll( width ).toBe( dealt );
	await expect( hand( opener ) ).toHaveCount( 9 );
	await expect( other.locator( '[data-opponent] .domino--back' ) ).toHaveCount( 9 );

	// Bob loses the connection: the game waits, and goes on when he joins the room again.
	await bob.goto( '/games/' );
	await expect( turn( ana ) ).toContainText( 'lost the connection', { timeout: 20_000 } );
	await expect( hand( ana ).and( ana.locator( ':enabled' ) ) ).toHaveCount( 0 );
	await bob.goto( '/games/dominoes/' );
	await join( bob, room, ROOM_PASSWORD );
	await expect( bob.locator( '[data-board] .domino' ) ).toHaveCount( 1 );
	await expect( turn( ana ) ).not.toContainText( 'lost the connection' );
} );

/** A round in the middle of a game, as /api/dominoes/state answers it: eleven dominoes on the table, the line turned. */
const MID_GAME = {
	size: 12,
	you: 0,
	players: [ { name: 'ana', online: true }, { name: 'bob', online: true } ],
	points: [ 14, 37 ],
	target: 101,
	loser: null,
	paused: false,
	round: {
		hand: [ [ 3, 3 ], [ 2, 10 ], [ 1, 2 ], [ 2, 4 ], [ 3, 12 ], [ 3, 10 ], [ 0, 0 ], [ 1, 7 ], [ 5, 9 ], [ 6, 11 ] ],
		opponent: 10,
		opponentHand: null,
		pile: 62,
		table: [ { tile: [ 12, 12 ], x: 24, y: 12, dir: 0 }, { tile: [ 4, 12 ], x: 23, y: 11, dir: 0 }, { tile: [ 0, 4 ], x: 22, y: 12, dir: 0 }, { tile: [ 0, 6 ], x: 22, y: 11, dir: 2 }, { tile: [ 5, 12 ], x: 26, y: 11, dir: 2 }, { tile: [ 6, 12 ], x: 21, y: 12, dir: 1 }, { tile: [ 9, 12 ], x: 22, y: 14, dir: 3 }, { tile: [ 2, 9 ], x: 21, y: 15, dir: 3 }, { tile: [ 2, 8 ], x: 22, y: 15, dir: 0 }, { tile: [ 8, 10 ], x: 23, y: 14, dir: 0 }, { tile: [ 4, 10 ], x: 25, y: 15, dir: 2 } ],
		ends: [ { value: 4, x: 25, y: 15, dx: 1, dy: 0, sx: 0, sy: -1, run: 3 }, { value: 5, x: 26, y: 11, dx: 1, dy: 0, sx: 0, sy: 1, run: 2 } ],
		cols: 48,
		rows: 24,
		turn: 0,
		winner: null,
		counted: 0,
		moves: [ { tile: [ 2, 4 ], end: 0 } ],
		canDraw: true,
		passed: null,
	},
};

// Phones, upright and on their side: the whole game on one screen, nothing to scroll sideways, nothing asks to turn
// the phone. The server is mocked: the layout needs a game in the middle, not two accounts.
// tableHeight: the table is at least this high (before the pile and its buttons moved off it: 366 and 272 px).
for ( const { name, viewport, tableHeight } of [
	{ name: 'upright 360×740', viewport: { width: 360, height: 740 }, tableHeight: 400 },
	{ name: 'on its side 740×360', viewport: { width: 740, height: 360 }, tableHeight: 300 },
	{ name: 'on its side 844×390', viewport: { width: 844, height: 390 }, tableHeight: 320 },
] ) {
	test( `dominoes on a phone, ${ name }: the table, the hand and the buttons fit the screen and answer taps`, async ( { browser, isMobile } ) => {
		test.skip( isMobile, 'sets its own phone screen, so it runs once, in the desktop project' );
		const context = await browser.newContext( { viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' } );
		const page = await context.newPage();
		await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
		await page.route( '**/api/dominoes/events**', ( route ) => route.fulfill( { status: 404, json: { error: 'No live hub' } } ) );
		await page.route( '**/api/dominoes/state**', ( route ) => route.fulfill( { json: MID_GAME } ) );
		await page.goto( '/games/dominoes/Table/' );
		await expect( page.locator( '[data-turn]' ) ).toHaveText( 'Your turn.' );

		const inside = async ( locator, minHeight ) => {
			const box = await locator.boundingBox();
			expect( box, await locator.evaluate( ( element ) => element.outerHTML.slice( 0, 80 ) ) ).not.toBeNull();
			expect( box.x ).toBeGreaterThanOrEqual( 0 );
			expect( box.y ).toBeGreaterThanOrEqual( 0 );
			expect( box.x + box.width ).toBeLessThanOrEqual( viewport.width + 1 );
			expect( box.y + box.height ).toBeLessThanOrEqual( viewport.height + 1 );
			expect( box.height ).toBeGreaterThanOrEqual( minHeight );
			return box;
		};
		// Nothing to scroll: not sideways, and not down to reach the hand.
		const scroll = await page.evaluate( () => [ document.documentElement.scrollWidth, document.documentElement.scrollHeight ] );
		expect( scroll ).toEqual( [ viewport.width, viewport.height ] );
		// The table gets the room the rest leaves, and still shows every domino on it.
		const table = await inside( page.locator( '[data-board]' ), tableHeight );
		expect( table.width ).toBeGreaterThanOrEqual( 300 );
		for ( const domino of await page.locator( '[data-board] .domino' ).all() ) {
			await inside( domino, 8 );
		}
		// Small round buttons, still big enough for a finger.
		for ( const button of [ 'Instructions', 'Leave', 'Buy a domino', 'Center the table' ] ) {
			expect( ( await inside( page.getByRole( 'button', { name: button } ), 36 ) ).width ).toBeGreaterThanOrEqual( 36 );
		}
		// The pile is counted in the header, beside Instructions and Leave.
		await expect( page.locator( '.chat__room-header [data-count]' ) ).toHaveText( 'Pile: 62' );
		await inside( page.locator( '[data-count]' ), 10 );
		for ( const tile of await page.locator( '[data-hand] button' ).all() ) {
			expect( ( await inside( tile, 56 ) ).width ).toBeGreaterThanOrEqual( 28 );
		}
		// Instructions open in a dialog over the game; Close and a tap beside it close it again.
		const help = page.getByRole( 'dialog', { name: 'How to play' } );
		await expect( help ).toBeHidden();
		await page.getByRole( 'button', { name: 'Instructions' } ).tap();
		await expect( help ).toBeVisible();
		await expect( help ).toContainText( 'Drag a domino to an open end' );
		await inside( help, 100 );
		await help.getByRole( 'button', { name: 'Close' } ).tap();
		await expect( help ).toBeHidden();
		await page.getByRole( 'button', { name: 'Instructions' } ).tap();
		await page.mouse.click( 2, viewport.height - 2 );
		await expect( help ).toBeHidden();
		// A tap turns the domino that can be played, and does not lift it for good (no hover on a touch screen).
		const playable = page.locator( '[data-hand] button:enabled' );
		await expect( playable ).toHaveCount( 1 );
		await expect( playable.locator( '.domino' ) ).toHaveClass( /domino--upright/ );
		await playable.tap();
		await expect( playable.locator( '.domino' ) ).not.toHaveClass( /domino--upright/ );
		await expect( playable ).toHaveCSS( 'transform', 'none' );
		await context.close();
	} );
}

test( 'dominoes lobby on a 360 px phone: both forms fit, nothing scrolls sideways', async ( { browser, isMobile } ) => {
	test.skip( isMobile, 'sets its own phone screen, so it runs once, in the desktop project' );
	const context = await browser.newContext( { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' } );
	const page = await context.newPage();
	await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
	await page.goto( '/games/dominoes/' );
	await expect( page.getByRole( 'button', { name: 'Create the game' } ) ).toBeVisible();
	expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBe( 360 );
	for ( const button of [ 'Create the game', 'Join the game' ] ) {
		const box = await page.getByRole( 'button', { name: button } ).boundingBox();
		expect( box.x + box.width ).toBeLessThanOrEqual( 360 );
		expect( box.height ).toBeGreaterThanOrEqual( 40 );
	}
	await context.close();
} );

test( 'dominoes on a big screen: the pile and Instructions in the header, Buy and Center over the table, the dialog by keyboard', async ( { browser, isMobile } ) => {
	test.skip( isMobile, 'sets its own screen, so it runs once, in the desktop project' );
	const context = await browser.newContext( { viewport: { width: 1366, height: 800 }, serviceWorkers: 'block' } );
	const page = await context.newPage();
	await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
	await page.route( '**/api/dominoes/events**', ( route ) => route.fulfill( { status: 404, json: { error: 'No live hub' } } ) );
	await page.route( '**/api/dominoes/state**', ( route ) => route.fulfill( { json: MID_GAME } ) );
	await page.goto( '/games/dominoes/Table/' );
	await expect( page.locator( '[data-turn]' ) ).toHaveText( 'Your turn.' );

	// The pile (13 stacks for 62 dominoes) stands in the header, level with Leave.
	const header = page.locator( '.chat__room-header' );
	await expect( header.locator( '[data-pile] > *' ) ).toHaveCount( 13 );
	await expect( header.locator( '[data-count]' ) ).toHaveText( 'Pile: 62' );
	const [ pile, leave ] = await Promise.all( [ header.locator( '[data-count]' ).boundingBox(), page.getByRole( 'button', { name: 'Leave' } ).boundingBox() ] );
	expect( Math.abs( ( pile.y + pile.height / 2 ) - ( leave.y + leave.height / 2 ) ) ).toBeLessThan( 12 );
	// Buy and Center float in the table's corner and keep their short names in sight.
	for ( const [ button, text ] of [ [ 'Buy a domino', 'Buy' ], [ 'Center the table', 'Center' ] ] ) {
		const box = await page.getByRole( 'button', { name: button } ).boundingBox();
		const table = await page.locator( '.dominoes__play' ).boundingBox();
		expect( box.x + box.width ).toBeLessThanOrEqual( table.x + table.width + 1 );
		expect( box.y ).toBeGreaterThanOrEqual( table.y - 1 );
		await expect( page.getByRole( 'button', { name: button } ) ).toContainText( text );
	}

	// Enter opens the dialog, Escape closes it, and the focus is back on the button.
	const instructions = page.getByRole( 'button', { name: 'Instructions' } );
	const help = page.getByRole( 'dialog', { name: 'How to play' } );
	await instructions.focus();
	await page.keyboard.press( 'Enter' );
	await expect( help ).toBeVisible();
	await expect( help.getByRole( 'heading', { name: 'How to play' } ) ).toBeFocused();
	await page.keyboard.press( 'Escape' );
	await expect( help ).toBeHidden();
	await expect( instructions ).toBeFocused();
	await context.close();
} );
