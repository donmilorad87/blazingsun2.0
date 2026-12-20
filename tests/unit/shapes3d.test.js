import { test } from 'node:test';
import assert from 'node:assert/strict';
import { multiply, placement, turned } from '../../src/space/shapes3d.js';

const near = ( a, b ) => a.every( ( value, index ) => Math.abs( value - b[ index ] ) < 1e-9 );
const through = ( matrix, [ x, y, z ] ) => [ 0, 1, 2 ].map( ( row ) => matrix[ row ] * x + matrix[ 4 + row ] * y + matrix[ 8 + row ] * z + matrix[ 12 + row ] );

test( 'a shape placed in a scene: larger, turned as turned() turns, moved; and a point of the scene back in its measures', () => {
	const place = placement( { at: [ 8, 0.98, -6 ], scale: 0.41, yaw: 0.7 } );
	const point = [ 1.2, 0.3, -0.4 ];
	const expected = turned( point, 0.7 ).map( ( value, axis ) => value * 0.41 + [ 8, 0.98, -6 ][ axis ] );
	assert.ok( near( through( place.matrix, point ), expected ) );
	assert.ok( near( place.local( expected ), point ) );
	// As a part of a camera's matrix it is the same point.
	const moved = multiply( placement( { at: [ 1, 2, 3 ] } ).matrix, place.matrix );
	assert.ok( near( through( moved, point ), expected.map( ( value, axis ) => value + [ 1, 2, 3 ][ axis ] ) ) );
} );

test( 'a leant shape has its -z side up before it is turned; a point of it can be the one that is placed', () => {
	const place = placement( { at: [ 0, 1, 0 ], yaw: Math.PI / 2, lean: 0.3 } );
	// Its -z axis rises by sin(lean); turned a quarter, its +x points along +z and its +z along -x.
	assert.ok( near( through( place.matrix, [ 0, 0, -1 ] ), [ Math.cos( 0.3 ), 1 + Math.sin( 0.3 ), 0 ] ) );
	assert.ok( near( through( place.matrix, [ 1, 0, 0 ] ), [ 0, 1, 1 ] ) );
	for ( const point of [ [ 0.5, -2, 3 ], [ 0, 0, 0 ] ] ) {
		assert.ok( near( place.local( through( place.matrix, point ) ), point ) );
	}
	const board = placement( { at: [ 5, 1, -2 ], of: [ 0, -0.4, 0 ], scale: 0.2, yaw: 1.1, lean: 0.19 } );
	assert.ok( near( through( board.matrix, [ 0, -0.4, 0 ] ), [ 5, 1, -2 ] ) );
	assert.ok( near( board.local( [ 5, 1, -2 ] ), [ 0, -0.4, 0 ] ) );
} );

test( 'a shape turned in its own plane before it is leant: a quarter lays its +x down the slope and its +z across it', () => {
	const flat = placement( { at: [ 0, 1, 0 ], lean: 0.3 } );
	const turnedOnIt = placement( { at: [ 0, 1, 0 ], lean: 0.3, turn: Math.PI / 2 } );
	assert.ok( near( through( turnedOnIt.matrix, [ 1, 0, 0 ] ), through( flat.matrix, [ 0, 0, 1 ] ) ) );
	assert.ok( near( through( turnedOnIt.matrix, [ 0, 0, 1 ] ), through( flat.matrix, [ -1, 0, 0 ] ) ) );
	assert.ok( near( through( turnedOnIt.matrix, [ 0, 1, 0 ] ), through( flat.matrix, [ 0, 1, 0 ] ) ), 'it lies on the same slope' );
	assert.ok( near( turnedOnIt.local( through( turnedOnIt.matrix, [ 0.5, -2, 3 ] ) ), [ 0.5, -2, 3 ] ) );
	// Not turned, it is placed exactly as before.
	assert.deepEqual( placement( { at: [ 5, 1, -2 ], scale: 0.2, yaw: 1.1, lean: 0.19, turn: 0 } ).matrix, placement( { at: [ 5, 1, -2 ], scale: 0.2, yaw: 1.1, lean: 0.19 } ).matrix );
} );
