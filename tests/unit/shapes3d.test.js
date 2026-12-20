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

test( 'a tilted shape leans its +x side up before it is turned, and the way back undoes both', () => {
	const place = placement( { at: [ 0, 1, 0 ], yaw: Math.PI / 2, tilt: 0.3 } );
	// Its +x axis rises by sin(tilt) and, turned a quarter, points along +z.
	assert.ok( near( through( place.matrix, [ 1, 0, 0 ] ), [ 0, 1 + Math.sin( 0.3 ), Math.cos( 0.3 ) ] ) );
	assert.ok( near( through( place.matrix, [ 0, 0, 1 ] ), [ -1, 1, 0 ] ) );
	for ( const point of [ [ 0.5, -2, 3 ], [ 0, 0, 0 ] ] ) {
		assert.ok( near( place.local( through( place.matrix, point ) ), point ) );
	}
} );
