// Walking in the hall of roulettes, as plain arithmetic: where a step leads (the walls, the tables and the stools
// are slid along, never walked through) and which stool is within reach. Nothing here allocates: it runs every frame.
import { COLLIDERS, HALL, SEATS, isFree } from './roomData.js';

/**
 * A walker: the circle it is on the floor, its pace, how fast it turns, from how far it reaches a stool, its gait,
 * and its pace running and crouched (as parts of the walking pace).
 */
export const WALKER = Object.freeze( { radius: 0.3, speed: 3.2, turn: 1.8, reach: 1.3, cadence: 4.2, run: 2, crouched: 0.5 } );
/** A jump: how high (metres), how long (seconds), and how long one stands before the next (so the others see each). */
export const JUMP = Object.freeze( { height: 0.5, seconds: 0.6, rest: 0.25 } );
/** What a walker does, as the moves tell it (the server takes these). */
export const POSES = Object.freeze( [ 'stand', 'run', 'crouch', 'jump' ] );
const SETTLE = 8; // running and crouching come and go: this part of the way to them every second

const GAP = 1e-6; // kept from what is touched, so that rounding never puts the walker inside it
const PASSES = 3; // pushed out of one circle, the walker may touch the next
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );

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

/** Where a walker who wants to be at x, z ends: inside the walls and pushed out of every circle it would stand in. */
function settle( out, x, z, radius ) {
	let nx = x;
	let nz = z;
	for ( let pass = 0; pass < PASSES; pass++ ) {
		nx = clamp( nx, HALL.minX + radius + GAP, HALL.maxX - radius - GAP );
		nz = clamp( nz, HALL.minZ + radius + GAP, HALL.maxZ - radius - GAP );
		for ( let index = 0; index < COLLIDERS.length; index++ ) {
			const collider = COLLIDERS[ index ];
			const apart = Math.hypot( nx - collider.x, nz - collider.z );
			const least = collider.radius + radius + GAP;
			if ( apart < least && apart > 0 ) {
				nx = collider.x + ( nx - collider.x ) / apart * least;
				nz = collider.z + ( nz - collider.z ) / apart * least;
			}
		}
	}
	out[ 0 ] = nx;
	out[ 1 ] = nz;
	return isFree( nx, nz, radius );
}

/**
 * One step of a walker from x, z by dx, dz: out = [x, z] where it stands afterwards. What is in the way is slid
 * along; met head-on, it is passed on one side; where nothing helps (a corner), the walker stays where it was.
 */
export function walk( out, x, z, dx, dz, radius = WALKER.radius ) {
	const length = Math.hypot( dx, dz );
	if ( ! Number.isFinite( x + z + length ) || length === 0 ) {
		out[ 0 ] = x;
		out[ 1 ] = z;
		return out;
	}
	if ( settle( out, x + dx, z + dz, radius ) && Math.hypot( out[ 0 ] - x, out[ 1 ] - z ) > length * 0.1 ) {
		return out;
	}
	// Straight against it: a step to one side instead (the next steps slide round).
	if ( settle( out, x - dz, z + dx, radius ) && Math.hypot( out[ 0 ] - x, out[ 1 ] - z ) > length * 0.1 ) {
		return out;
	}
	out[ 0 ] = x;
	out[ 1 ] = z;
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
 * One frame of a walker's gait, written into it (allocates nothing): `crouch` and `run` (0 to 1, eased), `air` (seconds
 * into a jump, -1 on the floor), `ground` (seconds on the floor since the last jump), `lift` (metres over the floor)
 * and `speed` (the part of the walking pace).
 *
 * @param {{crouch: number, run: number, air: number, ground: number, lift: number, speed: number}} walker
 * @param {{run: boolean, crouch: boolean, jump: boolean, moving: boolean}} wants what is pressed, and whether it walks
 * @param {number} seconds
 * @return {string} the pose of POSES the others are told
 */
export function stepGait( walker, wants, seconds ) {
	if ( seconds > 0 ) {
		const part = 1 - Math.exp( -SETTLE * seconds );
		walker.crouch += ( ( wants.crouch ? 1 : 0 ) - walker.crouch ) * part;
		walker.run += ( ( wants.run && ! wants.crouch ? 1 : 0 ) - walker.run ) * part;
		if ( walker.air < 0 && wants.jump && walker.ground >= JUMP.rest ) {
			walker.air = 0; // no jump from the air: only from the floor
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
		walker.speed = 1 + ( WALKER.run - 1 ) * walker.run - ( 1 - WALKER.crouched ) * walker.crouch;
	}
	if ( walker.air >= 0 ) {
		return 'jump';
	}
	if ( wants.crouch ) {
		return 'crouch';
	}
	return wants.run && wants.moving ? 'run' : 'stand';
}

// The camera of a player: behind and above a walker (FOLLOW) or at its eyes (FIRST, a little forward of its middle);
// seated, at the eyes over the stool (EYES: on an upright screen, which shows less to the sides, a little further
// back and higher) or behind and over the right shoulder (OVER), where the whole seated figure and the table are seen.
export const FOLLOW = Object.freeze( { behind: 4.8, height: 2.75, pitch: -0.3, crouched: 0.6 } );
const FIRST = Object.freeze( { forward: 0.12, crouched: 0.4 } );
const EYES = Object.freeze( { wide: { height: 1.9, forward: 0.12, pitch: -0.72 }, upright: { height: 2.3, forward: -0.18, pitch: -0.68 } } );
// Over the shoulder: not much higher than the head, so that the shoulder is seen beside the betting table and not
// over it, and turned to look at the seat's terminal (`aim` in front of the stool).
const OVER = Object.freeze( { behind: 0.75, side: 0.6, height: 2.05, pitch: -0.55, aim: 0.9 } );

/**
 * Where the camera of a walker is: out = [x, y, z]. It looks where the walker looks (yaw); the crouch lowers it, and
 * from the eyes a jump lifts it (from behind it stays calm).
 *
 * @param {number[]} out
 * @param {{x: number, z: number, crouch: number, lift: number}} walker
 * @param {number} yaw
 * @param {boolean} firstPerson
 * @param {number} eyes the eyes' height of the walker's figure, standing
 */
export function walkerView( out, walker, yaw, firstPerson, eyes ) {
	const [ sin, cos ] = [ Math.sin( yaw ), Math.cos( yaw ) ];
	const ahead = firstPerson ? FIRST.forward : -FOLLOW.behind;
	out[ 0 ] = walker.x + sin * ahead;
	out[ 1 ] = firstPerson ? eyes + walker.lift - walker.crouch * FIRST.crouched : FOLLOW.height - walker.crouch * FOLLOW.crouched;
	out[ 2 ] = walker.z - cos * ahead;
	return out;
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
