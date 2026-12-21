// The game room's tables that are played (#87): the four domino tables of roomFurniture.js, each with four chairs
// (chairsRound in roomProps.js): chairs 0 (its -z side) and 1 (+z) are the two players', 2 (+x) and 3 (-x) anybody's
// who sits down to watch. The live game on each table is drawn from GET /api/dominoes/tables (DominoRooms::tables):
// the dominoes laid with their pips, each hand as dominoes standing with no pips to be seen: nobody watching sees a hand.
import { pipLayout } from '../dominoes/DominoTile.js';
import { cellsOf, lying } from '../dominoes/DominoTable.js';
import { FURNITURE } from './roomFurniture.js';
import { KIND, add, box, empty, made, polygon } from './roomGeometry.js';

export const CHAIR = Object.freeze( { out: 0.8, seatY: 0.5, reach: 1.3 } ); // from the table's middle; the seat's top
const TOP_Y = 0.76; // the domino table's top (roomProps.js gameTable)
const FIELD = 0.8; // metres of the top the laid dominoes may fill
const MAX_CELL = 0.024; // half a domino lies on this much at most (the decorations' size)
const THICK = 0.008; // a domino lying
const PIP_LIFT = 0.001; // a pip over the domino's face: no two faces in one plane
const IVORY = made( [ 0.9, 0.86, 0.74 ], KIND.paint );
const PIP = made( [ 0.06, 0.05, 0.045 ], KIND.paint );

/** The domino tables, in the order of the server's tables (hall:0 … hall:3). */
export const DOMINO_TABLES = Object.freeze( FURNITURE.games.filter( ( [ kind ] ) => kind === 'dominoTable' ).map( ( [ , x, z ], index ) => Object.freeze( { game: 'dominoes', index, x, z } ) ) );

// [x, z, yaw] of the four chairs round a table's middle, as chairsRound puts them; a figure on one faces the middle.
const PLACES = [ [ 0, -1, Math.PI ], [ 0, 1, 0 ], [ 1, 0, -Math.PI / 2 ], [ -1, 0, Math.PI / 2 ] ];

/** Every chair of the played tables: where its seat is, which way one sits on it, and whose it is. */
export const GAME_CHAIRS = Object.freeze( DOMINO_TABLES.flatMap( ( table ) => PLACES.map( ( [ x, z, yaw ], chair ) => Object.freeze( {
	game: table.game, table: table.index, chair, player: chair < 2,
	x: table.x + x * CHAIR.out, z: table.z + z * CHAIR.out, y: CHAIR.seatY, yaw, facing: Object.freeze( [ -x, -z ] ),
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
