import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnDepth } from '../../src/solitaire/KlondikeLayout.js';

const card = ( up ) => ( { suit: 0, rank: 1, up } );

test( 'columnDepth: empty tableau and single cards need no fanning room', () => {
	assert.equal( columnDepth( [] ), 0 );
	assert.equal( columnDepth( [ [], [ card( true ) ], [ card( false ) ] ] ), 0 );
} );

test( 'columnDepth: a face-up card under another counts one step, a face-down one half', () => {
	assert.equal( columnDepth( [ [ card( true ), card( true ), card( true ) ] ] ), 2 );
	assert.equal( columnDepth( [ [ card( false ), card( false ), card( true ) ] ] ), 1 );
	assert.equal( columnDepth( [ [ card( false ), card( true ), card( true ) ] ] ), 1.5 );
} );

test( 'columnDepth: the deepest column wins', () => {
	const deep = [ ...Array( 6 ).fill( card( false ) ), ...Array( 12 ).fill( card( true ) ) ];
	assert.equal( columnDepth( [ [ card( true ) ], deep, [ card( false ), card( true ) ] ] ), 14 );
} );
