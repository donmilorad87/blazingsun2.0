// The hall of roulettes (/games/roulette-room/): a whole page of its own with a 3D hall drawn in WebGL (src/room).
import { test, expect as baseExpect } from '@playwright/test';
import { registered } from './accounts.js';

const PASSWORD = 'Correct horse battery 1!';

// The hall is drawn in software here (no graphics card): its first picture can take well over 5s.
const expect = baseExpect.configure( { timeout: 30_000 } );

/** What the page writes to the console as an error, and what it throws. */
function problems( page ) {
	const seen = [];
	page.on( 'console', ( message ) => {
		const { url } = message.location();
		// A page the mesh's server dropped (it polled too late, as a page drawn in software at 1 frame/s may) hears 404
		// or 410 and joins the mesh again (src/room/RoomMesh.js): its channels coming up is checked, not the browser's line.
		const rejoins = /\/api\/roulette-room\/mesh\/(poll|signal)\b/.test( url ) && /status of 4(04|10)\b/.test( message.text() );
		if ( rejoins ) {
			console.warn( `[mesh] rejoined after: ${ message.text() } (${ new URL( url ).pathname })` ); // for the CI log
		} else if ( message.type() === 'error' ) {
			seen.push( `${ message.text() }${ url ? ` (${ new URL( url ).pathname })` : '' }` );
		}
	} );
	page.on( 'pageerror', ( error ) => seen.push( error.message ) );
	return seen;
}

/**
 * Opens a page's menu with Escape: while one plays only the credits are on the screen, every other option of the page
 * is in this dialog. Returns it.
 */
async function openMenu( page ) {
	await page.keyboard.press( 'Escape' );
	const menu = page.getByRole( 'dialog', { name: 'Roulette Room' } );
	await expect( menu ).toBeVisible();
	return menu;
}

// A trace films the pages, and a filmed page drawn in software answers a click only after many seconds: a round
// would be over before its bets are placed. A failure still leaves its screenshot and the page's snapshot.
test.use( { trace: 'off' } );
// Two pages of one browser connect peer to peer over their host addresses: a CI runner has no mDNS to resolve the
// browser's hidden (.local) ones, and its STUN address does not loop back.
test.use( { launchOptions: { args: [ '--disable-features=WebRtcHideLocalIpsWithMdns' ] } } );

test( 'the hall opens, draws its picture and is used with the keyboard, the mouse and its menu; the Games page leads to it', async ( { page, isMobile }, testInfo ) => {
	test.setTimeout( 120_000 );
	const errors = problems( page );
	// A visitor's page asks the public feed of the rounds (and nothing of an account): its wheels spin with the players'.
	const asked = [];
	page.on( 'request', ( request ) => request.url().includes( '/api/roulette-room/' ) && asked.push( new URL( request.url() ).pathname ) );
	const feed = page.waitForResponse( ( response ) => response.url().endsWith( '/api/roulette-room/public' ) );
	await page.goto( '/games/roulette-room/' );
	const told = await ( await feed ).json();
	expect( told.tables.map( ( { key } ) => key ) ).toEqual( [ 'american', 'french', 'triple-zero', 'mini' ] );
	// While one plays nothing lies over the hall (a visitor has no credits) but a hint, which fades only once the
	// loading screen has gone: Escape opens the menu (a touch screen has its Menu button instead).
	const menu = page.getByRole( 'dialog', { name: 'Roulette Room' } );
	const hint = page.getByText( 'Esc: menu' );
	// (A page drawn in software may be slower to ask than the hint is to fade: that it is there to fade is checked.)
	if ( ! isMobile ) {
		await expect( hint ).toHaveCSS( 'animation-name', 'roulette-room-hint' );
	}
	// The loading screen goes when the first picture is drawn.
	await expect( page.locator( '.roulette-loading' ) ).toHaveCount( 0 );
	await expect( menu ).toBeHidden();
	await expect( page.locator( '[data-room-views]' ) ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Menu' } ) ).toBeVisible( { visible: isMobile } );
	await expect( hint ).toBeHidden( { timeout: 20_000 } );
	await page.screenshot( { path: testInfo.outputPath( 'visitor-playing.png' ) } );
	await openMenu( page );
	await expect( menu.getByRole( 'heading', { level: 1, name: 'Roulette Room' } ) ).toBeVisible();
	await expect( menu.getByRole( 'button', { name: 'Resume' } ) ).toBeFocused();
	await page.screenshot( { path: testInfo.outputPath( 'visitor-menu.png' ) } );
	// Nothing on the page can be selected: the page and its text refuse a selection (a click on the title would
	// land on the hall's layer above it).
	expect( await page.evaluate( () => [ document.body, document.querySelector( 'h1' ) ].map( ( node ) => getComputedStyle( node ).userSelect ) ) ).toEqual( [ 'none', 'none' ] );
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
	// The views: the whole hall, the four tables in the contract's order and the other rooms; the keyboard reaches and presses them.
	const views = page.getByRole( 'navigation', { name: 'Views of the hall' } ).getByRole( 'button' );
	await expect( views ).toHaveText( [ 'Whole hall', 'French', 'American', 'Triple Zero', 'Mini', 'Tombola', 'Sports', 'Cards', 'Lobby', 'Games' ] );
	// A visitor looks round; walking the hall as a figure needs the account, and nothing of it is asked of the server.
	await expect( page.getByRole( 'link', { name: 'Log in' } ) ).toHaveAttribute( 'href', '/login/?next=/games/roulette-room/' );
	await expect( page.locator( '[data-room-figure], [data-room-sit], [data-room-stick]' ) ).toHaveCount( 0 );
	expect( [ ...new Set( asked ) ] ).toEqual( [ '/api/roulette-room/public' ] );
	await expect( views.first() ).toHaveAttribute( 'aria-pressed', 'true' );
	await page.getByRole( 'link', { name: '← All games' } ).focus();
	await page.keyboard.press( 'Tab' );
	await expect( page.getByRole( 'link', { name: 'Log in' } ) ).toBeFocused();
	await page.keyboard.press( 'Tab' );
	await expect( menu.getByRole( 'button', { name: 'Resume' } ) ).toBeFocused();
	await page.keyboard.press( 'Tab' );
	await expect( views.first() ).toBeFocused();
	// Escape closes the menu: the keyboard is in the hall again.
	await page.keyboard.press( 'Escape' );
	await expect( menu ).toBeHidden();
	await expect( canvas ).toBeFocused();
	await page.keyboard.press( 'ArrowUp' ); // walks; the page does not scroll or break
	// A view flies there and closes the menu.
	await openMenu( page );
	await views.last().focus();
	await page.keyboard.press( 'Enter' );
	await expect( menu ).toBeHidden();
	await openMenu( page );
	await expect( views.last() ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( views.first() ).toHaveAttribute( 'aria-pressed', 'false' );
	await menu.getByRole( 'button', { name: 'Resume' } ).click();
	await expect( menu ).toBeHidden();
	// Nothing wider than the window.
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	// With a mouse, Resume took it: it looks round with no button held until it is given back, and then the menu
	// opens (the browser ends the lock with its own Escape). Escape closes it, and a click in the hall takes the mouse.
	if ( ! isMobile ) {
		const hall = page.locator( '[data-mouse-look]' );
		const locked = () => page.evaluate( () => document.pointerLockElement === document.querySelector( '[data-room-canvas]' ) );
		await expect( hall ).toHaveCount( 1 );
		expect( await locked() ).toBe( true );
		await page.evaluate( () => document.exitPointerLock() );
		await expect( hall ).toHaveCount( 0 );
		await expect( menu ).toBeVisible();
		await page.waitForTimeout( 400 ); // an Escape within 300 ms of the lock's end is the lock's own (RoomMenu.js): kept open
		await page.keyboard.press( 'Escape' );
		await expect( menu ).toBeHidden();
		await canvas.click();
		await expect( hall ).toHaveCount( 1 );
		expect( await locked() ).toBe( true );
		await page.evaluate( () => document.exitPointerLock() );
		await expect( hall ).toHaveCount( 0 );
		await expect( menu ).toBeVisible();
	}
	// The page is the game's own document, at the address with the closing slash; the list of games has it.
	await expect( page.locator( '.site-header, .site-footer' ) ).toHaveCount( 0 );
	expect( ( await page.request.get( '/games/roulette-room', { maxRedirects: 0 } ) ).headers().location ).toBe( '/games/roulette-room/' );
	expect( await ( await page.request.get( '/games/' ) ).text() ).toContain( 'href="/games/roulette-room/"' );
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

// A context a test opens itself is not closed for it when the test ends (the browser is the worker's), and a hall
// left open keeps drawing in software: two of them left from one test took so much of the machine that in the next
// test a page showed another player's chips more than half a minute late. Every test closes its players' pages,
// and frees their seats first: a failed test's seats were still taken when it was tried again.
const opened = [];
test.afterEach( async () => {
	await Promise.all( opened.splice( 0 ).map( async ( context ) => {
		await context.request.post( '/api/roulette-room/stand' ); // 401 for a visitor
		await context.close();
	} ) );
} );

/** The table's bets are open for at least `needMs` more on the page's terminal: if not in this round, in the next. */
async function betsOpenFor( page, terminal, tableKey, needMs ) {
	const now = await ( await page.request.get( '/api/roulette-room/state' ) ).json();
	if ( now.tables.find( ( { key } ) => key === tableKey ).throw_ms - now.now_ms < needMs ) {
		await expect( terminal ).toHaveAttribute( 'data-phase', 'result', { timeout: 120_000 } );
	}
	await expect( terminal ).toHaveAttribute( 'data-phase', 'betting', { timeout: 20_000 } );
}

/** Two fingers on a touch screen, this far either side of a point, spread (or closed) to that far. */
async function pinch( page, [ x, y ], from, to ) {
	const cdp = await page.context().newCDPSession( page );
	const fingers = ( reach ) => [ { x: x - reach, y, id: 1 }, { x: x + reach, y, id: 2 } ];
	await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers( from ) } );
	for ( let step = 1; step <= 10; step++ ) {
		await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers( from + ( to - from ) * step / 10 ) } );
	}
	await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] } );
	await cdp.detach();
}

/** One finger drawn from a point to another. */
async function drag( page, from, to ) {
	const cdp = await page.context().newCDPSession( page );
	const finger = ( part ) => [ { x: from[ 0 ] + ( to[ 0 ] - from[ 0 ] ) * part, y: from[ 1 ] + ( to[ 1 ] - from[ 1 ] ) * part, id: 1 } ];
	await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger( 0 ) } );
	for ( let step = 1; step <= 10; step++ ) {
		await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger( step / 10 ) } );
	}
	await cdp.send( 'Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] } );
	await cdp.detach();
}

/** A new, activated, logged-in account in its own browser, in the hall: its page and what went wrong on it. */
async function player( browser, username, options = {}, path = '/games/roulette-room/' ) {
	const context = await browser.newContext( options );
	opened.push( context );
	await registered( context, username, PASSWORD );
	const page = await context.newPage();
	const errors = problems( page );
	await page.goto( path );
	await expect( page.locator( '.roulette-loading' ) ).toHaveCount( 0 );
	return { page, errors, message: page.locator( '[data-room-message]' ), hall: page.locator( '[data-roulette-room]' ), canvas: page.locator( '[data-room-canvas]' ) };
}

// One browser project only: registrations are limited per network and minute (tests/e2e/accounts.js).
test( 'two players in the hall: one walks and the other sees it; one sits and the other finds the seat taken until it is free', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 480_000 ); // may wait a minute to register; the scenes are drawn in software
	const stamp = `${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }`;
	// Bob's page shows the frame meter (?fps), which counts the moves that reach it peer to peer and through the hub.
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }`, {}, name === 'bob' ? '/games/roulette-room/?fps' : undefined ) ) );
	const seen = ( watcher, name ) => watcher.page.locator( '[data-room-people] li', { hasText: `${ name }_${ stamp }` } );

	// Each hears of the other within a heartbeat: in the list of people, and as a name over the figure's head.
	await expect( seen( bob, 'ana' ) ).toHaveText( `ana_${ stamp }: walks in the hall` );
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: walks in the hall` );
	await expect( bob.page.locator( '.roulette-room__name', { hasText: `ana_${ stamp }` } ) ).toHaveCount( 1 );
	// The hall shows the account's credits, the same as everywhere on the site.
	const { me } = await ( await ana.page.request.get( '/api/roulette-room/state' ) ).json();
	expect( me.credits ).toBeGreaterThan( 0 );
	await expect( ana.page.locator( '[data-room-credits]' ) ).toBeVisible();
	await expect( ana.page.locator( '[data-room-credits]' ) ).toHaveText( String( me.credits ) );
	await ana.page.screenshot( { path: testInfo.outputPath( 'ana-playing.png' ) } );
	// The rest of the page's options are in the menu, which Escape opens and closes.
	await openMenu( bob.page );
	await expect( bob.page.getByRole( 'navigation', { name: 'Go to' } ).getByRole( 'button' ) ).toHaveText( [ 'Whole hall', 'French', 'American', 'Triple Zero', 'Mini', 'Tombola', 'Sports', 'Cards', 'Lobby', 'Games' ] );
	await bob.page.keyboard.press( 'Escape' );
	await expect( bob.page.getByRole( 'dialog' ) ).toBeHidden();

	// Ana wears the woman's figure (remembered for the next visit) and walks: Bob sees her further into the hall.
	await openMenu( ana.page );
	await expect( ana.page.getByRole( 'radio', { name: 'Man', exact: true } ) ).toBeChecked();
	await ana.page.getByLabel( 'Woman' ).check();
	await ana.page.screenshot( { path: testInfo.outputPath( 'ana-menu.png' ) } );
	await ana.page.keyboard.press( 'Escape' );
	const place = async () => ( await seen( bob, 'ana' ).getAttribute( 'data-at' ) ).split( ',' ).map( Number );
	const [ , startZ ] = await place();
	await ana.canvas.focus();
	await ana.page.keyboard.down( 'KeyW' );
	await expect.poll( async () => ( await place() )[ 1 ], { message: 'Ana, as Bob sees her, walks away from the entrance' } ).toBeLessThan( startZ - 0.5 );
	await ana.page.keyboard.up( 'KeyW' );
	// A key with Alt is the browser's, not a step (Ctrl crouches: tested below), and neither is a key typed while
	// another control has the focus.
	// First her last steps reach Bob (a busy test server answers one request at a time, so a step can be seconds
	// late): where he sees her comes to rest.
	let stoppedZ = NaN;
	await expect.poll( async () => {
		const before = stoppedZ;
		[ , stoppedZ ] = await place();
		return stoppedZ === before;
	}, { intervals: [ 5000 ], timeout: 60_000 } ).toBe( true );
	await ana.page.keyboard.press( 'Alt+ArrowUp' );
	await openMenu( ana.page );
	await ana.page.getByLabel( 'Woman' ).focus();
	await ana.page.keyboard.press( 'KeyW' );
	await bob.page.waitForTimeout( 1500 );
	expect( ( await place() )[ 1 ] ).toBe( stoppedZ );
	await ana.page.keyboard.press( 'Escape' );
	// The mouse looks round with no button held, as in a first-person game: moved across the hall it turns her, and
	// she walks on to the side.
	if ( ! isMobile ) {
		const [ straightX ] = await place();
		const { x, y, width, height } = await ana.canvas.boundingBox();
		await ana.page.mouse.move( x + width / 2, y + height / 2 );
		await ana.page.mouse.move( x + width / 2 + 300, y + height / 2, { steps: 10 } );
		await ana.canvas.focus();
		await ana.page.keyboard.down( 'KeyW' );
		await expect.poll( async () => Math.abs( ( await place() )[ 0 ] - straightX ), { message: 'Ana, turned by the mouse, walks to the side' } ).toBeGreaterThan( 0.3 );
		await ana.page.keyboard.up( 'KeyW' );
	}

	// Ana crouches (C, and again C stands her up; Ctrl held as well) and jumps (Space): Bob sees her figure do it.
	const pose = seen( bob, 'ana' );
	await ana.canvas.focus();
	await ana.page.keyboard.press( 'KeyC' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'crouch' );
	await ana.page.screenshot( { path: testInfo.outputPath( 'ana-crouched.png' ) } );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-sees-ana-crouched.png' ) } );
	await ana.page.keyboard.press( 'KeyC' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'stand' );
	await ana.page.keyboard.down( 'Control' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'crouch' );
	// Ctrl and Alt held together crawl; Alt let go, Ctrl alone crouches again.
	await ana.page.keyboard.down( 'Alt' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'crawl' );
	await ana.page.screenshot( { path: testInfo.outputPath( 'ana-crawls.png' ) } );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-sees-ana-crawl.png' ) } );
	await ana.page.keyboard.up( 'Alt' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'crouch' );
	await ana.page.keyboard.up( 'Control' );
	await expect( pose ).toHaveAttribute( 'data-pose', 'stand' );
	// A jump is over in 0.6 s: she jumps on until Bob has seen one.
	await expect.poll( async () => {
		await ana.page.keyboard.press( 'Space' );
		await bob.page.waitForTimeout( 150 );
		return pose.getAttribute( 'data-pose' );
	}, { intervals: [ 250 ], timeout: 60_000, message: 'Bob sees Ana jump' } ).toBe( 'jump' );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-sees-ana-jump.png' ) } );
	await expect( pose ).toHaveAttribute( 'data-pose', 'stand' );

	// Ana goes into the other rooms with their buttons; the server takes her position in each (she tells it at least
	// every 5 s), and the picture of each room is kept.
	for ( const [ room, x, z ] of [ [ 'Tombola', 0, -19 ], [ 'Sports', 25, 31 ], [ 'Cards', 0, 19 ], [ 'Lobby', 34, -19 ], [ 'Games', 25, -4 ] ] ) {
		const there = ( response ) => {
			const sent = response.url().endsWith( '/api/roulette-room/move' ) ? response.request().postDataJSON() : null;
			return sent !== null && Math.hypot( sent.x - x, sent.z - z ) < 0.5;
		};
		const moved = ana.page.waitForResponse( there, { timeout: 30_000 } );
		await openMenu( ana.page );
		await ana.page.getByRole( 'button', { name: room } ).click();
		expect( ( await moved ).status(), room ).toBe( 200 );
		await ana.page.screenshot( { path: testInfo.outputPath( `ana-in-${ room.toLowerCase() }.png` ) } );
	}

	// Ana goes to the French table and sits down with E; the page tells whoever builds on the seat.
	await ana.page.evaluate( () => document.querySelector( '[data-roulette-room]' ).addEventListener( 'roulette-room:seated', ( { detail } ) => {
		window.seatedAt = detail;
	} ) );
	await openMenu( ana.page );
	await ana.page.getByRole( 'button', { name: 'French' } ).click();
	await expect( ana.message ).toHaveText( 'Press E to sit at French Roulette, seat 3.' );
	await ana.canvas.focus();
	await ana.page.keyboard.press( 'KeyE' );
	await expect( ana.message ).toHaveText( 'You sit at French Roulette, seat 3. Press E to stand up.' );
	await expect( ana.hall ).toHaveAttribute( 'data-seated', 'french' );
	expect( await ana.page.evaluate( () => window.seatedAt ) ).toEqual( { table: 'french', seat: 2 } );

	// Bob sees her seated, and at her stool he is told whose it is: nothing to sit down with, and the server refuses too.
	await expect( seen( bob, 'ana' ) ).toHaveText( `ana_${ stamp }: sits at French Roulette, seat 3` );
	await openMenu( bob.page );
	await bob.page.getByRole( 'button', { name: 'French' } ).click();
	await expect( bob.message ).toHaveText( `This seat is taken by ana_${ stamp }.` );
	await expect( bob.page.getByRole( 'button', { name: 'Sit down' } ) ).toBeHidden();
	await bob.canvas.focus();
	await bob.page.keyboard.press( 'KeyE' );
	const refused = await bob.page.request.post( '/api/roulette-room/sit', { data: { table: 'french', seat: 2, figure: 'male' } } );
	expect( [ refused.status(), ( await refused.json() ).error ] ).toEqual( [ 409, 'This seat is taken.' ] );
	await expect( bob.hall ).not.toHaveAttribute( 'data-seated' );

	// Reloaded, Ana still sits there (the state says so) as the woman she chose; E again gives the seat up.
	await ana.page.reload();
	await expect( ana.message ).toHaveText( 'You sit at French Roulette, seat 3. Press E to stand up.' );
	await expect( ana.page.getByLabel( 'Woman' ) ).toBeChecked();
	await ana.canvas.focus();
	await ana.page.keyboard.press( 'KeyE' );
	await expect( ana.hall ).not.toHaveAttribute( 'data-seated' );
	await expect( ana.page.getByRole( 'button', { name: 'Stand up' } ) ).toBeHidden();

	// Now the stool is Bob's to take, with the menu's button; the menu closes and the keyboard is in the hall again.
	await expect( bob.message ).toHaveText( 'Press E to sit at French Roulette, seat 3.' );
	const bobsMenu = await openMenu( bob.page );
	await bob.page.getByRole( 'button', { name: 'Sit down' } ).click();
	await expect( bob.message ).toHaveText( 'You sit at French Roulette, seat 3. Press E to stand up.' );
	await expect( bobsMenu ).toBeHidden();
	await expect( bob.canvas ).toBeFocused();
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: sits at French Roulette, seat 3` );
	// The mouse wheel over the betting table zooms it round the pointer, and the page does not scroll; Fit table
	// brings the fitted table back.
	const field = async ( key ) => {
		const box = await bob.page.locator( `[data-field="${ key }"]` ).boundingBox();
		return box ? [ box.x + box.width / 2, box.y + box.height / 2 ] : [ NaN, NaN ];
	};
	let resting = '';
	await expect.poll( async () => {
		const was = resting;
		resting = String( await Promise.all( [ 'straight-17', 'straight-20' ].map( field ) ) );
		return resting === was;
	}, { intervals: [ 2000 ], timeout: 60_000, message: 'the seat\'s view rests' } ).toBe( true );
	const [ seventeen, twenty ] = await Promise.all( [ 'straight-17', 'straight-20' ].map( field ) );
	await bob.page.mouse.move( ...seventeen );
	await bob.page.mouse.wheel( 0, -600 );
	await expect.poll( async () => {
		const [ near17, near20 ] = await Promise.all( [ 'straight-17', 'straight-20' ].map( field ) );
		return Math.hypot( near20[ 0 ] - near17[ 0 ], near20[ 1 ] - near17[ 1 ] ) / Math.hypot( twenty[ 0 ] - seventeen[ 0 ], twenty[ 1 ] - seventeen[ 1 ] );
	}, { message: 'the table is shown larger' } ).toBeGreaterThan( 2 );
	const still = await field( 'straight-17' );
	expect( Math.hypot( still[ 0 ] - seventeen[ 0 ], still[ 1 ] - seventeen[ 1 ] ), '17 stays under the pointer' ).toBeLessThan( 3 );
	expect( await bob.page.evaluate( () => [ window.scrollX, window.scrollY ] ) ).toEqual( [ 0, 0 ] );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-wheel-zoomed.png' ) } );
	await bob.page.getByRole( 'button', { name: 'Fit table' } ).click();
	await expect( bob.page.getByRole( 'button', { name: 'Fit table' } ) ).toBeHidden();
	await expect.poll( async () => {
		const back = await field( 'straight-17' );
		return Math.hypot( back[ 0 ] - seventeen[ 0 ], back[ 1 ] - seventeen[ 1 ] );
	}, { message: '17 back where it was' } ).toBeLessThan( 1 );
	// Seated, Bob's own figure is drawn too (from its eyes, without its head); V shows it from over his shoulder, with
	// the betting table still on the screen, and back.
	const meter = bob.page.locator( '.roulette-room__meter' );
	await expect( meter ).toHaveText( /\d+ figures, mine seen from its eyes/ );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-seated-eyes.png' ) } );
	await bob.canvas.focus();
	await bob.page.keyboard.press( 'KeyV' );
	await expect( bob.hall ).toHaveAttribute( 'data-view', 'over' );
	await expect( meter ).toHaveText( /\d+ figures, mine seen over the shoulder/ );
	const size = bob.page.viewportSize();
	await expect.poll( async () => {
		const field = await bob.page.locator( '[data-field="straight-17"]' ).boundingBox();
		return Boolean( field ) && field.x > 0 && field.x < size.width && field.y > 0 && field.y < size.height;
	}, { message: 'the betting table is in the picture', timeout: 60_000 } ).toBe( true );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-seated-over-the-shoulder.png' ) } );
	await bob.page.keyboard.press( 'KeyV' );
	await expect( bob.hall ).toHaveAttribute( 'data-view', 'first' );
	await openMenu( bob.page );
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-seated-menu.png' ) } );
	await bob.page.getByRole( 'button', { name: 'Stand up' } ).click();
	await expect( bobsMenu ).toBeHidden();
	await expect( bob.canvas ).toBeFocused();
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: walks in the hall` );
	// Meanwhile Ana's moves (and her heartbeat every second) reach Bob over a WebRTC data channel between the two pages
	// (the server only introduced them). The other project's players may be in the hall too: they are peers of their own.
	await expect( meter, 'a channel to Ana, and her moves over it' ).toHaveText( /p2p [1-9]\d*\/\d+ peers[^,]*, rtt [^·]+· moves p2p [1-9]\d* \/ hub \d+/, { timeout: 90_000 } );
	testInfo.annotations.push( { type: 'meter', description: await meter.textContent() } ); // the measured round trips, for the record
	expect( [ ...ana.errors, ...bob.errors ] ).toEqual( [] );
} );

test( 'on a touch screen the stick walks the figure, and a seat\'s betting table fits the screen upright and is pinched closer for a finger', async ( { browser, isMobile }, testInfo ) => {
	test.skip( ! isMobile, 'the stick is for touch screens' );
	test.setTimeout( 300_000 );
	const { page, errors } = await player( browser, `dee_${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }` );
	const stick = page.locator( '[data-room-stick]' );
	await expect( stick ).toBeVisible();
	// The touch screen's Menu button opens the menu with every option of the page; Resume closes it.
	const menu = page.getByRole( 'dialog', { name: 'Roulette Room' } );
	const menuButton = page.getByRole( 'button', { name: 'Menu' } );
	await expect( menu ).toBeHidden();
	await menuButton.tap();
	await expect( menu ).toBeVisible();
	await expect( menuButton ).toHaveAttribute( 'aria-expanded', 'true' );
	await page.screenshot( { path: testInfo.outputPath( 'phone-menu.png' ) } );
	await menu.getByRole( 'button', { name: 'Resume' } ).tap();
	await expect( menu ).toBeHidden();
	await expect( menuButton ).toHaveAttribute( 'aria-expanded', 'false' );
	const box = await stick.boundingBox();
	// Where the figure is told to be: the first heartbeat, then, with the stick pushed up, further into the hall.
	const told = () => page.waitForRequest( ( request ) => request.url().endsWith( '/api/roulette-room/move' ) ).then( ( request ) => request.postDataJSON() );
	const start = await told();
	await page.mouse.move( box.x + box.width / 2, box.y + 4 );
	await page.mouse.down();
	await expect.poll( async () => ( await told() ).z, { message: 'the figure walks into the hall' } ).toBeLessThan( start.z - 0.5 );
	await page.mouse.up();
	// The Crouch button crouches until it is pressed again, and the server is told so; Jump is there beside it.
	const crouch = page.getByRole( 'button', { name: 'Crouch' } );
	await expect( page.getByRole( 'button', { name: 'Jump' } ) ).toBeVisible();
	await crouch.tap();
	await expect( crouch ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect.poll( async () => ( await told() ).pose, { message: 'the figure crouches' } ).toBe( 'crouch' );
	await crouch.tap();
	await expect( crouch ).toHaveAttribute( 'aria-pressed', 'false' );
	await expect.poll( async () => ( await told() ).pose, { message: 'and stands up again' } ).toBe( 'stand' );
	// The Crawl button crawls on all fours until it is pressed again.
	const crawl = page.getByRole( 'button', { name: 'Crawl' } );
	await crawl.tap();
	await expect( crawl ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect.poll( async () => ( await told() ).pose, { message: 'the figure crawls' } ).toBe( 'crawl' );
	await crawl.tap();
	await expect.poll( async () => ( await told() ).pose, { message: 'and gets up again' } ).toBe( 'stand' );
	// Nothing wider than the window, with the player's controls in it.
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	// Seated (the server seats the account; the page learns it from the state), the bars take the stick's place and
	// the roulette's betting table lies in the picture: every field of the French table, each in the screen. On this
	// upright screen it is not turned: it is looked at from above while bets are taken, its whole breadth in the
	// screen (while the ball rolls the view is on the wheel).
	expect( ( await page.request.post( '/api/roulette-room/sit', { data: { table: 'french', seat: 4, figure: 'male' } } ) ).ok() ).toBe( true );
	await page.reload();
	const terminal = page.locator( '[data-room-terminal]' );
	await expect( terminal ).toBeVisible();
	await expect( stick ).toBeHidden();
	await expect( terminal.locator( '[data-field]' ) ).toHaveCount( 4 + 37 + 108 + 3 + 3 + 6 ); // 108 bets between the numbers
	// Each field's button (unseen: for the keyboard and a screen reader) lies over its field in the picture, above
	// the bars, and no two of them at one place.
	const spot = ( key ) => terminal.locator( `[data-field="${ key }"]` );
	const { width } = page.viewportSize();
	const bars = await terminal.boundingBox();
	const centres = () => terminal.locator( '[data-field]' ).evaluateAll( ( all ) => all.map( ( one ) => one.getBoundingClientRect() ).map( ( box ) => [ Math.round( box.left + box.width / 2 ), Math.round( box.top + box.height / 2 ) ] ) );
	// Bets are taken for a while yet, and the view has come to rest over the table (it flies there when they open).
	const overTable = async ( needMs ) => {
		await betsOpenFor( page, terminal, 'french', needMs );
		let before = '';
		await expect.poll( async () => {
			const was = before;
			before = String( await centres() );
			return before === was;
		}, { intervals: [ 2000 ], timeout: 60_000, message: 'the view rests' } ).toBe( true );
	};
	await overTable( 60_000 );
	await expect.poll( async () => ( await centres() ).every( ( [ x, y ] ) => x > 0 && x < width && y > 0 && y < bars.y ), { message: 'every field in the screen, above the bars' } ).toBe( true );
	expect( new Set( ( await centres() ).map( String ) ).size, 'every field at a place of its own' ).toBe( 161 );
	// The table is the roulette's, upright as on the single roulettes: 1, 2 and 3 in a column, 4 beside 1; the split
	// of 8 and 11 between the two, the corner of 8, 9, 11 and 12 where the four meet.
	const middle = async ( key ) => {
		const box = await spot( key ).boundingBox();
		return [ box.x + box.width / 2, box.y + box.height / 2 ];
	};
	const [ one, three, four, eight, nine, eleven, twelve, split, corner ] = await Promise.all( [ 'straight-1', 'straight-3', 'straight-4', 'straight-8', 'straight-9', 'straight-11', 'straight-12', 'split-8-11', 'corner-8-9-11-12' ].map( middle ) );
	expect( three[ 1 ], '3 over 1' ).toBeLessThan( one[ 1 ] - 5 );
	expect( four[ 0 ], '4 to the right of 1' ).toBeGreaterThan( one[ 0 ] + 5 );
	const between = ( ...points ) => [ 0, 1 ].map( ( axis ) => points.reduce( ( sum, point ) => sum + point[ axis ], 0 ) / points.length );
	const apart = ( a, b ) => Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
	expect( apart( split, between( eight, eleven ) ), 'the split between 8 and 11' ).toBeLessThan( 6 );
	expect( apart( corner, between( eight, nine, eleven, twelve ) ), 'the corner where the four meet' ).toBeLessThan( 6 );
	const fitApart = Math.min( apart( eight, nine ), apart( eight, eleven ) );
	await page.screenshot( { path: testInfo.outputPath( 'phone-table-fitted.png' ) } );
	// Two fingers spread round 8 zoom the table closer there (the page itself neither scrolls nor zooms): a number is
	// a field for a finger then, its neighbours well over 24 px away...
	await overTable( 60_000 );
	await pinch( page, await middle( 'straight-8' ), 20, 60 );
	const fit = page.getByRole( 'button', { name: 'Fit table' } );
	await expect( fit ).toBeVisible();
	let zoomed = [];
	await expect.poll( async () => {
		zoomed = await Promise.all( [ 'straight-8', 'straight-9', 'straight-11' ].map( middle ) );
		return Math.min( apart( zoomed[ 0 ], zoomed[ 1 ] ), apart( zoomed[ 0 ], zoomed[ 2 ] ) );
	}, { message: 'the numbers lie further apart' } ).toBeGreaterThan( Math.max( 30, fitApart * 2 ) );
	expect( await page.evaluate( () => [ window.scrollX, window.scrollY, window.visualViewport.scale ] ) ).toEqual( [ 0, 0, 1 ] );
	await page.screenshot( { path: testInfo.outputPath( 'phone-table-zoomed.png' ) } );
	// ...and a tap on it bets there, through the zoom: the server takes the chip, and it is told on the field.
	const tapped = zoomed[ 0 ];
	await page.touchscreen.tap( ...tapped );
	await expect( spot( 'straight-8' ).locator( '.room-board__chip:not(.room-board__chip--others)' ) ).toHaveText( '10' );
	// A finger's tap 12 px off its middle, to any side, is still a bet on it: 24 px to the finger, each way.
	for ( const [ x, y ] of [ [ -12, 0 ], [ 12, 0 ], [ 0, -12 ], [ 0, 12 ] ] ) {
		await page.touchscreen.tap( tapped[ 0 ] + x, tapped[ 1 ] + y );
	}
	await expect( spot( 'straight-8' ).locator( '.room-board__chip:not(.room-board__chip--others)' ) ).toHaveText( '50' );
	// A finger's drag moves the zoomed table and bets nothing.
	await drag( page, tapped, [ tapped[ 0 ] - 60, tapped[ 1 ] ] );
	await expect.poll( async () => ( await middle( 'straight-8' ) )[ 0 ], { message: 'the table moved with the finger' } ).toBeLessThan( tapped[ 0 ] - 30 );
	await page.waitForTimeout( 1000 );
	await expect( spot( 'straight-8' ).locator( '.room-board__chip:not(.room-board__chip--others)' ) ).toHaveText( '50' );
	expect( ( await ( await page.request.get( '/api/roulette-room/state' ) ).json() ).me.bets.map( ( { type, targets } ) => `${ type } ${ targets.join() }` ) ).toEqual( [ 'straight 8' ] );
	// Fit table brings the whole table back.
	await fit.tap();
	await expect( fit ).toBeHidden();
	await expect.poll( async () => ( await centres() ).every( ( [ x, y ] ) => x > 0 && x < width && y > 0 && y < bars.y ), { message: 'every field in the screen again' } ).toBe( true );
	// They are called by what they are, and the arrow keys go from one to the next.
	await expect( spot( 'split-8-11' ) ).toHaveAccessibleName( 'Split 8 and 11' );
	await expect( spot( 'street-7-8-9' ) ).toHaveAccessibleName( 'Street 7, 8 and 9' );
	await betsOpenFor( page, terminal, 'french', 30_000 ); // a locked board takes no focus (it failed so on CI)
	await spot( 'split-8-11' ).focus();
	await page.keyboard.press( 'ArrowRight' );
	await expect( spot( 'corner-8-9-11-12' ) ).toBeFocused();
	await page.keyboard.press( 'ArrowLeft' );
	await expect( spot( 'split-8-11' ) ).toBeFocused();
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	expect( errors ).toEqual( [] );
} );

/** The betting terminal of a player's page and its parts. */
function terminalOf( { page } ) {
	const terminal = page.locator( '[data-room-terminal]' );
	return {
		terminal,
		board: page.locator( '[data-terminal-board]' ),
		round: page.locator( '[data-terminal-round]' ),
		said: page.locator( '[data-terminal-say]' ),
		refused: terminal.locator( '.hud-message' ),
		coins: terminal.locator( '.hud-stat-value' ).first(),
		bet: terminal.locator( '.hud-stat-value' ).last(),
		field: ( key ) => page.locator( `[data-field="${ key }"]` ),
		// A click on the betting table in the hall's picture, where the field lies (its button is over it, unseen).
		click: async ( key ) => {
			const box = await page.locator( `[data-field="${ key }"]` ).boundingBox();
			await page.mouse.click( box.x + box.width / 2, box.y + box.height / 2 );
		},
		mine: ( key ) => page.locator( `[data-field="${ key }"] .room-board__chip:not(.room-board__chip--others)` ),
	};
}

/**
 * Has a page note by itself what its terminal shows, at every change of it. A page drawn in software can take
 * seconds to answer one question, longer than a phase of the round lasts (the board is locked for one second before
 * the throw, the result stays for five): what happened is read from the notes afterwards, see notesOf().
 */
async function takeNotes( { page } ) {
	await page.evaluate( () => {
		const terminal = document.querySelector( '[data-room-terminal]' );
		const text = ( selector ) => terminal.querySelector( selector )?.textContent ?? '';
		const notes = [];
		let last = '';
		const note = () => {
			const said = text( '[data-terminal-say]' );
			const ball = terminal.dataset.ball ?? '';
			const now = {
				phase: terminal.dataset.phase ?? '',
				round: text( '[data-terminal-round]' ),
				said,
				refused: text( '.hud-message' ),
				spinNote: text( '.hud-win-note' ),
				boardOff: terminal.querySelector( '[data-field="straight-7"]' ).matches( ':disabled' ),
				clearOff: terminal.querySelector( 'button[data-action="clear"]' ).disabled,
				lateChips: Array.from( terminal.querySelectorAll( '[data-field="straight-9"] .room-board__chip' ), ( chip ) => chip.textContent ).join( '' ),
				ball,
				landed: /^\d+, \w+\. /.test( said ) && ball !== '',
				shown: text( '.hud-win-number' ),
				last: text( '.hud-history-number' ),
				coins: text( '.hud-stat-value' ),
				won: Array.from( terminal.querySelectorAll( '[data-won]' ), ( field ) => field.dataset.field ),
			};
			const line = JSON.stringify( now );
			if ( line !== last ) {
				last = line;
				notes.push( now );
			}
		};
		new MutationObserver( note ).observe( terminal, { attributes: true, childList: true, characterData: true, subtree: true } );
		note();
		window.roomNotes = notes;
		// How high the inner ring of the seat's wheel was lifted (the ball leaves under it once the wheel stands).
		window.roomRingMax = 0;
		const watchRing = () => {
			const wheel = Array.from( document.querySelectorAll( 'room-roulette' ) ).find( ( game ) => game.onSeat );
			window.roomRingMax = Math.max( window.roomRingMax, wheel?.ringLift ?? 0 );
			requestAnimationFrame( watchRing );
		};
		requestAnimationFrame( watchRing );
	} );
}

/** A page's notes, once it has told where the ball landed. */
async function notesOf( { page } ) {
	const notes = await page.waitForFunction( () => window.roomNotes?.some( ( { landed } ) => landed ) && window.roomNotes, null, { timeout: 240_000, polling: 500 } );
	return notes.jsonValue();
}

// The rounds run on the server's clock, which a test cannot turn (and must not be able to): this one test waits for
// one real round, at the table whose bets close next. The rest of the round's logic is unit-tested (tests/unit/room*).
test( 'two players bet at one table: each sees the other\'s chips, a bet after the lock is refused, and both see the ball land on the same number', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 720_000 ); // up to 100 s until the bets close, the spin, a minute to register; drawn in software
	const stamp = `${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }`;
	const [ ana, bob ] = await Promise.all( [ 'eve', 'max' ].map( ( name ) => player( browser, `${ name }_${ stamp }`, { viewport: { width: 960, height: 600 } } ) ) ); // small pages are drawn sooner
	const hallState = async ( who ) => ( await who.page.request.get( '/api/roulette-room/state' ) ).json();

	// The table whose bets close soonest, but not before both have sat down and bet (pages drawn in software are slow).
	const state = await hallState( ana );
	const closesIn = ( table ) => {
		const left = table.throw_ms - 1000 - state.now_ms;
		return left < 75_000 ? left + state.clock.cycle * 1000 : left;
	};
	const table = [ ...state.tables ].sort( ( a, b ) => closesIn( a ) - closesIn( b ) )[ 0 ];
	const credits = state.me.credits;
	expect( credits, 'a new account has credits to bet' ).toBeGreaterThan( 100 );

	// Both sit down at it (the server seats them; each page learns it from the state) and get its terminal.
	for ( const [ who, seat ] of [ [ ana, 1 ], [ bob, 5 ] ] ) {
		expect( ( await who.page.request.post( '/api/roulette-room/sit', { data: { table: table.key, seat, figure: 'male' } } ) ).ok() ).toBe( true );
		await who.page.reload();
		await expect( who.hall ).toHaveAttribute( 'data-seated', table.key );
	}
	const [ hers, his ] = [ terminalOf( ana ), terminalOf( bob ) ];
	await expect( hers.terminal ).toBeVisible();
	await expect( his.terminal ).toBeVisible();
	// Walking gives way to the betting table, which is this table's roulette's (the French zones on the French one).
	await expect( ana.page.getByRole( 'navigation', { name: 'Go to' } ) ).toBeHidden();
	await expect( hers.field( 'sector-voisins' ) ).toHaveCount( table.key === 'french' ? 1 : 0 );
	await expect( hers.board.locator( '.room-board__zones [data-field]' ) ).toHaveCount( { french: 4, american: 4, 'triple-zero': 4, mini: 3 }[ table.key ] );
	await expect( hers.field( 'straight-00' ) ).toHaveCount( [ 'american', 'triple-zero' ].includes( table.key ) ? 1 : 0 );
	await expect( hers.terminal.getByRole( 'button', { name: 'Chip of 10', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'true' );

	// The first round is watched to its end, and little is asked of the pages while its bets are open (a page drawn
	// in software answers slowly): only the chips it is played with. Should sitting down have taken most of the round,
	// it is the next one.
	const openFor = ( { terminal }, needMs ) => betsOpenFor( ana.page, terminal, table.key, needMs );
	await openFor( hers, 80_000 );
	// Ana puts two chips of 10 on the 7 with the keyboard, Bob a chip of 5 on red and one on black.
	await hers.field( 'straight-7' ).focus();
	await ana.page.keyboard.press( 'Enter' );
	await ana.page.keyboard.press( 'Enter' );
	await his.terminal.getByRole( 'button', { name: 'Chip of 5', exact: true } ).click();
	await his.click( 'color-red' );
	await his.click( 'color-black' );
	await expect( hers.mine( 'straight-7' ) ).toHaveText( '20' );
	await expect( his.bet ).toHaveText( '10' );

	// From here to the landing each page notes what its terminal shows by itself; the notes are read afterwards.
	await takeNotes( bob );
	// Ana's page is made to believe it is twenty seconds earlier than it is, until the bets have really closed: her
	// board stays open after the lock.
	const before = await hallState( bob );
	const closesMs = before.tables.find( ( { key } ) => key === table.key ).throw_ms - 1000;
	expect( closesMs - before.now_ms, 'time to open her page again before the bets close' ).toBeGreaterThan( 15_000 );
	await ana.page.route( '**/api/roulette-room/state', async ( route ) => {
		const response = await route.fetch();
		const json = await response.json();
		await route.fulfill( { response, json: { ...json, now_ms: json.now_ms - ( json.now_ms < closesMs + 1000 ? 20_000 : 0 ) } } );
	} );
	await ana.page.reload();
	await expect( hers.mine( 'straight-7' ) ).toHaveText( '20' ); // her chips are the server's: there again after a reload
	await takeNotes( ana );
	// Her late chip is pressed by her page itself, two seconds after the bets closed (it cannot be timed from here).
	const { now_ms: nowMs } = await hallState( bob );
	expect( closesMs - nowMs, 'the bets are still open' ).toBeGreaterThan( 0 );
	await ana.page.evaluate( ( wait ) => {
		setTimeout( () => document.querySelector( '[data-field="straight-9"]' ).click(), wait );
	}, closesMs - nowMs + 2000 );

	// The ball lands: both are told the same number, and on both pages the ball lies in that number's pocket.
	const [ hisNotes, herNotes ] = await Promise.all( [ bob, ana ].map( notesOf ) );
	const [ hisEnd, herEnd ] = [ hisNotes, herNotes ].map( ( notes ) => notes.find( ( { landed } ) => landed ) );
	const [ , number, colour ] = hisEnd.said.match( /^(\d+), (\w+)\./ );
	for ( const end of [ hisEnd, herEnd ] ) {
		expect( end.said.startsWith( `${ number }, ${ colour }. ` ), end.said ).toBe( true );
		expect( end ).toMatchObject( { ball: number, shown: number, last: number } );
		expect( end.won ).toContain( `straight-${ number }` );
	}
	// What each won and has now is the server's count: Bob's red or black paid 10 back unless a zero came; on the mini
	// wheel its one zero gives half of each chip of 5 back, rounded down (la partage): 4 (RouletteGameTest pins it).
	const hisZeroWin = table.key === 'mini' ? 'You won 4.' : 'No win this round.';
	expect( hisEnd.said ).toContain( colour === 'green' ? hisZeroWin : 'You won 10.' );
	expect( herEnd.said ).toContain( number === '7' ? 'You won 720.' : 'No win this round.' );
	for ( const [ who, end ] of [ [ ana, herEnd ], [ bob, hisEnd ] ] ) {
		const now = ( await hallState( who ) ).me.credits;
		expect( end.coins ).toBe( String( now ) );
		expect( end.said ).toContain( `Your credits: ${ now }.` );
	}
	if ( colour !== 'green' ) {
		expect( hisEnd.won ).toContain( `color-${ colour }` );
	}

	// On the way, Bob's page followed the clock: the warning counted down over an open board, the board was locked
	// before the throw (and Clear with it), and nothing was shown of the number while the ball rolled.
	const during = ( notes, ...phases ) => notes.filter( ( { phase } ) => phases.includes( phase ) );
	expect( during( hisNotes, 'warning' ).map( ( { round } ) => round ).join() ).toMatch( /The ball is thrown in [1-5] seconds?/ );
	expect( during( hisNotes, 'betting', 'warning' ).every( ( { boardOff } ) => ! boardOff ), 'open while bets are taken' ).toBe( true );
	// While the ball rolls: until it lies in its pocket (by 19 s of the 20; a page drawn in software may see it later).
	expect( [ 'spinning', 'result' ] ).toContain( hisEnd.phase );
	const closed = during( hisNotes.slice( 0, hisNotes.indexOf( hisEnd ) ), 'locked', 'spinning' );
	expect( closed.length ).toBeGreaterThan( 0 );
	expect( closed.every( ( { boardOff, clearOff } ) => boardOff && clearOff ), 'locked from a second before the throw' ).toBe( true );
	expect( during( hisNotes, 'spinning' ).some( ( { spinNote } ) => spinNote === 'Spinning' ) ).toBe( true );
	expect( closed.every( ( { landed, won } ) => ! landed && won.length === 0 ), 'no number before the ball lies' ).toBe( true );
	// Nor anything of what it paid: his coins stood still from the lock until the ball lay, though the server paid at the throw.
	expect( [ ...new Set( closed.map( ( { coins } ) => coins ) ) ], 'the coins while the ball rolls' ).toHaveLength( 1 );
	if ( colour !== 'green' ) {
		expect( Number( hisEnd.coins ) - Number( closed[ 0 ].coins ), 'paid when the ball lies' ).toBe( 10 );
	}
	// Once the wheel stands its inner ring is lifted, the ball rolls in under it and is gone, the ring comes down;
	// the number stays shown on the terminal.
	await bob.page.waitForFunction( ( shown ) => {
		const wheel = Array.from( document.querySelectorAll( 'room-roulette' ) ).find( ( game ) => game.onSeat );
		return window.roomRingMax > 0.05 && wheel?.thrown?.frame?.over && ! wheel.ballVisible && wheel.ringLift === 0
			&& document.querySelector( '[data-room-terminal]' ).dataset.ball === shown;
	}, number, { timeout: 15_000 } );
	// Ana's late chip went to the server, which refused it: said in the server's words, and nothing was placed, on
	// her page or on Bob's. The refusal also set her page's clock right: it was in the spin, and landed with Bob's.
	expect( herNotes.some( ( { refused } ) => refused === 'Bets are closed for this round.' ), JSON.stringify( herNotes.map( ( { phase, refused } ) => [ phase, refused ] ) ) ).toBe( true );
	expect( [ ...herNotes, ...hisNotes ].every( ( { lateChips } ) => lateChips === '' ) ).toBe( true );
	expect( during( herNotes, 'spinning' ).length ).toBeGreaterThan( 0 );

	// The next round: the table is empty and open again, and has all its time for a closer look at the chips.
	await expect( his.terminal ).toHaveAttribute( 'data-phase', 'betting', { timeout: 30_000 } );
	await expect( his.field( 'straight-7' ) ).toBeEnabled();
	await expect( his.terminal.locator( '.room-board__chip:visible' ) ).toHaveCount( 0 );
	await expect( his.bet ).toHaveText( '0' );
	const [ herCredits, hisCredits ] = [ ( await hallState( ana ) ).me.credits, ( await hallState( bob ) ).me.credits ];
	// Ana's two chips on the 7 again: her stake and credits are the server's, and Bob's board shows nothing of them.
	await expect( hers.round ).toHaveText( /^Place your bets: \d:\d\d$/ );
	await hers.field( 'straight-7' ).focus();
	await ana.page.keyboard.press( 'Enter' );
	await ana.page.keyboard.press( 'Enter' );
	await expect( hers.mine( 'straight-7' ) ).toHaveText( '20' );
	await expect( hers.bet ).toHaveText( '20' );
	await expect( hers.coins ).toHaveText( String( herCredits - 20 ) );
	await expect( ana.page.locator( '[data-room-credits]' ) ).toHaveText( String( herCredits - 20 ) ); // the hall's bar too
	await expect( hers.field( 'straight-7' ) ).toHaveAccessibleName( /^7 (red|black), your stake 20$/ );
	await expect( his.mine( 'straight-7' ) ).toBeHidden();
	// Every seat's terminal shows that seat's chips to the whole hall: Bob sees hers stacked on her seat's board (seat
	// 1, two chips of 10), and her own seat's are on her live board, not under it.
	const stacked = ( seat, stack ) => new RegExp( `(^| )${ table.key }:${ seat }:${ stack }( |$)` );
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 1, 'straight-7:10x2' ) );
	await expect( ana.hall ).not.toHaveAttribute( 'data-seat-chips', stacked( 1, '\\S+' ) );
	expect( ( await hallState( ana ) ).me.credits ).toBe( herCredits - 20 );
	// Between the numbers: her chip on the split of 8 and 11 with the mouse and on the corner of 8, 9, 11 and 12 with
	// the keyboard. Both lie on their points, and Bob sees them on her seat's board only.
	await hers.click( 'split-8-11' );
	await hers.field( 'corner-8-9-11-12' ).focus();
	await ana.page.keyboard.press( 'Enter' );
	await expect( hers.mine( 'split-8-11' ) ).toHaveText( '10' );
	await expect( hers.mine( 'corner-8-9-11-12' ) ).toHaveText( '10' );
	await expect( hers.bet ).toHaveText( '40' );
	await expect( hers.field( 'split-8-11' ) ).toHaveAccessibleName( 'Split 8 and 11, your stake 10' );
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 1, 'split-8-11:10x1' ) );
	await expect( his.field( 'corner-8-9-11-12' ) ).toHaveAccessibleName( 'Corner 8, 9, 11 and 12' );
	await expect( his.mine( 'split-8-11' ) ).toBeHidden();
	// As the server has them (two presses on the 7 are one bet or two, as fast as they came).
	const herBets = ( await hallState( ana ) ).me.bets.map( ( { type, value, targets } ) => `${ type } ${ value } ${ targets.join( '-' ) }` );
	expect( [ ...new Set( herBets ) ] ).toEqual( [ 'straight null 7', 'split null 8-11', 'corner null 8-9-11-12' ] );
	// Bob bets on red and takes it back with Clear. (Should a slow machine have used the round up, as CI did once
	// by a second, what follows is done in the next one: none of it needs the chips above.)
	await openFor( his, 45_000 );
	await his.click( 'color-red' );
	await expect( his.mine( 'color-red' ) ).toHaveText( '5' );
	await expect( hers.mine( 'color-red' ) ).toBeHidden(); // nothing on her board
	await expect( ana.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'color-red:5x1' ) ); // on his seat's board
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 1, 'split-8-11:10x1' ) );
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 1, 'corner-8-9-11-12:10x1' ) );
	await his.terminal.getByRole( 'button', { name: 'Clear' } ).click();
	await expect( his.mine( 'color-red' ) ).toBeHidden();
	await expect( his.coins ).toHaveText( String( hisCredits ) );
	await expect( ana.hall ).not.toHaveAttribute( 'data-seat-chips', stacked( 5, 'color-red:\\S+' ) );

	// Bob bets and stands up from the menu (Escape at the terminal opens it): the terminal closes, the focus is back in
	// the hall, and he is told his bets stay.
	await openFor( his, 50_000 ); // the round lasts until he has bet at another seat too
	await his.click( 'straight-1' );
	await expect( his.mine( 'straight-1' ) ).toHaveText( '5' );
	await his.field( 'straight-1' ).focus();
	const bobsMenu = await openMenu( bob.page );
	await bob.page.screenshot( { path: testInfo.outputPath( 'max-seated-menu.png' ) } );
	await bobsMenu.getByRole( 'button', { name: 'Stand up' } ).click();
	await expect( bobsMenu ).toBeHidden();
	await expect( his.terminal ).toBeHidden();
	await expect( bob.canvas ).toBeFocused();
	await expect( bob.page.locator( '[data-room-note]' ) ).toContainText( 'Your bets stay on the table' );
	await expect( hers.mine( 'straight-1' ) ).toBeHidden(); // not on her board: on his seat's
	await expect( ana.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'straight-1:5x1' ) ); // on the seat he left
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'straight-1:5x1' ) ); // and he sees them there now

	// He sits down at seat 6 and bets there too: his chips of seat 5 stay on seat 5's board, not on his new one, and
	// Clear takes back only seat 6's.
	expect( ( await bob.page.request.post( '/api/roulette-room/sit', { data: { table: table.key, seat: 6, figure: 'male' } } ) ).ok() ).toBe( true );
	await bob.page.reload();
	await expect( bob.hall ).toHaveAttribute( 'data-seated', table.key );
	await expect( his.terminal ).toBeVisible();
	await expect( his.mine( 'straight-1' ) ).toBeHidden(); // his own chips of seat 5 are not on seat 6's board
	await expect( his.terminal ).toHaveAttribute( 'data-phase', 'betting' ); // the reloaded page knows the clock
	await his.field( 'straight-2' ).focus();
	await bob.page.keyboard.press( 'Enter' );
	await expect( his.mine( 'straight-2' ) ).toHaveText( '10' );
	await expect( his.bet ).toHaveText( '10' ); // the stake of this seat
	await expect( ana.hall ).toHaveAttribute( 'data-seat-chips', stacked( 6, 'straight-2:10x1' ) );
	await expect( ana.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'straight-1:5x1' ) );
	await expect( bob.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'straight-1:5x1' ) );
	await his.terminal.getByRole( 'button', { name: 'Clear' } ).click();
	await expect( his.mine( 'straight-2' ) ).toBeHidden();
	await expect( ana.hall ).not.toHaveAttribute( 'data-seat-chips', stacked( 6, '\\S+' ) );
	await expect( ana.hall ).toHaveAttribute( 'data-seat-chips', stacked( 5, 'straight-1:5x1' ) );
	expect( ( await hallState( bob ) ).me.bets.map( ( { seat, type, targets } ) => `${ seat } ${ type } ${ targets.join() }` ) ).toEqual( [ '5 straight 1' ] );
	// Nothing went wrong but the refusals that were asked for (the browser logs a refused request).
	expect( [ ...ana.errors, ...bob.errors ].filter( ( error ) => ! error.includes( 'status of 409' ) ) ).toEqual( [] );
} );

/** Where one's own figure stands ([data-at] of the hall, written every second). */
async function standsAt( who ) {
	return ( ( await who.hall.getAttribute( 'data-at' ) ) ?? 'NaN,NaN' ).split( ',' ).map( Number );
}

/** Steps sideways (KeyA: left, KeyD: right) a little at a time until `done( z )` holds; nobody walks far past it. */
async function sidestep( who, key, done ) {
	await expect.poll( async () => {
		const [ , z ] = await standsAt( who );
		if ( ! done( z ) ) {
			await who.canvas.focus();
			await who.page.keyboard.down( key );
			await who.page.waitForTimeout( 120 );
			await who.page.keyboard.up( key );
			await who.page.waitForTimeout( 1100 ); // [data-at] is written once a second
		}
		return done( z );
	}, { intervals: [ 0 ], timeout: 120_000, message: `${ key } to the place` } ).toBe( true );
}

/**
 * Waits until a table of the game room is free: on a retry the first attempt's players still hold it until the server
 * has not heard of them for a minute (DominoRooms / ChessRooms HALL_FREE_SEC).
 */
async function tableFree( who, game, index ) {
	await expect.poll( async () => ( await ( await who.page.request.get( `/api/${ game }/tables` ) ).json() ).tables[ index ], { timeout: 150_000, intervals: [ 5000 ], message: `${ game } table ${ index + 1 } is free` } ).toBeNull();
}

/** Walks ahead until the hall offers that chair. */
async function walkTo( who, offer ) {
	await who.canvas.focus();
	await who.page.keyboard.down( 'KeyW' );
	await expect( who.message ).toHaveText( offer, { timeout: 120_000 } );
	await who.page.keyboard.up( 'KeyW' );
}

test( 'the game room\'s domino tables: a watcher\'s chair looks on, the first player sets the password and the set, a friend joins with it (a wrong one is refused), everybody sees the game', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 480_000 );
	const stamp = `${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }`;
	const [ ana, bob ] = await Promise.all( [ 'ana', 'bob' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	const seen = ( watcher, name ) => watcher.page.locator( '[data-room-people] li', { hasText: `${ name }_${ stamp }` } );
	await tableFree( ana, 'dominoes', 1 );
	for ( const who of [ ana, bob ] ) {
		await openMenu( who.page );
		await who.page.getByRole( 'button', { name: 'Games' } ).click();
	}

	// Straight ahead from the door is the side of domino table 2: a watcher's chair. Sitting there needs no password,
	// opens no game, and the others see her sitting.
	await walkTo( ana, 'Press E to sit and watch domino table 2.' );
	await ana.page.keyboard.press( 'KeyE' );
	await expect( ana.message ).toHaveText( 'You watch domino table 2. Press E to stand up.' );
	await expect( ana.hall ).toHaveAttribute( 'data-seated', 'dominoes-1' );
	await expect( seen( bob, 'ana' ) ).toHaveText( `ana_${ stamp }: sits at domino table 2` );
	await expect( seen( bob, 'ana' ) ).toHaveAttribute( 'data-pose', 'sit' );
	const play = ( who ) => who.page.locator( '[data-room-play]' );
	await expect( play( ana ) ).toBeHidden();
	await ana.page.screenshot( { path: testInfo.outputPath( 'ana-watches.png' ) } );
	await ana.page.keyboard.press( 'KeyE' );
	await expect( ana.hall ).not.toHaveAttribute( 'data-seated' );

	// Round the corner to a player's chair: the table is free, so she sets its password, the set and the points.
	await sidestep( ana, 'KeyA', ( z ) => z < -5.45 );
	await walkTo( ana, 'Press E to play at domino table 2.' );
	await ana.page.keyboard.press( 'KeyE' );
	await expect( play( ana ) ).toBeVisible();
	await expect( play( ana ).getByRole( 'heading', { name: 'Domino table 2' } ) ).toBeVisible();
	const create = play( ana ).locator( '[data-form="create"]' );
	await expect( create ).toBeVisible();
	await expect( play( ana ).locator( '[data-form="join"]' ) ).toBeHidden();
	await expect( create.getByLabel( 'Room name' ) ).toBeHidden(); // a table's room is fixed
	await create.getByLabel( 'Room password' ).fill( 'our table' );
	await create.getByLabel( 'Dominoes' ).selectOption( '9' );
	await create.getByLabel( /points loses/ ).fill( '150' );
	await create.getByRole( 'button', { name: 'Create the game' } ).click();
	await expect( play( ana ).locator( '[data-turn]' ) ).toHaveText( 'Waiting for the other player: tell them this table\'s password.' );

	// Bob comes to the other player's chair: the table is taken, so he is asked for its password.
	await sidestep( bob, 'KeyD', ( z ) => z > -2.6 );
	await walkTo( bob, 'Press E to play at domino table 2.' );
	await bob.page.keyboard.press( 'KeyE' );
	const join = play( bob ).locator( '[data-form="join"]' );
	await expect( join ).toBeVisible();
	await expect( play( bob ).locator( '[data-form="create"]' ) ).toBeHidden();
	await join.getByLabel( 'Room password' ).fill( 'not it' );
	await join.getByRole( 'button', { name: 'Join the game' } ).click();
	await expect( play( bob ).locator( '[data-status]' ) ).toHaveText( 'Wrong room password' );
	await join.getByLabel( 'Room password' ).fill( 'our table' );
	await join.getByRole( 'button', { name: 'Join the game' } ).click();
	for ( const who of [ ana, bob ] ) {
		await expect( play( who ).locator( '[data-hand] .domino' ) ).toHaveCount( 10 );
		await expect( play( who ).locator( '[data-score]' ) ).toContainText( '150 loses' );
	}
	await bob.page.screenshot( { path: testInfo.outputPath( 'bob-plays-dominoes.png' ) } );

	// Everybody in the hall sees the game on the table, but no hand: only how many dominoes each holds.
	const { tables } = await ( await bob.page.request.get( '/api/dominoes/tables' ) ).json();
	expect( tables[ 1 ].players ).toEqual( [ `ana_${ stamp }`, `bob_${ stamp }` ] );
	expect( [ tables[ 1 ].size, tables[ 1 ].round.hands ] ).toEqual( [ 9, [ 10, 10 ] ] );
	expect( JSON.stringify( tables[ 1 ] ) ).not.toContain( 'hand"' );
	// A page drawn in software at a frame a second hears a new sitter late: up to a few of its heartbeats.
	await expect( seen( ana, 'bob' ) ).toHaveText( `bob_${ stamp }: sits at domino table 2`, { timeout: 90_000 } );

	// Stand up closes the game; the figure stands beside the table again.
	await play( ana ).getByRole( 'button', { name: 'Stand up' } ).click();
	await expect( play( ana ) ).toBeHidden();
	await expect( ana.hall ).not.toHaveAttribute( 'data-seated' );
	expect( [ ...ana.errors, ...bob.errors ].filter( ( error ) => ! /status of 40[34]\b/.test( error ) ) ).toEqual( [] ); // the refused password, and no game at a free table yet
} );

test( 'the game room\'s chess tables: the first player sets the password and the clock, the friend joins, a move is followed by a press of the clock, everybody sees the position and the times', async ( { browser, isMobile }, testInfo ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	test.setTimeout( 480_000 );
	const stamp = `${ testInfo.project.name.replace( /\W/g, '' ) }_${ Date.now() % 100000 }`;
	const [ cara, dan ] = await Promise.all( [ 'cara', 'dan' ].map( ( name ) => player( browser, `${ name }_${ stamp }` ) ) );
	await tableFree( cara, 'chess', 1 );
	for ( const who of [ cara, dan ] ) {
		await openMenu( who.page );
		await who.page.getByRole( 'button', { name: 'Games' } ).click();
	}
	const play = ( who ) => who.page.locator( '[data-room-play]' );

	// Chess table 2 stands to the right of the door: Cara comes to its near player's chair and sets password and clock.
	await sidestep( cara, 'KeyD', ( z ) => z > 0.9 );
	await walkTo( cara, 'Press E to play at chess table 2.' );
	await cara.page.keyboard.press( 'KeyE' );
	await expect( play( cara ).getByRole( 'heading', { name: 'Chess table 2' } ) ).toBeVisible();
	const create = play( cara ).locator( '[data-form="create"]' );
	await expect( create.getByLabel( 'Room name' ) ).toBeHidden();
	await expect( create.getByLabel( 'Clock' ) ).toHaveValue( '10' );
	await create.getByLabel( 'Room password' ).fill( 'our board' );
	await create.getByLabel( 'Clock' ).selectOption( '3' );
	await create.getByLabel( /Seconds added/ ).fill( '2' );
	await create.getByRole( 'button', { name: 'Create the game' } ).click();
	await expect( play( cara ).locator( '[data-turn]' ) ).toHaveText( 'Waiting for the other player: tell them this table\'s password.' );

	// Dan comes round to the other player's chair and joins with the password.
	await sidestep( dan, 'KeyD', ( z ) => z > 4.35 );
	await walkTo( dan, 'Press E to play at chess table 2.' );
	await dan.page.keyboard.press( 'KeyE' );
	const join = play( dan ).locator( '[data-form="join"]' );
	await join.getByLabel( 'Room password' ).fill( 'our board' );
	await join.getByRole( 'button', { name: 'Join the game' } ).click();
	for ( const who of [ cara, dan ] ) {
		await expect( play( who ).locator( '[data-time="you"]' ) ).toHaveText( /^[23]:\d\d$/ );
	}

	// White (drawn by lot) moves, then has to press the clock before Black may move.
	await expect( play( cara ).locator( '[data-turn]' ) ).toHaveText( /^(Your move\.|.+ is thinking\.)$/ );
	const [ white, black ] = ( await play( cara ).locator( '[data-turn]' ).textContent() ) === 'Your move.' ? [ cara, dan ] : [ dan, cara ];
	await white.page.locator( '[data-square="e2"]' ).click();
	await white.page.locator( '[data-square="e4"]' ).click();
	await expect( play( white ).locator( '[data-turn]' ) ).toHaveText( 'Press your clock.' );
	await expect( play( black ).locator( '[data-turn]' ) ).toHaveText( /has to press their clock\.$/ );
	await play( white ).getByRole( 'button', { name: 'Press the clock' } ).click();
	await expect( play( black ).locator( '[data-turn]' ) ).toHaveText( 'Your move.' );
	await expect( play( white ).getByRole( 'button', { name: 'Press the clock' } ) ).toBeHidden();
	await black.page.screenshot( { path: testInfo.outputPath( 'black-on-the-clock.png' ) } );

	// Everybody in the hall sees the position and both clocks: the server's clock, not the page's.
	const { tables } = await ( await cara.page.request.get( '/api/chess/tables' ) ).json();
	expect( [ tables[ 1 ].board[ 28 ], tables[ 1 ].board[ 12 ], tables[ 1 ].last, tables[ 1 ].clock.running ] ).toEqual( [ 'P', '.', [ 'e2', 'e4' ], 'b' ] );
	expect( tables[ 1 ].clock.left.w ).toBeGreaterThan( 120_000 );
	expect( tables[ 1 ].clock.left.w ).toBeLessThanOrEqual( 182_000 );
	const refused = await black.page.request.post( '/api/chess/act', { data: { room: 'hall:1', action: 'press', move: '' } } );
	expect( refused.status(), 'no press before one\'s own move' ).toBe( 409 );

	await play( cara ).getByRole( 'button', { name: 'Stand up' } ).click();
	await expect( play( cara ) ).toBeHidden();
	expect( [ ...cara.errors, ...dan.errors ].filter( ( error ) => ! /status of 40[34]\b/.test( error ) ) ).toEqual( [] ); // no game at a free table yet
} );
