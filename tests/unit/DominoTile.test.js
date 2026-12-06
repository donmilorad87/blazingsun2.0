import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pipLayout } from '../../src/dominoes/DominoTile.js';

test( 'every half shows exactly its number of pips', () => {
	for ( let value = 0; value <= 16; value++ ) {
		const { columns, cells } = pipLayout( value );
		assert.equal( cells.filter( Boolean ).length, value, `${ value } pips` );
		assert.equal( cells.length % columns, 0, 'whole rows' );
	}
} );

test( 'the grid grows with the number: 3 × 3, 3 × 4, 4 × 4', () => {
	assert.deepEqual( [ 9, 10, 12, 13, 16 ].map( ( value ) => [ pipLayout( value ).columns, pipLayout( value ).cells.length ] ), [ [ 3, 9 ], [ 3, 12 ], [ 3, 12 ], [ 4, 16 ], [ 4, 16 ] ] );
	assert.deepEqual( pipLayout( 5 ).cells, [ true, false, true, false, true, false, true, false, true ] );
} );

test( 'numbers outside a set are refused', () => {
	assert.throws( () => pipLayout( 17 ), RangeError );
	assert.throws( () => pipLayout( -1 ), RangeError );
	assert.throws( () => pipLayout( 2.5 ), RangeError );
} );
