// The hall of roulettes (/games/roulette-room/): a whole page of its own with a 3D hall drawn in WebGL (src/room).
import { test, expect as baseExpect } from '@playwright/test';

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
	await expect( views.first() ).toHaveAttribute( 'aria-pressed', 'true' );
	await page.getByRole( 'link', { name: '← All games' } ).focus();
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
