// The snow page: the winter scene on canvas, in both themes.
import { test, expect } from '@playwright/test';

/** The scene is drawn with WebGL, shows something, and two pictures of it 400ms apart differ: it moves. */
const movement = async ( page ) => {
	const canvas = page.locator( '#snow' );
	const webgl = await canvas.evaluate( ( element ) => element.getContext( 'webgl' ) !== null );
	const before = await canvas.screenshot();
	await page.waitForTimeout( 400 );
	const after = await canvas.screenshot();
	// A drawn scene does not compress to nearly nothing, as an empty picture does.
	return { webgl, drawn: before.length > 20_000, changed: before.equals( after ) ? 0 : 1 };
};

test( 'the snow scene moves, its gear opens the parameter panel, and leaving the page removes both', async ( { page } ) => {
	test.setTimeout( 150_000 ); // the test waits for the opening to end and the snow to reach its count
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.goto( '/products/' );
	await page.locator( 'main' ).getByRole( 'link', { name: 'Snow', exact: true } ).click();
	await expect( page ).toHaveURL( /\/snow\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Snow' );

	// The opening: an empty sky with the stars coming out first (0.7s), then the moon glides in and the snow
	// starts with it: a few snowflakes at first, then more, until the snowfall is within its count.
	await page.waitForFunction( () => window.snowEngine !== undefined );
	const opening = await page.evaluate( () => ( { time: window.snowEngine.introTime(), flakes: window.snowEngine.snowflakes.length } ) );
	expect( opening.time < 700 ? opening.flakes : 0, 'no snow before the moon comes' ).toBe( 0 );
	await expect.poll( () => page.evaluate( () => window.snowEngine.snowflakes.length ), { timeout: 60_000 } ).toBeGreaterThanOrEqual( 50 );

	const first = await movement( page );
	expect( first.webgl, 'drawn with WebGL' ).toBe( true );
	expect( first.drawn ).toBe( true );
	expect( first.changed ).toBeGreaterThan( 0 );

	await page.getByRole( 'button', { name: 'Toggle between Blazing Sun and White Moon' } ).click();
	expect( ( await movement( page ) ).drawn ).toBe( true );
	expect( await page.locator( '#snow' ).evaluate( ( element ) => element.height ) ).toBe( page.viewportSize().height + 100 );

	// From then on the count of snowflakes on the canvas stays between the two numbers of the "Count" setting
	// (50 and 100), while snowflakes leave at the bottom and new ones come in at the top.
	const counts = await page.evaluate( async () => {
		const seen = [];
		for ( let i = 0; i < 40; i++ ) {
			seen.push( window.snowEngine.snowflakes.length );
			await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
		}
		return seen;
	} );
	expect( Math.min( ...counts ) ).toBeGreaterThanOrEqual( 50 );
	expect( Math.max( ...counts ) ).toBeLessThanOrEqual( 100 );
	const gear = await page.locator( '#snow-settings-mask' ).boundingBox();
	expect( gear.y + gear.height ).toBeLessThanOrEqual( ( await page.locator( '.site-footer' ).boundingBox() ).y );
	await page.locator( '#snow-settings-mask' ).click();
	await expect( page.locator( '#snow-control-panel' ) ).toBeVisible();
	// The panel is the control panel of the whole scene: the snow, the sky, the disco ball and the record player.
	const panel = page.locator( '#snow-control-panel' );
	await expect( panel.locator( 'h2' ) ).toHaveText( /^\S+ Control Panel$/ );
	await expect( panel.locator( '.accordion-header', { hasText: 'Disco Ball' } ) ).toHaveCount( 1 );
	await expect( panel.locator( '.pg[data-key="discoPartyLights"] input[type="checkbox"]' ) ).toBeChecked();
	// A setting of the record player takes effect at once: its size while it is off.
	await panel.locator( '.accordion-header', { hasText: 'Gramophone' } ).click();
	await panel.locator( '.pg[data-key="gramophoneSizeOff"] input' ).fill( '150' );
	await panel.locator( '.pg[data-key="gramophoneSizeOff"] input' ).dispatchEvent( 'change' );
	await expect.poll( async () => Math.round( ( await page.locator( '.snow__sound' ).boundingBox() ).width ) ).toBeLessThanOrEqual( 150 );

	await page.goBack();
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Products' );
	await expect( page.locator( '#snow-control-panel, #snow-settings-mask' ) ).toHaveCount( 0 );
	expect( errors ).toEqual( [] );
} );

test( 'pages with their own sky hide the site sky and its big sun/moon; other pages get them back', async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	const background = page.locator( '.sky, .theme-orb' );
	// Blazing Sun in Space and its slot machine carry the same mark (PageControllerTest); they need a login to open.
	for ( const path of [ '/snow/' ] ) {
		await page.goto( path );
		await expect( page.locator( 'main[data-own-sky]' ), path ).toHaveCount( 1 );
		expect( await background.evaluateAll( ( elements ) => elements.filter( ( element ) => element.getClientRects().length > 0 ).length ), path ).toBe( 0 );
	}
	// In-page, from a page with its own sky to one without, and back.
	await page.goto( '/snow/' );
	await page.locator( '.site-footer a[href$="/terms/"]' ).click();
	await expect( page ).toHaveURL( /\/terms\/$/ );
	await expect( page.locator( '.sky--clouds' ) ).toBeVisible();
	await page.goBack();
	await expect( page.locator( '#snow' ) ).toBeVisible();
	await expect( page.locator( '.sky' ).filter( { visible: true } ) ).toHaveCount( 0 );
} );

test( 'with thousands of stars and snowflakes set in the panel, every one of them is drawn', async ( { page } ) => {
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.addInitScript( () => {
		const settings = { totalStars_0: 12000, totalStars_1: 12000, starAnimationEnabled: true, snowflakeCount_0: 5005, snowflakeCount_1: 10005 };
		Object.entries( settings ).forEach( ( [ key, value ] ) => localStorage.setItem( `snow_${ key }`, value ) );
	} );
	test.setTimeout( 150_000 );
	await page.goto( '/snow/' );
	await expect( page.locator( '#snow-settings-mask' ) ).toBeVisible();
	// Enough of the snow has come in to need more than one batch together with the stars.
	await expect.poll( () => page.evaluate( () => window.snowEngine.snowflakes.length ), { timeout: 60_000 } ).toBeGreaterThanOrEqual( 1000 );

	// The shapes sent to the graphics card in one frame: the sky, every star, every snowflake and the gear.
	const frame = await page.evaluate( () => new Promise( ( resolve ) => {
		const gl = document.getElementById( 'snow' ).getContext( 'webgl' );
		const drawArrays = gl.drawArrays.bind( gl );
		let vertices = 0;
		gl.drawArrays = ( mode, first, count ) => {
			vertices += count;
			drawArrays( mode, first, count );
		};
		requestAnimationFrame( () => {
			vertices = 0;
			requestAnimationFrame( () => resolve( { quads: vertices / 6, stars: window.snowEngine.stars.length, flakes: window.snowEngine.snowflakes.length } ) );
		} );
	} ) );
	expect( frame.flakes ).toBeGreaterThanOrEqual( 1000 );
	expect( frame.stars ).toBeGreaterThanOrEqual( 12000 );
	expect( frame.quads ).toBeGreaterThanOrEqual( frame.stars + frame.flakes + 2 );
	expect( errors ).toEqual( [] );
} );

test( 'the record player: its button turns the record, the needle put on the record plays the song from there', async ( { page } ) => {
	test.setTimeout( 240_000 ); // the ball's way down and up is slow without a graphics card
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	// No sound file in the test (it is not in the repository): playing is counted, not heard.
	await page.addInitScript( () => {
		window.plays = 0;
		HTMLMediaElement.prototype.play = function () {
			window.plays++;
			return Promise.resolve();
		};
		Object.defineProperty( HTMLMediaElement.prototype, 'duration', { get: () => 100 } ); // a song of 100 seconds
	} );
	await page.goto( '/snow/' );
	const player = page.getByRole( 'group', { name: 'Record player' } );
	const power = player.getByRole( 'button', { name: 'Turn the record' } );
	// Where the arm stands, in degrees, as the script has set it (the picture follows with a short glide).
	// Asked with patience: without a graphics card the falling snow keeps the page busy, and one answer can take seconds.
	const armAngle = () => player.evaluate( ( element ) => Math.round( Number( element.style.getPropertyValue( '--arm' ) ) ) );
	// A point on the arm, 0.6 of the way from its pivot, when the arm stands at an angle; in window px.
	const onArm = async ( degrees ) => {
		const box = await player.boundingBox();
		const direction = ( degrees + 90 ) * Math.PI / 180;
		return [ box.x + ( 16 + 66 + Math.cos( direction ) * 20 ) / 136 * box.width, box.y + ( 16 + Math.sin( direction ) * 20 ) / 80 * box.height ];
	};
	const plays = () => page.evaluate( () => window.plays );

	// At rest: no music, the arm off the record. The button turns the record, still without music.
	await expect.poll( armAngle, { timeout: 30_000 } ).toBe( -10 );
	// The knob alone does nothing: the master switch is off. With both on, the record turns.
	const master = player.getByRole( 'button', { name: 'Power' } );
	await power.click();
	await expect( power ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( player ).not.toHaveClass( /snow__sound--turning/ );
	await master.click();
	await expect( master ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( player ).toHaveClass( /snow__sound--on.*snow__sound--turning/ ); // on: large, and with the knob: turning
	await expect( player.getByRole( 'slider', { name: 'Volume' } ) ).toHaveValue( '80' );
	// Turned on, the player grows: wait until it has its size (two looks, the same width).
	const grown = async () => {
		const first = ( await player.boundingBox() ).width;
		await page.waitForTimeout( 400 );
		return first > 300 && first === ( await player.boundingBox() ).width;
	};
	await expect.poll( grown, { timeout: 20_000 } ).toBe( true );
	expect( await plays() ).toBe( 0 );
	expect( await page.evaluate( () => window.snowEngine.middleLayer ) ).toBeNull();

	// The arm, dragged to the record's edge: the song plays from its start.
	await page.mouse.move( ...await onArm( -10 ) );
	await page.mouse.down();
	await page.mouse.move( ...await onArm( 0 ), { steps: 3 } );
	await page.mouse.move( ...await onArm( 10.2 ), { steps: 3 } );
	await page.mouse.up();
	await expect.poll( armAngle, { timeout: 30_000 } ).toBe( 10 );
	expect( await plays() ).toBe( 1 );
	await expect( player.getByRole( 'slider', { name: /Needle/ } ) ).toHaveValue( '0' );

	// With the music the disco ball comes down on its chain. It is drawn among the snowflakes: some fall behind it,
	// some in front. Leaving the page takes it away with the scene.
	const ballTop = () => page.evaluate( () => window.snowEngine.middleLayer?.()?.y ?? null );
	await expect.poll( ballTop, { timeout: 45_000 } ).toBeGreaterThan( -20 );
	const sides = () => page.evaluate( () => new Set( window.snowEngine.snowflakes.map( ( flake ) => flake.front ) ).size );
	await expect.poll( sides, { timeout: 20_000 } ).toBe( 2 );

	// The record taken by hand and turned the way it plays: it turns with the hand (and scratches), the music holds
	// meanwhile, and the song is wound forwards: the needle moves in from the edge (10.2 degrees).
	const box = await player.boundingBox();
	await page.mouse.move( box.x + box.width * 0.3, box.y + box.height * 0.75 );
	await page.mouse.down();
	await page.mouse.move( box.x + box.width * 0.25, box.y + box.height * 0.55, { steps: 4 } );
	await expect( player ).toHaveClass( /snow__sound--scratching/ );
	expect( await player.evaluate( ( element ) => Number( element.style.getPropertyValue( '--record' ) ) ) ).toBeGreaterThan( 10 );
	expect( await player.evaluate( ( element ) => Number( element.style.getPropertyValue( '--arm' ) ) ) ).toBeGreaterThan( 10.2 );
	await page.mouse.up();
	await expect( player ).not.toHaveClass( /snow__sound--scratching/ );
	expect( await plays(), 'the music goes on' ).toBe( 2 );

	// The player, dragged by its wood, goes where it is put.
	const before = await player.boundingBox();
	await page.mouse.move( before.x + before.width * 0.5, before.y + before.height * 0.96 );
	await page.mouse.down();
	await page.mouse.move( before.x + before.width * 0.5 + 40, before.y + before.height * 0.96 - 60, { steps: 3 } );
	await page.mouse.up();
	const after = await player.boundingBox();
	expect( Math.round( after.x - before.x ) ).toBe( 40 );
	expect( Math.round( after.y - before.y ) ).toBe( -60 );

	// The equalizer: three round knobs, 0 at seven o'clock (-150°) to 10 at five o'clock (150°), 5 straight up.
	const low = player.getByRole( 'slider', { name: /Low tones/ } );
	await expect( player.getByRole( 'group', { name: 'Equalizer' } ).getByRole( 'slider' ) ).toHaveCount( 3 );
	await expect( low ).toHaveValue( '5' );
	await low.fill( '10' );
	const pointer = () => low.evaluate( ( knob ) => getComputedStyle( knob.nextElementSibling ).rotate );
	expect( await pointer() ).toBe( '150deg' );
	await low.fill( '0' );
	expect( await pointer() ).toBe( '-150deg' );

	// Only at night: the light theme has no disco ball.
	const theme = page.getByRole( 'button', { name: 'Toggle between Blazing Sun and White Moon' } );
	await theme.click();
	await expect.poll( ballTop, { timeout: 30_000 } ).toBeNull();
	await theme.click();
	await expect.poll( ballTop, { timeout: 30_000 } ).not.toBeNull();

	// Further in: further into the song (the slider is the arm for the keyboard). Off the record: the arm rests.
	await player.getByRole( 'slider', { name: /Needle/ } ).fill( '50' );
	await expect.poll( armAngle, { timeout: 30_000 } ).toBe( 23 );
	await player.getByRole( 'slider', { name: /Needle/ } ).fill( '-1' );
	await expect.poll( armAngle, { timeout: 30_000 } ).toBe( -10 );
	// Back on the record, then the master switch off: the music stops and the disco ball goes back up.
	await player.getByRole( 'slider', { name: /Needle/ } ).fill( '20' );
	await expect.poll( ballTop, { timeout: 45_000 } ).toBeGreaterThan( -20 );
	await master.click();
	await expect( master ).toHaveAttribute( 'aria-pressed', 'false' );
	await expect( player ).not.toHaveClass( /snow__sound--turning/ );
	await expect.poll( ballTop, { timeout: 45_000 } ).toBeNull();

	await page.locator( '.site-footer a[href$="/terms/"]' ).click();
	await expect( page ).toHaveURL( /\/terms\/$/ );
	expect( await page.evaluate( () => window.snowEngine ) ).toBeUndefined();
} );

test( 'without WebGL the disco ball is drawn with the 2D canvas, and comes down with the music', async ( { page } ) => {
	test.setTimeout( 120_000 );
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.addInitScript( () => {
		// A browser whose GPU is off: no WebGL of any kind.
		const own = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function ( kind, ...rest ) {
			return /webgl/.test( kind ) ? null : own.call( this, kind, ...rest );
		};
		HTMLMediaElement.prototype.play = () => Promise.resolve();
	} );
	await page.goto( '/snow/' );
	const player = page.getByRole( 'group', { name: 'Record player' } );
	await player.getByRole( 'button', { name: 'Turn the record' } ).click();
	await player.getByRole( 'button', { name: 'Power' } ).click();
	await player.getByRole( 'slider', { name: /Needle/ } ).fill( '5' );
	const ballTop = () => page.evaluate( () => window.snowEngine.middleLayer?.()?.y ?? null );
	await expect.poll( ballTop, { timeout: 45_000 } ).toBeGreaterThan( -20 );
	// The ball's own picture has its mirrors in the middle, under the chain; the scene shows it among the snowflakes.
	const painted = () => page.evaluate( () => {
		const layer = window.snowEngine.middleLayer();
		const ball = layer.source.getContext( '2d' ).getImageData( layer.source.width / 2, layer.source.height * 0.31, 1, 1 ).data[ 3 ];
		const scene = document.querySelector( '#snow' ).getContext( '2d' );
		const centre = scene.getImageData( Math.round( layer.x + layer.width / 2 ), Math.round( layer.y + layer.height * 0.31 ), 1, 1 ).data;
		return [ ball, centre[ 0 ] + centre[ 1 ] + centre[ 2 ] > 60 ];
	} );
	await expect.poll( painted, { timeout: 20_000 } ).toEqual( [ 255, true ] );
} );
