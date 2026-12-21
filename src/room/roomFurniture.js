// Where the furniture of the casino floor stands (the props of roomProps.js), room by room, and what of it one cannot
// walk through: every piece on the floor is a box of its FOOTPRINT; the pictures on the walls hang over the heads.
// A piece is [kind of PROPS, x, z, yaw]: yaw as the figures turn (0: its front looks along -z, a quarter turn: +x).
import { CARD_TABLES, COLLIDERS, DOOR, DOORS, WALL } from './roomData.js';
import { FOOTPRINT } from './roomProps.js';

const [ EAST, WEST, SOUTH ] = [ -Math.PI / 2, Math.PI / 2, Math.PI ]; // the front towards the room from that wall (north: 0)
const SLOT_GAP = 1.1; // between the middles of two slot machines in a bank
const PILASTER = 0.13; // a slot machine stands this far off its wall, clear of the pilasters
const LOUNGE = FOOTPRINT.coffeeTable.z + 0.25 + FOOTPRINT.wingChair.z; // from a coffee table's middle to its armchairs'
const STOOL = FOOTPRINT.slotMachine.z + 0.12 + FOOTPRINT.barStool.z; // from a slot machine's middle to its bar stool's

/**
 * A bank of slot machines along a wall at x (their backs to it), their middles from z on, so many, a bar stool before
 * each one (its sitter looking at the machine).
 */
const slotBank = ( x, yaw, fromZ, count ) => Array.from( { length: count }, ( _, index ) => [
	[ 'slotMachine', x, fromZ + index * SLOT_GAP, yaw ],
	[ 'barStool', x + Math.sin( yaw ) * STOOL, fromZ + index * SLOT_GAP, -yaw ],
] ).flat();
/** Four armchairs round a coffee table at x, z, each facing it. */
const lounge = ( x, z ) => [
	[ 'coffeeTable', x, z, 0 ],
	[ 'wingChair', x, z + LOUNGE, 0 ], [ 'wingChair', x, z - LOUNGE, SOUTH ], [ 'wingChair', x + LOUNGE, z, EAST ], [ 'wingChair', x - LOUNGE, z, WEST ],
];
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
		[ 'snakePlant', -21.35, -5.1, WEST ], [ 'snakePlant', -21.35, 5.1, WEST ], [ 'monstera', 20.95, 6.4, 0 ], // the east wall's middle: the game room's door, the counter
		...besideDoor( doorOf( 'roulette', 'tombola' ), 1 ), ...besideDoor( doorOf( 'roulette', 'cards' ), -1 ),
		...corners( -22, 22, -16, 16 ),
	],
	// 45 computer desks in three blocks of three columns and five rows facing the board (the aisles between them lead
	// from the door to the drum), the drum under the dome.
	tombola: [
		...[ -13, -10.5, -8, -2.5, 0, 2.5, 8, 10.5, 13 ].flatMap( ( x ) => [ -21, -24, -27, -30, -33 ].map( ( z ) => [ 'computerDesk', x, z, SOUTH ] ) ),
		[ 'tombolaDrum', 0, -48.5, SOUTH ],
		[ 'numberBoard', 0, -56 + WALL.half + FOOTPRINT.numberBoard.z, SOUTH ],
		[ 'snakePlant', -21.35, -41.3, WEST ], [ 'snakePlant', -21.35, -30.7, WEST ], [ 'topiary', -3.2, -54.5, 0 ], [ 'topiary', 3.2, -54.5, 0 ],
		...besideDoor( doorOf( 'roulette', 'tombola' ), -1 ), ...besideDoor( doorOf( 'tombola', 'lobby' ), -1 ),
		...corners( -22, 22, -56, -16 ),
	],
	// 8 large screens on the south and east walls (between the pilasters), the counter on the east wall opposite the
	// card room's door, low tables with chairs in the room's four quarters, the way from both doors to the counter free.
	sports: [
		...[ 25.07, 31.02, 36.98, 42.93 ].map( ( x ) => [ 'tv', x, 46 - WALL.half - FOOTPRINT.tv.z, 0 ] ),
		...[ 19.08, 25.04, 36.96, 42.92 ].map( ( z ) => [ 'tv', 46 - WALL.half - FOOTPRINT.tv.z, z, EAST ] ),
		...[ 28, 40 ].flatMap( ( x ) => [ 20.5, 25.5, 37, 42 ].map( ( z ) => [ 'loungeTable', x, z, 0 ] ) ),
		[ 'snakePlant', 45.39, 27, EAST ], [ 'snakePlant', 45.39, 35, EAST ],
		...besideDoor( doorOf( 'games', 'sports' ), 1 ), ...besideDoor( doorOf( 'cards', 'sports' ), 1 ),
		...corners( 22, 46, 16, 46 ),
	],
	// 3 blackjack, 3 poker and a craps table, each under its ring of the ceiling; plants by the walls.
	cards: [
		...CARD_TABLES.map( ( { kind, x, z } ) => [ `${ kind }Table`, x, z, 0 ] ),
		[ 'monstera', 16.5, 38.5, 0 ], [ 'snakePlant', -3.2, 45.4, 0 ], [ 'snakePlant', 3.2, 45.4, 0 ], // the west wall's middle: the duct's grille, bare
		...besideDoor( doorOf( 'roulette', 'cards' ), 1 ), ...besideDoor( doorOf( 'cards', 'sports' ), -1 ),
		...corners( -22, 22, 16, 46 ),
	],
	// No counter and no game: six seating groups (four leather armchairs round a coffee table) either side of the aisle
	// that runs down the lobby from the sports room's door, under its chandeliers; palms by the doors and in the corners.
	lobby: [
		...[ 28, 40 ].flatMap( ( x ) => [ -50, -37, -24 ].flatMap( ( z ) => lounge( x, z ) ) ),
		...besideDoor( doorOf( 'tombola', 'lobby' ), 1 ), ...besideDoor( doorOf( 'lobby', 'games' ), -1 ),
		...corners( 22, 46, -56, -16 ),
	],
	// A quiet club: chess tables west of the aisle that runs from the lobby's door to the sports room's, dominoes and
	// jamb east of it, bookcases along the east wall, the way in from the roulette room free.
	games: [
		...[ 26.5, 30 ].flatMap( ( x ) => [ -11, 3, 9 ].map( ( z ) => [ 'chessTable', x, z, 0 ] ) ),
		...[ 38.5, 42.5 ].flatMap( ( x ) => [ [ 'dominoTable', x, -10, 0 ], [ 'dominoTable', x, -4, 0 ], [ 'jambTable', x, 4, 0 ], [ 'jambTable', x, 10, 0 ] ] ),
		...[ -12, -6, 0, 6, 12 ].map( ( z ) => [ 'bookcase', 46 - WALL.half - FOOTPRINT.bookcase.z, z, EAST ] ),
		...besideDoor( doorOf( 'roulette', 'games' ), 1 ), ...besideDoor( doorOf( 'lobby', 'games' ), 1 ), ...besideDoor( doorOf( 'games', 'sports' ), -1 ),
		...corners( 22, 46, -16, 16 ),
	],
	duct: [],
	// Behind the duct: a private poker table with thrones under its chandelier, a safe in the wall, two sofas, palms in the corners.
	secret: [
		[ 'privatePokerTable', -49, 31, 0 ],
		[ 'safe', -54 + WALL.half + FOOTPRINT.safe.z + 0.05, 28, WEST ],
		[ 'sofa', -49, 25 + WALL.half + FOOTPRINT.sofa.z + 0.05, SOUTH ], [ 'sofa', -49, 37 - WALL.half - FOOTPRINT.sofa.z - 0.05, 0 ],
		...corners( -54, -44, 25, 37 ),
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

/** What a crawling walker goes round: the same, but it crawls through the grilles of the ducts. */
export const CRAWL_FLOOR = Object.freeze( FLOOR.filter( ( { kind } ) => kind !== 'grille' ) );
