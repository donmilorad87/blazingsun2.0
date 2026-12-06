import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';
const ROOM_PASSWORD = 'tajna';

/** A new, activated, logged-in account in its own browser, on the dominoes page. */
async function player( browser, username ) {
	const context = await browser.newContext();
	const email = `${ username }@example.test`;
	const post = async ( path, data ) => expect( ( await context.request.post( `/api/account/${ path }`, { data } ) ).ok(), path ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true } );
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

	// Visitors are asked to log in.
	const visitor = await ( await browser.newContext() ).newPage();
	await visitor.goto( '/games/dominoes/' );
	await expect( visitor.getByRole( 'heading', { name: 'Log in to play' } ) ).toBeVisible();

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
		await expect( hand( page ) ).toHaveCount( 8 );
		await expect( page.locator( '[data-opponent] .domino--back' ) ).toHaveCount( 8 );
		await expect( page.locator( '[data-count]' ) ).toHaveText( 'Pile: 12' );
		await expect( page.locator( '[data-pile] > *' ) ).toHaveCount( 3 ); // stacks of five: 5 + 5 + 2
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
	await expect( hand( opener ) ).toHaveCount( 7 );
	await expect( other.locator( '[data-opponent] .domino--back' ) ).toHaveCount( 7 );

	// Bob loses the connection: the game waits, and goes on when he joins the room again.
	await bob.goto( '/games/' );
	await expect( turn( ana ) ).toContainText( 'lost the connection', { timeout: 20_000 } );
	await expect( hand( ana ).and( ana.locator( ':enabled' ) ) ).toHaveCount( 0 );
	await bob.goto( '/games/dominoes/' );
	await join( bob, room, ROOM_PASSWORD );
	await expect( bob.locator( '[data-board] .domino' ) ).toHaveCount( 1 );
	await expect( turn( ana ) ).not.toContainText( 'lost the connection' );
} );
