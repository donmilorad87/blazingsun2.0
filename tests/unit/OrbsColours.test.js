import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_COLOURS, parseColours } from '../../src/lines/OrbsColours.js';

test( 'saved colours are used, checked one by one', () => {
	const mine = [ '#000000', '#ABCDEF', 'red', '#12345', null, '#ffffff', '#111111' ];
	assert.deepEqual( parseColours( JSON.stringify( mine ) ), [ '#000000', '#abcdef', DEFAULT_COLOURS[ 2 ], DEFAULT_COLOURS[ 3 ], DEFAULT_COLOURS[ 4 ], '#ffffff', '#111111' ] );
} );

test( 'nothing saved, broken JSON or a wrong shape gives the defaults', () => {
	assert.deepEqual( parseColours( null ), DEFAULT_COLOURS );
	assert.deepEqual( parseColours( '{not json' ), DEFAULT_COLOURS );
	assert.deepEqual( parseColours( '{"a":1}' ), DEFAULT_COLOURS );
	assert.equal( DEFAULT_COLOURS.length, 7 );
} );
