import { test, expect } from '@playwright/test';

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.goto( '/' );
	await page.waitForFunction( () => document.documentElement.dataset.orb === 'idle' );
} );

const look = ( locator ) => locator.evaluate( ( el ) => {
	const style = getComputedStyle( el );
	const rect = el.getBoundingClientRect();
	return {
		background: style.backgroundColor,
		borderColor: style.borderTopColor,
		borderWidth: style.borderTopWidth,
		blur: style.backdropFilter,
		texture: style.backgroundImage,
		box: [ rect.left, rect.top, rect.width, rect.height ].map( Math.round ),
	};
} );

// Hover glass: wait until the CSS transition has finished (two identical reads 120ms apart). Hovering can
// scroll the page smoothly first, so a fixed delay is not enough. On a slow machine the transition may not have
// started yet: two reads of the look before the hover are not the hovered one.
const hovered = async ( page, locator ) => {
	const from = await look( locator );
	await locator.hover();
	let previous = null;
	for ( let i = 0; i < 60; i++ ) {
		const current = await look( locator );
		const isHovered = await locator.evaluate( ( el ) => el.matches( ':hover' ) );
		if ( isHovered && previous && JSON.stringify( current ) === JSON.stringify( previous ) && current.background !== from.background ) {
			return current;
		}
		previous = isHovered ? current : null;
		if ( ! isHovered ) {
			await locator.hover(); // the page was still scrolling under the pointer
		}
		await page.waitForTimeout( 120 );
	}
	return previous;
};

// The items are textured and see-through: the blur is the menu's glass behind them, not their own.
test( 'language menu items get the same glass hover, without moving', async ( { page } ) => {
	await page.locator( '.lang-picker__current' ).click();
	const item = page.getByRole( 'link', { name: 'Français' } );
	const before = await look( item );
	const after = await hovered( page, item );

	expect( after.background ).not.toBe( before.background );
	expect( after.texture ).not.toBe( 'none' );
	expect( after.texture ).toBe( before.texture );
	expect( await look( page.locator( '.lang-picker__menu' ) ) ).toMatchObject( { blur: expect.stringMatching( /blur\(/ ) } );
	expect( after.box ).toEqual( before.box );

	const navLinkHover = await page.evaluate( () => getComputedStyle( document.documentElement ).getPropertyValue( '--glass-bg-hover' ).trim() );
	expect( navLinkHover ).not.toBe( '' );
} );

test( 'ghost button hover keeps its border colour', async ( { page } ) => {
	const ghost = page.locator( '.hero .btn--ghost' );
	const before = await look( ghost );
	const after = await hovered( page, ghost );

	expect( after.borderColor ).toBe( before.borderColor );
	expect( after.background ).not.toBe( before.background );
	expect( after.blur ).toMatch( /blur\(/ );
} );

test( 'the ghost button and a menu item hover with the same glass', async ( { page } ) => {
	const ghost = await hovered( page, page.locator( '.hero .btn--ghost' ) );
	await page.locator( '.lang-picker__current' ).click();
	const item = await hovered( page, page.getByRole( 'link', { name: 'Français' } ) );

	expect( item.background ).toBe( ghost.background );
	expect( item.texture ).not.toBe( 'none' );
	expect( ghost.texture ).not.toBe( 'none' );
} );

test( 'language dropdown: hovered and active items have the same shape, concentric with the menu, which has its button\'s corners', async ( { page } ) => {
	await page.locator( '.lang-picker__current' ).click();
	const item = page.getByRole( 'link', { name: 'Français' } );
	await item.hover();
	await page.waitForTimeout( 450 );
	const radius = ( locator ) => locator.evaluate( ( el ) => getComputedStyle( el ).borderRadius );
	const hovered = await radius( item );
	expect( await radius( page.locator( '.lang-picker__menu a.is-active' ) ) ).toBe( hovered );
	const menu = page.locator( '.lang-picker__menu' );
	expect( await radius( menu ) ).toBe( await radius( page.locator( '.lang-picker__current' ) ) );
	expect( parseFloat( await radius( menu ) ) ).toBe( parseFloat( hovered ) + await menu.evaluate( ( el ) => parseFloat( getComputedStyle( el ).paddingTop ) ) );
	// The menu hangs under its button by the gap between the header's controls.
	expect( await menu.evaluate( ( el ) => el.getBoundingClientRect().top - el.parentElement.querySelector( 'button' ).getBoundingClientRect().bottom ) ).toBe( 8 );
	expect( await page.locator( '.lang-picker__current' ).evaluate( ( el ) => getComputedStyle( el ).paddingLeft ) ).toBe( '8px' );
} );

test( 'a dropdown starts at its button\'s left edge, or ends at the right end of the controls when it would pass it', async ( { page, isMobile } ) => {
	test.skip( isMobile, 'opened by hovering' );
	await page.goto( '/' );
	/** Where the open menu stands: its left edge against its button's, its right edge against the row's end. */
	const place = async ( dropdown ) => {
		await page.locator( `${ dropdown } button` ).first().hover();
		return page.locator( dropdown ).evaluate( ( box ) => {
			const edges = ( element ) => element.getBoundingClientRect();
			const menu = edges( box.querySelector( '[class$="__list"], [class$="__menu"]' ) );
			return { fromLeft: Math.round( menu.left - edges( box ).left ), fromEnd: Math.round( edges( box.parentElement ).right - menu.right ) };
		} );
	};
	expect( ( await place( '.games-menu' ) ).fromLeft ).toBe( 0 );
	expect( ( await place( '.theme-menu' ) ).fromLeft ).toBe( 0 );
	// The language menu is wider than the room left after its button: it ends where the controls end.
	expect( ( await place( '.lang-picker' ) ).fromEnd ).toBe( 0 );
} );
