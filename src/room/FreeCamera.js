// The free camera of the hall of roulettes: it walks level with the floor where it looks, rises and sinks, turns,
// and flies to a view (a table, the whole hall). Yaw 0 looks along -z, a quarter turn right along +x; pitch up is positive.
import { CEILING_DROP, HALL, WALLS, intoRooms } from './roomData.js';
import { PictureZoom } from './roomZoom.js';
import { walk } from './roomWalk.js';

const WALK_SPEED = 5; // metres a second
const TURN_SPEED = 1.6; // radians a second
const MARGIN = 0.4; // kept from the walls, the floor and the ceiling
const MAX_PITCH = 1.45;
const FLIGHT = 4; // how fast a flight closes in: this part of what is left, every second
const ARRIVED = 1e-4;
const BREADTH = 0.96; // of the picture's width a table looked down on may take (over)
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );
const PLACE = [ 0, 0 ]; // where a step leads on the floor (written anew, nothing allocated)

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
		this.zoom = new PictureZoom(); // the picture looked at closer (a seat's betting table): drawn and pointed through
	}

	/**
	 * The view that looks square down on a leaning table (along its own up), its far edge up the picture: the far and
	 * the near edge at the heights `top` and `bottom` of the picture (-1 to 1, top over bottom), or, where the picture
	 * is too narrow for the table's breadth then, from as far off as shows all of it.
	 *
	 * @param {{far: number[], near: number[], width: number, up: number[]}} table the middles of its far and near
	 *   edges, its breadth in metres, and its own up (of length 1)
	 * @param {number} aspect the picture's width by its height
	 */
	static over( { far, near, width, up }, aspect, top, bottom ) {
		const tan = Math.tan( FreeCamera.FOV / 2 );
		const along = far.map( ( value, axis ) => value - near[ axis ] );
		const length = Math.hypot( ...along );
		const height = Math.max( length / ( ( top - bottom ) * tan ), width / ( 2 * BREADTH * tan * aspect ) );
		// The table's middle is shown in the middle of its room: the camera is over what the picture's middle shows.
		const back = ( top + bottom ) / 2 * height * tan / length;
		return {
			position: far.map( ( value, axis ) => ( value + near[ axis ] ) / 2 - along[ axis ] * back + up[ axis ] * height ),
			yaw: Math.atan2( along[ 0 ], -along[ 2 ] ),
			pitch: -Math.asin( up[ 1 ] ),
		};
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
		// Called on every frame: nothing is allocated here.
		if ( ! Number.isFinite( forward + right + up + turn + seconds ) || ( forward === 0 && right === 0 && up === 0 && turn === 0 ) ) {
			return;
		}
		this.goal = null;
		this.yaw += turn * TURN_SPEED * seconds;
		const sin = Math.sin( this.yaw );
		const cos = Math.cos( this.yaw );
		const step = WALK_SPEED * seconds;
		// Level with the floor it goes round the walls, from room to room through the doors (over the tables).
		walk( PLACE, this.position[ 0 ], this.position[ 2 ], ( sin * forward + cos * right ) * step, ( sin * right - cos * forward ) * step, MARGIN, WALLS );
		this.#stand( PLACE[ 0 ], this.position[ 1 ] + up * step, PLACE[ 1 ] );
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

	/** Stands there, on the floor of the rooms (the nearest point of it) and under the ceiling. */
	#stand( x, y, z ) {
		intoRooms( PLACE, x, z, 0, false ); // a visitor's camera never goes into a duct
		this.position[ 0 ] = PLACE[ 0 ];
		this.position[ 1 ] = clamp( y, MARGIN, HALL.height - CEILING_DROP - MARGIN ); // under the ceiling's lowest tier
		this.position[ 2 ] = PLACE[ 1 ];
	}

	/** The matrix that brings the hall onto the screen (column-major, as WebGL wants it). */
	viewProjection( aspect ) {
		const cosPitch = Math.cos( this.pitch );
		const ex = this.position[ 0 ];
		const ey = this.position[ 1 ];
		const ez = this.position[ 2 ];
		// The camera's axes: to its right (level), back from what it looks at, and up.
		const rx = Math.cos( this.yaw );
		const rz = Math.sin( this.yaw );
		const bx = -rz * cosPitch;
		const by = -Math.sin( this.pitch );
		const bz = rx * cosPitch;
		const ux = by * rz;
		const uy = bz * rx - bx * rz;
		const uz = -by * rx;
		this.#column( 0, aspect, rx, ux, bx, 0 );
		this.#column( 4, aspect, 0, uy, by, 0 );
		this.#column( 8, aspect, rz, uz, bz, 0 );
		this.#column( 12, aspect, -( rx * ex + rz * ez ), -( ux * ex + uy * ey + uz * ez ), -( bx * ex + by * ey + bz * ez ), 1 );
		const { scale, x, y } = this.zoom; // shown at scale * x + zoom.x: the depth (w) carries the shift
		for ( let at = 0; at < 16; at += 4 ) {
			this.matrix[ at ] = scale * this.matrix[ at ] + x * this.matrix[ at + 3 ];
			this.matrix[ at + 1 ] = scale * this.matrix[ at + 1 ] + y * this.matrix[ at + 3 ];
		}
		return this.matrix;
	}

	/**
	 * The way from the camera through a point of the picture, in the hall: x and y from -1 to 1 (left to right, bottom
	 * to top), as viewProjection( aspect ) puts it there, zoomed. Not of length 1.
	 */
	ray( shownX, shownY, aspect ) {
		const [ x, y ] = this.zoom.unzoom( shownX, shownY );
		const tan = Math.tan( FreeCamera.FOV / 2 );
		const [ cosYaw, sinYaw, cosPitch, sinPitch ] = [ Math.cos( this.yaw ), Math.sin( this.yaw ), Math.cos( this.pitch ), Math.sin( this.pitch ) ];
		const [ across, upwards ] = [ x * tan * aspect, y * tan ];
		// To the right (level), up and forward, as viewProjection() has them.
		return [
			cosYaw * across - sinPitch * sinYaw * upwards + sinYaw * cosPitch,
			cosPitch * upwards + sinPitch,
			sinYaw * across + sinPitch * cosYaw * upwards - cosYaw * cosPitch,
		];
	}

	/**
	 * Whether a ball round a point of the hall may be in the picture viewProjection() made last. It errs towards yes:
	 * what is left out of a picture for this is never seen in it.
	 */
	sees( [ x, y, z ], radius ) {
		const at = ( row ) => this.matrix[ row ] * x + this.matrix[ 4 + row ] * y + this.matrix[ 8 + row ] * z + this.matrix[ 12 + row ];
		const depth = at( 3 );
		const { scale, x: zoomX, y: zoomY } = this.zoom;
		const reach = radius * ( 1 + scale / Math.tan( FreeCamera.FOV / 2 ) + Math.max( Math.abs( zoomX ), Math.abs( zoomY ) ) ); // the ball's width in the picture's measure, at most
		return depth > -radius && Math.abs( at( 0 ) ) <= depth + reach && Math.abs( at( 1 ) ) <= depth + reach;
	}

	/**
	 * Whether a flat four-cornered opening (a door, [x, y, z] corners) may be in the picture viewProjection() made last:
	 * not when all its corners are behind the camera or all beyond the same edge of the picture. Allocates nothing.
	 */
	seesQuad( corners ) {
		const { matrix } = this;
		let [ behind, left, right, below, above ] = [ 0, 0, 0, 0, 0 ]; // how many corners lie beyond each plane
		for ( let index = 0; index < corners.length; index++ ) {
			const corner = corners[ index ];
			// The corner on the picture's planes (clip space): x and y against its depth w, the same for any w.
			const clipX = matrix[ 0 ] * corner[ 0 ] + matrix[ 4 ] * corner[ 1 ] + matrix[ 8 ] * corner[ 2 ] + matrix[ 12 ];
			const clipY = matrix[ 1 ] * corner[ 0 ] + matrix[ 5 ] * corner[ 1 ] + matrix[ 9 ] * corner[ 2 ] + matrix[ 13 ];
			const depth = matrix[ 3 ] * corner[ 0 ] + matrix[ 7 ] * corner[ 1 ] + matrix[ 11 ] * corner[ 2 ] + matrix[ 15 ];
			behind += depth <= FreeCamera.NEAR ? 1 : 0;
			left += clipX < -depth ? 1 : 0;
			right += clipX > depth ? 1 : 0;
			below += clipY < -depth ? 1 : 0;
			above += clipY > depth ? 1 : 0;
		}
		const all = corners.length;
		return behind < all && left < all && right < all && below < all && above < all;
	}

	/** One column of the matrix: a column of the view (what is to the right, up, back; 1 in the last) in perspective. */
	#column( at, aspect, right, up, back, one ) {
		const focal = 1 / Math.tan( FreeCamera.FOV / 2 );
		const depth = FreeCamera.NEAR - FreeCamera.FAR;
		this.matrix[ at ] = focal / aspect * right;
		this.matrix[ at + 1 ] = focal * up;
		this.matrix[ at + 2 ] = ( FreeCamera.FAR + FreeCamera.NEAR ) / depth * back + 2 * FreeCamera.FAR * FreeCamera.NEAR / depth * one;
		this.matrix[ at + 3 ] = -back;
	}
}
