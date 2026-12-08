import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POCKET_DEPTH } from '../../src/space/BallPhysics.js';
import { TRAPDOOR, along, coinHeap, feltMoulding } from '../../src/space/Wheel3D.js';

test( 'the posts and slats round the table stand evenly, none crowded against another where the outline closes or turns a corner', () => {
	for ( const [ out, apart ] of [ [ -0.25, 1.1 ], [ -0.62, 0.24 ] ] ) {
		const points = along( [ -1.9, -1.9, 6.6, 1.9 ], out, apart );
		const gaps = points.map( ( { at }, index ) => {
			const next = points[ ( index + 1 ) % points.length ].at;
			return Math.hypot( next[ 0 ] - at[ 0 ], next[ 1 ] - at[ 1 ] );
		} );
		assert.ok( Math.min( ...gaps ) > apart * 0.6, `${ apart }: closest ${ Math.min( ...gaps ) }` );
		// Round a sharp inner corner the straight line between two is shorter than the way along the outline.
		assert.ok( Math.max( ...gaps ) < apart * 1.25, `${ apart }: farthest ${ Math.max( ...gaps ) }` );
	}
} );

test( 'a gold moulding runs round the felt, over its edge, never far onto it', () => {
	const felt = [ 1.55, -1, 6.4, 1 ];
	const { vertices, indices } = feltMoulding( felt );
	const points = [];
	for ( let index = 0; index < vertices.length; index += 8 ) {
		points.push( vertices.slice( index, index + 3 ) );
	}
	assert.ok( indices.every( ( index ) => index < points.length ) );
	// Every point is near the felt's edge, inside or out (the rounded corners reach a little further onto it).
	for ( const [ x, , z ] of points ) {
		const outside = Math.max( felt[ 0 ] - x, x - felt[ 2 ], felt[ 1 ] - z, z - felt[ 3 ] );
		assert.ok( outside > -0.06 && outside < 0.06, `${ x }, ${ z }: ${ outside }` );
	}
} );

test( 'the hole under an open pocket is full of coins: the same heap in every frame, inside the hole, under its doors', () => {
	const half = Math.PI / 38 * TRAPDOOR.width;
	const heap = coinHeap( 1.2, half );
	assert.deepEqual( coinHeap( 1.2, half ), heap, 'nothing changes from frame to frame' );
	const coins = heap.indices.length / ( 14 * 15 );
	assert.ok( coins >= 20, `${ coins } coins` );
	for ( let index = 0; index < heap.vertices.length; index += 8 ) {
		const [ x, y, z ] = heap.vertices.slice( index, index + 3 );
		const out = Math.hypot( x, z );
		assert.ok( out > TRAPDOOR.inner && out < TRAPDOOR.outer, `${ out } from the axis` );
		assert.ok( Math.abs( Math.atan2( z, x ) - 1.2 ) < half, 'within the pocket' );
		assert.ok( y < -POCKET_DEPTH && y > -POCKET_DEPTH - TRAPDOOR.depth, `${ y } high` );
	}
} );
