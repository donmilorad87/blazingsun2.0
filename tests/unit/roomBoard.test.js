import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
	for ( const none of [ null, {}, { type: 'split', value: null, targets: [ '1' ] }, { type: 'corner', targets: [ '1', '2', '4', 5 ] }, { type: 'basket' }, { type: 'sector', value: null, targets: [] }, { type: 'sector', value: null, targets: [ '1', 2 ] }, { type: 'zone', value: null, targets: [ '1', '2' ] }, { type: 'straight', targets: [] }, { type: 'dozen', value: null }, { type: 7 } ] ) {
		assert.equal( fieldKeyOf( none ), null );
	}
	// A sector of numbers, which the server takes on the other wheels with no value, lies on the field of those numbers.
	assert.equal( fieldKeyOf( { type: 'sector', value: null, targets: [ '2', '00', '1', '0' ] } ), 'sector-0-00-1-2' );
	// Every field of a table is found again by the bet it makes.
	for ( const one of boardFields( 'french', FRENCH ) ) {
		assert.equal( fieldKeyOf( betOf( one, 1, 1 ) ), one.key );
	}
} );

// The fields between the numbers. RULES holds the server's rules (RouletteGame.php) and the bets round the zeros;
// the bets between the numbers follow here from the numbers alone, not from places on the layout.
const RULES = JSON.parse( readFileSync( new URL( './fixtures/rouletteRules.json', import.meta.url ), 'utf8' ) );
const WHEELS = Object.entries( RULES.wheels );
const inside = ( wheel ) => boardFields( wheel, RULES.wheels[ wheel ] ).filter( ( one ) => one.group === 'inside' );
const told = ( one ) => `${ one.type } ${ one.targets.join( ' ' ) }`;

/** The bets between the numbers 1 to highest, three a street. */
function betweenNumbers( highest ) {
	const bets = [];
	for ( let n = 1; n <= highest; n++ ) {
		const first = n % 3 === 1; // the first of its street
		const last = n % 3 === 0;
		const more = n + 3 <= highest; // a street follows
		if ( ! last ) {
			bets.push( `split ${ n } ${ n + 1 }` );
		}
		if ( more ) {
			bets.push( `split ${ n } ${ n + 3 }` );
		}
		if ( ! last && more ) {
			bets.push( `corner ${ n } ${ n + 1 } ${ n + 3 } ${ n + 4 }` );
		}
		if ( first ) {
			bets.push( `street ${ n } ${ n + 1 } ${ n + 2 }` );
		}
		if ( first && more ) {
			bets.push( `line ${ n } ${ n + 1 } ${ n + 2 } ${ n + 3 } ${ n + 4 } ${ n + 5 }` );
		}
	}
	return bets;
}

test( 'the terminal\'s wheels are the server\'s', () => {
	assert.deepEqual( [ RULES.wheels.mini, RULES.wheels.french, [ ...RULES.wheels.triple ].sort(), [ ...RULES.wheels.american ].sort() ], [ MINI, FRENCH, [ ...TRIPLE ].sort(), [ ...AMERICAN ].sort() ] );
} );

test( 'every table offers the bets between its numbers and round its zeros: each of them once, and no other', () => {
	const counts = {};
	for ( const [ wheel, order ] of WHEELS ) {
		const expected = [ ...betweenNumbers( order.length > 13 ? 36 : 12 ), ...RULES.zeroBets[ wheel ] ];
		assert.deepEqual( inside( wheel ).map( told ).sort(), expected.sort(), wheel );
		counts[ wheel ] = inside( wheel ).length;
	}
	assert.deepEqual( counts, { french: 108, american: 109, triple: 112, mini: 36 } );
} );

test( 'a bet between the numbers is one the server takes on that wheel', () => {
	for ( const [ wheel, order ] of WHEELS ) {
		for ( const one of inside( wheel ) ) {
			assert.ok( RULES.insideTypes[ wheel ].includes( one.type ), `${ wheel }: ${ one.key }` );
			assert.equal( one.targets.length, one.type === 'basket' ? RULES.basket.length : RULES.targetCounts[ one.type ], one.key );
			assert.equal( new Set( one.targets ).size, one.targets.length, one.key );
			assert.ok( one.targets.every( ( number ) => order.includes( number ) ), `${ wheel }: ${ one.key }` );
			assert.deepEqual( one.covers, one.targets );
			assert.deepEqual( betOf( one, 5, 2 ), { type: one.type, key: one.key, tokens: 2, multiplier: 5, targets: one.targets } );
			// As the server tells of it (no value, the numbers in any order), it lies on this field again.
			assert.equal( fieldKeyOf( { type: one.type, value: null, targets: [ ...one.targets ].reverse(), tokens: 2, chip: 5 } ), one.key );
		}
		assert.deepEqual( inside( wheel ).filter( ( one ) => one.type === 'basket' ).map( ( one ) => one.targets ), wheel === 'american' || wheel === 'triple' ? [ RULES.basket ] : [] );
	}
} );

test( 'a bet between the numbers is called by its kind and its numbers', () => {
	const names = Object.fromEntries( [ ...inside( 'french' ), ...inside( 'triple' ) ].map( ( one ) => [ one.key, one.name ] ) );
	assert.deepEqual(
		[ 'split-8-11', 'split-8-9', 'street-7-8-9', 'corner-8-9-11-12', 'line-7-8-9-10-11-12', 'split-0-2', 'street-0-1-2', 'corner-0-1-2-3', 'street-0-00-000', 'basket-0-00-1-2-3' ].map( ( key ) => names[ key ] ),
		[ 'Split 8 and 11', 'Split 8 and 9', 'Street 7, 8 and 9', 'Corner 8, 9, 11 and 12', 'Line 7 to 12', 'Split 0 and 2', 'Trio 0, 1 and 2', 'First four 0, 1, 2 and 3', 'Trio 0, 00 and 000', 'Top line 0, 00, 1, 2 and 3' ],
	);
} );

// Places on the layout: u along the table in streets (the zeros before 0), v across it in half rows (0 to 6).
test( 'the zeros and the numbers fill the table without a gap, each number in its street and row', () => {
	for ( const [ wheel, order ] of WHEELS ) {
		const cells = boardFields( wheel, order ).filter( ( one ) => one.cell );
		assert.equal( cells.length, order.length, wheel );
		const streets = ( order.length > 13 ? 36 : 12 ) / 3;
		const depth = wheel === 'triple' ? 2 : 1;
		const taken = new Set();
		for ( const { cell: { u, v, du, dv }, key } of cells ) {
			for ( let a = u; a < u + du; a++ ) {
				for ( let b = v; b < v + dv; b++ ) {
					assert.ok( a >= -depth && a < streets && b >= 0 && b < 6 && ! taken.has( `${ a }|${ b }` ), `${ wheel }: ${ key }` );
					taken.add( `${ a }|${ b }` );
				}
			}
		}
		assert.equal( taken.size, ( streets + depth ) * 6, wheel );
	}
	const french = boardFields( 'french', FRENCH );
	assert.deepEqual( [ 'straight-1', 'straight-3', 'straight-4', 'straight-36', 'straight-0' ].map( ( key ) => field( french, key ).cell ), [ { u: 0, v: 0, du: 1, dv: 2 }, { u: 0, v: 4, du: 1, dv: 2 }, { u: 1, v: 0, du: 1, dv: 2 }, { u: 11, v: 4, du: 1, dv: 2 }, { u: -1, v: 0, du: 1, dv: 6 } ] );
} );

test( 'a bet between the numbers lies where its numbers meet: on their border or corner, a street and a line at the table\'s edge', () => {
	for ( const [ wheel, order ] of WHEELS ) {
		const fields = boardFields( wheel, order );
		const cellOf = ( number ) => field( fields, `straight-${ number }` ).cell;
		const touches = ( { u, v }, cell ) => u >= cell.u && u <= cell.u + cell.du && v >= cell.v && v <= cell.v + cell.dv;
		for ( const one of inside( wheel ) ) {
			const cells = one.targets.map( cellOf );
			if ( one.spot.v === 0 ) {
				// At the edge: a street in the middle of its three numbers, the others where their streets meet.
				const from = Math.min( ...cells.map( ( cell ) => cell.u + cell.du ) );
				const to = Math.max( ...cells.map( ( cell ) => cell.u ) );
				assert.deepEqual( one.type === 'street' ? [ one.spot.u, from ] : [ one.spot.u >= from && one.spot.u <= to, true ], one.type === 'street' ? [ to + 0.5, to + 1 ] : [ true, true ], `${ wheel }: ${ one.key }` );
			} else {
				assert.ok( cells.every( ( cell ) => touches( one.spot, cell ) ), `${ wheel }: ${ one.key } at ${ JSON.stringify( one.spot ) }` );
			}
		}
		assert.deepEqual( field( fields, 'split-8-11' ).spot, { u: 3, v: 3 } );
		assert.deepEqual( field( fields, 'corner-8-9-11-12' ).spot, { u: 3, v: 4 } );
		assert.deepEqual( field( fields, 'street-7-8-9' ).spot, { u: 2.5, v: 0 } );
	}
} );

test( 'no two of them lie closer than a finger needs: half a street along the table or half a row across it', () => {
	for ( const [ wheel ] of WHEELS ) {
		const spots = inside( wheel );
		for ( const [ index, one ] of spots.entries() ) {
			for ( const other of spots.slice( index + 1 ) ) {
				assert.ok( Math.abs( one.spot.u - other.spot.u ) >= 0.5 || Math.abs( one.spot.v - other.spot.v ) >= 1, `${ wheel }: ${ one.key } and ${ other.key }` );
			}
		}
		// They are read in the order they lie: along the table, and across it within a street.
		assert.deepEqual( spots, [ ...spots ].sort( ( a, b ) => a.spot.u - b.spot.u || a.spot.v - b.spot.v ), wheel );
	}
} );

test( 'a zone of the French racetrack wins on its numbers, costs its chips, and the zones lie as on the track', () => {
	const zones = boardFields( 'french', FRENCH ).filter( ( one ) => one.group === 'zones' );
	assert.deepEqual( zones.map( ( one ) => one.value ), [ 'tiers', 'orphelins', 'voisins', 'zero' ] );
	for ( const zone of zones ) {
		assert.deepEqual( [ ...zone.covers ].sort(), [ ...RULES.zones[ zone.value ].numbers ].sort(), zone.key );
		assert.ok( zone.name.endsWith( `, ${ RULES.zones[ zone.value ].chips } chips a press` ), zone.name );
	}
} );

test( 'the racetrack of the other tables: a zone is a chip on each of its numbers, found again by those numbers', () => {
	const sectors = [ [ 'Double Zero', [ '13', '1', '00', '27', '10', '25', '29', '12', '8', '36', '24' ] ], [ 'Zero Zone', [ '23', '35', '26', '14', '2', '0', '28', '9' ] ] ];
	const fields = boardFields( 'american', AMERICAN, sectors );
	assert.equal( fields.length, boardFields( 'american', AMERICAN ).length + 2 );
	const zones = fields.filter( ( one ) => one.group === 'zones' );
	assert.deepEqual( zones.map( ( one ) => one.label ), [ 'Double Zero', 'Zero Zone' ] );
	assert.equal( fields.indexOf( zones[ 0 ] ), 0, 'read first, as the French zones are' );
	for ( const zone of zones ) {
		assert.match( zone.key, /^sector-[0-9-]+$/ );
		assert.deepEqual( betOf( zone, 5, 2 ), { type: 'sector', key: zone.key, tokens: 2, multiplier: 5, targets: zone.targets } );
		// As the server tells of it: no value, its numbers in any order.
		assert.equal( fieldKeyOf( { type: 'sector', value: null, targets: [ ...zone.targets ].reverse(), tokens: 2, chip: 5 } ), zone.key );
		assert.ok( zone.name.endsWith( `, ${ zone.covers.length } chips a press` ) );
	}
	assert.equal( new Set( fields.map( ( one ) => one.key ) ).size, fields.length, 'no two fields share a key' );
} );
