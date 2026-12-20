import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ZOOM, PictureZoom } from '../../src/room/roomZoom.js';

const near = ( a, b, epsilon = 1e-9 ) => Math.abs( a - b ) < epsilon;
// Where a point of the unzoomed picture (-1 to 1) is shown, in the pixels of a 400 × 800 picture.
const shownPx = ( zoom, [ x, y ] ) => [ ( zoom.scale * x + zoom.x + 1 ) / 2 * 400, ( 1 - ( zoom.scale * y + zoom.y ) ) / 2 * 800 ];
const made = () => Object.assign( new PictureZoom(), { width: 400, height: 800 } );

test( 'unzoomed, the picture is shown as it is', () => {
	const zoom = made();
	assert.equal( zoom.zoomed, false );
	assert.deepEqual( zoom.unzoom( 0.3, -0.4 ), [ 0.3, -0.4 ] );
} );

test( 'zooming at a point keeps what is under it there, and unzoom finds it again', () => {
	const zoom = made();
	const under = zoom.unzoom( ...zoom.ndc( 300, 200 ) );
	zoom.zoomAt( 300, 200, 2 );
	assert.equal( zoom.scale, 2 );
	const [ x, y ] = shownPx( zoom, under );
	assert.ok( near( x, 300 ) && near( y, 200 ), `the point stays under the pointer: ${ x }, ${ y }` );
	const again = zoom.unzoom( ...zoom.ndc( 300, 200 ) );
	assert.ok( near( again[ 0 ], under[ 0 ] ) && near( again[ 1 ], under[ 1 ] ) );
} );

test( 'the zoom stays between the fit (1x) and 3x, and the picture always covers the view', () => {
	const zoom = made();
	zoom.zoomAt( 0, 0, 100 );
	assert.equal( zoom.scale, MAX_ZOOM );
	assert.equal( MAX_ZOOM, 3 );
	// At the corner: the picture's corner stays in the view's corner, never inside it.
	assert.ok( near( zoom.x, 2 ) && near( zoom.y, -2 ) );
	zoom.panBy( 5000, -5000 );
	assert.ok( zoom.x <= 2 && zoom.y >= -2 );
	zoom.zoomAt( 200, 400, 0.01 );
	assert.equal( zoom.scale, 1 );
	assert.equal( zoom.zoomed, false );
	assert.ok( near( zoom.x, 0 ) && near( zoom.y, 0 ), 'back at the fit, nothing is moved' );
	zoom.zoomAt( 200, 400, Number.NaN );
	zoom.zoomAt( Number.NaN, 400, 2 );
	assert.equal( zoom.scale, 1, 'nonsense changes nothing' );
} );

test( 'a drag moves a zoomed picture with the finger; reset is the fit', () => {
	const zoom = made();
	zoom.zoomAt( 200, 400, 2 );
	const before = shownPx( zoom, [ 0.1, 0.1 ] );
	zoom.panBy( 30, -20 );
	const after = shownPx( zoom, [ 0.1, 0.1 ] );
	assert.ok( near( after[ 0 ] - before[ 0 ], 30 ) && near( after[ 1 ] - before[ 1 ], -20 ) );
	zoom.reset();
	assert.deepEqual( [ zoom.scale, zoom.x, zoom.y ], [ 1, 0, 0 ] );
} );

test( 'two fingers pinch round their middle; one finger drags only a zoomed picture; a gesture is never a tap', () => {
	const zoom = made();
	zoom.press( 1, 100, 400 );
	assert.equal( zoom.drag( 1, 150, 400 ), false, 'one finger on the fit picture: the hall looks round' );
	zoom.press( 2, 300, 400 );
	assert.equal( zoom.holds, true );
	const under = zoom.unzoom( ...zoom.ndc( 225, 400 ) ); // the fingers' middle: 150 and 300 px
	assert.equal( zoom.drag( 1, 50, 400 ), true ); // they spread from 150 to 250 px apart, their middle at 175
	assert.ok( near( zoom.scale, 1.6667, 1e-4 ) );
	const [ x ] = shownPx( zoom, under );
	assert.ok( near( x, 175 ), `what was in the middle moved with it: ${ x }` );
	zoom.release( 2 );
	assert.equal( zoom.drag( 1, 60, 410 ), true, 'one finger left drags the zoomed picture' );
	zoom.release( 1 );
	assert.equal( zoom.tapped, false, 'the pinch was no tap' );
	zoom.press( 3, 200, 300 );
	zoom.release( 3 );
	assert.equal( zoom.tapped, true, 'a press that went nowhere is' );
	zoom.press( 4, 200, 300 );
	zoom.drag( 4, 240, 300 );
	zoom.release( 4 );
	assert.equal( zoom.tapped, false, 'a drag is not' );
	assert.equal( zoom.drag( 9, 1, 1 ), false, 'a pointer it never saw pressed' );
} );
