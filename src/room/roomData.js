// The casino floor as plain data, in metres: x to the right, y up, z towards the viewer who comes in; the middle of
// the roulette room's floor is 0, 0, 0. What is drawn (roomGeometry.js) and what walks here (the avatars) both read it.

/**
 * The rooms (docs/roulette-room.md, "The rooms"): each a rectangle between the middles of its walls, its height. The
 * first is the roulette room, the hall the casino began with. The duct is a room too, only 0.8 m high: only a
 * crawling figure is in it (`crawl`), and it leads to the secret room.
 */
export const ROOMS = Object.freeze( [
	[ 'roulette', 'Roulette Room', -22, 22, -16, 16 ],
	[ 'tombola', 'Tombola & Computers', -22, 22, -56, -16 ],
	[ 'sports', 'Sports Betting', 22, 46, 16, 46 ],
	[ 'cards', 'Card Games', -22, 22, 16, 46 ],
	[ 'lobby', 'Lobby', 22, 46, -56, -16 ],
	[ 'duct', 'Ventilation duct', -44, -22, 30.5, 31.5, 0.8 ],
	[ 'secret', 'Secret Room', -54, -44, 25, 37 ],
	[ 'games', 'Game Room', 22, 46, -16, 16 ],
].map( ( [ key, name, minX, maxX, minZ, maxZ, height = 6.5 ], index ) => Object.freeze( { index, key, name, minX, maxX, minZ, maxZ, height, crawl: height < 1 } ) ) );

/** The roulette room, as the hall was before there were more rooms. */
export const HALL = ROOMS[ 0 ];

/** How far the lowest tier of every ceiling hangs under its recesses (at the room's height): the walls end there. */
export const CEILING_DROP = 1.2;

/**
 * Half a wall's thickness round the rooms' lines; a door: its clear opening, its height, and how wide the posts of its
 * frame are beside it, in the wall (as roomProps.js's DOOR and doorFrame have them).
 */
export const WALL = Object.freeze( { half: 0.1 } );
export const DOOR = Object.freeze( { width: 3, height: 2.8, jamb: 0.22 } );
/** A ventilation grille: the opening low in a wall into a duct, as wide and high as a crawling figure needs. */
export const VENT = Object.freeze( { width: 0.8, height: 0.7, jamb: 0.05 } );

/**
 * The doors, a ring round the rooms: roulette, tombola, lobby, games, sports, cards and back to roulette, and the game
 * room's door to the roulette room; the grilles of the duct. Each: the rooms it joins (keys and indices), their wall's line (`along` x: the wall lies at z = `at`; along
 * z: at x = `at`), the middle of the opening along it, `middle`: that point at half the door's height (x, y, z), and
 * `corners`: the opening's four corners.
 */
export const DOORS = Object.freeze( [
	[ 'roulette', 'tombola', 'x', -16, 0 ],
	[ 'roulette', 'cards', 'x', 16, 0 ],
	[ 'tombola', 'lobby', 'z', 22, -42 ],
	[ 'lobby', 'games', 'x', -16, 34 ],
	[ 'games', 'sports', 'x', 16, 34 ],
	[ 'roulette', 'games', 'z', 22, -4 ],
	[ 'cards', 'sports', 'z', 22, 31 ],
	[ 'cards', 'duct', 'z', -22, 31, VENT ],
	[ 'duct', 'secret', 'z', -44, 31, VENT ],
].map( ( [ one, other, along, at, centre, { width, height, jamb } = DOOR ] ) => Object.freeze( {
	kind: width === DOOR.width ? 'door' : 'vent',
	width,
	height,
	jamb,
	between: Object.freeze( [ one, other ] ),
	rooms: Object.freeze( [ one, other ].map( ( key ) => ROOMS.findIndex( ( room ) => room.key === key ) ) ),
	along,
	at,
	centre,
	middle: Object.freeze( along === 'x' ? [ centre, height / 2, at ] : [ at, height / 2, centre ] ),
	corners: Object.freeze( [ [ -1, 0 ], [ 1, 0 ], [ 1, height ], [ -1, height ] ].map( ( [ side, y ] ) => Object.freeze( along === 'x' ? [ centre + side * width / 2, y, at ] : [ at, y, centre + side * width / 2 ] ) ) ),
} ) ) );

/** Where one comes into each room (the view buttons put one there): a spot of free floor and the yaw looking in. */
export const ENTRIES = Object.freeze( {
	roulette: Object.freeze( { x: 0, z: 13, yaw: 0 } ),
	tombola: Object.freeze( { x: 0, z: -19, yaw: 0 } ),
	sports: Object.freeze( { x: 25, z: 31, yaw: Math.PI / 2 } ), // from the card room's door, the counter ahead
	cards: Object.freeze( { x: 0, z: 19, yaw: Math.PI } ),
	lobby: Object.freeze( { x: 34, z: -19, yaw: 0 } ), // from the game room's door, down the lobby's length
	games: Object.freeze( { x: 25, z: -4, yaw: Math.PI / 2 } ), // from the roulette room's door
} );

/** The room a point of the floor is in (on a shared wall's line: the first of them), or -1 outside them all. */
export function roomIndexAt( x, z ) {
	for ( let index = 0; index < ROOMS.length; index++ ) {
		const room = ROOMS[ index ];
		if ( x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ ) {
			return index;
		}
	}
	return -1;
}

/**
 * The point of the rooms nearest to x, z, kept `inset` from their lines: out = [x, z] (x, z itself inside one). One
 * who does not crawl (`crawling` false) is never put in a duct.
 */
export function intoRooms( out, x, z, inset = 0, crawling = true ) {
	let least = Infinity;
	for ( let index = 0; index < ROOMS.length; index++ ) {
		const { minX, maxX, minZ, maxZ, crawl } = ROOMS[ index ];
		if ( crawl && ! crawling ) {
			continue;
		}
		const nx = Math.min( maxX - inset, Math.max( minX + inset, x ) );
		const nz = Math.min( maxZ - inset, Math.max( minZ + inset, z ) );
		const apart = Math.hypot( nx - x, nz - z );
		if ( apart < least ) {
			least = apart;
			out[ 0 ] = nx;
			out[ 1 ] = nz;
		}
	}
	return out;
}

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

/**
 * The counters, each against a wall: its room, the middle of its top on the floor, its length, where its front looks
 * (a yaw: 0 along -z, a quarter turn along +x) and who works behind it (roomFigure's figures). Models only: nothing is
 * sold yet.
 */
export const COUNTER = Object.freeze( { depth: 0.92, behind: 0.8, back: 1.6 } ); // depth: roomProps.js counter()
export const COUNTERS = Object.freeze( [
	[ 'roulette', 22 - WALL.half - COUNTER.back, 2.5, 5, -Math.PI / 2, [ 'male' ] ], // beside the game room's door
	[ 'tombola', -22 + WALL.half + COUNTER.back, -36, 9, Math.PI / 2, [ 'female', 'female', 'female' ] ],
	[ 'sports', 46 - WALL.half - COUNTER.back, 31, 7, -Math.PI / 2, [ 'female', 'female' ] ], // opposite the card room's door
	[ 'cards', 0, 46 - WALL.half - COUNTER.back, 5, 0, [ 'male' ] ],
].map( ( [ room, x, z, length, yaw, workers ] ) => Object.freeze( { room, x, z, length, yaw, workers: Object.freeze( workers ) } ) ) );

/**
 * Where a counter's workers stand: [x, z] of each, spread along it behind its top, and the yaw they look along (its
 * front's).
 */
export function workersOf( counter ) {
	const [ forwardX, forwardZ ] = [ Math.sin( counter.yaw ), -Math.cos( counter.yaw ) ];
	const [ rightX, rightZ ] = [ Math.cos( counter.yaw ), Math.sin( counter.yaw ) ];
	const count = counter.workers.length;
	return counter.workers.map( ( figure, index ) => {
		const along = ( ( index + 0.5 ) / count - 0.5 ) * counter.length;
		return { figure, x: counter.x - forwardX * COUNTER.behind + rightX * along, z: counter.z - forwardZ * COUNTER.behind + rightZ * along, yaw: counter.yaw };
	} );
}

/**
 * The tables of the card room (models only, no games yet): where each stands on the floor and what it is. They lie
 * in the middles of the cells of the room's ceiling (roomRooms.js), each under its ring of light; the way from the
 * door to the counter runs between the two middle columns.
 */
export const CARD_TABLES = Object.freeze( [
	[ 'blackjack', -16.5, 23.5 ], [ 'blackjack', -5.5, 23.5 ], [ 'blackjack', 5.5, 23.5 ], [ 'craps', 16.5, 23.5 ],
	[ 'poker', -16.5, 38.5 ], [ 'poker', -5.5, 38.5 ], [ 'poker', 5.5, 38.5 ],
].map( ( [ kind, x, z ] ) => Object.freeze( { kind, x, z } ) ) );

/** A rectangle along the axes round a turned one: its middle, how long it is (across the turn) and how deep. */
function boxOf( kind, x, z, yaw, length, depth ) {
	const across = Math.abs( Math.cos( yaw ) ) > 0.5;
	return Object.freeze( { kind, x, z, hx: ( across ? length : depth ) / 2, hz: ( across ? depth : length ) / 2 } );
}

// A counter's box reaches from its front back to the wall: nobody walks behind it to the workers.
const counterBox = ( counter ) => {
	const [ forwardX, forwardZ ] = [ Math.sin( counter.yaw ), -Math.cos( counter.yaw ) ];
	const shift = ( COUNTER.depth / 2 - COUNTER.back ) / 2; // from the top's middle towards the wall
	return boxOf( 'counter', counter.x + forwardX * shift, counter.z + forwardZ * shift, counter.yaw, counter.length + 0.1, COUNTER.depth / 2 + COUNTER.back );
};

/** The wall boxes of the rooms (each wall once), with the openings of the doors left out of them. */
function wallBoxes() {
	const boxes = new Map();
	// The posts of a door's frame are in its wall: the way through is the clear opening.
	for ( const room of ROOMS ) {
		const sides = [ [ 'x', room.minZ, room.minX, room.maxX ], [ 'x', room.maxZ, room.minX, room.maxX ], [ 'z', room.minX, room.minZ, room.maxZ ], [ 'z', room.maxX, room.minZ, room.maxZ ] ];
		for ( const [ along, at, from, to ] of sides ) {
			const gaps = DOORS.filter( ( door ) => door.along === along && door.at === at && door.centre > from && door.centre < to ).sort( ( a, b ) => a.centre - b.centre );
			const stops = [ from - WALL.half, ...gaps.flatMap( ( { centre, width } ) => [ centre - width / 2, centre + width / 2 ] ), to + WALL.half ];
			for ( let index = 0; index < stops.length; index += 2 ) {
				const [ low, high ] = [ stops[ index ], stops[ index + 1 ] ];
				const middle = ( low + high ) / 2;
				const box = along === 'x' ? { kind: 'wall', x: middle, z: at, hx: ( high - low ) / 2, hz: WALL.half } : { kind: 'wall', x: at, z: middle, hx: WALL.half, hz: ( high - low ) / 2 };
				boxes.set( `${ box.x },${ box.z },${ box.hx },${ box.hz }`, Object.freeze( box ) );
			}
		}
	}
	return [ ...boxes.values() ];
}

/** A grille in its opening: what keeps one who does not crawl out of a duct (the opening's width, a wall's depth). */
const GRILLES = DOORS.filter( ( { kind } ) => kind === 'vent' ).map( ( { along, at, centre, width } ) => Object.freeze( along === 'x' ? { kind: 'grille', x: centre, z: at, hx: width / 2, hz: WALL.half } : { kind: 'grille', x: at, z: centre, hx: WALL.half, hz: width / 2 } ) );

/** The walls alone, and the grilles: what a camera flying through the rooms is kept out of. */
export const WALLS = Object.freeze( [ ...wallBoxes(), ...GRILLES ] );

// A table's circle holds the corners of its top and the footrest in front of every side.
const TABLE_RADIUS = TABLE.rimApothem / Math.cos( Math.PI / SEATS_PER_TABLE ) + 0.03;

/**
 * What stands on the floor: the tables (in their order) and the stools (as SEATS) as circles (x, z, radius), then the
 * walls and the counters as boxes along the axes (x, z, half sizes hx, hz).
 */
export const COLLIDERS = Object.freeze( [
	...TABLES.map( ( { key, x, z } ) => Object.freeze( { kind: 'table', table: key, x, z, radius: TABLE_RADIUS } ) ),
	...SEATS.map( ( { table, seat, x, z } ) => Object.freeze( { kind: 'stool', table, seat, x, z, radius: STOOL.radius } ) ),
	...WALLS,
	...COUNTERS.map( counterBox ),
] );

/** What a crawling walker goes round: the same but the grilles, which it crawls through. */
export const CRAWL_COLLIDERS = Object.freeze( COLLIDERS.filter( ( { kind } ) => kind !== 'grille' ) );

/** How far a circle at x, z is from a collider's edge (negative inside it). */
export function clearance( collider, x, z ) {
	if ( collider.radius !== undefined ) {
		return Math.hypot( collider.x - x, collider.z - z ) - collider.radius;
	}
	const [ dx, dz ] = [ Math.abs( x - collider.x ) - collider.hx, Math.abs( z - collider.z ) - collider.hz ];
	return dx > 0 || dz > 0 ? Math.hypot( Math.max( dx, 0 ), Math.max( dz, 0 ) ) : Math.max( dx, dz );
}

/** Whether a walker (a circle on the floor) is in the rooms and touches no wall, table, stool or counter. */
export function isFree( x, z, radius, colliders = COLLIDERS ) {
	if ( ! Number.isFinite( x ) || ! Number.isFinite( z ) || ! ( radius >= 0 ) || roomIndexAt( x, z ) < 0 ) {
		return false;
	}
	return colliders.every( ( collider ) => clearance( collider, x, z ) >= radius );
}

// The rooms seen through a door are found from the door that showed them (roomsSeen): none yet = -1.
const SEEN_THROUGH = new Int8Array( ROOMS.length );

/** Whether the way from the eye (x, z) to a door's opening (its middle or either end) passes through another door. */
function through( eye, door, entry ) {
	const [ ex, ez ] = [ eye[ 0 ], eye[ 2 ] ];
	for ( let end = -1; end <= 1; end++ ) {
		const along = door.centre + end * door.width / 2;
		const [ px, pz ] = door.along === 'x' ? [ along, door.at ] : [ door.at, along ];
		const [ from, to, side, ahead ] = entry.along === 'x' ? [ ez, pz, ex, px ] : [ ex, px, ez, pz ];
		const part = ( entry.at - from ) / ( to - from );
		if ( part > 0 && part < 1 && Math.abs( side + ( ahead - side ) * part - entry.centre ) <= entry.width / 2 ) {
			return true;
		}
	}
	return false;
}

/**
 * Which rooms a picture shows: out[i] for ROOMS[i]. The room of the eye, and every room behind a door the picture shows
 * (`sees`, the camera's test) that is seen from the eye's room or through the doors that lead there. Outside every
 * room, all are drawn. Allocates nothing: it runs every frame.
 *
 * @param {boolean[]} out
 * @param {number[]} eye the camera's [x, y, z]
 * @param {function(Object): boolean} sees whether a door's opening (its `corners`) may be in the picture
 */
export function roomsSeen( out, eye, sees ) {
	const here = roomIndexAt( eye[ 0 ], eye[ 2 ] );
	out.fill( here < 0 );
	if ( here < 0 ) {
		return out;
	}
	out[ here ] = true;
	SEEN_THROUGH.fill( -1 );
	for ( let depth = 1; depth < ROOMS.length; depth++ ) {
		let more = false;
		for ( let index = 0; index < DOORS.length; index++ ) {
			const door = DOORS[ index ];
			const [ one, other ] = door.rooms;
			const from = out[ one ] && ! out[ other ] ? one : ( out[ other ] && ! out[ one ] ? other : -1 );
			if ( from < 0 || ! sees( door ) || ( SEEN_THROUGH[ from ] >= 0 && ! through( eye, door, DOORS[ SEEN_THROUGH[ from ] ] ) ) ) {
				continue;
			}
			const beyond = from === one ? other : one;
			out[ beyond ] = true;
			SEEN_THROUGH[ beyond ] = index;
			more = true;
		}
		if ( ! more ) {
			break;
		}
	}
	return out;
}
