// Walking in the hall of roulettes, as plain arithmetic: where a step leads (the walls, the tables and the stools
// are slid along, never walked through) and which stool is within reach. Nothing here allocates: it runs every frame.
import { COLLIDERS, HALL, SEATS, isFree } from './roomData.js';

/** A walker: the circle it is on the floor, its pace, how fast it turns, from how far it reaches a stool, its gait. */
export const WALKER = Object.freeze( { radius: 0.3, speed: 3.2, turn: 1.8, reach: 1.3, cadence: 4.2 } );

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
