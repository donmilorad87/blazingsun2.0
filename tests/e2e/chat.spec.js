import { test, expect } from '@playwright/test';

// Chromium's built-in fake camera and microphone, granted without a prompt (video chat test).
test.use( { launchOptions: { args: [ '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream' ] } } );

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
	await page.getByRole( 'button', { name: 'Unlock' } ).click();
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
	await expect( page.locator( '#products-menu a' ) ).toHaveText( [ 'Chat', 'Video chat' ] );
	await page.getByRole( 'link', { name: 'Chat', exact: true } ).click();
	await expect( page ).toHaveURL( /\/chat\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Private chat rooms' );

	// The chat page is part of the site: same header (menu links lead back home) and footer.
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
	await expect( page.locator( '.site-nav__links a' ).first() ).toHaveAttribute( 'href', '/#about' );
	await expect( page.locator( '.site-footer' ) ).toContainText( '©' );
	await expect( page.getByRole( 'button', { name: 'Unlock' } ) ).toBeVisible();
} );

test( 'two people chat in a password room; messages are saved encrypted and can be erased', async ( { browser }, testInfo ) => {
	// A long scenario: several password derivations, two connection setups and a reload.
	test.setTimeout( 90_000 );
	const room = `Room ${ testInfo.project.name } ${ Date.now() }`;
	const ana = await openUser( browser, '/chat/', 'ana-local-password' );
	const bob = await openUser( browser, '/chat/', 'bob-local-password' );

	await enter( ana, { nick: 'Ana', room, password: 'room-secret', create: true } );
	await expect( ana.getByRole( 'heading', { name: room } ) ).toBeVisible();

	await enter( bob, { nick: 'Bob', room, password: 'wrong', create: false } );
	await expect( bob.getByRole( 'status' ) ).toHaveText( 'Wrong room password' );
	await enter( bob, { nick: 'Bob', room, password: 'room-secret', create: false } );

	await expect( ana.getByRole( 'log' ) ).toContainText( 'Bob joined.', { timeout: 30_000 } );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Ana joined.', { timeout: 30_000 } );

	await say( ana, 'Hello Bob <b>not bold</b>' );
	await expect( bob.getByRole( 'log' ) ).toContainText( 'Hello Bob <b>not bold</b>' );
	await say( bob, 'Hi Ana' );
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Hi Ana' );

	// On disk the history is ciphertext only.
	const saved = await savedMessages( bob );
	expect( saved ).not.toBe( '[]' );
	expect( saved ).not.toContain( 'Hello Bob' );
	expect( saved ).not.toContain( room );

	// After a reload the personal password brings the history back; a wrong one does not.
	await bob.reload();
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Bob left.', { timeout: 30_000 } );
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

test( 'two people see each other in a video room', async ( { browser }, testInfo ) => {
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
	await say( bob, 'Text works here too' );
	await expect( ana.getByRole( 'log' ) ).toContainText( 'Text works here too' );

	await ana.getByRole( 'button', { name: 'Leave room' } ).click();
	await expect( bob.locator( '.chat__tile video' ) ).toHaveCount( 1, { timeout: 30_000 } );

	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
	await ana.context().close();
	await bob.context().close();
} );
