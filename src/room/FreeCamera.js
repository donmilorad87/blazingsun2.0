// The free camera of the hall of roulettes: it walks level with the floor where it looks, rises and sinks, turns,
// and flies to a view (a table, the whole hall). Yaw 0 looks along -z, a quarter turn right along +x; pitch up is positive.
import { HALL } from './roomData.js';

const WALK_SPEED = 5; // metres a second
const TURN_SPEED = 1.6; // radians a second
const MARGIN = 0.4; // kept from the walls, the floor and the ceiling
const MAX_PITCH = 1.45;
const FLIGHT = 4; // how fast a flight closes in: this part of what is left, every second
const ARRIVED = 1e-4;
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );

export class FreeCamera {
	static FOV = 1.0;
	static NEAR = 0.15;
	static FAR = 90;

	constructor() {
		this.position = [ 0, 3.4, 14.5 ];
		this.yaw = 0;
		this.pitch = -0.2;
		this.goal = null; // the view it is flying to
		this.matrix = new Float32Array( 16 ); // written anew by viewProjection(): nothing is allocated while drawing
	}

	/** Stands at a view at once: { position: [x, y, z], yaw, pitch }. */
	place( { position, yaw, pitch } ) {
		this.goal = null;
		this.yaw = yaw;
		this.pitch = clamp( pitch, -MAX_PITCH, MAX_PITCH );
		this.#stand( position[ 0 ], position[ 1 ], position[ 2 ] );
	}

	/** Flies there over the next steps. */
	flyTo( view ) {
		this.goal = view;
	}

	/** Turns the look by these angles (a drag of the pointer). */
	lookBy( yaw, pitch ) {
		if ( ! Number.isFinite( yaw ) || ! Number.isFinite( pitch ) ) {
			return;
		}
		this.goal = null;
		this.yaw += yaw;
		this.pitch = clamp( this.pitch + pitch, -MAX_PITCH, MAX_PITCH );
	}

	/**
	 * Walks for so many seconds.
	 *
	 * @param {{forward: number, right: number, up: number, turn: number}} keys each -1, 0 or 1
	 * @param {number} seconds
	 */
	move( { forward, right, up, turn }, seconds ) {
		if ( ! [ forward, right, up, turn, seconds ].every( Number.isFinite ) || ( forward === 0 && right === 0 && up === 0 && turn === 0 ) ) {
			return;
		}
		this.goal = null;
		this.yaw += turn * TURN_SPEED * seconds;
		const [ sin, cos ] = [ Math.sin( this.yaw ), Math.cos( this.yaw ) ];
		const step = WALK_SPEED * seconds;
		this.#stand( this.position[ 0 ] + ( sin * forward + cos * right ) * step, this.position[ 1 ] + up * step, this.position[ 2 ] + ( sin * right - cos * forward ) * step );
	}

	/** One step of a flight, if it is on one. */
	step( seconds ) {
		const { goal, position } = this;
		if ( ! goal || ! ( seconds > 0 ) ) {
			return;
		}
		const part = 1 - Math.exp( -FLIGHT * seconds );
		// The short way round to the goal's yaw.
		const turn = Math.atan2( Math.sin( goal.yaw - this.yaw ), Math.cos( goal.yaw - this.yaw ) );
		this.yaw += turn * part;
		this.pitch += ( goal.pitch - this.pitch ) * part;
		this.#stand( position[ 0 ] + ( goal.position[ 0 ] - position[ 0 ] ) * part, position[ 1 ] + ( goal.position[ 1 ] - position[ 1 ] ) * part, position[ 2 ] + ( goal.position[ 2 ] - position[ 2 ] ) * part );
		const left = Math.abs( turn ) + Math.abs( goal.pitch - this.pitch ) + Math.abs( goal.position[ 0 ] - position[ 0 ] ) + Math.abs( goal.position[ 1 ] - position[ 1 ] ) + Math.abs( goal.position[ 2 ] - position[ 2 ] );
		if ( left < ARRIVED ) {
			this.goal = null;
		}
	}

	#stand( x, y, z ) {
		this.position[ 0 ] = clamp( x, HALL.minX + MARGIN, HALL.maxX - MARGIN );
		this.position[ 1 ] = clamp( y, MARGIN, HALL.height - MARGIN );
		this.position[ 2 ] = clamp( z, HALL.minZ + MARGIN, HALL.maxZ - MARGIN );
	}

	/** The matrix that brings the hall onto the screen (column-major, as WebGL wants it). */
	viewProjection( aspect ) {
		const [ sinYaw, cosYaw, sinPitch, cosPitch ] = [ Math.sin( this.yaw ), Math.cos( this.yaw ), Math.sin( this.pitch ), Math.cos( this.pitch ) ];
		const [ ex, ey, ez ] = this.position;
		// The camera's axes: to its right, up, and back from what it looks at.
		const [ rx, rz ] = [ cosYaw, sinYaw ];
		const [ bx, by, bz ] = [ -sinYaw * cosPitch, -sinPitch, cosYaw * cosPitch ];
		const [ ux, uy, uz ] = [ by * rz, bz * rx - bx * rz, -by * rx ];
		const focal = 1 / Math.tan( FreeCamera.FOV / 2 );
		const depth = ( FreeCamera.FAR + FreeCamera.NEAR ) / ( FreeCamera.NEAR - FreeCamera.FAR );
		const depthMove = 2 * FreeCamera.FAR * FreeCamera.NEAR / ( FreeCamera.NEAR - FreeCamera.FAR );
		const m = this.matrix;
		const column = ( at, right, up, back, one ) => {
			m[ at ] = focal / aspect * right;
			m[ at + 1 ] = focal * up;
			m[ at + 2 ] = depth * back + depthMove * one;
			m[ at + 3 ] = -back;
		};
		column( 0, rx, ux, bx, 0 );
		column( 4, 0, uy, by, 0 );
		column( 8, rz, uz, bz, 0 );
		column( 12, -( rx * ex + rz * ez ), -( ux * ex + uy * ey + uz * ez ), -( bx * ex + by * ey + bz * ez ), 1 );
		return m;
	}
}
