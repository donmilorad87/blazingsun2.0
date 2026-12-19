import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betOf, boardFields, fieldKeyOf } from '../../src/room/roomBoard.js';

// The wheels as RouletteGame.php has them.
const MINI = [ '0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4' ];
const FRENCH = [ '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13', '36', '11', '30', '8', '23', '10', '5', '24', '16', '33', '1', '20', '14', '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26' ];
const AMERICAN = [ '0', '00', ...FRENCH.slice( 1 ) ];
const TRIPLE = [ '0', '000', '00', ...FRENCH.slice( 1 ) ];
const groups = ( fields ) => Object.fromEntries( [ 'zones', 'zeros', 'numbers', 'columns', 'dozens', 'chances' ].map( ( group ) => [ group, fields.filter( ( field ) => field.group === group ).length ] ) );
const field = ( fields, key ) => fields.find( ( one ) => one.key === key );

test( 'each table has its own layout: the French zones, the zeros of the wheel, its numbers, columns, dozens and even chances', () => {
	assert.deepEqual( groups( boardFields( 'french', FRENCH ) ), { zones: 4, zeros: 1, numbers: 36, columns: 3, dozens: 3, chances: 6 } );
	assert.deepEqual( groups( boardFields( 'american', AMERICAN ) ), { zones: 0, zeros: 2, numbers: 36, columns: 3, dozens: 3, chances: 6 } );
	assert.deepEqual( groups( boardFields( 'triple', TRIPLE ) ), { zones: 0, zeros: 3, numbers: 36, columns: 3, dozens: 3, chances: 6 } );
	assert.deepEqual( groups( boardFields( 'mini', MINI ) ), { zones: 0, zeros: 1, numbers: 12, columns: 3, dozens: 0, chances: 6 } );
	assert.deepEqual( boardFields( 'triple', TRIPLE ).filter( ( one ) => one.group === 'zeros' ).map( ( one ) => one.label ), [ '0', '00', '000' ] );
	assert.deepEqual( boardFields( 'mini', MINI ).filter( ( one ) => one.group === 'numbers' ).map( ( one ) => one.label ), [ '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12' ] );
} );

test( 'every field has a key the server takes, and no two fields share one', () => {
	for ( const [ wheel, order ] of [ [ 'french', FRENCH ], [ 'american', AMERICAN ], [ 'triple', TRIPLE ], [ 'mini', MINI ] ] ) {
		const keys = boardFields( wheel, order ).map( ( one ) => one.key );
		assert.equal( new Set( keys ).size, keys.length );
		assert.ok( keys.every( ( key ) => /^[a-z0-9-]+$/.test( key ) ) );
	}
} );

test( 'a field knows its colour, its name and the numbers it wins on', () => {
	const french = boardFields( 'french', FRENCH );
	assert.deepEqual( [ 'colour', 'name', 'covers' ].map( ( part ) => field( french, 'straight-17' )[ part ] ), [ 'black', '17 black', [ '17' ] ] );
	assert.equal( field( french, 'straight-0' ).colour, 'green' );
	assert.deepEqual( field( french, 'column-col1' ).covers, [ '1', '4', '7', '10', '13', '16', '19', '22', '25', '28', '31', '34' ] );
	assert.equal( field( french, 'column-col3' ).name, 'Column 3, from 3 to 36' );
	assert.deepEqual( field( french, 'dozen-2nd12' ).covers, [ '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24' ] );
	assert.equal( field( french, 'color-red' ).covers.length, 18 );
	assert.ok( field( french, 'color-red' ).covers.includes( '36' ) && ! field( french, 'color-red' ).covers.includes( '0' ) );
	assert.equal( field( french, 'range-high' ).label, '19–36' );
	assert.deepEqual( field( french, 'sector-voisins' ).covers, [], 'a zone\'s chips lie on several fields: the server knows which' );
	// The mini wheel: the low half is 1 to 6, the odd numbers are red, a column has four numbers.
	const mini = boardFields( 'mini', MINI );
	assert.deepEqual( field( mini, 'range-low' ).covers, [ '1', '2', '3', '4', '5', '6' ] );
	assert.deepEqual( field( mini, 'color-red' ).covers, [ '1', '3', '5', '7', '9', '11' ] );
	assert.deepEqual( field( mini, 'column-col2' ).covers, [ '2', '5', '8', '11' ] );
	assert.equal( field( mini, 'range-high' ).label, '7–12' );
} );

test( 'chips on a field are a bet as POST bets takes it', () => {
	const french = boardFields( 'french', FRENCH );
	assert.deepEqual( betOf( field( french, 'straight-17' ), 10, 1 ), { type: 'straight', key: 'straight-17', tokens: 1, multiplier: 10, targets: [ '17' ] } );
	assert.deepEqual( betOf( field( french, 'color-red' ), 5, 2 ), { type: 'color', key: 'color-red', tokens: 2, multiplier: 5, value: 'red' } );
	assert.deepEqual( betOf( field( french, 'sector-tiers' ), 1, 3 ), { type: 'sector', key: 'sector-tiers', tokens: 3, multiplier: 1, value: 'tiers' } );
} );

test( 'a bet the server tells of lies on its field; one without a field on the terminal lies nowhere', () => {
	assert.equal( fieldKeyOf( { type: 'straight', value: null, targets: [ '00' ], tokens: 1, chip: 10 } ), 'straight-00' );
	assert.equal( fieldKeyOf( { type: 'color', value: 'red', targets: [ '1', '3' ] } ), 'color-red' );
	assert.equal( fieldKeyOf( { type: 'zone', value: 'voisins', targets: [ '0', '2' ] } ), 'sector-voisins', 'a French zone is stored as a zone' );
	for ( const none of [ null, {}, { type: 'split', value: null, targets: [ '1', '2' ] }, { type: 'straight', targets: [] }, { type: 'dozen', value: null }, { type: 7 } ] ) {
		assert.equal( fieldKeyOf( none ), null );
	}
	// Every field of a table is found again by the bet it makes.
	for ( const one of boardFields( 'french', FRENCH ) ) {
		assert.equal( fieldKeyOf( betOf( one, 1, 1 ) ), one.key );
	}
} );
