// The hall of roulettes as plain data, in metres: x to the right, y up, z towards the viewer who comes in; the middle
// of the floor is 0, 0, 0. What is drawn (roomGeometry.js) and what walks here (the avatars) both read it.

/** The room inside its walls. */
export const HALL = Object.freeze( { minX: -22, maxX: 22, minZ: -16, maxZ: 16, height: 6.5 } );

export const SEATS_PER_TABLE = 8;

/**
 * An electronic roulette: an octagonal cabinet (its flat sides face the seats; an apothem is the distance from the
 * axis to the middle of a side) with the wheel under a glass dome in its middle.
 */
export const TABLE = Object.freeze( {
	rimApothem: 1.5, // the outer edge of the top
	rimY: 0.95, // the top's height at that edge; the terminals rise from it towards the wheel
	bodyApothem: 1.12, // the cabinet under the top
	wheelY: 0.979, // the wheel's own zero height (its pockets' rim)
	wheelScale: 0.42, // the wheel of Wheel3D (radius 1.2 with its bowl) in metres
	domeY: 1.36, // the top of the glass
	signY: 3.3, // the lower edge of the sign that hangs over the table
} );

/** A stool: where it stands from the table's axis, how wide it is and how high one sits. */
export const STOOL = Object.freeze( { distance: 2.02, radius: 0.24, seatY: 0.78 } );

// Table index = its place in the contract's list (the round clock of table i is shifted by i × 30 s).
const PLACES = [ [ 'french', 'french', 'French Roulette', -8, -6 ], [ 'american', 'american', 'American Roulette', 8, -6 ], [ 'triple-zero', 'triple', 'Triple Zero Roulette', -8, 6 ], [ 'mini', 'mini', 'Mini Roulette', 8, 6 ] ];

/** The tables: key (as the API names them), wheel (as RouletteGame names it), name on the sign, the axis on the floor. */
export const TABLES = Object.freeze( PLACES.map( ( [ key, wheel, name, x, z ], index ) => Object.freeze( { index, key, wheel, name, x, z } ) ) );

function seatAt( table, seat ) {
	const angle = seat / SEATS_PER_TABLE * Math.PI * 2; // seat 0 on the table's +x side, then on towards +z
	const facing = Object.freeze( [ -Math.cos( angle ), -Math.sin( angle ) ] );
	return Object.freeze( {
		table: table.key,
		seat,
		angle,
		x: table.x + Math.cos( angle ) * STOOL.distance,
		y: STOOL.seatY,
		z: table.z + Math.sin( angle ) * STOOL.distance,
		facing, // a step on the floor (x, z) towards the wheel
		yaw: Math.atan2( facing[ 0 ], -facing[ 1 ] ), // the same as a turn: 0 looks along -z, a quarter turn right along +x
	} );
}

/** Every seat of the hall: table by table, seat 0 to 7. */
export const SEATS = Object.freeze( TABLES.flatMap( ( table ) => Array.from( { length: SEATS_PER_TABLE }, ( _, seat ) => seatAt( table, seat ) ) ) );

/** The seat of a table, or null when there is no such table or seat. */
export function seatOf( tableKey, seat ) {
	const table = TABLES.find( ( { key } ) => key === tableKey );
	if ( ! table || ! Number.isInteger( seat ) || seat < 0 || seat >= SEATS_PER_TABLE ) {
		return null;
	}
	return SEATS[ table.index * SEATS_PER_TABLE + seat ];
}

// A table's circle holds the corners of its top and the footrest in front of every side.
const TABLE_RADIUS = TABLE.rimApothem / Math.cos( Math.PI / SEATS_PER_TABLE ) + 0.03;

/** What stands on the floor, each as a circle: the tables first (in their order), then the stools (as SEATS). */
export const COLLIDERS = Object.freeze( [
	...TABLES.map( ( { key, x, z } ) => Object.freeze( { kind: 'table', table: key, x, z, radius: TABLE_RADIUS } ) ),
	...SEATS.map( ( { table, seat, x, z } ) => Object.freeze( { kind: 'stool', table, seat, x, z, radius: STOOL.radius } ) ),
] );

/** Whether a walker (a circle on the floor) is inside the walls and touches no table or stool. */
export function isFree( x, z, radius ) {
	if ( ! Number.isFinite( x ) || ! Number.isFinite( z ) || ! ( radius >= 0 ) ) {
		return false;
	}
	if ( x - radius < HALL.minX || x + radius > HALL.maxX || z - radius < HALL.minZ || z + radius > HALL.maxZ ) {
		return false;
	}
	return COLLIDERS.every( ( collider ) => Math.hypot( collider.x - x, collider.z - z ) >= collider.radius + radius );
}
