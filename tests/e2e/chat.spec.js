import { test, expect } from '@playwright/test';

// Chromium's built-in fake camera and microphone, granted without a prompt (video chat test).
test.use( { launchOptions: { args: [ '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-accept-this-tab-capture', '--auto-select-desktop-capture-source=Entire screen' ] } } );

/** A separate browser profile (own cookies, own IndexedDB) on a chat page, unlocked with a personal password. */
async function openUser( browser, path, personalPassword ) {
	const context = await browser.newContext();
	const page = await context.newPage();
	page.errors = [];
	page.on( 'pageerror', ( error ) => page.errors.push( error.message ) );
	await page.goto( path );
	await unlock( page, personalPassword );
	return page;
}

async function unlock( page, personalPassword ) {
	await page.getByLabel( 'Personal password' ).fill( personalPassword );
	await page.getByRole( 'button', { name: 'Continue' } ).click();
}

async function enter( page, { nick, room, password = '', create } ) {
	await page.getByLabel( 'Your name' ).fill( nick );
	await page.getByLabel( 'Room name' ).fill( room );
	await page.getByLabel( 'Room password (optional)' ).fill( password );
	await page.getByRole( 'button', { name: create ? 'Create room' : 'Join room' } ).click();
}

async function say( page, text ) {
	await page.getByLabel( 'Message', { exact: true } ).fill( text );
	await page.getByRole( 'button', { name: 'Send' } ).click();
}

/** Everything saved in the browser's message store, as one string. */
const savedMessages = ( page ) => page.evaluate( () => new Promise( ( resolve, reject ) => {
	const open = indexedDB.open( 'blazing-chat' );
	open.onerror = () => reject( open.error );
	open.onsuccess = () => {
		const all = open.result.transaction( 'messages' ).objectStore( 'messages' ).getAll();
		all.onsuccess = () => resolve( JSON.stringify( all.result ) );
		all.onerror = () => reject( all.error );
	};
} ) );

test( 'the Products menu on the main page links to the chat pages', async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.goto( '/' );
	const toggle = page.getByRole( 'button', { name: 'Products' } );
	await expect( page.locator( '#products-menu' ) ).toBeHidden();

	await toggle.click();

	await expect( toggle ).toHaveAttribute( 'aria-expanded', 'true' );
	await expect( page.locator( '#products-menu a' ) ).toHaveText( [ 'All products', 'Chat', 'Video chat', 'Blazing Sun in Space', 'Snow', 'Vremenska prognoza', 'Remote Control', 'BS Ticket Buddy', 'CV', 'Blazing Sun', 'Slot Machine', 'Talkila', 'Takovoberry', 'Fotobook', 'Geo Galerija', 'Medical', 'WordPress Blazing Sun theme' ] );
	const menu = page.locator( '#products-menu' ); // the home page lists the same products in its cards
	await expect( menu.getByRole( 'link', { name: 'Fotobook' } ) ).toHaveAttribute( 'href', 'https://fotobook.blazingsun.space/' );
	await menu.getByRole( 'link', { name: 'Chat', exact: true } ).click();
	await expect( page ).toHaveURL( /\/chat\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Private chat rooms' );

	// The chat page is part of the site: same header (without the home page's section links) and footer.
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
	await expect( page.locator( '.site-nav__links' ) ).toHaveCount( 0 );
	await expect( page.locator( '.site-footer' ) ).toContainText( '©' );
	await expect( page.getByRole( 'button', { name: 'Continue' } ) ).toBeVisible();
} );

test( 'two people chat in a password room; messages are saved encrypted and can be erased', async ( { browser }, testInfo ) => {
	// A long scenario: several password derivations, two connection setups and a reload.
	test.setTimeout( 150_000 );
	const room = `Room ${ testInfo.project.name } ${ Date.now() }`;
	const ana = await openUser( browser, '/chat/', 'ana-local-password' );
	const bob = await openUser( browser, '/chat/', 'bob-local-password' );
	const polls = [];
	bob.on( 'request', ( request ) => request.url().includes( '/api/chat/poll' ) && polls.push( request.url() ) );

	await enter( ana, { nick: 'Ana', room, password: 'room-secret', create: true } );
	await expect( ana.getByRole( 'heading', { name: room } ) ).toBeVisible();

	await enter( bob, { nick: 'Bob', room, password: 'wrong', create: false } );
	await expect( bob.getByRole( 'status' ) ).toHaveText( 'Wrong room password' );
	await enter( bob, { nick: 'Bob', room, password: 'room-secret', create: false } );

	await expect( ana.getByRole( 'log' ) ).toContainText( 'Bob joined.', { timeout: 30_000 } );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Ana joined.', { timeout: 30_000 } );

	// The user list: yourself first, then everyone connected.
	await expect( ana.locator( '[data-peers] li' ) ).toHaveText( [ 'Ana (you)', 'Bob (connected)' ] );
	await expect( bob.locator( '[data-peers] li' ) ).toHaveText( [ 'Bob (you)', 'Ana (connected)' ] );
	await expect( ana.getByRole( 'heading', { name: 'People in this room (2)' } ) ).toBeVisible();

	if ( ana.viewportSize().width > 850 ) {
		// Desktop: the user list sits to the right of the messages.
		const people = await ana.locator( '.chat__people' ).boundingBox();
		const log = await ana.getByRole( 'log' ).boundingBox();
		expect( people.x ).toBeGreaterThanOrEqual( log.x + log.width );
	}

	// The chat goes through the PHP server (no direct connection between the browsers): a message is posted to it,
	// encrypted with the room password, and the others get it at once over their stream (/api/chat/events, fed by
	// the live hub), without asking.
	const posted = ana.waitForRequest( ( request ) => request.url().endsWith( '/api/chat/send' ) );
	await say( ana, 'Hello Bob <b>not bold</b>' );
	expect( ( await posted ).postData() ).not.toContain( 'Hello Bob' );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Hello Bob <b>not bold</b>' );
	await expect( bob.locator( '.chat__message' ) ).toHaveCount( 1 ); // once, however often Bob asks
	await say( bob, 'Hi Ana' );
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Hi Ana' );
	expect( polls, 'the live stream, not polling' ).toEqual( [] );

	// On disk the history is ciphertext only.
	const saved = await savedMessages( bob );
	expect( saved ).not.toBe( '[]' );
	expect( saved ).not.toContain( 'Hello Bob' );
	expect( saved ).not.toContain( room );

	// After a reload the personal password brings the history back; a wrong one does not.
	await bob.reload();
	// The closing page tells the server it left, but the test browser often drops that call when it reloads: then
	// Ana sees it once the server stops counting Bob (30 s without a sign of life, ChatRooms::PEER_TIMEOUT_SEC).
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Bob left.', { timeout: 45_000 } );
	await expect( ana.locator( '[data-peers] li' ) ).toHaveText( [ 'Ana (you)' ] );
	await expect( ana.getByRole( 'heading', { name: 'People in this room (1)' } ) ).toBeVisible();
	await unlock( bob, 'not-my-password' );
	await expect( bob.getByRole( 'status' ) ).toHaveText( 'Wrong password' );
	await unlock( bob, 'bob-local-password' );
	await expect( bob.locator( '#chat-room-names option' ) ).toHaveCount( 1 );
	await enter( bob, { nick: 'Bob', room, password: 'room-secret', create: false } );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Hello Bob <b>not bold</b>' );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Hi Ana' );

	bob.once( 'dialog', ( dialog ) => dialog.accept() );
	await bob.getByRole( 'button', { name: 'Erase all messages' } ).click();
	await expect( bob.getByRole( 'status' ) ).toContainText( 'All messages erased' );
	expect( await savedMessages( bob ) ).toBe( '[]' );

	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
	await ana.context().close();
	await bob.context().close();
} );

test( 'without the live hub the chat asks once a second instead', async ( { browser }, testInfo ) => {
	const room = `No hub ${ testInfo.project.name } ${ Date.now() }`;
	const ana = await openUser( browser, '/chat/', 'ana-local-password' );
	const bob = await openUser( browser, '/chat/', 'bob-local-password' );
	for ( const page of [ ana, bob ] ) {
		await page.route( '**/api/chat/events**', ( route ) => route.fulfill( { status: 503, json: { error: 'The live hub is not running' } } ) );
	}
	const polled = bob.waitForRequest( ( request ) => request.url().includes( '/api/chat/poll' ) );

	await enter( ana, { nick: 'Ana', room, create: true } );
	await expect( ana.getByRole( 'heading', { name: room } ) ).toBeVisible();
	await enter( bob, { nick: 'Bob', room, create: false } );
	await polled;
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Bob joined.', { timeout: 30_000 } );
	await say( ana, 'Still here' );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Still here' );
	await expect( bob.locator( '.chat__message' ) ).toHaveCount( 1 );

	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
	await ana.context().close();
	await bob.context().close();
} );

test( 'with "Do not save any messages" no personal password is needed and nothing is written to the browser', async ( { page }, testInfo ) => {
	const room = `Unsaved ${ testInfo.project.name } ${ Date.now() }`;
	await page.goto( '/chat/' );
	await expect( page.getByText( 'not stored in a database' ) ).toBeVisible();

	await page.getByLabel( 'Do not save any messages' ).check();
	await expect( page.getByLabel( 'Personal password' ) ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Erase all messages' } ) ).toBeHidden();
	await page.getByRole( 'button', { name: 'Continue' } ).click();

	await enter( page, { nick: 'Ana', room, password: 'room-secret', create: true } );
	await expect( page.getByRole( 'log' ) ).toContainText( 'Messages are not being saved' );
	await expect( page.getByRole( 'button', { name: 'Erase all messages' } ) ).toBeHidden();
	await say( page, 'This is not kept' );
	await expect( page.getByRole( 'log' ) ).toContainText( 'This is not kept' );
	expect( await page.evaluate( async () => ( await indexedDB.databases() ).map( ( database ) => database.name ) ) ).toEqual( [] );

	// Leaving and coming back: the message is gone.
	await page.getByRole( 'button', { name: 'Leave room' } ).click();
	await enter( page, { nick: 'Ana', room, password: 'room-secret', create: true } );
	await expect( page.getByRole( 'log' ) ).toContainText( 'Messages are not being saved' );
	await expect( page.getByRole( 'log' ) ).not.toContainText( 'This is not kept' );
} );

test( 'two people see each other in a video room', async ( { browser }, testInfo ) => {
	// The waits below are on conditions, each with its own limit; the default 30 s for the whole test is shorter than
	// the first of them (two pages joining, then the WebRTC pictures arriving), so the test needs room for them.
	test.setTimeout( 150_000 );
	const room = `Call ${ testInfo.project.name } ${ Date.now() }`;
	const ana = await openUser( browser, '/video-chat/', 'ana-local-password' );
	const bob = await openUser( browser, '/video-chat/', 'bob-local-password' );

	await enter( ana, { nick: 'Ana', room, create: true } );
	await enter( bob, { nick: 'Bob', room, create: false } );

	for ( const page of [ ana, bob ] ) {
		await expect( page.locator( '.chat__tile video' ) ).toHaveCount( 2, { timeout: 30_000 } );
		// The other person's picture is really arriving.
		await expect.poll( () => page.locator( '.chat__tile:not([data-tile="self"]) video' ).evaluate( ( video ) => video.videoWidth ), { timeout: 30_000 } ).toBeGreaterThan( 0 );
	}
	await expect( bob.locator( '[data-peers] li' ) ).toHaveText( [ 'Bob (you)', 'Ana (connected)' ] );

	// Bob switches to another microphone: his own stream uses it and Ana stays connected.
	const microphone = bob.getByLabel( 'Microphone' );
	const other = await microphone.locator( 'option:not(:checked)' ).first().getAttribute( 'value' );
	await microphone.selectOption( other );
	await expect.poll( () => bob.locator( '[data-tile="self"] video' ).evaluate( ( video ) => video.srcObject.getAudioTracks()[ 0 ].getSettings().deviceId ) ).toBe( other );
	await expect( bob.getByLabel( 'Camera' ).locator( 'option' ) ).not.toHaveCount( 0 );
	await expect.poll( () => ana.locator( '.chat__tile:not([data-tile="self"]) video' ).evaluate( ( video ) => video.srcObject.getAudioTracks()[ 0 ].readyState ) ).toBe( 'live' );
	await expect( bob.getByRole( 'status' ) ).toHaveText( '' );

	// Bob shares his screen instead of his camera, then goes back to the camera.
	const bobOnAna = () => ana.locator( '.chat__tile:not([data-tile="self"]) video' ).evaluate( ( video ) => video.videoWidth );
	const cameraWidth = await bobOnAna();
	const share = bob.getByRole( 'button', { name: 'Share screen' } );
	await share.click();
	await expect( share ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect.poll( () => bob.locator( '[data-tile="self"] video' ).evaluate( ( video ) => video.srcObject.getVideoTracks()[ 0 ].label ) ).not.toBe( '' );
	await expect.poll( bobOnAna, { timeout: 15_000 } ).not.toBe( cameraWidth );
	await share.click();
	await expect( share ).toHaveAttribute( 'aria-pressed', 'false' );
	await expect.poll( bobOnAna, { timeout: 15_000 } ).toBe( cameraWidth );

	await say( bob, 'Text works here too' );
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Text works here too' );

	await ana.getByRole( 'button', { name: 'Leave room' } ).click();
	await expect( bob.locator( '.chat__tile video' ) ).toHaveCount( 1, { timeout: 30_000 } );

	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
	await ana.context().close();
	await bob.context().close();
} );
