import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexColour, mirrorTiles } from '../../src/snow/DiscoBallFlat.js';

const COLOURS = {
	lamps: [ '#ff40a6', '#40e6ff', '#ffd94d' ].map( hexColour ),
	mirror: hexColour( '#333847' ),
};

test( 'a colour of the panel becomes red, green and blue from 0 to 1', () => {
	assert.deepEqual( hexColour( '#ff8000' ), [ 1, 128 / 255, 0 ] );
	assert.deepEqual( hexColour( '#000000' ), [ 0, 0, 0 ] );
} );

test( 'the mirrors seen on the ball: only its front half, all inside its outline, each a lit colour', () => {
	const tiles = mirrorTiles( 42, 0.3, COLOURS );
	assert.ok( tiles.length > 800 && tiles.length < 3000, `${ tiles.length } mirrors` );
	for ( const { corners, colour, depth } of tiles ) {
		assert.equal( corners.length, 4 );
		for ( const [ x, y ] of corners ) {
			assert.ok( x * x + y * y <= 1 + 1e-9, `a corner at ${ x }, ${ y } is off the ball` );
		}
		assert.ok( depth >= 0 && depth <= 1, 'facing us' );
		for ( const part of colour ) {
			assert.ok( part >= 0 && part <= 1 );
		}
	}
} );

test( 'the mirrors are drawn back to front, and the ball turns: its mirrors move', () => {
	const tiles = mirrorTiles( 42, 0.3, COLOURS );
	for ( let index = 1; index < tiles.length; index++ ) {
		assert.ok( tiles[ index ].depth >= tiles[ index - 1 ].depth, 'the nearest last' );
	}
	const turned = mirrorTiles( 42, 0.31, COLOURS );
	assert.notDeepEqual( turned.map( ( tile ) => tile.corners[ 0 ] ), tiles.map( ( tile ) => tile.corners[ 0 ] ) );
} );

test( 'few rows still make a ball, and the lamps light some mirrors in their colours', () => {
	assert.ok( mirrorTiles( 4, 0, COLOURS ).length >= 8 );
	const tiles = mirrorTiles( 42, 0, COLOURS );
	const brightest = Math.max( ...tiles.map( ( { colour } ) => colour[ 0 ] + colour[ 1 ] + colour[ 2 ] ) );
	const darkest = Math.min( ...tiles.map( ( { colour } ) => colour[ 0 ] + colour[ 1 ] + colour[ 2 ] ) );
	assert.ok( brightest > 2.5 && darkest < 1.2, `from ${ darkest } to ${ brightest }: glints and shade` );
} );
