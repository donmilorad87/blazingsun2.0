// The betting layout of a terminal in the hall of roulettes, as data: the fields a chip can be put on at each of the
// four tables, the bet a field makes of a chip (as POST bets takes it, docs/roulette-room.md) and the field a bet
// the server tells of lies on. What a bet costs and pays is the server's business alone (RouletteGame.php).
// Places on the layout are told in the table's own measure, whichever way a screen lays it: u along the table in
// streets (the first street from 0 to 1, the zeros before 0), v across it in half rows (0 at the edge the streets
// are bet on, 6 at the far one; a number is two half rows wide, so that 0 and 00 can share the three rows).
import { pocketColour } from './roomWheel.js';

// The zones of the French racetrack in the order they lie on it, with RouletteGame::ZONES' numbers and chips: a
// zone is the casino's bet of that many chips on splits, trios, corners and numbers, which the server knows.
const ZONES = [
	[ 'tiers', 'Tiers du cylindre', 6, [ '5', '8', '10', '11', '13', '16', '23', '24', '27', '30', '33', '36' ] ],
	[ 'orphelins', 'Orphelins', 5, [ '1', '6', '9', '14', '17', '20', '31', '34' ] ],
	[ 'voisins', 'Voisins du zéro', 9, [ '0', '2', '3', '4', '7', '12', '15', '18', '19', '21', '22', '25', '26', '28', '29', '32', '35' ] ],
	[ 'zero', 'Jeu zéro', 4, [ '0', '3', '12', '15', '26', '32', '35' ] ],
];
// Bet type between the numbers => how many numbers it lies on (RouletteGame::TARGET_COUNTS, and its basket).
const INSIDE_COUNTS = { split: 2, street: 3, corner: 4, line: 6, basket: 5 };
const ORDINALS = [ '1st', '2nd', '3rd' ];
const DOZENS = [ '1st12', '2nd12', '3rd12' ];
const isZero = ( number ) => /^0+$/.test( number );
// 0, 00, 000, 1, 2, …: the order a bet's numbers are named and keyed in.
const byNumber = ( a, b ) => a - b || a.length - b.length;
const insideKey = ( type, targets ) => `${ type }-${ [ ...targets ].sort( byNumber ).join( '-' ) }`;
const listed = ( numbers ) => `${ numbers.slice( 0, -1 ).join( ', ' ) } and ${ numbers.at( -1 ) }`;

/** Where the zeros lie, before the first street: one as wide as the table, or 0 and 00 half of it each, 000 behind them. */
function zeroCell( number, zeros ) {
	if ( zeros.length === 1 ) {
		return { u: -1, v: 0, du: 1, dv: 6 };
	}
	return number === '000' ? { u: -2, v: 0, du: 1, dv: 6 } : { u: -1, v: number === '0' ? 0 : 3, du: 1, dv: 3 };
}

/**
 * The bets round the zeros, as [type, numbers, u, v, what it is called]. One 0: its splits in the middle of 1, 2
 * and 3, its trios where two rows meet, the first four at the edge. 0 and 00: their splits with 1, 2 and 3 (0 with
 * 2 and 00 with 2 where 2 begins and ends, so that a finger can tell them from the trio between them), 0 with 00,
 * and the top line at the edge. 000 behind them: its splits with both and the trio of the three.
 */
function zeroBets( zeros ) {
	if ( zeros.length === 1 ) {
		return [
			[ 'corner', [ '0', '1', '2', '3' ], 0, 0, 'First four' ], [ 'split', [ '0', '1' ], 0, 1, 'Split' ], [ 'street', [ '0', '1', '2' ], 0, 2, 'Trio' ],
			[ 'split', [ '0', '2' ], 0, 3, 'Split' ], [ 'street', [ '0', '2', '3' ], 0, 4, 'Trio' ], [ 'split', [ '0', '3' ], 0, 5, 'Split' ],
		];
	}
	const bets = [
		[ 'basket', [ '0', '00', '1', '2', '3' ], 0, 0, 'Top line' ], [ 'split', [ '0', '1' ], 0, 1, 'Split' ], [ 'split', [ '0', '2' ], 0, 2, 'Split' ],
		[ 'street', [ '0', '00', '2' ], 0, 3, 'Trio' ], [ 'split', [ '00', '2' ], 0, 4, 'Split' ], [ 'split', [ '00', '3' ], 0, 5, 'Split' ],
		[ 'split', [ '0', '00' ], -0.5, 3, 'Split' ],
	];
	if ( zeros.length === 3 ) {
		bets.push( [ 'split', [ '0', '000' ], -1, 1.5, 'Split' ], [ 'street', [ '0', '00', '000' ], -1, 3, 'Trio' ], [ 'split', [ '00', '000' ], -1, 4.5, 'Split' ] );
	}
	return bets;
}

/**
 * The fields between the numbers, in the order they lie (along the table, and across it within a street): on the
 * border of two numbers their split, where four meet their corner, at the table's edge a street's three numbers
 * and the line of two streets, and the bets round the zeros.
 *
 * @param {string[]} zeros the wheel's zeros
 * @param {number} highest its highest number
 */
function insideFields( zeros, highest ) {
	const bets = zeroBets( zeros );
	for ( let street = 0; street < highest / 3; street++ ) {
		const here = [ 1, 2, 3 ].map( ( row ) => String( street * 3 + row ) );
		bets.push( [ 'street', here, street + 0.5, 0, 'Street' ], [ 'split', here.slice( 0, 2 ), street + 0.5, 2, 'Split' ], [ 'split', here.slice( 1 ), street + 0.5, 4, 'Split' ] );
		if ( street * 3 + 3 < highest ) {
			const next = here.map( ( number ) => String( Number( number ) + 3 ) );
			bets.push( [ 'line', [ ...here, ...next ], street + 1, 0, 'Line' ] );
			here.forEach( ( number, row ) => bets.push( [ 'split', [ number, next[ row ] ], street + 1, row * 2 + 1, 'Split' ] ) );
			bets.push( [ 'corner', [ here[ 0 ], here[ 1 ], next[ 0 ], next[ 1 ] ], street + 1, 2, 'Corner' ], [ 'corner', [ here[ 1 ], here[ 2 ], next[ 1 ], next[ 2 ] ], street + 1, 4, 'Corner' ] );
		}
	}
	return bets.sort( ( a, b ) => a[ 2 ] - b[ 2 ] || a[ 3 ] - b[ 3 ] ).map( ( [ type, targets, u, v, kind ] ) => ( {
		key: insideKey( type, targets ), group: 'inside', type, value: null, targets, label: '',
		name: type === 'line' ? `Line ${ targets[ 0 ] } to ${ targets[ 5 ] }` : `${ kind } ${ listed( targets ) }`,
		colour: 'felt', covers: targets, spot: { u, v },
	} ) );
}

/**
 * The fields of a table's layout, in the order they are read: the French zones, the zeros, the numbers from 1, the
 * fields between them, the three columns, the three dozens (none on the mini wheel) and the six even chances.
 *
 * @param {string} wheel french, american, triple or mini (RouletteGame's name of the wheel)
 * @param {string[]} order the wheel's pockets
 * @param {Array[]} [sectors] the zones of this table's racetrack that are a chip on each of their numbers, as the
 *   roulette's own table has them: [name, numbers] (the French zones are the casino's bets, known here)
 * @return {{key: string, group: string, type: string, value: ?string, targets: string[], label: string, name: string, colour: string, covers: string[], cell: ?Object, spot: ?Object}[]}
 *   key: the field's name (lower-case letters, digits and "-", as the server wants a bet's key); group: zones, zeros,
 *   numbers, inside, columns, dozens or chances; label: what is printed on it; name: what it is called aloud; colour:
 *   green, red, black or felt; covers: the numbers it wins on; cell { u, v, du, dv }: where a zero or a number lies
 *   and how far it reaches; spot { u, v }: the point a field between the numbers lies on
 */
export function boardFields( wheel, order, sectors = [] ) {
	const numbers = order.filter( ( number ) => ! isZero( number ) ).sort( ( a, b ) => a - b );
	const zeros = order.filter( isZero ).sort( ( a, b ) => a.length - b.length );
	const highest = numbers.length;
	const half = highest / 2;
	const straight = ( number ) => {
		const colour = pocketColour( number, wheel );
		const cell = isZero( number ) ? zeroCell( number, zeros ) : { u: Math.floor( ( number - 1 ) / 3 ), v: ( number - 1 ) % 3 * 2, du: 1, dv: 2 };
		return { key: `straight-${ number }`, group: isZero( number ) ? 'zeros' : 'numbers', type: 'straight', value: null, targets: [ number ], label: number, name: `${ number } ${ colour }`, colour, covers: [ number ], cell };
	};
	const outside = ( group, type, value, label, name, colour, wins ) => ( { key: `${ type }-${ value }`, group, type, value, targets: [], label, name, colour, covers: numbers.filter( ( number ) => wins( Number( number ), number ) ) } );
	const fields = [];
	if ( wheel === 'french' ) {
		ZONES.forEach( ( [ value, label, chips, covers ] ) => fields.push( { key: `sector-${ value }`, group: 'zones', type: 'sector', value, targets: [], label, name: `${ label }, ${ chips } chips a press`, colour: 'felt', covers } ) );
	}
	for ( const [ label, covers ] of sectors ) {
		fields.push( { key: insideKey( 'sector', covers ), group: 'zones', type: 'sector', value: null, targets: covers, label, name: `${ label }, ${ covers.length } chips a press`, colour: 'felt', covers } );
	}
	fields.push( ...zeros.map( straight ), ...numbers.map( straight ), ...insideFields( zeros, highest ) );
	for ( let column = 1; column <= 3; column++ ) {
		fields.push( outside( 'columns', 'column', `col${ column }`, '2 to 1', `Column ${ column }, from ${ column } to ${ highest - 3 + column }`, 'felt', ( n ) => ( n - 1 ) % 3 + 1 === column ) );
	}
	for ( let dozen = 0; dozen < highest / 12 && highest > 12; dozen++ ) {
		fields.push( outside( 'dozens', 'dozen', DOZENS[ dozen ], `${ ORDINALS[ dozen ] } 12`, `${ ORDINALS[ dozen ] } dozen, ${ dozen * 12 + 1 } to ${ dozen * 12 + 12 }`, 'felt', ( n ) => Math.floor( ( n - 1 ) / 12 ) === dozen ) );
	}
	fields.push(
		outside( 'chances', 'range', 'low', `1–${ half }`, `Low, 1 to ${ half }`, 'felt', ( n ) => n <= half ),
		outside( 'chances', 'parity', 'even', 'Even', 'Even', 'felt', ( n ) => n % 2 === 0 ),
		outside( 'chances', 'color', 'red', 'Red', 'Red', 'red', ( n, number ) => pocketColour( number, wheel ) === 'red' ),
		outside( 'chances', 'color', 'black', 'Black', 'Black', 'black', ( n, number ) => pocketColour( number, wheel ) === 'black' ),
		outside( 'chances', 'parity', 'odd', 'Odd', 'Odd', 'felt', ( n ) => n % 2 === 1 ),
		outside( 'chances', 'range', 'high', `${ half + 1 }–${ highest }`, `High, ${ half + 1 } to ${ highest }`, 'felt', ( n ) => n > half ),
	);
	return fields;
}

/**
 * The bet a number of chips on a field is, as POST bets takes it.
 *
 * @param {Object} field one of boardFields()
 * @param {number} chip what one chip is worth
 * @param {number} tokens how many chips
 */
export function betOf( field, chip, tokens ) {
	return { type: field.type, key: field.key, tokens, multiplier: chip, ...( field.value !== null && { value: field.value } ), ...( field.targets.length > 0 && { targets: field.targets } ) };
}

/**
 * The key of the field a bet lies on, for a bet as the server tells of it (a state's, an answer's or an event's):
 * a bet on numbers by its type and those numbers, in whatever order they come (its value is null), any other by
 * its value; a sector of the racetrack that is a chip on each of its numbers by those numbers. null for a bet no
 * terminal has a field for.
 *
 * @param {*} bet { type, value, targets }
 */
export function fieldKeyOf( bet ) {
	if ( ! bet || typeof bet.type !== 'string' ) {
		return null;
	}
	if ( bet.type === 'straight' ) {
		return Array.isArray( bet.targets ) && bet.targets.length === 1 ? `straight-${ bet.targets[ 0 ] }` : null;
	}
	if ( Object.hasOwn( INSIDE_COUNTS, bet.type ) ) {
		const sound = Array.isArray( bet.targets ) && bet.targets.length === INSIDE_COUNTS[ bet.type ] && bet.targets.every( ( number ) => typeof number === 'string' );
		return sound ? insideKey( bet.type, bet.targets ) : null;
	}
	if ( bet.type === 'zone' || bet.type === 'sector' ) {
		if ( typeof bet.value === 'string' ) {
			return `sector-${ bet.value }`;
		}
		const sound = bet.type === 'sector' && Array.isArray( bet.targets ) && bet.targets.length > 0 && bet.targets.every( ( number ) => typeof number === 'string' );
		return sound ? insideKey( 'sector', bet.targets ) : null;
	}
	return [ 'column', 'dozen', 'color', 'parity', 'range' ].includes( bet.type ) && typeof bet.value === 'string' ? `${ bet.type }-${ bet.value }` : null;
}
