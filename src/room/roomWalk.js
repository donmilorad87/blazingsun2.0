// Walking in the hall of roulettes, as plain arithmetic: where a step leads (the walls, the tables and the stools
// are slid along, never walked through) and which stool is within reach. Nothing here allocates: it runs every frame.
import { SEATS, intoRooms, isFree } from './roomData.js';
import { FLOOR } from './roomFurniture.js';

/**
 * A walker: the circle it is on the floor, its pace, how fast it turns, from how far it reaches a stool, its gait,
 * and its pace running and crouched (as parts of the walking pace).
 */
export const WALKER = Object.freeze( { radius: 0.3, speed: 3.2, turn: 1.8, reach: 1.3, cadence: 4.2, run: 2, crouched: 0.5, crawled: 0.3 } );
/**
 * A jump: how high (metres), how long (seconds), how long one touches the floor before the next (long enough for the
 * peers to be told a landing between bunny hops: RoomMesh SEND_MS), and how long a press waits for the landing and that touch.
 */
export const JUMP = Object.freeze( { height: 0.5, seconds: 0.6, rest: 0.1, buffer: 0.3 } );
/** What a walker does, as the moves tell it (the server takes these). */
export const POSES = Object.freeze( [ 'stand', 'run', 'crouch', 'jump', 'crawl', 'sit' ] ); // sit: on a chair of the game room (a stool is a seat of the server's)
const SETTLE = 8; // running, crouching and crawling come and go: this part of the way to them every second

const GAP = 1e-6; // kept from what is touched, so that rounding never puts the walker inside it
const PASSES = 3; // pushed out of one circle, the walker may touch the next

/** An angle brought between -π and π (what the server takes as a direction). */
export function wrapAngle( angle ) {
	return Math.atan2( Math.sin( angle ), Math.cos( angle ) );
}

/**
 * The step on the floor for what is pressed: out = [dx, dz]. Yaw 0 looks along -z, as the camera does; pressing
 * forward and sideways together is no faster than either.
 *
 * @param {Float32Array|number[]} out
 * @param {number} forward -1 to 1
 * @param {number} right -1 to 1
 * @param {number} yaw where the walker looks
 * @param {number} distance metres walked at full pace
 */
export function stride( out, forward, right, yaw, distance ) {
	const pressed = Math.hypot( forward, right );
	if ( ! Number.isFinite( pressed + yaw + distance ) || pressed === 0 ) {
		out[ 0 ] = 0;
		out[ 1 ] = 0;
		return out;
	}
	const scale = distance / Math.max( 1, pressed );
	const sin = Math.sin( yaw );
	const cos = Math.cos( yaw );
	out[ 0 ] = ( sin * forward + cos * right ) * scale;
	out[ 1 ] = ( sin * right - cos * forward ) * scale;
	return out;
}

/** Pushes the point in `at` out of a box (x, z, half sizes hx, hz) grown by `least`, the shortest way. */
function outOfBox( at, box, least ) {
	const [ dx, dz ] = [ at[ 0 ] - box.x, at[ 1 ] - box.z ];
	const [ overX, overZ ] = [ Math.abs( dx ) - box.hx, Math.abs( dz ) - box.hz ];
	if ( overX >= least || overZ >= least ) {
		return;
	}
	if ( overX > 0 && overZ > 0 ) { // beside a corner: out of the rounded corner
		const apart = Math.hypot( overX, overZ );
		if ( apart < least ) {
			at[ 0 ] = box.x + Math.sign( dx ) * ( box.hx + overX / apart * least );
			at[ 1 ] = box.z + Math.sign( dz ) * ( box.hz + overZ / apart * least );
		}
	} else if ( overX > overZ ) {
		at[ 0 ] = box.x + ( dx < 0 ? -1 : 1 ) * ( box.hx + least );
	} else {
		at[ 1 ] = box.z + ( dz < 0 ? -1 : 1 ) * ( box.hz + least );
	}
}

const AT = [ 0, 0 ];

/** Where a walker who wants to be at x, z ends: in the rooms and pushed out of everything it would stand in. */
function settle( out, x, z, radius, colliders ) {
	intoRooms( AT, x, z ); // onto the floor; the walls (colliders) keep it off their lines but at the doors
	for ( let pass = 0; pass < PASSES; pass++ ) {
		for ( let index = 0; index < colliders.length; index++ ) {
			const collider = colliders[ index ];
			const least = ( collider.radius ?? 0 ) + radius + GAP;
			if ( collider.radius === undefined ) {
				outOfBox( AT, collider, least );
				continue;
			}
			const apart = Math.hypot( AT[ 0 ] - collider.x, AT[ 1 ] - collider.z );
			if ( apart < least && apart > 0 ) {
				AT[ 0 ] = collider.x + ( AT[ 0 ] - collider.x ) / apart * least;
				AT[ 1 ] = collider.z + ( AT[ 1 ] - collider.z ) / apart * least;
			}
		}
	}
	out[ 0 ] = AT[ 0 ];
	out[ 1 ] = AT[ 1 ];
	return isFree( AT[ 0 ], AT[ 1 ], radius, colliders );
}

/** One short step (no longer than a wall is thick, grown by the walker): slid along, or passed on one side. */
function stepOnce( out, x, z, dx, dz, radius, colliders ) {
	const length = Math.hypot( dx, dz );
	if ( settle( out, x + dx, z + dz, radius, colliders ) && Math.hypot( out[ 0 ] - x, out[ 1 ] - z ) > length * 0.1 ) {
		return true;
	}
	// Straight against it: a step to one side instead (the next steps slide round).
	if ( settle( out, x - dz, z + dx, radius, colliders ) && Math.hypot( out[ 0 ] - x, out[ 1 ] - z ) > length * 0.1 ) {
		return true;
	}
	out[ 0 ] = x;
	out[ 1 ] = z;
	return false;
}

/** The longest piece a step is taken in: shorter than a wall is thick, so that no step passes through one. */
export const PIECE = 0.1;
const MAX_PIECES = 16; // a tenth of a second running is 0.64 m: 7 pieces

/**
 * One step of a walker from x, z by dx, dz: out = [x, z] where it stands afterwards. What is in the way is slid
 * along; met head-on, it is passed on one side; where nothing helps (a corner), the walker stays where it was. From
 * room to room it goes only through the doors.
 *
 * @param {number[]} out
 * @param {number} radius the walker's circle
 * @param {Object[]} [colliders] what it may not walk into (roomFurniture's FLOOR, or roomData's WALLS alone for a camera)
 */
export function walk( out, x, z, dx, dz, radius = WALKER.radius, colliders = FLOOR ) {
	const length = Math.hypot( dx, dz );
	out[ 0 ] = x;
	out[ 1 ] = z;
	if ( ! Number.isFinite( x + z + length ) || length === 0 ) {
		return out;
	}
	const pieces = Math.min( MAX_PIECES, Math.ceil( length / PIECE ) );
	for ( let piece = 0; piece < pieces; piece++ ) {
		if ( ! stepOnce( out, out[ 0 ], out[ 1 ], dx / pieces, dz / pieces, radius, colliders ) ) {
			break;
		}
	}
	return out;
}

/** How high a jump is so many seconds after it began: an arc, 0 on the floor (before, after, or not jumping). */
export function jumpLift( seconds ) {
	if ( ! ( seconds > 0 && seconds < JUMP.seconds ) ) {
		return 0;
	}
	const part = seconds / JUMP.seconds;
	return 4 * JUMP.height * part * ( 1 - part );
}

/**
 * One frame of a walker's gait, written into it (allocates nothing): `crouch`, `crawl` and `run` (0 to 1, eased), `air` (seconds
 * into a jump, -1 on the floor), `ground` (seconds on the floor since the last jump), `queued` (how long a press still
 * waits for the floor), `lift` (metres over the floor)
 * and `speed` (the part of the walking pace).
 *
 * @param {{crouch: number, run: number, air: number, ground: number, lift: number, speed: number}} walker
 * @param {{run: boolean, crouch: boolean, crawl?: boolean, jump: boolean, moving: boolean}} wants what is pressed, and
 *   whether it walks (crawling, one neither runs, crouches nor jumps)
 * @param {number} seconds
 * @return {string} the pose of POSES the others are told
 */
export function stepGait( walker, wants, seconds ) {
	if ( seconds > 0 ) {
		const part = 1 - Math.exp( -SETTLE * seconds );
		const crawling = Boolean( wants.crawl );
		walker.crouch += ( ( wants.crouch && ! crawling ? 1 : 0 ) - walker.crouch ) * part;
		walker.crawl = ( walker.crawl || 0 ) + ( ( crawling ? 1 : 0 ) - ( walker.crawl || 0 ) ) * part;
		walker.run += ( ( wants.run && ! wants.crouch && ! crawling ? 1 : 0 ) - walker.run ) * part;
		walker.queued = wants.jump && ! crawling ? JUMP.buffer : Math.max( 0, ( walker.queued || 0 ) - seconds ); // a press waits a moment
		if ( walker.air < 0 && walker.queued > 0 && walker.ground >= JUMP.rest ) {
			walker.air = 0; // no jump from the air: only from the floor
			walker.queued = 0;
		}
		if ( walker.air >= 0 ) {
			walker.air += seconds;
			if ( walker.air >= JUMP.seconds ) {
				walker.air = -1;
				walker.ground = 0;
			}
		} else {
			walker.ground += seconds;
		}
		walker.lift = jumpLift( walker.air );
		walker.speed = 1 + ( WALKER.run - 1 ) * walker.run - ( 1 - WALKER.crouched ) * walker.crouch - ( 1 - WALKER.crawled ) * walker.crawl;
	}
	if ( walker.air >= 0 ) {
		return 'jump';
	}
	if ( wants.crawl ) {
		return 'crawl';
	}
	if ( wants.crouch ) {
		return 'crouch';
	}
	return wants.run && wants.moving ? 'run' : 'stand';
}

// The camera of a player: behind and above a walker (FOLLOW) or at its eyes (FIRST, a little forward of its middle);
// seated, at the eyes over the stool (EYES: on an upright screen, which shows less to the sides, a little further
// back and higher) or behind and over the right shoulder (OVER), where the whole seated figure and the table are seen.
// The wheel moves the camera behind a walker between `near` and `far`; nearer than near it is at the eyes.
export const FOLLOW = Object.freeze( { behind: 4.8, height: 2.75, pitch: -0.3, crouched: 0.6, near: 1.2, far: 9, magnify: 4 } );
const WHEEL_FOLLOW = 0.0025; // per pixel of a wheel's turn: a notch (100 px) is about a quarter nearer or further
const FIRST = Object.freeze( { forward: 0.12, crouched: 0.4 } );
// Crawling, the camera comes down to a crawler's eyes (in a duct 0.8 m high) and close behind it.
const CRAWLED = Object.freeze( { eyes: 0.5, height: 0.62, behind: 1.3 } );
const EYES = Object.freeze( { wide: { height: 1.9, forward: 0.12, pitch: -0.72 }, upright: { height: 2.3, forward: -0.18, pitch: -0.68 } } );
// Over the shoulder: not much higher than the head, so that the shoulder is seen beside the betting table and not
// over it, and turned to look at the seat's terminal (`aim` in front of the stool).
const OVER = Object.freeze( { behind: 0.75, side: 0.6, height: 2.05, pitch: -0.55, aim: 0.9 } );

/**
 * Where the camera of a walker is: out = [x, y, z]. It looks where the walker looks (yaw); the crouch lowers it (the
 * crawl down to a crawler's eyes, close behind), and
 * from the eyes a jump lifts it (from behind it stays calm).
 *
 * @param {number[]} out
 * @param {{x: number, z: number, crouch: number, crawl?: number, lift: number}} walker
 * @param {number} yaw
 * @param {boolean} firstPerson
 * @param {number} eyes the eyes' height of the walker's figure, standing
 * @param {number} behind how far behind it the camera is when not at the eyes
 */
export function walkerView( out, walker, yaw, firstPerson, eyes, behind = FOLLOW.behind ) {
	const [ sin, cos ] = [ Math.sin( yaw ), Math.cos( yaw ) ];
	const crawl = walker.crawl || 0;
	const ahead = firstPerson ? FIRST.forward : -( behind + ( Math.min( behind, CRAWLED.behind ) - behind ) * crawl );
	out[ 0 ] = walker.x + sin * ahead;
	// From behind, the further back the higher: as high as FOLLOW.height at the usual distance.
	const upright = firstPerson ? eyes + walker.lift - walker.crouch * FIRST.crouched : eyes + ( FOLLOW.height - eyes ) * behind / FOLLOW.behind - walker.crouch * FOLLOW.crouched;
	out[ 1 ] = upright + ( ( firstPerson ? CRAWLED.eyes : CRAWLED.height ) - upright ) * crawl;
	out[ 2 ] = walker.z - cos * ahead;
	return out;
}

/**
 * The camera after a turn of the wheel while walking (deltaY in pixels, up = in): nearer or further behind, at the eyes
 * once nearer than FOLLOW.near; at the eyes it magnifies the view (to FOLLOW.magnify times, to watch a board),
 * and out again it comes back to 1x, then one notch more to just behind.
 *
 * @param {{behind: number, first: boolean, magnify?: number}} view
 * @param {number} deltaY
 * @return {{behind: number, first: boolean, magnify: number}}
 */
export function followZoom( view, deltaY ) {
	if ( ! Number.isFinite( deltaY ) || deltaY === 0 ) {
		return view;
	}
	const magnify = view.magnify ?? 1;
	if ( view.first ) {
		if ( deltaY < 0 || magnify > 1 ) { // at the eyes the wheel magnifies, and comes back to 1x before leaving them
			const more = magnify * Math.exp( -deltaY * WHEEL_FOLLOW );
			return { behind: FOLLOW.near, first: true, magnify: Math.min( FOLLOW.magnify, more < 1.001 ? 1 : more ) };
		}
		return { behind: FOLLOW.near, first: false, magnify: 1 };
	}
	const behind = view.behind * Math.exp( deltaY * WHEEL_FOLLOW );
	if ( behind < FOLLOW.near * 0.999 ) {
		return { behind: FOLLOW.near, first: view.behind <= FOLLOW.near * 1.001, magnify: 1 };
	}
	return { behind: Math.min( FOLLOW.far, behind ), first: false, magnify: 1 };
}

/**
 * The view of a seated player: { position, yaw, pitch }, from the eyes or over the shoulder.
 *
 * @param {{x: number, z: number, yaw: number, facing: number[]}} seat one of roomData's SEATS
 * @param {boolean} over
 * @param {boolean} upright the picture is higher than wide
 */
export function seatView( seat, over, upright ) {
	const [ fx, fz ] = seat.facing;
	if ( over ) {
		// To the right of one looking along (fx, fz) is (-fz, fx).
		const [ x, z ] = [ seat.x - fx * OVER.behind - fz * OVER.side, seat.z - fz * OVER.behind + fx * OVER.side ];
		const [ toX, toZ ] = [ seat.x + fx * OVER.aim - x, seat.z + fz * OVER.aim - z ];
		return { position: [ x, OVER.height, z ], yaw: Math.atan2( toX, -toZ ), pitch: OVER.pitch };
	}
	const eyes = upright ? EYES.upright : EYES.wide;
	return { position: [ seat.x + fx * eyes.forward, eyes.height, seat.z + fz * eyes.forward ], yaw: seat.yaw, pitch: eyes.pitch };
}

/** The stool nearest to x, z that is within reach: its place in SEATS, or -1. */
export function nearestSeat( x, z, reach = WALKER.reach ) {
	let nearest = -1;
	let least = reach;
	for ( let index = 0; index < SEATS.length; index++ ) {
		const apart = Math.hypot( SEATS[ index ].x - x, SEATS[ index ].z - z );
		if ( apart <= least ) {
			least = apart;
			nearest = index;
		}
	}
	return nearest;
}
