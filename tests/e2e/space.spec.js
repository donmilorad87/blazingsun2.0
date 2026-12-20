// Blazing Sun in Space: /space/ (the crawl and the sky, for fun), the product's own page in a frame behind the site's
// header and footer, and its games (/games/slot/, /games/roulette/): whole pages without the site around them, with
// only the game's own stylesheet and script, played with the site's account and its credits.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test, expect as baseExpect } from '@playwright/test';

// The WebGL sky is drawn in software here: with other tests running beside it a page can take well over 5s.
const expect = baseExpect.configure( { timeout: 30_000 } );

// The E2E server has no SMTP: it writes each e-mail to this folder (scripts/e2e-server.sh), named by the recipient's hash.
const MAIL_DIR = 'server/storage/e2e-mail';
const PASSWORD = 'Correct horse battery 1!';
const GIFT = 100_000;

/** Registers, activates and logs in a new account through the API; the page shares its session cookie. */
async function logIn( page, username ) {
	const email = `${ username }@example.test`;
	const post = async ( action, data ) => expect( ( await page.request.post( `/api/account/${ action }`, { data } ) ).ok(), action ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true, age: true } );
	const prefix = createHash( 'sha256' ).update( email ).digest( 'hex' );
	const mail = readdirSync( MAIL_DIR ).filter( ( name ) => name.startsWith( prefix ) ).sort().at( -1 );
	const token = readFileSync( `${ MAIL_DIR }/${ mail }`, 'utf8' ).match( /activate=([0-9a-f]{64})/ )[ 1 ];
	await post( 'activate', { token } );
	await post( 'login', { username, password: PASSWORD } );
}

/**
 * Waits for the 3D table's first picture: the page takes its loading screen away once it is drawn (roulette-2.js).
 * In the software-drawn browser that first picture costs a page tens of seconds under load (the later ones well under
 * one), so every table a test opens is one of them: the tests open as few as they can. It is waited for before any
 * other check of the table: while the table is built the page answers nothing, and a short check times out meanwhile.
 */
function firstPicture( page ) {
	return expect( page.locator( '.roulette-loading:not(.roulette-loading--done)' ) ).toHaveCount( 0, { timeout: 240_000 } );
}

test( 'visitors see the slot machine; playing sends them to the login page, which leads back', async ( { page } ) => {
	test.setTimeout( 120_000 );
	await page.goto( '/games/slot/' );
	// It shows what a new account starts with.
	await expect( page.locator( '#slotMachineRoot #credits' ) ).toHaveText( String( GIFT ) );
	await expect( page ).toHaveURL( /\/games\/slot\/$/ );
	// The game is the whole page: nothing of the site around it, and only the game's own stylesheet and script.
	await expect( page.locator( '.site-header, .site-footer, .sky, .theme-orb, .back-to-top, iframe' ) ).toHaveCount( 0 );
	expect( await page.evaluate( () => [ ...document.querySelectorAll( 'script[src]' ) ].map( ( script ) => script.src.match( /assets\/(.+)-[\w-]{8}\.js$/ )?.[ 1 ] ) ), 'the game\'s script and no other (not the site\'s bundle)' ).toEqual( [ 'space-slot-machine' ] );
	// The way back to the list of games; the address without the closing slash leads to the one with it.
	await expect( page.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '../' );
	expect( ( await page.request.get( '/sr/games/slot', { maxRedirects: 0 } ) ).headers().location ).toBe( '/sr/games/slot/' );
	const play = async ( action ) => page.request.post( '/api/space/games/slot-machine', { data: { action } } );
	expect( ( await play( 'slot_spin' ) ).status() ).toBe( 401 );
	expect( ( await play( 'slot_minigame' ) ).status() ).toBe( 401 );
	expect( ( await ( await play( 'slot_stats' ) ).json() ).data.total_spins ).toBe( 0 );
	expect( ( await page.request.get( '/api/space/wallet/balance' ) ).status() ).toBe( 401 );
	expect( ( await page.request.get( '/api/space/wallet' ) ).status() ).toBe( 401 );
	expect( ( await page.request.get( '/api/space/page/wallet' ) ).status(), 'the wallet is no document of the product any more' ).toBe( 404 );
	// A refused action of the game (here: asked for by the page itself) takes the whole window to the login page.
	// The page may already be on its way to the login page when the answer comes back: that ends the call here.
	await page.evaluate( () => fetch( '/api/space/games/slot-machine', { method: 'POST', body: '{"action":"slot_spin"}' } ) ).catch( () => {} );
	await expect( page ).toHaveURL( /\/login\/\?next=\/games\/slot\/$/ );
} );

test( '/space/ is always dark: its own stars under the site\'s clouds, no theme switch, and the saved theme is back on the next page', async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	// A visitor who chose the light theme.
	await page.addInitScript( () => localStorage.setItem( 'blazing-theme', 'light' ) );
	await page.goto( '/space/' );
	const frame = page.frameLocator( 'iframe.space__frame' );
	await frame.locator( '#swSkip' ).click();
	// The frame's own stars with the site's clouds over them; the sun above the heading is the product's.
	await expect( page.locator( 'html' ) ).not.toHaveClass( /\blight\b/ );
	await expect( frame.locator( 'html' ) ).not.toHaveClass( /\blight\b/ );
	await expect( frame.locator( '#space' ) ).toBeVisible();
	await expect( page.locator( '.sky--stars' ) ).toBeHidden();
	await expect( page.locator( '.sky--clouds' ) ).toBeVisible();
	await expect( frame.locator( '.org-header__logo' ) ).toHaveAttribute( 'alt', 'Blazing Sun logo' );
	await expect( page.locator( '.theme-orb' ).filter( { visible: true } ) ).toHaveCount( 0 );
	// The page has no light design: no switch to it.
	await expect( page.getByRole( 'button', { name: 'Toggle between Blazing Sun and White Moon' } ) ).toBeHidden();

	// The theme the visitor chose is kept, and is back on another page.
	await page.goto( '/products/' );
	await expect( page.locator( 'html' ) ).toHaveClass( /\blight\b/ );
	await expect( page.getByRole( 'button', { name: 'Toggle between Blazing Sun and White Moon' } ) ).toBeVisible();
} );

test( '/space/ is open to visitors: the crawl and the product\'s page, without an account', async ( { page } ) => {
	test.setTimeout( 120_000 );
	await page.goto( '/space/' );
	await expect( page ).toHaveURL( /\/space\/$/ );
	const frame = page.frameLocator( 'iframe.space__frame' );
	await frame.locator( '#swSkip' ).click();
	await expect( frame.locator( '.org-header__title' ) ).toHaveText( 'BLAZING SUN' );
} );

test( 'the roulette is played as its own page with the credits of the account', async ( { page }, testInfo ) => {
	test.setTimeout( 120_000 );
	// The flat table: this is about the account, not the 3D scene (slow to draw without a graphics card).
	await page.addInitScript( () => window.localStorage.setItem( 'roulette-view', '2d' ) );
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	// A visitor sees the game with what a new account starts with; its first action leads to the login page.
	await page.goto( '/games/roulette/american/' );
	const visitor = page.locator( 'mini-roulette-table' );
	await expect( visitor ).toHaveAttribute( 'data-credits', String( GIFT ) );
	await visitor.evaluate( ( element ) => element.handleAddCredits() );
	await expect( page ).toHaveURL( /\/login\/\?next=\/games\/roulette\/american\/$/ );
	// The game's page posts form fields, as it did to WordPress.
	const play = async ( form ) => ( await page.request.post( '/api/space/games/roulette', { form } ) ).json();
	expect( await play( { action: 'bonusfinder_mini_games_spin' } ) ).toEqual( { success: false, data: { message: 'Please log in' } } );

	await logIn( page, `roulette_${ testInfo.project.name }_${ Date.now() % 100000 }` );
	await page.goto( '/games/roulette/american/' );
	const game = page.locator( 'mini-roulette-table' );
	await expect( game ).toHaveAttribute( 'data-credits', String( GIFT ) );
	// The game drew itself (its own markup is in its shadow root) and its texture comes from this site.
	await expect( game.locator( '#roulette' ) ).toBeAttached();
	expect( ( await page.request.get( '/roulette/wood.jpg' ) ).headers()[ 'content-type' ] ).toBe( 'image/jpeg' );
	// Opened under its API address, the game's document goes to its own.
	await page.goto( '/api/space/page/roulette' );
	await expect( page ).toHaveURL( /\/games\/roulette\/$/ );

	// A spin: red and a sector of three numbers (a chip on each), doubled. The stake is taken, a win is paid.
	const bets = JSON.stringify( [
		{ type: 'color', value: 'red', key: 'color-red', tokens: 1, multiplier: 10 },
		{ type: 'sector', value: 'zeroZone', key: 'sector-zeroZone', tokens: 1, multiplier: 5, targets: [ '0', '2', '14' ] },
	] );
	const placed = await play( { action: 'bonusfinder_mini_games_place_bet', bets, betMultiplier: 2 } );
	expect( placed.data ).toMatchObject( { total: 50, credits: GIFT } );
	const spin = await play( { action: 'bonusfinder_mini_games_spin', bets, betMultiplier: 2 } );
	expect( spin.success ).toBe( true );
	expect( spin.data.credits ).toBe( GIFT - 50 + spin.data.winnings );
	expect( [ 'red', 'black', 'green' ] ).toContain( spin.data.color );
	expect( ( await play( { action: 'bonusfinder_mini_games_spin', bets: '[{"type":"straight","key":"s","tokens":1,"multiplier":10,"targets":["1","2"]}]' } ) ).data.message ).toBe( 'Straight bets require exactly 1 number(s).' );
	expect( ( await play( { action: 'bonusfinder_mini_games_spin', bets: JSON.stringify( Array.from( { length: 300 }, ( _, key ) => ( { type: 'color', value: 'red', key: `k${ key }`, tokens: 16, multiplier: 500 } ) ) ) } ) ).data.message ).toBe( 'Not enough credits to spin.' );

	// The game's button adds credits; its history has both, newest first; the wallet has the same balance.
	const added = await play( { action: 'bonusfinder_mini_games_add_credits', amount: 1000 } );
	expect( added.data.credits ).toBe( spin.data.credits + 1000 );
	expect( ( await play( { action: 'bonusfinder_mini_games_add_credits', amount: 100_001 } ) ).success ).toBe( false );
	const history = await play( { action: 'bonusfinder_mini_games_history', page: 9 } );
	expect( history.data ).toMatchObject( { total: 2, page: 1, total_pages: 1, rows: [ { event_type: 'credit', payout: 1000 }, { event_type: 'game', result_number: spin.data.number, total_stake: 50, payout: spin.data.winnings } ] } );
	expect( ( await ( await page.request.get( '/api/account/session' ) ).json() ).user.credits ).toBe( added.data.credits );

	// The French table: no 00, and Voisins du zéro is the casino's bet of 9 chips.
	const european = { action: 'bonusfinder_mini_games_spin', wheel: 'french', bets: JSON.stringify( [ { type: 'sector', value: 'voisins', key: 'sector-voisins', tokens: 1, multiplier: 10, targets: [ '0' ] } ] ) };
	const euroSpin = await play( european );
	expect( euroSpin.data.credits ).toBe( added.data.credits - 90 + euroSpin.data.winnings );
	expect( euroSpin.data.number ).not.toBe( '00' );
	expect( ( await play( { ...european, bets: '[{"type":"straight","key":"s","tokens":1,"multiplier":10,"targets":["00"]}]' } ) ).data.message ).toBe( 'Invalid target number selected.' );
	// The mini table: 0 to 12 at its own odds; a straight on 7 pays 11 to 1.
	const mini = await play( { action: 'bonusfinder_mini_games_spin', wheel: 'mini', bets: '[{"type":"straight","key":"s","tokens":1,"multiplier":10,"targets":["7"]}]' } );
	expect( Number( mini.data.number ) ).toBeLessThanOrEqual( 12 );
	expect( mini.data.winnings ).toBe( mini.data.number === '7' ? 120 : 0 );
	expect( errors ).toEqual( [] );
} );

test( 'the flat roulette has the same bars, and its Options bring the 3D table back with the chips on it', async ( { page }, testInfo ) => {
	test.skip( ! testInfo.project.name.startsWith( 'desktop' ), 'once is enough: the bars are the same on every screen' );
	test.setTimeout( 360_000 ); // the 3D table it goes back to is drawn in software here
	await page.setViewportSize( { width: 1440, height: 900 } );
	await page.addInitScript( () => {
		if ( ! window.sessionStorage.getItem( 'flat-once' ) ) {
			window.sessionStorage.setItem( 'flat-once', '1' );
			window.localStorage.setItem( 'roulette-view', '2d' );
		}
	} );
	await page.goto( '/games/roulette/french/' );
	const game = page.locator( 'mini-roulette-table' );
	const bar = game.getByRole( 'toolbar', { name: 'Chips and bets' } );
	await expect( bar ).toBeVisible();
	await expect( game.locator( '.hud-win-number' ) ).toBeVisible();
	// Flat: the game draws its wheel itself, and its betting table is cut to the table alone.
	expect( await game.locator( '#wheelCanvas' ).evaluate( ( canvas ) => canvas.getContext( '2d' ) !== null ) ).toBe( true );
	await bar.getByRole( 'button', { name: 'Chip of 20', exact: true } ).click();
	expect( await game.evaluate( ( element ) => element.currentChipValue ) ).toBe( 20 );
	// Chips on the table: Voisins du zéro, nine chips of 20.
	const bets = () => game.evaluate( ( element ) => JSON.stringify( element.state.placements.map( ( bet ) => [ bet.key, bet.multiplier ] ) ) );
	await game.evaluate( ( element ) => element.placeRouletteBet( 'voisins' ) );
	const placed = await bets();
	expect( JSON.parse( placed ).length ).toBeGreaterThan( 0 );
	// Options: the 3D table again (the page is drawn anew), with the same chips on the same table.
	await game.locator( '.hud-options summary' ).click();
	await Promise.all( [ page.waitForEvent( 'load' ), game.getByRole( 'button', { name: '3D table' } ).click() ] );
	await firstPicture( page );
	expect( await page.locator( 'mini-roulette-table #wheelCanvas' ).evaluate( ( canvas ) => canvas.getContext( '2d' ) ) ).toBeNull();
	expect( await page.evaluate( () => window.localStorage.getItem( 'roulette-view' ) ) ).toBe( '3d' );
	await expect.poll( bets, { timeout: 60_000 } ).toBe( placed );
	expect( await game.evaluate( ( element ) => element.currentChipValue ) ).toBe( 20 );
} );

// The three 3D wheels are drawn in software here: side by side they starve each other past their timeouts, so they
// run one after another (in one worker; a failure does not skip the others).
test.describe( 'roulette in 3D', () => {
	test.describe.configure( { mode: 'default' } );

	test( 'on a narrow screen the table is its wheel in 3D over the game\'s own board: the same game, account and API', async ( { page } ) => {
		test.setTimeout( 240_000 ); // the whole spin is drawn in software here, beside other tests
		const errors = [];
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await page.setViewportSize( { width: 900, height: 900 } );
		await page.goto( '/games/roulette/american/' );
		await firstPicture( page ); // before anything is asked of the table: its building blocks the page
		const game = page.locator( 'mini-roulette-table' );
		await expect( game ).toHaveAttribute( 'data-ajax-url', '/api/space/games/roulette' );
		const wheel = game.locator( '#wheelCanvas' );
		await expect( wheel ).toBeVisible();
		// The canvas on the page is the 3D one (WebGL, wider than high); the game's flat drawing is its texture.
		expect( await wheel.evaluate( ( canvas ) => [ canvas.getContext( '2d' ), canvas.clientWidth > canvas.clientHeight ] ) ).toEqual( [ null, true ] );
		// Something was drawn: the middle of the view is the lit wheel, not the empty room.
		const lit = await wheel.evaluate( ( canvas, element ) => {
			element.renderCanvasWheel();
			const copy = Object.assign( document.createElement( 'canvas' ), { width: canvas.width, height: canvas.height } ).getContext( '2d' );
			copy.drawImage( canvas, 0, 0 );
			return copy.getImageData( canvas.width / 2, canvas.height / 2, 1, 1 ).data[ 3 ];
		}, await game.elementHandle() );
		expect( lit ).toBe( 255 );
		// The ball is thrown (BallPhysics.js) and comes to rest in the pocket of the number the server drew.
		expect( await game.evaluate( async ( element ) => {
			await element.animateWheel( '17' );
			const slice = Math.PI * 2 / 38;
			const pocket = Math.floor( ( ( element.ballAngleOffset + Math.PI / 2 ) / slice % 38 + 38 ) % 38 );
			return [ element.ballLanded, element.wheelOrder[ pocket ] ];
		} ) ).toEqual( [ true, '17' ] ); // (it may have dropped through the trapdoor by now: frames are slow here)
		// The same bars as on a wide screen: the info bar over the wheel, the controls held at the bottom; the game's
		// own info panel gives way to them.
		await expect( game.locator( '.hud-info' ) ).toBeVisible();
		await expect( game.getByRole( 'toolbar', { name: 'Chips and bets' } ) ).toBeInViewport();
		await expect( game.locator( 'canvas.info-panel' ) ).toBeHidden();
		// Playing needs the account.
		await game.evaluate( ( element ) => element.handleAddCredits() );
		await expect( page ).toHaveURL( /\/login\/\?next=\/games\/roulette\/american\/$/ );
		expect( errors ).toEqual( [] );
	} );


	test( 'the table is one 3D scene: the wheel and the betting table on the same felt, bet on where it is clicked', async ( { page }, testInfo ) => {
		test.skip( ! testInfo.project.name.startsWith( 'desktop' ), 'one table on wide screens only; narrow ones have the page of Roulette 2' );
		test.setTimeout( 360_000 ); // the scene is drawn in software here (the felt and the table are shaded per pixel), beside other tests
		const errors = [];
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await page.setViewportSize( { width: 1100, height: 700 } ); // wide enough for one table, and fewer pixels to draw in software
		await page.goto( '/games/roulette/american/' );
		await firstPicture( page ); // before anything is asked of the table: its building blocks the page
		const game = page.locator( 'mini-roulette-table' );
		await expect( game ).toHaveAttribute( 'data-ajax-url', '/api/space/games/roulette' );
		const scene = game.locator( '#wheelCanvas' );
		await expect( scene ).toBeVisible();
		// The American table: 0 and 00 on a wheel of 38 pockets, and the racetrack's zone round the 00.
		expect( await game.evaluate( ( element ) => [ element.wheelOrder.length, element.wheel3d.slots, element.getRouletteZone( 200, 380 ) ] ) ).toEqual( [ 38, 38, 'doubleZero' ] );
		// The game's own table is not shown; the scene is as wide as the window.
		await expect( game.locator( '#rouletteBoard' ) ).toBeHidden();
		expect( await scene.evaluate( ( canvas ) => canvas.clientWidth ) ).toBe( 1100 );
		// A click on the scene where number 17 lies on the felt is a bet on 17. The place is looked for on the right
		// half of the scene, where the betting table lies, with the game's own geometry.
		const placed = await game.evaluate( ( element ) => {
			const canvas = element.shadowRoot.querySelector( '#wheelCanvas' );
			const box = canvas.getBoundingClientRect();
			const table = element.rouletteCanvas;
			for ( let y = box.top; y < box.bottom; y += 6 ) {
				for ( let x = box.left + box.width * 0.4; x < box.right; x += 6 ) {
					const hit = element.wheel3d.pick( x, y );
					const cell = hit && element.getBoardCell( hit.u * table.width, hit.v * table.height );
					if ( cell && JSON.stringify( cell.targets ?? cell.numbers ?? [ cell.value ?? cell.number ] ) === '["17"]' ) {
						const before = element.state.placements.length;
						canvas.dispatchEvent( new MouseEvent( 'click', { clientX: x + 4, clientY: y + 4, bubbles: true } ) );
						const bet = element.state.placements.at( -1 );
						return [ element.state.placements.length - before, bet?.targets?.map( String ), x > box.left + box.width / 2, element.tableChips.map( ( chip ) => chip.layers.length ) ];
					}
				}
			}
			return 'number 17 is not on the scene';
		} );
		// The chip stands on the 3D table.
		expect( placed ).toEqual( [ 1, [ '17' ], true, [ 1 ] ] );
		// Above the table: the bet on it, and no winning number yet, in a tile as tall as the bar.
		await expect( game.locator( '.hud-stat-value' ).nth( 1 ) ).toHaveText( '1' );
		await expect( game.locator( '.hud-win-number' ) ).toHaveText( '–' );
		expect( await game.locator( '.hud-win-number' ).evaluate( ( tile ) => tile.offsetHeight === tile.closest( '.hud-info' ).clientHeight ) ).toBe( true );
		// Under the table, the chips and the game's buttons are real buttons: the chip of 20 is chosen; with a chip on
		// the table Spin can be pressed.
		const bar = game.getByRole( 'toolbar', { name: 'Chips and bets' } );
		const chip = bar.getByRole( 'button', { name: 'Chip of 20', exact: true } );
		await chip.click();
		await expect( chip ).toHaveAttribute( 'aria-pressed', 'true' );
		expect( await game.evaluate( ( element ) => element.currentChipValue ) ).toBe( 20 );
		await expect( bar.getByRole( 'button', { name: 'Spin' } ) ).toBeEnabled();
		await bar.getByRole( 'button', { name: 'x3' } ).click();
		await expect( bar.getByRole( 'button', { name: 'x3' } ) ).toHaveAttribute( 'aria-pressed', 'true' );
		await bar.getByRole( 'button', { name: 'x1' } ).click();
		// A second chip on 17, of the value chosen now, makes the stack two chips high: a 1 under a 20.
		const stack = await game.evaluate( ( element ) => {
			const cell = element.tableChips[ 0 ];
			const box = element.rouletteCanvas.getBoundingClientRect();
			element.handleRouletteClick( { clientX: box.left + cell.u * box.width, clientY: box.top + cell.v * box.height } );
			element.drawRouletteCanvas();
			return [ element.state.placements.map( ( bet ) => bet.multiplier ), element.tableChips.map( ( chip ) => chip.layers.length ), new Set( element.tableChips[ 0 ].layers.map( ( layer ) => layer.u ) ).size ];
		} );
		expect( stack ).toEqual( [ [ 1, 20 ], [ 2 ], 2 ] );
		// The wheel is not where the betting table is.
		expect( await game.evaluate( ( element ) => element.wheel3d.pick( 300, 400 ) ) ).toBeNull();
		// The table is looked at from elsewhere with the arrow keys; 0 brings the first view back.
		const eye = () => game.evaluate( ( element ) => element.wheel3d.view.eye.map( ( value ) => Math.round( value * 100 ) ) );
		const first = await eye();
		await scene.focus();
		await scene.press( 'ArrowRight' );
		expect( ( await eye() )[ 0 ] ).toBeGreaterThan( first[ 0 ] );
		// Dragged far, the camera goes all the way round the table; Shift with the arrows moves along it.
		const box = await scene.boundingBox();
		await page.mouse.move( box.x + box.width - 20, box.y + 40 );
		await page.mouse.down();
		await page.mouse.move( box.x + 20, box.y + 40, { steps: 4 } );
		await page.mouse.up();
		expect( await game.evaluate( ( element ) => [ element.look.turn > Math.PI / 2, element.state.placements.length ] ) ).toEqual( [ true, 2 ] );
		const target = () => game.evaluate( ( element ) => element.scene.target.map( ( value ) => Math.round( value * 100 ) ) );
		const looked = await target();
		await scene.press( 'Shift+ArrowUp' );
		expect( await target() ).not.toEqual( looked );
		await scene.press( '0' );
		expect( await eye() ).toEqual( first );
		expect( await target() ).toEqual( [ 242, -50, 30 ] );
		// The lamp is moved round the table and up with the light panel.
		const lamp = () => game.evaluate( ( element ) => element.scene.lamp.map( ( value ) => Math.round( value ) ) );
		const lit = await lamp();
		// Options, at the right end of the controls, hold the light, the first view, the history and the logs.
		await game.locator( '.hud-options summary' ).click();
		await game.getByLabel( 'Light direction' ).fill( '90' );
		await game.getByLabel( 'Light height' ).fill( '4' );
		expect( await lamp() ).toEqual( [ 2, 4, 6 ] );
		expect( lit ).toEqual( [ 7, 9, -4 ] );
		// Reset view: the camera and the lamp where they started.
		await scene.press( 'Shift+ArrowUp' );
		await game.getByRole( 'button', { name: /Reset the camera/ } ).click();
		expect( [ await eye(), await target(), await lamp() ] ).toEqual( [ first, [ 242, -50, 30 ], lit ] );
		expect( errors ).toEqual( [] );
	} );

	// Each table of the menu in a test of its own: one first picture each (see firstPicture), so none waits on another's.
	/** Opens the menu of tables on a wide screen and from it the table named `name`; the page's errors are kept in `errors`. */
	async function openTable( page, name, errors ) {
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await page.setViewportSize( { width: 1440, height: 900 } );
		await page.goto( '/games/roulette/' );
		await page.getByRole( 'link', { name } ).click();
		await page.waitForURL( /\/games\/roulette\/[a-z-]+\/$/ ); // the table's page, with its own loading screen
		const game = page.locator( 'mini-roulette-table' );
		await firstPicture( page ); // before anything is asked of the table: its building blocks the page
		await expect( game.locator( '#wheelCanvas' ) ).toBeVisible();
		return game;
	}

	test( 'the roulette starts with a menu of tables, and the French table has its own wheel, board and racetrack', async ( { page }, testInfo ) => {
		test.skip( ! testInfo.project.name.startsWith( 'desktop' ), 'the table of Roulette 3, on wide screens' );
		test.setTimeout( 360_000 ); // the scene is drawn in software here (the felt and the table are shaded per pixel), beside other tests
		const errors = [];
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await page.setViewportSize( { width: 1440, height: 900 } );
		await page.goto( '/games/roulette/' );
		const frame = page; // the roulette is the whole page
		await expect( frame.locator( '.site-header, .site-footer, .sky, iframe' ) ).toHaveCount( 0 );
		await expect( frame.getByRole( 'link', { name: '← All games' } ) ).toHaveAttribute( 'href', '../' );
		await expect( frame.locator( '.roulette-menu__choice' ) ).toHaveCount( 4 );
		// The American table is opened by the tests above, the triple zero and mini tables by the tests below.
		await expect( frame.getByRole( 'link', { name: /American roulette/ } ) ).toHaveAttribute( 'href', 'american/' );
		// The loading screen goes once the menu, then the table's first picture, is there.
		const loading = frame.locator( '.roulette-loading:not(.roulette-loading--done)' );
		await expect( loading ).toHaveCount( 0 );
		await frame.getByRole( 'link', { name: /French roulette/ } ).click();
		await expect( page ).toHaveURL( /\/games\/roulette\/french\/$/ );
		const game = frame.locator( 'mini-roulette-table' );
		await firstPicture( page ); // before anything is asked of the table: its building blocks the page
		await expect( game.locator( '#wheelCanvas' ) ).toBeVisible();
		const table = await game.evaluate( ( element ) => {
			// A click in the band of Voisins, on one of its numbers and in the pill of Jeu zéro.
			const zones = [ element.getRouletteZone( 1150, 380 ), element.getRouletteZone( 1050, 270 ), element.getRouletteZone( 1500, 380 ), element.getRouletteZone( 800, 380 ), element.getRouletteZone( 200, 380 ) ];
			element.placeRouletteBet( 'voisins' );
			const bd = element.boardDimensions;
			const zero = element.getBoardCell( bd.startX + 20, bd.y + bd.totalHeight - 20 );
			const four = element.getBoardCell( bd.numbersStartX - bd.gap / 2, bd.y + bd.totalHeight );
			return { slots: element.wheelOrder.length, zones, cost: element.getTotalStake(), zero: zero?.key, four: four?.targets, slices: element.wheel3d.slots };
		} );
		expect( table ).toEqual( { slots: 37, zones: [ 'voisins', 'voisins', 'zero', 'orphelins', 'tiers' ], cost: 9, zero: 'straight-0', four: [ '0', '1', '2', '3' ], slices: 37 } );
		// The ball comes to rest in the pocket of the number the server drew, on the wheel of 37 pockets.
		expect( await game.evaluate( async ( element ) => {
			await element.animateWheel( '26' );
			const slice = Math.PI * 2 / 37;
			const pocket = Math.floor( ( ( element.ballAngleOffset + Math.PI / 2 ) / slice % 37 + 37 ) % 37 );
			// The number is the winner once the wheel stands still, the ball still in its pocket, the trapdoor shut.
			// Spin stays locked until the ball has gone into the wheel.
			return [ element.ballLanded, element.wheelOrder[ pocket ], element.spin.turning, element.ballVisible, element.gate, element.wheelAnimating ];
		} ) ).toEqual( [ true, '26', 0, true, null, true ] );
		// Only then the pocket's doors open and the ball drops through them.
		await expect.poll( () => game.evaluate( ( element ) => element.ballVisible ), { timeout: 60_000 } ).toBe( false );
		expect( await game.evaluate( ( element ) => element.wheelAnimating ) ).toBe( false );
		// Once it is gone into the wheel, the doors are shut again.
		await expect.poll( () => game.evaluate( ( element ) => element.gate ), { timeout: 60_000 } ).toBeNull();
		// The way back to the menu of tables.
		await game.locator( '.hud-options summary' ).click(); // the way back to the tables is in Options
		await game.getByRole( 'link', { name: /Tables/ } ).click();
		await expect( page ).toHaveURL( /\/games\/roulette\/$/ );
		await expect( frame.locator( '.roulette-menu__choice' ) ).toHaveCount( 4 );
		expect( errors ).toEqual( [] );
	} );

	test( 'the triple zero table has its own wheel, board and racetrack', async ( { page }, testInfo ) => {
		test.skip( ! testInfo.project.name.startsWith( 'desktop' ), 'the table of Roulette 3, on wide screens' );
		test.setTimeout( 360_000 ); // the scene is drawn in software here, beside other tests
		const errors = [];
		const game = await openTable( page, /Triple zero roulette/, errors );
		// Three zero cells, the trio below them, the American zones around its zeros.
		expect( await game.evaluate( ( element ) => {
			const trio = element.zeroSpots().find( ( spot ) => spot.key === 'street-0-00-000' );
			return [ element.wheelOrder.length, element.zeroCells().map( ( cell ) => element.getBoardCell( cell.x + cell.w / 2, cell.y + cell.h / 2 ).key ), element.getBoardCell( trio.x, trio.y ).key, element.getRouletteZone( 1850, 380 ), element.wheel3d.slots ];
		} ) ).toEqual( [ 39, [ 'straight-000', 'straight-00', 'straight-0' ], 'street-0-00-000', 'tripleZero', 39 ] );
		expect( errors ).toEqual( [] );
	} );

	test( 'the mini table has its own wheel, board and racetrack', async ( { page }, testInfo ) => {
		test.skip( ! testInfo.project.name.startsWith( 'desktop' ), 'the table of Roulette 3, on wide screens' );
		test.setTimeout( 360_000 ); // the scene is drawn in software here, beside other tests
		const errors = [];
		const game = await openTable( page, /Mini roulette/, errors );
		// A board of four columns, no dozens, a short racetrack with its own zones.
		expect( await game.evaluate( ( element ) => {
			element.placeRouletteBet( 'sun' );
			return [ element.wheelOrder.length, element.boardGrid()[ 0 ], element.getRouletteZone( 660, 1150 ), element.getRouletteZone( 680, 380 ), element.state.placements[ 0 ].targets, element.wheel3d.slots ];
		} ) ).toEqual( [ 13, [ 3, 6, 9, 12 ], 'low', 'sun', [ '8', '9', '2', '7', '1' ], 13 ] );
		expect( errors ).toEqual( [] );
	} );
} );

test( 'the product keeps its own pages inside the site: home, games, slot machine with its mini game, and the wallet', async ( { page }, testInfo ) => {
	test.setTimeout( 240_000 );
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	const username = `space_${ testInfo.project.name }_${ Date.now() % 100000 }`;
	await logIn( page, username );
	// The login form leaves this marker for the header; here the login went through the API.
	await page.addInitScript( ( name ) => window.localStorage.setItem( 'blazing-account', name ), username );

	// Home: the opening crawl first, then the product's page between the site's header and footer; the product has
	// no header, account menu or footer of its own, and its controls stand on the side.
	await page.goto( '/space/' );
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
	await expect( page.locator( '.site-footer' ) ).toContainText( `© 2015 - ${ new Date().getFullYear() }` );
	const frame = page.frameLocator( 'iframe.space__frame' );
	await frame.locator( '#swSkip' ).click();
	await expect( frame.locator( '.org-header__title' ) ).toHaveText( 'BLAZING SUN' );
	await expect( frame.locator( '.space-side > button' ) ).toHaveText( [ 'Space Controlls', 'Opening Crawl' ] );
	await expect( frame.locator( '.footer, .topbar__avatar, .blazing-sun-logo' ) ).toHaveCount( 0 );

	// The sky fills the window, behind the site's header and footer.
	expect( await page.locator( 'iframe.space__frame' ).evaluate( ( element ) => [ element.offsetTop, element.offsetHeight === window.innerHeight ] ) ).toEqual( [ 0, true ] );
	// Logged in, the header has the Games menu (the same control as Products) in place of the sections' links.
	await expect( page.locator( '.site-nav__links' ) ).toBeHidden();
	await page.getByRole( 'button', { name: 'Games' } ).click();
	await expect( page.locator( '#games-menu a' ) ).toHaveText( [ 'All games', 'Slot Machine', 'Roulette', 'Roulette Room', 'Bingo', 'Dominoes', 'Lines', 'Solitaire', 'Mines', 'FreeCell', 'Spider', 'Hearts', 'Chess', 'Jamb' ] );
	await expect( page.locator( '#games-menu a' ).nth( 1 ) ).toHaveAttribute( 'href', '/games/slot/' );
	await page.keyboard.press( 'Escape' );
	// The slot machine is a game of the site (/games/slot/); /space/ is this one page.
	await page.locator( '#games-menu a' ).nth( 1 ).evaluate( ( link ) => link.click() );
	// The machine is its own page, without the site around it.
	await expect( page ).toHaveURL( /\/games\/slot\/$/ );
	await expect( page.locator( '.site-header' ) ).toHaveCount( 0 );
	await expect( page.locator( '#slotMachineRoot #credits' ) ).toHaveText( String( GIFT ) );
	await expect( page.locator( '.space-side > button' ) ).toHaveText( [ 'Space Controlls', 'Win Animation' ] );

	// A spin on the middle row: the answer is the game's own eleven values, the stake is taken, a win is paid.
	const play = async ( data ) => ( await page.request.post( '/api/space/games/slot-machine', { data } ) ).json();
	const spin = await play( { action: 'slot_spin', ulog: 5, nacin: 2, igra: 1, brojLinija: [ 1, 0, 0, 0, 0, 0, 0 ], dzoker: 0, vrednostDzokera: 0, kvote: [ 999999 ] } );
	expect( spin.success ).toBe( true );
	expect( spin.data.result ).toHaveLength( 11 );
	const [ win, balance ] = spin.data.result.slice( 7, 9 );
	expect( balance ).toBe( GIFT - 5 + win );
	expect( await play( { action: 'slot_spin', ulog: 5, nacin: 1, dzoker: 7, vrednostDzokera: 0 } ) ).toEqual( { success: false, message: 'Invalid joker state for current bet' } );
	expect( await play( { action: 'slot_spin', ulog: 1_000_000, nacin: 2 } ) ).toEqual( { success: false, message: 'Insufficient balance' } );
	expect( ( await play( { action: 'slot_stats' } ) ).data ).toMatchObject( { total_spins: 1, total_wagered: 5, total_won: win } );
	expect( ( await play( { action: 'slot_history', page: 1 } ) ).data ).toMatchObject( { total: 1, page: 1, history: [ { total_bet: 5, total_payout: win, reward_mode: 'single', game_mode: 'numbers' } ] } );

	// The mini game: two tickets, twelve numbers drawn, the balance follows.
	const mini = await play( { action: 'slot_minigame', tickets: [ [ 1, 2, 3 ], [ 4 ] ], coin_value: 10 } );
	expect( mini.success ).toBe( true );
	expect( mini.data.drawn_numbers ).toHaveLength( 12 );
	expect( mini.data ).toMatchObject( { total_bet: 40, new_balance: balance - 40 + mini.data.total_payout } );
	expect( ( await play( { action: 'slot_minigame', tickets: [ [ 1 ], [ 1 ] ], coin_value: 10 } ) ).message ).toContain( 'used multiple times' );

	// The wallet is a page of the site (its header and footer, no frame): the shared balance, the history of the
	// credits, and no payments without Stripe keys.
	await page.goto( '/settings/wallet/' );
	await expect( page.locator( '.site-header, .site-footer' ) ).toHaveCount( 2 );
	await expect( page.locator( 'iframe' ) ).toHaveCount( 0 );
	await expect( page.locator( '[data-balance]' ) ).toHaveText( mini.data.new_balance.toLocaleString( 'en-US' ) );
	await expect( page.locator( '[data-no-stripe]' ) ).toHaveText( 'Payments are not set up on this server.' );
	await expect( page.locator( '[data-sandbox]' ) ).toBeHidden(); // the note about Stripe's test cards is for a test key
	await expect( page.locator( '[data-cards] tr' ) ).toHaveText( [ 'No saved cards yet.' ] );
	await expect( page.locator( '[data-history-status]' ) ).toHaveText( 'Showing 1-3 of 3 transactions' );
	await expect( page.locator( '[data-transactions] tr' ).first() ).toContainText( 'Mini game: staked 40' );
	await expect( page.locator( '[data-transactions] tr' ).last() ).toContainText( 'Welcome credits' );
	await expect( page.getByRole( 'button', { name: 'Newer' } ) ).toBeDisabled();
	await expect( page.getByRole( 'button', { name: 'Older' } ) ).toBeDisabled();
	await page.getByRole( 'button', { name: '+500', exact: true } ).click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Stripe is not configured. Check STRIPE_SECRET.' );
	// Back from a cancelled Checkout the address is the page's own again.
	await page.goto( '/settings/wallet/?topup=cancel' );
	await expect( page ).toHaveURL( /\/settings\/wallet\/$/ );
	const hook = await page.request.post( '/api/space/wallet/stripe/webhook', { data: { type: 'checkout.session.completed' } } );
	expect( hook.status() ).toBe( 503 );

	// The same credits everywhere on the site.
	expect( ( await ( await page.request.get( '/api/account/session' ) ).json() ).user.credits ).toBe( mini.data.new_balance );
	await page.locator( '[data-view]' ).getByRole( 'link', { name: 'Play Bingo' } ).click();
	await expect( page ).toHaveURL( /\/games\/bingo\/$/ );
	// The profile's menu in the header logs the account out.
	await page.locator( '[data-account-name]' ).click();
	await page.locator( '#account-menu' ).getByRole( 'link', { name: 'Log out' } ).click();
	await expect( page ).toHaveURL( /\/login\/$/ );
	expect( ( await ( await page.request.get( '/api/account/session' ) ).json() ).user ).toBeNull();
	expect( errors ).toEqual( [] );
} );
