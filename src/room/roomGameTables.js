// The game room's tables that are played: the four domino tables (#87) and the six chess tables (#88) of
// roomFurniture.js, each with four chairs (chairsRound in roomProps.js): chairs 0 (its -z side) and 1 (+z) are the two
// players', 2 (+x) and 3 (-x) anybody's who sits down to watch. The live game on each table is drawn from the games'
// GET …/tables (DominoRooms::tables, ChessRooms::tables): the dominoes laid with their pips and each hand as dominoes
// standing with no pips to be seen (nobody watching sees a hand); every chess piece on its square, and the chess clock.
import { clockLeft, formatClock } from '../chess/ChessBoard.js';
import { pipLayout } from '../dominoes/DominoTile.js';
import { cellsOf, lying } from '../dominoes/DominoTable.js';
import { lathe } from '../space/shapes3d.js';
import { FURNITURE } from './roomFurniture.js';
import { KIND, add, box, empty, made, polygon, shaped } from './roomGeometry.js';
import { CHESS_SQUARE, CHESS_SQUARE_TOP } from './roomProps.js';

export const CHAIR = Object.freeze( { out: 0.8, chessOut: 0.72, seatY: 0.5, reach: 1.3 } ); // from the table's middle; the seat's top
const TOP_Y = 0.76; // the domino table's top (roomProps.js gameTable)
const FIELD = 0.8; // metres of the top the laid dominoes may fill
const MAX_CELL = 0.024; // half a domino lies on this much at most (the decorations' size)
const THICK = 0.008; // a domino lying
const PIP_LIFT = 0.001; // a pip over the domino's face: no two faces in one plane
const IVORY = made( [ 0.9, 0.86, 0.74 ], KIND.paint );
const PIP = made( [ 0.06, 0.05, 0.045 ], KIND.paint );
const EBONY = made( [ 0.05, 0.04, 0.035 ], KIND.paint );
const CASE = made( [ 0.03, 0.03, 0.035 ], KIND.paint );
const DIGIT = made( [ 1, 0.35, 0.12 ], KIND.light );
const BRASS_BUTTON = made( [ 0.95, 0.72, 0.3 ], KIND.brass );

const tablesOf = ( kind, game, out ) => Object.freeze( FURNITURE.games.filter( ( [ name ] ) => name === kind ).map( ( [ , x, z ], index ) => Object.freeze( { game, index, x, z, out } ) ) );
/** The domino and the chess tables, each in the order of its server's tables (hall:0 …). */
export const DOMINO_TABLES = tablesOf( 'dominoTable', 'dominoes', CHAIR.out );
export const CHESS_TABLES = tablesOf( 'chessTable', 'chess', CHAIR.chessOut );

// [x, z, yaw] of the four chairs round a table's middle, as chairsRound puts them; a figure on one faces the middle.
const PLACES = [ [ 0, -1, Math.PI ], [ 0, 1, 0 ], [ 1, 0, -Math.PI / 2 ], [ -1, 0, Math.PI / 2 ] ];

/** Every chair of the played tables: where its seat is, which way one sits on it, and whose it is. */
export const GAME_CHAIRS = Object.freeze( [ ...DOMINO_TABLES, ...CHESS_TABLES ].flatMap( ( table ) => PLACES.map( ( [ x, z, yaw ], chair ) => Object.freeze( {
	game: table.game, table: table.index, chair, player: chair < 2,
	x: table.x + x * table.out, z: table.z + z * table.out, y: CHAIR.seatY, yaw, facing: Object.freeze( [ -x, -z ] ),
	middle: Object.freeze( [ table.x, table.z ] ),
} ) ) ) );

/** The chair nearest to x, z within reach (a walker cannot come nearer than the table's edge), or null. */
export function nearestChair( x, z, reach = CHAIR.reach ) {
	let nearest = null;
	let least = reach;
	for ( let index = 0; index < GAME_CHAIRS.length; index++ ) {
		const apart = Math.hypot( GAME_CHAIRS[ index ].x - x, GAME_CHAIRS[ index ].z - z );
		if ( apart <= least ) {
			least = apart;
			nearest = GAME_CHAIRS[ index ];
		}
	}
	return nearest;
}

/** The chair someone is told to sit on (a 'sit' pose at x, z), or null when there is none right there. */
export function chairAt( x, z ) {
	return nearestChair( x, z, 0.05 );
}

/** The camera of a chair: over the table's edge on its side, looking down at the board. */
export function boardView( chair ) {
	const [ mx, mz ] = chair.middle;
	const back = 0.35; // from the middle towards the chair
	const height = 1.35;
	return { position: [ mx - chair.facing[ 0 ] * back, height, mz - chair.facing[ 1 ] * back ], yaw: chair.yaw, pitch: -Math.atan2( height - TOP_Y, back ) };
}

/** The pips of one half of a domino (value) on its face, the half's middle at cx, cz, `cell` wide. */
function pips( mesh, value, cx, cz, cell, y ) {
	const { columns, cells } = pipLayout( value );
	const rows = cells.length / columns;
	const step = cell * 0.8 / Math.max( columns, rows );
	const half = step * 0.28;
	cells.forEach( ( on, index ) => {
		if ( on ) {
			const [ px, pz ] = [ cx + ( index % columns - ( columns - 1 ) / 2 ) * step, cz + ( Math.floor( index / columns ) - ( rows - 1 ) / 2 ) * step ];
			polygon( mesh, [ [ px - half, y, pz + half ], [ px + half, y, pz + half ], [ px + half, y, pz - half ], [ px - half, y, pz - half ] ], PIP );
		}
	} );
}

/** The laid dominoes of one round: scaled to the table's top, the middle of what lies in the table's middle. */
function laid( mesh, table, cells ) {
	if ( cells.length === 0 ) {
		return;
	}
	const all = cells.flatMap( ( { x, y, dir } ) => cellsOf( x, y, dir ) );
	const [ minX, maxX, minY, maxY ] = [ Math.min( ...all.map( ( [ x ] ) => x ) ), Math.max( ...all.map( ( [ x ] ) => x ) ) + 1, Math.min( ...all.map( ( [ , y ] ) => y ) ), Math.max( ...all.map( ( [ , y ] ) => y ) ) + 1 ];
	const cell = Math.min( MAX_CELL * 2, FIELD / Math.max( maxX - minX, maxY - minY ) );
	const [ midX, midY ] = [ ( minX + maxX ) / 2, ( minY + maxY ) / 2 ];
	for ( const placed of cells ) {
		const { x, y, upright, values } = lying( placed );
		const [ wide, deep ] = upright ? [ 1, 2 ] : [ 2, 1 ];
		const [ cx, cz ] = [ table.x + ( x + wide / 2 - midX ) * cell, table.z + ( y + deep / 2 - midY ) * cell ];
		box( mesh, [ cx, TOP_Y + THICK / 2, cz ], [ wide * cell / 2 - cell * 0.02, THICK / 2, deep * cell / 2 - cell * 0.02 ], IVORY );
		values.forEach( ( value, second ) => {
			const [ hx, hz ] = upright ? [ cx, cz + ( second - 0.5 ) * cell ] : [ cx + ( second - 0.5 ) * cell, cz ];
			pips( mesh, value, hx, hz, cell, TOP_Y + THICK + PIP_LIFT );
		} );
	}
}

/** A hand: so many dominoes standing on their long side before a player's chair, no pips to be seen. */
function hand( mesh, table, side, count ) {
	const shown = Math.min( count, 30 );
	const gap = Math.min( 0.03, 0.7 / Math.max( shown, 1 ) );
	for ( let index = 0; index < shown; index++ ) {
		const x = table.x + ( index - ( shown - 1 ) / 2 ) * gap;
		box( mesh, [ x, TOP_Y + 0.024, table.z + side * 0.36 ], [ Math.min( 0.012, gap * 0.45 ), 0.024, 0.004 ], IVORY );
	}
}

/**
 * The live games of the domino tables as one mesh (roomGeometry's format), for RoomRenderer.setGames.
 *
 * @param {Array<?{round: ?{table: Object[], hands: number[], pile: number}}>} tables DominoRooms::tables, by index
 */
export function dominoesMesh( tables ) {
	const mesh = empty();
	DOMINO_TABLES.forEach( ( table, index ) => {
		const round = Array.isArray( tables ) ? tables[ index ]?.round : null;
		if ( ! round || ! Array.isArray( round.table ) || ! Array.isArray( round.hands ) ) {
			return;
		}
		try {
			const part = empty(); // a table is added whole or not at all
			laid( part, table, round.table );
			hand( part, table, -1, round.hands[ 0 ] | 0 );
			hand( part, table, 1, round.hands[ 1 ] | 0 );
			add( mesh, part );
		} catch ( error ) {
			console.warn( `[Roulette room] domino table ${ index + 1 } could not be drawn:`, error ); // a malformed answer: that table stays bare
		}
	} );
	return mesh;
}

// A chess piece's turned profile ([radius, height] from its foot up), by its letter; a knight gets a head, a king a cross.
const PROFILES = {
	p: [ [ 0.017, 0 ], [ 0.015, 0.007 ], [ 0.008, 0.028 ], [ 0.012, 0.036 ], [ 0, 0.046 ] ],
	r: [ [ 0.018, 0 ], [ 0.016, 0.007 ], [ 0.012, 0.042 ], [ 0.015, 0.046 ], [ 0.015, 0.056 ], [ 0, 0.056 ] ],
	n: [ [ 0.018, 0 ], [ 0.016, 0.007 ], [ 0.01, 0.032 ], [ 0, 0.036 ] ],
	b: [ [ 0.018, 0 ], [ 0.016, 0.007 ], [ 0.008, 0.048 ], [ 0.011, 0.06 ], [ 0, 0.074 ] ],
	q: [ [ 0.02, 0 ], [ 0.018, 0.008 ], [ 0.009, 0.058 ], [ 0.015, 0.074 ], [ 0.01, 0.078 ], [ 0, 0.084 ] ],
	k: [ [ 0.02, 0 ], [ 0.018, 0.008 ], [ 0.009, 0.064 ], [ 0.014, 0.078 ], [ 0, 0.084 ] ],
};
const TURNED = Object.fromEntries( Object.entries( PROFILES ).map( ( [ kind, profile ] ) => [ kind, lathe( profile, null, 8 ) ] ) );

/** Where square `index` of the server's board (a1 first, then b1 … h8) lies in the hall: white plays from -z. */
export function squareAt( table, index ) {
	const [ file, rank ] = [ index % 8, Math.floor( index / 8 ) ];
	return [ table.x + ( 3.5 - file ) * CHESS_SQUARE, table.z + ( rank - 3.5 ) * CHESS_SQUARE ];
}

/** Every piece of a position (64 letters, '.' empty) on its square of the table. */
function pieces( mesh, table, board ) {
	for ( let index = 0; index < 64; index++ ) {
		const letter = board[ index ];
		const kind = letter.toLowerCase();
		if ( ! TURNED[ kind ] ) {
			continue;
		}
		const paint = letter === kind ? EBONY : IVORY;
		const [ x, z ] = squareAt( table, index );
		shaped( mesh, TURNED[ kind ], paint, { at: [ x, CHESS_SQUARE_TOP, z ] } );
		if ( kind === 'n' ) {
			const ahead = letter === kind ? -1 : 1; // a knight looks towards the other side
			box( mesh, [ x, CHESS_SQUARE_TOP + 0.045, z + ahead * 0.004 ], [ 0.006, 0.013, 0.012 ], paint );
		} else if ( kind === 'k' ) {
			box( mesh, [ x, CHESS_SQUARE_TOP + 0.092, z ], [ 0.002, 0.009, 0.002 ], paint );
			box( mesh, [ x, CHESS_SQUARE_TOP + 0.093, z ], [ 0.007, 0.002, 0.002 ], paint );
		}
	}
}

// The seven segments of a digit ([u, v] of its middle in a cell 1 wide and 2 high, and whether it lies), which are lit for 0–9.
const SEGMENTS = [ [ 0.5, 2, true ], [ 1, 1.5, false ], [ 1, 0.5, false ], [ 0.5, 0, true ], [ 0, 0.5, false ], [ 0, 1.5, false ], [ 0.5, 1, true ] ];
const LIT = [ 'abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg' ];
const CLOCK = Object.freeze( { x: 0.3, half: [ 0.035, 0.022, 0.1 ], cell: 0.006, advance: 0.0115 } );

/** A time written in lit segments on one face of the clock (side: +1 its +x face, -1 its -x face), its middle at z. */
function digits( mesh, text, faceX, side, y, z ) {
	const { cell, advance } = CLOCK;
	const along = -side; // seen from that side, the text reads along -z on the +x face and along +z on the -x face
	let u = -( text.length - 1 ) / 2 * advance;
	const put = ( du, dv, lies ) => {
		const [ hy, hz ] = lies ? [ 0.0007, cell * 0.42 ] : [ cell * 0.42, 0.0007 ];
		box( mesh, [ faceX + side * 0.0006, y + ( dv - 1 ) * cell, z + along * ( u + ( du - 0.5 ) * cell ) ], [ 0.0006, hy, hz ], DIGIT );
	};
	for ( const character of text ) {
		if ( character >= '0' && character <= '9' ) {
			for ( const letter of LIT[ Number( character ) ] ) {
				put( ...SEGMENTS[ letter.charCodeAt( 0 ) - 97 ] );
			}
		} else if ( character === ':' ) {
			put( 0.5, 0.6, true );
			put( 0.5, 1.4, true );
		} else if ( character === '.' ) {
			put( 0.5, 0, true );
		}
		u += advance;
	}
}

/** The chess clock at the table's +x edge: white's time on its -z half, black's on its +z half, on both faces; the running side's button up. */
function chessClock( mesh, table, clock, sinceMs ) {
	const [ hx, hy, hz ] = CLOCK.half;
	const [ cx, cy, cz ] = [ table.x + CLOCK.x, TOP_Y + hy, table.z ];
	box( mesh, [ cx, cy, cz ], [ hx, hy, hz ], CASE );
	[ 'w', 'b' ].forEach( ( side, half ) => {
		const z = cz + ( half === 0 ? -1 : 1 ) * hz / 2;
		const text = formatClock( clockLeft( clock, side, sinceMs ) );
		digits( mesh, text, cx + hx, 1, cy, z );
		digits( mesh, text, cx - hx, -1, cy, z );
		const up = clock.running === side ? 0.012 : 0.004;
		box( mesh, [ cx, cy + hy + up / 2, z ], [ 0.012, up / 2, 0.012 ], BRASS_BUTTON );
	} );
}
/**
 * The live games of the chess tables as one mesh: the pieces, and the clock of a game on time.
 *
 * @param {Array<?{board: ?string, clock: ?{left: {w: number, b: number}, running: ?string}}>} tables ChessRooms::tables, by index
 * @param {number} sinceMs how long ago the server told the clocks
 */
export function chessMesh( tables, sinceMs = 0 ) {
	const mesh = empty();
	CHESS_TABLES.forEach( ( table, index ) => {
		const seen = Array.isArray( tables ) ? tables[ index ] : null;
		if ( ! seen ) {
			return;
		}
		try {
			const part = empty(); // a table is added whole or not at all
			if ( typeof seen.board === 'string' && seen.board.length === 64 ) {
				pieces( part, table, seen.board );
			}
			if ( seen.clock && Number.isFinite( seen.clock.left?.w ) && Number.isFinite( seen.clock.left?.b ) ) {
				chessClock( part, table, seen.clock, sinceMs );
			}
			add( mesh, part );
		} catch ( error ) {
			console.warn( `[Roulette room] chess table ${ index + 1 } could not be drawn:`, error ); // a malformed answer: that table stays bare
		}
	} );
	return mesh;
}
