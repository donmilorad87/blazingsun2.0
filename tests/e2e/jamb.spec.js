import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';
const ROOM_PASSWORD = 'tajna';

/** A new, activated, logged-in account in its own browser, on the Jamb page. */
async function player( browser, username ) {
	const context = await browser.newContext();
	const email = `${ username }@example.test`;
	const post = async ( path, data ) => expect( ( await context.request.post( `/api/account/${ path }`, { data } ) ).ok(), path ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true, age: true } );
	await post( 'activate', { token: new URLSearchParams( mailedLink( email, 'activate' ).split( '?' )[ 1 ] ).get( 'activate' ) } );
	await post( 'login', { username, password: PASSWORD } );
	const page = await context.newPage();
	await page.goto( '/games/jamb/' );
	return page;
}

async function join( page, room, password ) {
	const form = page.getByRole( 'region', { name: 'Join a game' } );
	await form.getByLabel( 'Room name' ).fill( room );
	await form.getByLabel( 'Room password' ).fill( password );
	await form.getByRole( 'button', { name: 'Join the game' } ).click();
}

// One browser project only: registrations are limited per network and minute, and the other tests need theirs.
// That a third account is refused, and every rule of the sheet, is tested in server/tests/Unit/Jamb*Test.php.
test( 'jamb: two accounts roll, hold, announce and write in a room with a password, and the game waits for a player who lost the connection', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 90_000 );
	const stamp = `${ testInfo.project.name }_${ Date.now() % 100000 }`;
	const room = `Jamb ${ stamp }`;
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	const turn = ( page ) => page.locator( '[data-turn]' );
	const roll = ( page ) => page.locator( '[data-roll]' );
	const dice = ( page ) => page.locator( '[data-dice] button' );

	// Visitors are sent to the login page, which leads back to the game.
	const visitor = await ( await browser.newContext() ).newPage();
	await visitor.goto( '/games/jamb/' );
	await expect( visitor ).toHaveURL( /\/login\/\?next=\/games\/jamb\/$/ );

	const create = ana.getByRole( 'region', { name: 'New game' } );
	await expect( create.getByLabel( 'Hand column' ) ).toBeChecked();
	await create.getByLabel( 'Room name' ).fill( room );
	await create.getByLabel( 'Room password' ).fill( ROOM_PASSWORD );
	await create.getByRole( 'button', { name: 'Create the game' } ).click();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	// The room has its own address; reloaded, its player is back at the table without the password.
	const address = `/games/jamb/${ encodeURIComponent( room ) }/`;
	await expect( ana ).toHaveURL( address );
	await ana.reload();
	await expect( turn( ana ) ).toContainText( 'Waiting for the other player' );
	await bob.goto( address );
	await expect( bob.getByRole( 'region', { name: 'Join a game' } ).getByLabel( 'Room name' ) ).toHaveValue( room );

	await join( bob, room, 'wrong' );
	await expect( bob.locator( '[data-status]' ) ).toHaveText( 'Wrong room password' );
	await join( bob, room, ROOM_PASSWORD );

	// Six dice not rolled yet, and two sheets of five columns (with the hand column) for each player.
	for ( const page of [ ana, bob ] ) {
		await expect( dice( page ) ).toHaveCount( 6 );
		await expect( page.locator( '[data-dice] .is-blank' ) ).toHaveCount( 6 );
		await expect( page.locator( '[data-sheet="you"] thead th' ) ).toHaveCount( 6 );
		await expect( page.locator( '[data-sheet="other"] table' ) ).toBeVisible();
		await expect( page.locator( '[data-score]' ) ).toContainText( '0 : 0' );
	}
	const [ starter, other ] = await turn( ana ).textContent() === 'Your turn: roll the dice.' ? [ ana, bob ] : [ bob, ana ];
	await expect( turn( starter ) ).toHaveText( 'Your turn: roll the dice.' );
	await expect( roll( other ) ).toBeDisabled();

	// The server rolls; the other player sees the dice at once, on the connection the live hub feeds.
	await roll( starter ).click();
	await expect( roll( starter ) ).toHaveText( 'Roll (2 left)' );
	await expect( other.locator( '[data-dice] .is-blank' ) ).toHaveCount( 0, { timeout: 1500 } );
	await expect( starter.locator( '[data-news]' ) ).toContainText( 'Rolled' );
	// A die is held for the next roll and keeps its number.
	const first = dice( starter ).first();
	const label = ( await first.getAttribute( 'aria-label' ) ) ?? '';
	await first.click();
	await expect( first ).toHaveAttribute( 'aria-pressed', 'true' );
	await roll( starter ).click();
	await expect( roll( starter ) ).toHaveText( 'Roll (1 left)' );
	await expect( first ).toHaveAttribute( 'aria-label', `${ label }, held` );
	// Writable cells show what they would score; the hand column is gone after the first roll.
	await expect( starter.getByRole( 'button', { name: /^Write \d+ in Hand, / } ) ).toHaveCount( 0 );
	await expect( starter.getByRole( 'button', { name: /^Write \d+ in Free, / } ) ).toHaveCount( 13 );
	await starter.getByRole( 'button', { name: /^Write \d+ in Free, Jamb$/ } ).click();
	await expect( turn( starter ) ).toContainText( 'is playing' );
	await expect( other.locator( '[data-news]' ) ).toContainText( 'in Free, Jamb' );

	// The other player announces a row right after the first roll and must write it there.
	await expect( turn( other ) ).toHaveText( 'Your turn: roll the dice.' );
	await roll( other ).click();
	await other.getByRole( 'button', { name: 'Announce Poker' } ).click();
	await expect( turn( other ) ).toHaveText( 'You announced Poker: write it in the announce column.' );
	await expect( other.getByRole( 'button', { name: /^Write / } ) ).toHaveCount( 1 );
	await other.getByRole( 'button', { name: /^Write \d+ in Announce, Poker$/ } ).click();
	await expect( turn( other ) ).toContainText( 'is playing' );

	// Bob loses the connection: the game waits, and goes on when he joins the room again.
	await bob.goto( '/games/' );
	await expect( turn( ana ) ).toContainText( 'lost the connection', { timeout: 20_000 } );
	await expect( roll( ana ) ).toBeDisabled();
	await bob.goto( '/games/jamb/' );
	await join( bob, room, ROOM_PASSWORD );
	await expect( turn( ana ) ).not.toContainText( 'lost the connection' );
	// The same game goes on: the turn is back with the player who started.
	await expect( turn( starter ) ).toHaveText( 'Your turn: roll the dice.' );
	await expect( roll( starter ) ).toBeEnabled();
} );

const ROWS = [ 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'max', 'min', 'kenta', 'triling', 'ful', 'poker', 'jamb' ];
const COLUMNS = [ 'down', 'up', 'free', 'announce', 'hand' ];

/** The game as JambRooms::view sends it (see JambController): your turn, after `rolls` rolls, every free cell writable. */
function mockedGame( rolls ) {
	const zero = { upper: 0, bonus: 0, middle: 0, lower: 0, total: 0 };
	const sums = { columns: Object.fromEntries( COLUMNS.map( ( column ) => [ column, zero ] ) ), total: 0 };
	const previews = rolls ? Object.fromEntries( [ 'down', 'up', 'free' ].map( ( column ) => [ column, Object.fromEntries( ROWS.map( ( row ) => [ row, 12 ] ) ) ] ) ) : {};
	return {
		you: 0,
		players: [ { name: 'ana', online: true }, { name: 'bob', online: true } ],
		wins: [ 0, 0 ],
		paused: false,
		game: {
			columns: COLUMNS, rows: ROWS, sheets: [ {}, {} ], sums: [ sums, sums ], turn: 0,
			dice: rolls ? [ 1, 2, 3, 4, 5, 6 ] : [], held: Array( 6 ).fill( false ), rolls, rolled: rolls,
			announced: null, last: null, winner: null, canRoll: rolls < 3, previews, announce: rolls === 1 ? [ 'jamb' ] : [],
		},
	};
}

/** The table of a room, with the session and the Jamb API answered here: no accounts, no server game. */
async function mockedTable( page ) {
	let rolls = 0;
	const actions = [];
	await page.route( '**/api/account/session', ( route ) => route.fulfill( { json: { user: { id: 1, username: 'ana' } } } ) );
	await page.route( '**/api/jamb/state*', ( route ) => route.fulfill( { json: mockedGame( rolls ) } ) );
	await page.route( '**/api/jamb/events*', ( route ) => route.fulfill( { status: 404, json: {} } ) );
	await page.route( '**/api/jamb/act', ( route ) => {
		const action = route.request().postDataJSON();
		rolls += action.action === 'roll' ? 1 : 0;
		actions.push( [ action.action, action.column, action.row ].filter( Boolean ).join( ' ' ) );
		return route.fulfill( { json: mockedGame( rolls ) } );
	} );
	await page.goto( '/games/jamb/Phone%20room/' );
	return actions;
}

/** Whether the element is wholly on the screen and at least `min` px in both directions. */
async function onScreen( locator, min ) {
	const box = await locator.boundingBox();
	const view = locator.page().viewportSize();
	return Boolean( box ) && box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width + 0.5 && box.y + box.height <= view.height + 0.5 && box.width >= min && box.height >= min;
}

for ( const [ width, height ] of [ [ 360, 740 ], [ 740, 360 ], [ 844, 390 ] ] ) {
	test( `jamb on a ${ width }×${ height } phone: one screen, no sideways scroll, dice, Roll and the sheet in reach`, async ( { page, isMobile } ) => {
		test.skip( ! isMobile, 'phone layout' );
		await page.setViewportSize( { width, height } );
		const actions = await mockedTable( page );
		const roll = page.locator( '[data-roll]' );
		await expect( roll ).toBeEnabled();

		// The table has the whole screen: no site header or footer over it, nothing wider or taller than it.
		await expect( page.locator( '.site-header' ) ).toBeHidden();
		await expect( page.locator( '.site-footer' ) ).toBeHidden();
		const size = await page.evaluate( () => ( { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight } ) );
		expect( size.scrollWidth ).toBeLessThanOrEqual( width );
		expect( size.scrollHeight ).toBeLessThanOrEqual( height );

		await roll.click();
		await expect( roll ).toHaveText( 'Roll (2 left)' );
		expect( await onScreen( roll, 40 ) ).toBe( true );
		const dice = page.locator( '[data-dice] button' );
		for ( let index = 0; index < 6; index++ ) {
			expect( await onScreen( dice.nth( index ), 38 ), `die ${ index + 1 }` ).toBe( true );
		}
		await dice.first().click();
		await expect.poll( () => actions ).toEqual( [ 'roll', 'hold' ] );

		// The sheet scrolls in its own box: its last row is reached without moving the dice off the screen.
		const sheet = page.locator( '[data-sheet="you"] .jamb__scroll' );
		expect( await sheet.evaluate( ( box ) => getComputedStyle( box ).overflowY ) ).toBe( 'auto' );
		await page.getByRole( 'button', { name: 'Write 12 in Free, Jamb' } ).click();
		await expect.poll( () => actions ).toEqual( [ 'roll', 'hold', 'write free jamb' ] );
		expect( await onScreen( roll, 40 ) ).toBe( true );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( width );

		// One sheet at a time; the other player's is a tap away.
		await expect( page.locator( '[data-sheet="other"]' ) ).toBeHidden();
		await page.locator( '[data-show="other"]' ).click();
		await expect( page.locator( '[data-sheet="other"] table' ) ).toBeVisible();
		await expect( page.locator( '[data-sheet="you"]' ) ).toBeHidden();
	} );
}
