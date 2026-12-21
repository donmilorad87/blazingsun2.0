// Where the furniture of the casino floor stands (the props of roomProps.js), room by room, and what of it one cannot
// walk through: every piece on the floor is a box of its FOOTPRINT; the pictures on the walls hang over the heads.
// A piece is [kind of PROPS, x, z, yaw]: yaw as the figures turn (0: its front looks along -z, a quarter turn: +x).
import { CARD_TABLES, COLLIDERS, DOOR, DOORS, WALL } from './roomData.js';
import { FOOTPRINT } from './roomProps.js';

const [ EAST, WEST, SOUTH ] = [ -Math.PI / 2, Math.PI / 2, Math.PI ]; // the front towards the room from that wall (north: 0)
const SLOT_GAP = 1.1; // between the middles of two slot machines in a bank
const PILASTER = 0.13; // a slot machine stands this far off its wall, clear of the pilasters

/** A bank of slot machines along a wall at x (their backs to it), their middles from z on, so many. */
const slotBank = ( x, yaw, fromZ, count ) => Array.from( { length: count }, ( _, index ) => [ 'slotMachine', x, fromZ + index * SLOT_GAP, yaw ] );
const slotX = ( wallX, inwards ) => wallX + inwards * ( WALL.half + PILASTER + FOOTPRINT.slotMachine.z );
// A palm beside each door, on both its sides, in the room `inwards` from the door's wall.
const besideDoor = ( door, inwards ) => [ -1, 1 ].map( ( side ) => {
	const along = door.centre + side * ( DOOR.width / 2 + DOOR.jamb + FOOTPRINT.pottedPalm.x + 0.05 );
	const off = door.at + inwards * ( WALL.half + FOOTPRINT.pottedPalm.z + 0.05 );
	return door.along === 'x' ? [ 'pottedPalm', along, off, 0 ] : [ 'pottedPalm', off, along, 0 ];
} );
// A palm in each corner of a rectangle (the room's floor inside its walls).
const corners = ( minX, maxX, minZ, maxZ ) => [ [ minX, minZ ], [ maxX, minZ ], [ minX, maxZ ], [ maxX, maxZ ] ].map( ( [ x, z ] ) => [
	'pottedPalm', x + Math.sign( ( minX + maxX ) / 2 - x ) * ( WALL.half + FOOTPRINT.pottedPalm.x + 0.05 ), z + Math.sign( ( minZ + maxZ ) / 2 - z ) * ( WALL.half + FOOTPRINT.pottedPalm.z + 0.05 ), 0,
] );
const doorOf = ( one, other ) => DOORS.find( ( { between } ) => between[ 0 ] === one && between[ 1 ] === other );

/** The furniture of every room, by key. */
export const FURNITURE = Object.freeze( {
	// 25 slot machines on the side walls (none where the counter is), plants between their banks and by the doors.
	roulette: [
		...[ -12.4, -2.2, 8 ].flatMap( ( z ) => slotBank( slotX( -22, 1 ), WEST, z, 5 ) ),
		...[ -12.4, 8 ].flatMap( ( z ) => slotBank( slotX( 22, -1 ), EAST, z, 5 ) ),
		[ 'snakePlant', -21.35, -5.1, WEST ], [ 'snakePlant', -21.35, 5.1, WEST ], [ 'monstera', 20.95, -5.4, 0 ], [ 'monstera', 20.95, 5.4, 0 ],
		...besideDoor( doorOf( 'roulette', 'tombola' ), 1 ), ...besideDoor( doorOf( 'roulette', 'cards' ), -1 ),
		...corners( -22, 22, -16, 16 ),
	],
	// 30 computer desks in two blocks of three columns and five rows facing the board, the drum under the dome.
	tombola: [
		...[ -13, -10.5, -8, 8, 10.5, 13 ].flatMap( ( x ) => [ -21, -24, -27, -30, -33 ].map( ( z ) => [ 'computerDesk', x, z, SOUTH ] ) ),
		[ 'tombolaDrum', 0, -48.5, SOUTH ],
		[ 'numberBoard', 0, -56 + WALL.half + FOOTPRINT.numberBoard.z, SOUTH ],
		[ 'snakePlant', -21.35, -41.3, WEST ], [ 'snakePlant', -21.35, -30.7, WEST ], [ 'topiary', -3.2, -54.5, 0 ], [ 'topiary', 3.2, -54.5, 0 ],
		...besideDoor( doorOf( 'roulette', 'tombola' ), -1 ), ...besideDoor( doorOf( 'tombola', 'sports' ), -1 ),
		...corners( -22, 22, -56, -16 ),
	],
	// 8 large screens on the north and east walls, two rows of high tables with bar stools, plants at the counter's ends.
	sports: [
		...[ 25.07, 31.02, 36.98, 42.93 ].map( ( x ) => [ 'tv', x, -56 + WALL.half + FOOTPRINT.tv.z, SOUTH ] ), // between the pilasters
		...[ -53.12, -47.56, -42, -36.44 ].map( ( z ) => [ 'tv', 46 - WALL.half - FOOTPRINT.tv.z, z, EAST ] ),
		...[ [ 32, -48 ], [ 40, -48 ], [ 32, -40 ], [ 40, -40 ], [ 30, -32.6 ], [ 34, -32.6 ], [ 38, -32.6 ], [ 42, -32.6 ] ].map( ( [ x, z ] ) => [ 'highTable', x, z, 0 ] ),
		[ 'snakePlant', 31.6, -29.35, 0 ], [ 'snakePlant', 40.4, -29.35, 0 ],
		...besideDoor( doorOf( 'tombola', 'sports' ), 1 ),
		...corners( 22, 46, -56, -28 ),
	],
	// 3 blackjack, 3 poker and a craps table, each under its ring of the ceiling; plants by the walls.
	cards: [
		...CARD_TABLES.map( ( { kind, x, z } ) => [ `${ kind }Table`, x, z, 0 ] ),
		[ 'monstera', 16.5, 38.5, 0 ], [ 'snakePlant', -3.2, 45.4, 0 ], [ 'snakePlant', 3.2, 45.4, 0 ], [ 'topiary', -21.45, 31, 0 ], [ 'topiary', 21.45, 31, 0 ],
		...besideDoor( doorOf( 'roulette', 'cards' ), 1 ),
		...corners( -22, 22, 16, 46 ),
	],
} );

/** What hangs on a wall or stands in its plane: no collider (the door frame's posts are in its wall's box). */
export const OVERHEAD = new Set( [ 'tv', 'numberBoard', 'doorFrame' ] );

/** The box on the floor of a piece: its footprint, turned (by quarter turns) to stand where it stands. */
function footprintBox( [ kind, x, z, yaw ] ) {
	const { x: hx, z: hz } = FOOTPRINT[ kind ];
	const across = Math.abs( Math.sin( yaw ) ) > 0.5;
	return Object.freeze( { kind, x, z, hx: across ? hz : hx, hz: across ? hx : hz } );
}

/** Everything a walker goes round: the hall's tables, stools, walls and counters, and every piece of furniture. */
export const FLOOR = Object.freeze( [
	...COLLIDERS,
	...Object.values( FURNITURE ).flat().filter( ( [ kind ] ) => ! OVERHEAD.has( kind ) ).map( footprintBox ),
] );
