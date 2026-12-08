import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PIECES, SPRITE, fillId, symbolId } from '../../src/chess/ChessPieces.js';

test( 'every kind of piece is drawn, from path data only', () => {
	assert.deepEqual( Object.keys( PIECES ).sort(), [ 'b', 'k', 'n', 'p', 'q', 'r' ] );
	Object.values( PIECES ).forEach( ( { parts, lines, dots } ) => {
		assert.ok( parts.length >= 2 );
		[ ...parts, ...lines, ...dots ].forEach( ( d ) => assert.match( d, /^M[\d\s.MLCAZ-]+$/ ) );
	} );
} );

test( 'the sprite holds one symbol per kind and the fill of each side', () => {
	Object.keys( PIECES ).forEach( ( kind ) => assert.ok( SPRITE.includes( `id="${ symbolId( kind ) }"` ), kind ) );
	[ 'w', 'b' ].forEach( ( colour ) => assert.ok( SPRITE.includes( `id="${ fillId( colour ) }"` ), colour ) );
	assert.match( SPRITE, /aria-hidden="true"/ );
	assert.equal( SPRITE.match( /<symbol /g ).length, 6 );
} );
