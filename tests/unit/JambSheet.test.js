import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellName, pips, rollText, sheetRows } from '../../src/jamb/JambSheet.js';

const ROWS = [ 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'max', 'min', 'kenta', 'triling', 'ful', 'poker', 'jamb' ];
const sums = ( columns ) => ( { columns: Object.fromEntries( columns.map( ( column ) => [ column, { upper: 0, bonus: 0, middle: 0, lower: 0, total: 0 } ] ) ), total: 0 } );

/** A game as the server sends it: Ana (seat 0) on turn after one roll. */
function game( overrides = {} ) {
	const columns = [ 'down', 'up', 'free', 'announce' ];
	return {
		columns,
		rows: ROWS,
		sheets: [ { down: { ones: 3 } }, [] ],
		sums: [ { ...sums( columns ), columns: { ...sums( columns ).columns, down: { upper: 63, bonus: 30, middle: 0, lower: 0, total: 93 } }, total: 93 }, sums( columns ) ],
		turn: 0,
		rolls: 1,
		announced: null,
		previews: { down: { twos: 4 }, free: { jamb: 0 } },
		announce: [ 'ones', 'poker' ],
		...overrides,
	};
}

test( 'a die shows its number of pips on a 3 × 3 grid', () => {
	for ( let value = 1; value <= 6; value++ ) {
		assert.equal( pips( value ).length, 9 );
		assert.equal( pips( value ).filter( Boolean ).length, value, `${ value } pips` );
	}
	assert.deepEqual( pips( 1 ), [ false, false, false, false, true, false, false, false, false ] );
	assert.deepEqual( pips( 0 ).filter( Boolean ), [], 'a die not rolled yet is blank' );
	assert.throws( () => pips( 7 ), RangeError );
} );

test( 'the sheet lists the rows with their sums in between', () => {
	const rows = sheetRows( game(), 0, true );
	assert.deepEqual( rows.map( ( row ) => row.key ), [ ...ROWS.slice( 0, 6 ), 'upper', 'max', 'min', 'middle', ...ROWS.slice( 8 ), 'lower', 'total' ] );
	const upper = rows.find( ( row ) => row.key === 'upper' );
	assert.equal( upper.sum, true );
	assert.deepEqual( upper.cells[ 0 ], { column: 'down', text: '93', bonus: true, action: null } );
	assert.equal( rows.at( -1 ).cells[ 0 ].text, '93' );
} );

test( 'on their turn the player sees what each writable cell would score, and the rows they may announce', () => {
	const rows = sheetRows( game(), 0, true );
	const cell = ( row, column ) => rows.find( ( entry ) => entry.key === row ).cells.find( ( entry ) => entry.column === column );
	assert.deepEqual( cell( 'ones', 'down' ), { column: 'down', text: '3', action: null } );
	assert.deepEqual( cell( 'twos', 'down' ), { column: 'down', text: '4', action: 'write' } );
	assert.deepEqual( cell( 'jamb', 'free' ), { column: 'free', text: '0', action: 'write' } );
	assert.deepEqual( cell( 'poker', 'announce' ), { column: 'announce', text: '', action: 'announce' } );
	assert.deepEqual( cell( 'max', 'announce' ), { column: 'announce', text: '', action: null } );
	// The other player's sheet is only looked at, also while they are on turn.
	assert.ok( sheetRows( game(), 1 ).every( ( row ) => row.cells.every( ( entry ) => entry.action === null ) ) );
	assert.ok( sheetRows( game( { turn: 1 } ), 1 ).every( ( row ) => row.cells.every( ( entry ) => entry.action === null ) ) );
	assert.ok( sheetRows( game(), 0 ).every( ( row ) => row.cells.every( ( entry ) => entry.action === null ) ), 'not editable' );
} );

test( 'the announced row is marked', () => {
	const rows = sheetRows( game( { announced: 'poker', previews: { announce: { poker: 40 } }, announce: [] } ), 0, true );
	assert.deepEqual( rows.find( ( row ) => row.key === 'poker' ).cells[ 3 ], { column: 'announce', text: '40', action: 'write', announced: true } );
} );

test( 'cells and rolls are named for screen readers', () => {
	assert.equal( cellName( 'announce', 'ful' ), 'Announce, Ful' );
	assert.equal( cellName( 'down', 'ones' ), 'Down, Ones' );
	assert.equal( rollText( [ 5, 5, 3, 2, 1, 6 ], 1 ), 'Rolled 5, 5, 3, 2, 1, 6. 2 rolls left.' );
	assert.equal( rollText( [ 5, 5, 3, 2, 1, 6 ], 3 ), 'Rolled 5, 5, 3, 2, 1, 6. No rolls left.' );
	assert.equal( rollText( [ 5, 5, 3, 2, 1, 6 ], 2 ), 'Rolled 5, 5, 3, 2, 1, 6. 1 roll left.' );
} );
