/**
 * What the Jamb page shows, worked out from the game the server sends: the rules (scores, which cell may be
 * written) are the server's, these only arrange them.
 */

export const MAX_ROLLS = 3;

/** row => its label on the sheet, and its name for screen readers. */
export const ROW_LABELS = { ones: '1', twos: '2', threes: '3', fours: '4', fives: '5', sixes: '6', max: 'Max', min: 'Min', kenta: 'Kenta', triling: 'Triling', ful: 'Ful', poker: 'Poker', jamb: 'Jamb', upper: 'Σ', middle: 'Mid', lower: 'Σ', total: 'Total' };
export const ROW_NAMES = { ones: 'Ones', twos: 'Twos', threes: 'Threes', fours: 'Fours', fives: 'Fives', sixes: 'Sixes', max: 'Max', min: 'Min', kenta: 'Kenta', triling: 'Triling', ful: 'Ful', poker: 'Poker', jamb: 'Jamb', upper: 'Sum of 1 to 6, with the bonus', middle: 'Middle: (Max − Min) × ones', lower: 'Sum of Kenta to Jamb', total: 'Column total' };
/** column => its heading on the sheet, and its name. */
export const COLUMN_LABELS = { down: '↓', up: '↑', free: 'Free', announce: 'Ann.', hand: 'Hand' };
export const COLUMN_NAMES = { down: 'Down', up: 'Up', free: 'Free', announce: 'Announce', hand: 'Hand' };

/** The sum rows, each after the row that closes its part of the sheet. */
const SUMS_AFTER = { sixes: 'upper', min: 'middle', jamb: 'lower' };

/** Which of the nine places of a 3 × 3 grid have a pip, by the number on the die (0: not rolled yet). */
const PIPS = [
	[],
	[ 4 ],
	[ 0, 8 ],
	[ 0, 4, 8 ],
	[ 0, 2, 6, 8 ],
	[ 0, 2, 4, 6, 8 ],
	[ 0, 2, 3, 5, 6, 8 ],
];

/** @return {boolean[]} nine places, left to right and top to bottom: whether each has a pip */
export function pips( value ) {
	const places = PIPS[ value ];
	if ( ! Number.isInteger( value ) || ! places ) {
		throw new RangeError( `A die shows 1 to 6, not ${ value }` );
	}
	return Array.from( { length: 9 }, ( _, place ) => places.includes( place ) );
}

export function cellName( column, row ) {
	return `${ COLUMN_NAMES[ column ] }, ${ ROW_NAMES[ row ] }`;
}

export function rollText( dice, rolls ) {
	const left = MAX_ROLLS - rolls;
	const rest = left === 0 ? 'No rolls left' : `${ left } roll${ left === 1 ? '' : 's' } left`;
	return `Rolled ${ dice.join( ', ' ) }. ${ rest }.`;
}

/**
 * One cell of a scoring row. On the player's own turn a cell may be written (its text is what it would score
 * now) or, in the announce column right after the first roll, announced.
 */
function scoreCell( game, seat, editable, column, row ) {
	const written = game.sheets[ seat ]?.[ column ]?.[ row ];
	if ( written !== undefined ) {
		return { column, text: String( written ), action: null };
	}
	const mine = editable && seat === game.turn;
	const preview = mine ? game.previews[ column ]?.[ row ] : undefined;
	const cell = preview === undefined ? { column, text: '', action: null } : { column, text: String( preview ), action: 'write' };
	if ( mine && column === 'announce' && game.announce.includes( row ) ) {
		cell.action = 'announce';
	}
	if ( seat === game.turn && column === 'announce' && game.announced === row ) {
		cell.announced = true;
	}
	return cell;
}

function sumCell( game, seat, column, key ) {
	const sums = game.sums[ seat ].columns[ column ];
	if ( key === 'upper' ) {
		return { column, text: String( sums.upper + sums.bonus ), bonus: sums.bonus > 0, action: null };
	}
	return { column, text: String( sums[ key ] ), action: null };
}

/**
 * The rows of one player's sheet, top to bottom, with the sum rows in between and the column totals last.
 * Editable: the sheet of the player who looks at it (the server's previews and rows to announce are theirs).
 *
 * @return {{ key: string, sum: boolean, cells: object[] }[]}
 */
export function sheetRows( game, seat, editable = false ) {
	const rows = [];
	for ( const row of game.rows ) {
		rows.push( { key: row, sum: false, cells: game.columns.map( ( column ) => scoreCell( game, seat, editable, column, row ) ) } );
		const sum = SUMS_AFTER[ row ];
		if ( sum ) {
			rows.push( { key: sum, sum: true, cells: game.columns.map( ( column ) => sumCell( game, seat, column, sum ) ) } );
		}
	}
	rows.push( { key: 'total', sum: true, cells: game.columns.map( ( column ) => sumCell( game, seat, column, 'total' ) ) } );
	return rows;
}
