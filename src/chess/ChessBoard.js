/**
 * The board as the chess page draws it. The server sends it as 64 characters, a1 first, then b1 … h8: a white
 * piece is a capital letter (PNBRQK), a black one a small letter, an empty square a dot. Moves are written as in
 * UCI ('e2e4', 'e7e8q'); the server sends the ones the player may make, so the page has no rules of its own.
 */

const FILES = 'abcdefgh';
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
/** The order taken pieces are shown in. */
const VALUE = 'qrbnp';

/** 0 => 'a1' … 63 => 'h8'. */
export function squareName( index ) {
	return `${ FILES[ index % 8 ] }${ Math.floor( index / 8 ) + 1 }`;
}

/** The 64 squares in the order they are drawn (top left first), seen from the side of `colour`. */
export function viewOrder( colour ) {
	const white = Array.from( { length: 64 }, ( _, cell ) => ( 7 - Math.floor( cell / 8 ) ) * 8 + cell % 8 );
	return colour === 'b' ? white.reverse() : white;
}

/** The squares the piece on `from` may go to. */
export function targetsFrom( moves, from ) {
	return [ ...new Set( moves.filter( ( move ) => move.startsWith( from ) ).map( ( move ) => move.slice( 2, 4 ) ) ) ];
}

/** The moves from one square to another: one, or four for a promotion. */
export function movesBetween( moves, from, to ) {
	return moves.filter( ( move ) => move.startsWith( from + to ) );
}

/** 'white knight' for 'N'; '' for an empty square. */
export function pieceName( piece ) {
	const kind = NAMES[ piece.toLowerCase() ];
	if ( ! kind ) {
		return '';
	}
	return `${ piece === piece.toUpperCase() ? 'white' : 'black' } ${ kind }`;
}

export function kingSquare( board, colour ) {
	return board.indexOf( colour === 'w' ? 'K' : 'k' );
}

/** The pieces `colour` took (of the other colour), the most valuable first. */
export function takenBy( captured, colour ) {
	const theirs = [ ...captured ].filter( ( piece ) => ( piece === piece.toUpperCase() ) === ( colour === 'b' ) );
	return theirs.sort( ( a, b ) => VALUE.indexOf( a.toLowerCase() ) - VALUE.indexOf( b.toLowerCase() ) ).join( '' );
}

/** [ [ 1, white's move, black's move ], … ] */
export function moveRows( san ) {
	return Array.from( { length: Math.ceil( san.length / 2 ) }, ( _, row ) => [ row + 1, san[ row * 2 ], san[ row * 2 + 1 ] ?? '' ] );
}

/**
 * A side's time on the clock, `sinceMs` after the server told it (only the running side's goes down; never below 0).
 *
 * @param {{left: {w: number, b: number}, running: ?string}} clock as the server sends it
 */
export function clockLeft( clock, side, sinceMs ) {
	const left = clock.left[ side ] - ( clock.running === side ? Math.max( 0, sinceMs ) : 0 );
	return Math.max( 0, left );
}

/** Milliseconds as a chess clock shows them: 4:05, or 0:09.4 under ten seconds. */
export function formatClock( ms ) {
	if ( ms < 10_000 ) {
		return `0:0${ ( Math.floor( ms / 100 ) / 10 ).toFixed( 1 ) }`;
	}
	const seconds = Math.ceil( ms / 1000 );
	return `${ Math.floor( seconds / 60 ) }:${ String( seconds % 60 ).padStart( 2, '0' ) }`;
}
