// The hall of roulettes (/games/roulette-room/): a whole page of its own with a 3D hall drawn in WebGL (src/room).
import { test, expect as baseExpect } from '@playwright/test';
import { registered } from './accounts.js';

const PASSWORD = 'Correct horse battery 1!';

// The hall is drawn in software here (no graphics card): its first picture can take well over 5s.
const expect = baseExpect.configure( { timeout: 30_000 } );

/** What the page writes to the console as an error, and what it throws. */
function problems( page ) {
	const seen = [];
	page.on( 'console', ( message ) => message.type() === 'error' && seen.push( message.text() ) );
	page.on( 'pageerror', ( error ) => seen.push( error.message ) );
	return seen;
}

test( 'the hall opens, draws its picture and is used with the keyboard; no menu leads to it yet', async ( { page } ) => {
	test.setTimeout( 120_000 );
	const errors = problems( page );
	await page.goto( '/games/roulette-room/' );
	await expect( page.getByRole( 'heading', { level: 1, name: 'Roulette Room' } ) ).toBeVisible();
	// The loading screen goes when the first picture is drawn.
	await expect( page.locator( '.roulette-loading' ) ).toHaveCount( 0 );
	const canvas = page.locator( '[data-room-canvas]' );
	await expect( canvas ).toBeVisible();
	await expect( canvas ).toHaveAttribute( 'aria-describedby', 'roulette-room-about' );
	await expect( page.locator( '#roulette-room-about' ) ).toContainText( 'Triple Zero Roulette' );
	// The picture is a scene, not one flat colour: read right after the hall's own frame, while it is still there.
	const colours = await page.evaluate( () => new Promise( ( resolve ) => requestAnimationFrame( () => {
		const copy = Object.assign( document.createElement( 'canvas' ), { width: 64, height: 64 } ).getContext( '2d' );
		copy.drawImage( document.querySelector( '[data-room-canvas]' ), 0, 0, 64, 64 );
		const { data } = copy.getImageData( 0, 0, 64, 64 );
		const seen = new Set();
		for ( let index = 0; index < data.length; index += 4 ) {
			seen.add( `${ data[ index ] >> 4 },${ data[ index + 1 ] >> 4 },${ data[ index + 2 ] >> 4 }` );
		}
		resolve( seen.size );
	} ) ) );
	expect( colours, 'different colours in the picture' ).toBeGreaterThan( 20 );
	// The views: the whole hall and the four tables, in the contract's order; the keyboard reaches and presses them.
	const views = page.getByRole( 'navigation', { name: 'Views of the hall' } ).getByRole( 'button' );
	await expect( views ).toHaveText( [ 'Whole hall', 'French', 'American', 'Triple Zero', 'Mini' ] );
	// A visitor looks round; walking the hall as a figure needs the account, and nothing of it is asked of the server.
	await expect( page.getByRole( 'link', { name: 'Log in' } ) ).toHaveAttribute( 'href', '/login/?next=/games/roulette-room/' );
	await expect( page.locator( '[data-room-figure], [data-room-sit], [data-room-stick]' ) ).toHaveCount( 0 );
	await expect( views.first() ).toHaveAttribute( 'aria-pressed', 'true' );
	await page.getByRole( 'link', { name: '← All games' } ).focus();
	await page.keyboard.press( 'Tab' );
	await expect( page.getByRole( 'link', { name: 'Log in' } ) ).toBeFocused();
	await page.keyboard.press( 'Tab' );
	await expect( canvas ).toBeFocused();
	await page.keyboard.press( 'ArrowUp' ); // walks; the page does not scroll or break
	await page.keyboard.press( 'Tab' );
	await expect( views.first() ).toBeFocused();
	await views.last().focus();
	await page.keyboard.press( 'Enter' );
	await expect( views.last() ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( views.first() ).toHaveAttribute( 'aria-pressed', 'false' );
	// Nothing wider than the window.
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	// The page is the game's own document, at the address with the closing slash; the list of games does not have it yet.
	await expect( page.locator( '.site-header, .site-footer' ) ).toHaveCount( 0 );
	expect( ( await page.request.get( '/games/roulette-room', { maxRedirects: 0 } ) ).headers().location ).toBe( '/games/roulette-room/' );
	expect( await ( await page.request.get( '/games/' ) ).text() ).not.toContain( 'roulette-room' );
	expect( errors ).toEqual( [] );
} );

test( 'without WebGL the page says so and describes the hall in words', async ( { page } ) => {
	test.setTimeout( 120_000 );
	const errors = problems( page );
	await page.addInitScript( () => {
		const getContext = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function ( kind, ...rest ) {
			return kind.startsWith( 'webgl' ) ? null : getContext.call( this, kind, ...rest );
		};
	} );
	await page.goto( '/games/roulette-room/' );
	await expect( page.getByRole( 'status' ).filter( { hasText: 'WebGL' } ) ).toBeVisible();
	await expect( page.locator( '[data-room-canvas]' ) ).toBeHidden();
	// The loading screen is out of the way at once (it never showed long enough to fade out and be taken away).
	await expect( page.locator( '.roulette-loading' ) ).toBeHidden();
	await expect( page.getByText( 'French Roulette: one zero, 37 pockets.' ) ).toBeVisible();
	expect( errors ).toEqual( [] );
} );

/** A new, activated, logged-in account in its own browser, in the hall: its page and what went wrong on it. */
async function player( browser, username, options = {} ) {
	const context = await browser.newContext( options );
	await registered( context, username, PASSWORD );
	const page = await context.newPage();
	const errors = problems( page );
	await page.goto( '/games/roulette-room/' );
	await expect( page.locator( '.roulette-loading' ) ).toHaveCount( 0 );
	return { page, errors, message: page.locator( '[data-room-message]' ), hall: page.locator( '[data-roulette-room]' ), canvas: page.locator( '[data-room-canvas]' ) };
}

// One browser project only: registrations are limited per network and minute (tests/e2e/accounts.js).
test( 'two players in the hall: one walks and the other sees it; one sits and the other finds the seat taken until it is free', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 480_000 ); // may wait a minute to register; the scenes are drawn in software
	const stamp = `${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }`;
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	const seen = ( watcher, name ) => watcher.page.locator( '[data-room-people] li', { hasText: `${ name }_${ stamp }` } );

	// Each hears of the other within a heartbeat: in the list of people, and as a name over the figure's head.
	await expect( seen( bob, 'ana' ) ).toHaveText( `ana_${ stamp }: walks in the hall` );
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: walks in the hall` );
	await expect( bob.page.locator( '.roulette-room__name', { hasText: `ana_${ stamp }` } ) ).toHaveCount( 1 );
	await expect( bob.page.getByRole( 'navigation', { name: 'Go to' } ).getByRole( 'button' ) ).toHaveText( [ 'Whole hall', 'French', 'American', 'Triple Zero', 'Mini' ] );

	// Ana wears the woman's figure (remembered for the next visit) and walks: Bob sees her further into the hall.
	await expect( ana.page.getByRole( 'radio', { name: 'Man', exact: true } ) ).toBeChecked();
	await ana.page.getByLabel( 'Woman' ).check();
	const place = async () => ( await seen( bob, 'ana' ).getAttribute( 'data-at' ) ).split( ',' ).map( Number );
	const [ , startZ ] = await place();
	await ana.canvas.focus();
	await ana.page.keyboard.down( 'KeyW' );
	await expect.poll( async () => ( await place() )[ 1 ], { message: 'Ana, as Bob sees her, walks away from the entrance' } ).toBeLessThan( startZ - 0.5 );
	await ana.page.keyboard.up( 'KeyW' );
	// A key with Ctrl is the browser's, not a step, and neither is a key typed while another control has the focus.
	await bob.page.waitForTimeout( 2000 );
	const [ , stoppedZ ] = await place();
	await ana.page.keyboard.press( 'Control+ArrowUp' );
	await ana.page.getByLabel( 'Woman' ).focus();
	await ana.page.keyboard.press( 'KeyW' );
	await bob.page.waitForTimeout( 1500 );
	expect( ( await place() )[ 1 ] ).toBe( stoppedZ );

	// Ana goes to the French table and sits down with E; the page tells whoever builds on the seat.
	await ana.page.evaluate( () => document.querySelector( '[data-roulette-room]' ).addEventListener( 'roulette-room:seated', ( { detail } ) => {
		window.seatedAt = detail;
	} ) );
	await ana.page.getByRole( 'button', { name: 'French' } ).click();
	await expect( ana.message ).toHaveText( 'Press E to sit at French Roulette, seat 3.' );
	await ana.canvas.focus();
	await ana.page.keyboard.press( 'KeyE' );
	await expect( ana.message ).toHaveText( 'You sit at French Roulette, seat 3. Press Escape to stand up.' );
	await expect( ana.hall ).toHaveAttribute( 'data-seated', 'french' );
	expect( await ana.page.evaluate( () => window.seatedAt ) ).toEqual( { table: 'french', seat: 2 } );

	// Bob sees her seated, and at her stool he is told whose it is: nothing to sit down with, and the server refuses too.
	await expect( seen( bob, 'ana' ) ).toHaveText( `ana_${ stamp }: sits at French Roulette, seat 3` );
	await bob.page.getByRole( 'button', { name: 'French' } ).click();
	await expect( bob.message ).toHaveText( `This seat is taken by ana_${ stamp }.` );
	await expect( bob.page.getByRole( 'button', { name: 'Sit down' } ) ).toBeHidden();
	await bob.canvas.focus();
	await bob.page.keyboard.press( 'KeyE' );
	const refused = await bob.page.request.post( '/api/roulette-room/sit', { data: { table: 'french', seat: 2, figure: 'male' } } );
	expect( [ refused.status(), ( await refused.json() ).error ] ).toEqual( [ 409, 'This seat is taken.' ] );
	await expect( bob.hall ).not.toHaveAttribute( 'data-seated' );

	// Reloaded, Ana still sits there (the state says so) as the woman she chose; Escape gives the seat up.
	await ana.page.reload();
	await expect( ana.message ).toHaveText( 'You sit at French Roulette, seat 3. Press Escape to stand up.' );
	await expect( ana.page.getByLabel( 'Woman' ) ).toBeChecked();
	await ana.canvas.focus();
	await ana.page.keyboard.press( 'Escape' );
	await expect( ana.hall ).not.toHaveAttribute( 'data-seated' );
	await expect( ana.page.getByRole( 'button', { name: 'Stand up' } ) ).toBeHidden();

	// Now the stool is Bob's to take, with the button; the keyboard's focus goes on to "Stand up".
	await expect( bob.message ).toHaveText( 'Press E to sit at French Roulette, seat 3.' );
	await bob.page.getByRole( 'button', { name: 'Sit down' } ).click();
	await expect( bob.message ).toHaveText( 'You sit at French Roulette, seat 3. Press Escape to stand up.' );
	await expect( bob.page.getByRole( 'button', { name: 'Stand up' } ) ).toBeFocused();
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: sits at French Roulette, seat 3` );
	await bob.page.getByRole( 'button', { name: 'Stand up' } ).click();
	await expect( bob.canvas ).toBeFocused();
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: walks in the hall` );
	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
} );

test( 'on a touch screen the stick walks the figure', async ( { browser, isMobile }, testInfo ) => {
	test.skip( ! isMobile, 'the stick is for touch screens' );
	test.setTimeout( 300_000 );
	const { page, errors } = await player( browser, `dee_${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }` );
	const stick = page.locator( '[data-room-stick]' );
	await expect( stick ).toBeVisible();
	const box = await stick.boundingBox();
	// Where the figure is told to be: the first heartbeat, then, with the stick pushed up, further into the hall.
	const told = () => page.waitForRequest( ( request ) => request.url().endsWith( '/api/roulette-room/move' ) ).then( ( request ) => request.postDataJSON() );
	const start = await told();
	await page.mouse.move( box.x + box.width / 2, box.y + 4 );
	await page.mouse.down();
	await expect.poll( async () => ( await told() ).z, { message: 'the figure walks into the hall' } ).toBeLessThan( start.z - 0.5 );
	await page.mouse.up();
	// Nothing wider than the window, with the player's controls in it.
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	expect( errors ).toEqual( [] );
} );
