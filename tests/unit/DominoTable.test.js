import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellUnder, cellsOf, fits, lying, placements, snap, untilt } from '../../src/dominoes/DominoTable.js';

// The domino 3–4 in the middle: the 3 on (10, 5), the 4 to the right of it.
const round = {
	cols: 36,
	rows: 18,
	table: [ { tile: [ 3, 4 ], x: 10, y: 5, dir: 0 } ],
	ends: [ { value: 3, x: 10, y: 5, dx: -1, dy: 0, sx: 0, sy: 0, run: 1 }, { value: 4, x: 11, y: 5, dx: 1, dy: 0, sx: 0, sy: 0, run: 1 } ],
};

test( 'a domino covers the cell of its low number and the next one in its direction', () => {
	assert.deepEqual( [ 0, 1, 2, 3 ].map( ( dir ) => cellsOf( 5, 5, dir )[ 1 ] ), [ [ 6, 5 ], [ 5, 6 ], [ 4, 5 ], [ 5, 4 ] ] );
} );

test( 'a lying domino is drawn from its top left cell, turned ones with their numbers swapped', () => {
	assert.deepEqual( lying( { tile: [ 1, 4 ], x: 5, y: 5, dir: 0 } ), { x: 5, y: 5, upright: false, values: [ 1, 4 ] } );
	assert.deepEqual( lying( { tile: [ 1, 4 ], x: 5, y: 5, dir: 2 } ), { x: 4, y: 5, upright: false, values: [ 4, 1 ] } );
	assert.deepEqual( lying( { tile: [ 1, 4 ], x: 5, y: 5, dir: 3 } ), { x: 5, y: 4, upright: true, values: [ 4, 1 ] } );
} );

test( 'a held domino snaps to the cells under its middle', () => {
	// The middle of a lying domino is the border of its two cells; of a standing one likewise.
	assert.deepEqual( cellUnder( 6, 5.5, 0 ), [ 5, 5 ] );
	assert.deepEqual( cellUnder( 6, 5.5, 2 ), [ 6, 5 ] );
	assert.deepEqual( cellUnder( 5.5, 6, 1 ), [ 5, 5 ] );
	assert.deepEqual( cellUnder( 5.5, 6, 3 ), [ 5, 6 ] );
	for ( const dir of [ 0, 1, 2, 3 ] ) {
		const drawn = lying( { tile: [ 1, 4 ], x: cellUnder( 6.2, 5.7, dir )[ 0 ], y: cellUnder( 6.2, 5.7, dir )[ 1 ], dir } );
		assert.ok( Math.abs( drawn.x - 5.5 ) <= 1 && Math.abs( drawn.y - 5 ) <= 1, `direction ${ dir } stays under the pointer` );
	}
} );

test( 'a domino fits with its matching number next to an open end, on free cells of the table', () => {
	assert.equal( fits( round, [ 3, 5 ], 9, 5, 2 ), false, 'never in line, one after another' );
	assert.equal( fits( round, [ 3, 5 ], 10, 6, 2 ), true, 'double tail: under the end, half a domino further' );
	assert.equal( fits( round, [ 1, 4 ], 12, 5, 0 ), false, 'the 1, not the 4, at the 4' );
	assert.equal( fits( round, [ 1, 4 ], 12, 4, 2 ), true, 'above the end, the high number beside it' );
	const second = { ...round, ends: [ { ...round.ends[ 0 ], sx: 0, sy: 1 }, round.ends[ 1 ] ] };
	assert.equal( fits( second, [ 3, 5 ], 10, 4, 2 ), false, 'the other row is below: not a third row above' );
	assert.equal( fits( second, [ 3, 5 ], 10, 6, 2 ), true );
	assert.equal( fits( round, [ 3, 5 ], 8, 5, 0 ), false, 'the wrong number at the end' );
	assert.equal( fits( round, [ 3, 5 ], 12, 5, 0 ), false, 'the 3 at the 4' );
	assert.equal( fits( round, [ 3, 5 ], 10, 5, 3 ), false, 'on a taken cell' );
	assert.equal( fits( round, [ 3, 5 ], 20, 9, 0 ), false, 'away from the line' );
	assert.equal( fits( round, [ 6, 6 ], 12, 5, 0 ), false, 'matches nothing' );
} );

test( 'the line turns only after three dominoes in a row, across its two rows', () => {
	// The second row is below the 4: the turn stands just after it, across both rows, and heads down.
	const after = ( run, sy = 1 ) => ( { ...round, ends: [ round.ends[ 0 ], { ...round.ends[ 1 ], sy, run } ] } );
	assert.equal( fits( after( 2 ), [ 1, 4 ], 12, 6, 3 ), false, 'two in a row are not enough' );
	assert.equal( fits( after( 3 ), [ 1, 4 ], 12, 6, 3 ), true, 'its 4 after the 4, its 1 in the row below' );
	assert.equal( fits( after( 3 ), [ 1, 4 ], 11, 7, 3 ), false, 'never out into a third row' );
	assert.equal( fits( after( 3 ), [ 1, 4 ], 12, 4, 1 ), false, 'never against the open side' );
	assert.equal( fits( after( 3, -1 ), [ 1, 4 ], 12, 4, 1 ), true, 'the row above is open: the turn goes up' );
	assert.equal( fits( after( 3 ), [ 1, 4 ], 10, 6, 0 ), false, 'never back along the line' );
} );

test( 'the first domino fits anywhere on the table, but not over its edge', () => {
	const empty = { ...round, table: [], ends: [] };
	assert.equal( fits( empty, [ 6, 6 ], 0, 0, 0 ), true );
	assert.equal( fits( empty, [ 6, 6 ], 35, 0, 0 ), false );
	assert.equal( fits( empty, [ 6, 6 ], 0, 0, 3 ), false );
} );

test( 'a short line offers only the two places beside the end, half a domino further', () => {
	const places = placements( round, [ 3, 5 ] );
	assert.deepEqual( places.map( ( { x, y, dir } ) => [ x, y, dir ] ).sort(), [ [ 10, 4, 2 ], [ 10, 6, 2 ] ] );
	assert.ok( places.every( ( place ) => place.straight && place.end === 0 ) );
	assert.deepEqual( placements( round, [ 6, 6 ] ), [] );
} );

test( 'after three dominoes in a row the line may turn, and a double is offered once per place', () => {
	const long = { ...round, ends: [ round.ends[ 0 ], { ...round.ends[ 1 ], sy: 1, run: 3 } ] };
	const places = placements( long, [ 1, 4 ] );
	// At the 4 (heading right, its second row below): on below it, or standing across both rows just after it.
	assert.equal( places.filter( ( place ) => place.straight ).length, 1 );
	assert.deepEqual( places.filter( ( place ) => ! place.straight ).map( ( { x, y, dir } ) => [ x, y, dir ] ), [ [ 12, 6, 3 ] ] );
	const doubles = placements( long, [ 4, 4 ] );
	assert.equal( doubles.length, 2 );
	assert.equal( new Set( doubles.map( ( place ) => cellsOf( place.x, place.y, place.dir ).map( String ).sort().join() ) ).size, doubles.length );
} );

test( 'a held domino is drawn to the nearest place; turning it steps through the places of that end', () => {
	const places = placements( round, [ 3, 5 ] );
	assert.deepEqual( snap( places, 9.5, 4.2 ).place, { x: 10, y: 4, dir: 2, end: 0, straight: true } );
	assert.equal( snap( places, 9.5, 4.2 ).others.length, 1 );
	assert.deepEqual( snap( places, 10, 7 ).place, { x: 10, y: 6, dir: 2, end: 0, straight: true } );
	assert.equal( snap( places, 25, 12 ), null, 'too far' );
	assert.equal( snap( [], 9, 5 ), null );
	assert.deepEqual( snap( places, 9.5, 4.2, 1 ).place, snap( places, 10, 7 ).place, 'turned once: the other place' );
	assert.equal( snap( places, 9.5, 4.2, 2 ).place, snap( places, 9.5, 4.2 ).place, 'and then the same again' );
} );

test( 'a point on the screen leads back to the point of the tilted table drawn there', () => {
	const tilt = 26 * Math.PI / 180;
	const distance = 1400;
	// What CSS does: rotateX( tilt ), then the perspective.
	const drawn = ( x, y ) => {
		const scale = distance / ( distance - y * Math.sin( tilt ) );
		return [ x * scale, y * Math.cos( tilt ) * scale ];
	};
	for ( const [ x, y ] of [ [ 0, 0 ], [ 300, -250 ], [ -520, 310 ], [ 40, 399 ] ] ) {
		const back = untilt( ...drawn( x, y ), tilt, distance );
		assert.ok( Math.abs( back[ 0 ] - x ) < 1e-6 && Math.abs( back[ 1 ] - y ) < 1e-6, `(${ x }, ${ y })` );
	}
	assert.deepEqual( untilt( 120, -80, 0, distance ), [ 120, -80 ], 'a flat table is drawn as it is' );
	// The far edge is drawn smaller and nearer to the middle, the near edge larger.
	assert.ok( Math.abs( drawn( 300, -250 )[ 0 ] ) < 300 && Math.abs( drawn( 300, 250 )[ 0 ] ) > 300 );
} );
