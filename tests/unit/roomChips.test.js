import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHIP, CHIP_INDICES, CHIP_VERTICES, chipIndices, seatStacks, writeChip } from '../../src/room/roomChips.js';
import { boardFields } from '../../src/room/roomBoard.js';
import { ATLAS, KIND, STRIDE, TERMINAL_BOARD, tableMesh, terminalPoint } from '../../src/room/roomGeometry.js';
import { SEATS_PER_TABLE } from '../../src/room/roomData.js';

// The wheels as RouletteGame.php has them.
const MINI = [ '0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4' ];
const FRENCH = [ '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13', '36', '11', '30', '8', '23', '10', '5', '24', '16', '33', '1', '20', '14', '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26' ];
const AMERICAN = [ '0', '00', ...FRENCH.slice( 1 ) ];
const TRIPLE = [ '0', '000', '00', ...FRENCH.slice( 1 ) ];
// The racetrack of every table but the French: zones that are a chip on each of their numbers (the game names them).
const TRACK = [ [ 'Neighbours', [ '1', '2', '3', '4', '5' ] ], [ 'Snake', [ '1', '5', '9', '12' ] ] ];
const WHEELS = [ [ 'french', FRENCH, [] ], [ 'american', AMERICAN, TRACK ], [ 'triple', TRIPLE, TRACK ], [ 'mini', MINI, TRACK ] ];
const near = ( a, b, tolerance = 1e-6 ) => a.every( ( value, axis ) => Math.abs( value - b[ axis ] ) < tolerance );
/** A field's bet as the server tells of it (a state's or a 'bets' event's): no key, its chip's worth as `chip`. */
const told = ( field, chip, tokens ) => ( { type: field.type, value: field.value, targets: field.targets, tokens, chip } );
const point = ( vertices, index ) => Array.from( vertices.subarray( index * STRIDE, index * STRIDE + 3 ) );

test( 'a point of a seat\'s picture lies where tableMesh draws that point of the picture, on every seat', () => {
	const mesh = tableMesh();
	const [ x, y, width, height ] = ATLAS.layout;
	let checked = 0;
	for ( let index = 0; index < mesh.vertices.length; index += STRIDE ) {
		const [ px, py, pz, , , , u, v, , , , kind ] = mesh.vertices.slice( index, index + STRIDE );
		if ( kind !== KIND.picture || u < x / ATLAS.size || u > ( x + width ) / ATLAS.size || v > ( y + height ) / ATLAS.size ) {
			continue;
		}
		// Which seat (its terminal faces it) and where in the picture (the atlas keeps 2 px off its edges).
		const seat = ( Math.round( Math.atan2( pz, px ) / ( Math.PI * 2 / SEATS_PER_TABLE ) ) + SEATS_PER_TABLE ) % SEATS_PER_TABLE;
		const across = ( u * ATLAS.size - x - 2 ) / ( width - 4 );
		const down = ( v * ATLAS.size - y - 2 ) / ( height - 4 );
		assert.ok( near( terminalPoint( seat, Math.round( across ), Math.round( down ) ), [ px, py, pz ] ), `seat ${ seat } corner ${ across }, ${ down }` );
		checked++;
	}
	assert.equal( checked, SEATS_PER_TABLE * 4 );
	// Seen from seat 0 (on +x): the picture's top is its far edge, towards the wheel, and its left is +z.
	const [ topLeft, bottomRight ] = [ terminalPoint( 0, 0, 0 ), terminalPoint( 0, 1, 1 ) ];
	assert.ok( topLeft[ 0 ] < bottomRight[ 0 ] && topLeft[ 1 ] > bottomRight[ 1 ] && topLeft[ 2 ] > bottomRight[ 2 ] );
	assert.ok( Math.abs( topLeft[ 2 ] - bottomRight[ 2 ] - TERMINAL_BOARD.width ) < 1e-9 );
} );

test( 'a seat\'s chips are stacked by field: every field of every wheel, the racetrack\'s zones and the bets between the numbers included', () => {
	for ( const [ wheel, order, track ] of WHEELS ) {
		const fields = boardFields( wheel, order, track );
		const keys = new Set( fields.map( ( { key } ) => key ) );
		assert.ok( fields.some( ( { group } ) => group === 'inside' ) && fields.some( ( { group } ) => group === 'zones' ), wheel );
		// Seat 2 has a chip of 5 and then two of 10 on every field; seat 6 one of 1 on every field.
		const others = new Map( [
			[ 7, { seat: 2, bets: [ ...fields.map( ( field ) => told( field, 5, 1 ) ), ...fields.map( ( field ) => told( field, 10, 2 ) ) ] } ],
			[ 9, { seat: 6, bets: fields.map( ( field ) => told( field, 1, 1 ) ) } ],
		] );
		const stacks = seatStacks( others, null );
		assert.equal( stacks.length, fields.length * 2, wheel );
		assert.ok( stacks.every( ( { key } ) => keys.has( key ) ), wheel );
		assert.deepEqual( stacks.find( ( { seat, key } ) => seat === 2 && key === fields.at( -1 ).key ), { seat: 2, key: fields.at( -1 ).key, chip: 10, tokens: 3 } );
		assert.deepEqual( stacks.find( ( { seat, key } ) => seat === 6 && key === fields[ 0 ].key ), { seat: 6, key: fields[ 0 ].key, chip: 1, tokens: 1 } );
		// One's own seat has the live board: its chips are not stacked on its picture.
		assert.ok( seatStacks( others, 2 ).every( ( { seat } ) => seat === 6 ) );
	}
} );

test( 'what is not a bet on a field, or not at a seat, stacks nothing', () => {
	const others = new Map( [
		[ 1, { seat: 4, bets: [ { type: 'straight', targets: [ '7' ], tokens: 1, chip: 5 }, { type: 'split', targets: [ '1' ], tokens: 1, chip: 5 }, { type: 'nonsense', tokens: 1, chip: 5 }, null ] } ],
		[ 2, { seat: 9, bets: [ { type: 'straight', targets: [ '7' ], tokens: 1, chip: 5 } ] } ],
		[ 3, { seat: 1, bets: [ { type: 'straight', targets: [ '7' ], tokens: 0, chip: 5 }, { type: 'color', value: 'red', tokens: 2, chip: -1 } ] } ],
		[ 4, { seat: 1, bets: 'nothing' } ],
	] );
	assert.deepEqual( seatStacks( others, null ), [ { seat: 4, key: 'straight-7', chip: 5, tokens: 1 } ] );
	// Two accounts that sat at one seat in the round (one stood up): their chips on a field are one stack.
	const shared = new Map( [ [ 1, { seat: 3, bets: [ { type: 'straight', targets: [ '7' ], tokens: 1, chip: 5 } ] } ], [ 2, { seat: 3, bets: [ { type: 'straight', targets: [ '7' ], tokens: 2, chip: 20 } ] } ] ] );
	assert.deepEqual( seatStacks( shared, null ), [ { seat: 3, key: 'straight-7', chip: 20, tokens: 3 } ] );
} );

test( 'a stack is a chip standing on the seat\'s picture at its field, the chip\'s picture on top, as high as its chips', () => {
	const out = new Float32Array( 2 * CHIP_VERTICES * STRIDE );
	const table = { x: 10, z: -4 };
	writeChip( out, 0, { table, seat: 5, u: 0.2, v: 0.3, picture: 9, tokens: 1 } );
	const first = out.slice( 0, CHIP_VERTICES * STRIDE );
	for ( let seat = 0; seat < SEATS_PER_TABLE; seat++ ) {
		for ( const [ u, v ] of [ [ 0.5, 0.5 ], [ 0.05, 0.1 ], [ 0.95, 0.9 ] ] ) {
			writeChip( out, 1, { table, seat, u, v, picture: 3, tokens: 2 } );
			const vertices = out.subarray( CHIP_VERTICES * STRIDE );
			const [ px, py, pz ] = terminalPoint( seat, u, v );
			const foot = [ px + table.x, py, pz + table.z ];
			// Its top's middle stands over the field, as high as two chips over the picture, along the terminal's slope.
			const top = point( vertices, 0 );
			const lift = Math.hypot( ...top.map( ( value, axis ) => value - foot[ axis ] ) );
			assert.ok( Math.abs( lift - CHIP.lift - 2 * CHIP.thick ) < 1e-5, `seat ${ seat } lift ${ lift }` );
			assert.ok( top[ 1 ] > foot[ 1 ], 'up off the picture' );
			// Every vertex within a chip's radius of that line, between the picture and the top.
			const axis = top.map( ( value, index ) => ( value - foot[ index ] ) / lift );
			for ( let index = 0; index < CHIP_VERTICES; index++ ) {
				const from = point( vertices, index ).map( ( value, at ) => value - foot[ at ] );
				const along = from.reduce( ( sum, value, at ) => sum + value * axis[ at ], 0 );
				const aside = Math.hypot( ...from.map( ( value, at ) => value - axis[ at ] * along ) );
				assert.ok( aside <= CHIP.radius + 1e-5 && along >= CHIP.lift - 1e-5 && along <= lift + 1e-5, `seat ${ seat } vertex ${ index }` );
				const [ , , , , , , , , red, green, blue, kind ] = vertices.subarray( index * STRIDE, index * STRIDE + STRIDE );
				assert.deepEqual( [ red, green, blue, kind ], [ 1, 1, 1, KIND.picture ] );
			}
		}
	}
	// Its top shows the chip's picture in the atlas (the fourth chip of the first row), the picture upright to the seat.
	const [ u, v ] = out.subarray( CHIP_VERTICES * STRIDE + 6, CHIP_VERTICES * STRIDE + 8 );
	const [ x, y, cell ] = ATLAS.chips;
	assert.ok( near( [ u * ATLAS.size, v * ATLAS.size ], [ x + 3.5 * cell, y + 0.5 * cell ], 1e-3 ) );
	assert.deepEqual( out.slice( 0, CHIP_VERTICES * STRIDE ), first, 'the first stack is kept as it was' );
	// A tall stack stands no higher than CHIP.most chips.
	writeChip( out, 0, { table, seat: 0, u: 0.5, v: 0.5, picture: 0, tokens: 1000 } );
	const [ px, py, pz ] = terminalPoint( 0, 0.5, 0.5 );
	const top = point( out, 0 );
	assert.ok( Math.abs( Math.hypot( top[ 0 ] - px - table.x, top[ 1 ] - py, top[ 2 ] - pz - table.z ) - CHIP.lift - CHIP.most * CHIP.thick ) < 1e-5 );
} );

test( 'the chips\' indices: every chip\'s triangles point at its own vertices and fit 16 bits', () => {
	const indices = chipIndices( CHIP.capacity );
	assert.equal( indices.length, CHIP.capacity * CHIP_INDICES );
	assert.ok( CHIP.capacity * CHIP_VERTICES <= 65536 );
	for ( let chip = 0; chip < CHIP.capacity; chip += 97 ) {
		const own = indices.subarray( chip * CHIP_INDICES, ( chip + 1 ) * CHIP_INDICES );
		assert.ok( own.every( ( index ) => index >= chip * CHIP_VERTICES && index < ( chip + 1 ) * CHIP_VERTICES ) );
	}
	const [ x, y, cell, columns ] = ATLAS.chips;
	assert.ok( x + cell * columns <= ATLAS.size && y + cell * Math.ceil( 10 / columns ) <= ATLAS.strip, 'ten chips fit the first strip' );
	assert.ok( y >= ATLAS.sign[ 1 ] + ATLAS.sign[ 3 ] || x >= ATLAS.sign[ 0 ] + ATLAS.sign[ 2 ], 'under the sign' );
} );
