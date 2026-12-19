// The betting layout of a terminal in the hall of roulettes, as data: the fields a chip can be put on at each of the
// four tables, the bet a field makes of a chip (as POST bets takes it, docs/roulette-room.md) and the field a bet
// the server tells of lies on. What a bet costs and pays is the server's business alone (RouletteGame.php).
// shortcut: the fields between the numbers (split, street, corner, line, basket) are not on the terminal; the
// server takes them, so add them here (with their places on the layout) when the terminal should offer them.
import { pocketColour } from './roomWheel.js';

const ZONES = [ [ 'voisins', 'Voisins du zéro' ], [ 'tiers', 'Tiers du cylindre' ], [ 'orphelins', 'Orphelins' ], [ 'zero', 'Jeu zéro' ] ];
const ORDINALS = [ '1st', '2nd', '3rd' ];
const DOZENS = [ '1st12', '2nd12', '3rd12' ];
const isZero = ( number ) => /^0+$/.test( number );

/**
 * The fields of a table's layout, in the order they are read: the French zones, the zeros, the numbers from 1, the
 * three columns, the three dozens (none on the mini wheel) and the six even chances.
 *
 * @param {string} wheel french, american, triple or mini (RouletteGame's name of the wheel)
 * @param {string[]} order the wheel's pockets
 * @return {{key: string, group: string, type: string, value: ?string, targets: string[], label: string, name: string, colour: string, covers: string[]}[]}
 *   key: the field's name (lower-case letters, digits and "-", as the server wants a bet's key); group: zones, zeros,
 *   numbers, columns, dozens or chances; label: what is printed on it; name: what it is called aloud; colour: green,
 *   red, black or felt; covers: the numbers it wins on (not told for a zone: its chips lie on several fields)
 */
export function boardFields( wheel, order ) {
	const numbers = order.filter( ( number ) => ! isZero( number ) ).sort( ( a, b ) => a - b );
	const zeros = order.filter( isZero ).sort( ( a, b ) => a.length - b.length );
	const highest = numbers.length;
	const half = highest / 2;
	const straight = ( number ) => {
		const colour = pocketColour( number, wheel );
		return { key: `straight-${ number }`, group: isZero( number ) ? 'zeros' : 'numbers', type: 'straight', value: null, targets: [ number ], label: number, name: `${ number } ${ colour }`, colour, covers: [ number ] };
	};
	const outside = ( group, type, value, label, name, colour, wins ) => ( { key: `${ type }-${ value }`, group, type, value, targets: [], label, name, colour, covers: numbers.filter( ( number ) => wins( Number( number ), number ) ) } );
	const fields = [];
	if ( wheel === 'french' ) {
		ZONES.forEach( ( [ value, label ] ) => fields.push( { key: `sector-${ value }`, group: 'zones', type: 'sector', value, targets: [], label, name: label, colour: 'felt', covers: [] } ) );
	}
	fields.push( ...zeros.map( straight ), ...numbers.map( straight ) );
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
 * The key of the field a bet lies on, for a bet as the server tells of it (a state's, an answer's or an event's);
 * null for a bet that has no field on the terminal.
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
	if ( bet.type === 'zone' || bet.type === 'sector' ) {
		return typeof bet.value === 'string' ? `sector-${ bet.value }` : null;
	}
	return [ 'column', 'dozen', 'color', 'parity', 'range' ].includes( bet.type ) && typeof bet.value === 'string' ? `${ bet.type }-${ bet.value }` : null;
}
