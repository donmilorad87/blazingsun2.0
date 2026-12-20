// The zoom of the hall's picture at a seat (#64): the betting table is fitted into the screen (1x) and can be looked
// at closer, up to 3x, with the mouse wheel or two fingers, and dragged with one finger while it is closer. It is a
// zoom of the picture itself: a point x, y of the fitted picture (-1 to 1) is shown at scale * x + this.x, y alike.
// FreeCamera draws and follows a pointer through it, so a click or a tap means what is shown under it at every zoom.
// No DOM here: the points of the pointers are in the picture's pixels (from its top left), its size in width/height.
export const MAX_ZOOM = 3;
const TAP_PX = 6; // a press that moved further than this was a drag, and is no tap
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );

export class PictureZoom {
	constructor() {
		this.width = 1; // of the picture, in CSS pixels (set by whoever feeds it pointers)
		this.height = 1;
		this.fingers = new Map(); // pointer id => [x, y] where it is now
		this.pressed = null; // where the one pointer of a press went down
		this.gesture = false; // the press became a drag or had two fingers: it is no tap
		this.tapped = false; // the last press, all its pointers up, was a tap
		this.reset();
	}

	/** Back to the fit: the picture as the camera makes it. */
	reset() {
		this.scale = 1;
		this.x = 0;
		this.y = 0;
	}

	get zoomed() {
		return this.scale > 1;
	}

	/** While this is true a drag is the zoom's (pinch or move), and does not look round the hall. */
	get holds() {
		return this.zoomed || this.fingers.size > 1;
	}

	/** A point of the picture in pixels, from -1 to 1 (left to right, bottom to top). */
	ndc( x, y ) {
		return [ x / this.width * 2 - 1, 1 - y / this.height * 2 ];
	}

	/** Where a point shown at x, y (-1 to 1) is in the fitted picture. */
	unzoom( x, y ) {
		return [ ( x - this.x ) / this.scale, ( y - this.y ) / this.scale ];
	}

	/** Zooms by a factor round a point (in pixels): what is shown under it stays there. */
	zoomAt( x, y, factor ) {
		if ( ! Number.isFinite( x + y + factor ) || factor <= 0 ) {
			return;
		}
		const at = this.ndc( x, y );
		const under = this.unzoom( ...at );
		this.scale = clamp( this.scale * factor, 1, MAX_ZOOM );
		this.x = at[ 0 ] - this.scale * under[ 0 ];
		this.y = at[ 1 ] - this.scale * under[ 1 ];
		this.#keepCovered();
	}

	/** Moves the zoomed picture by so many pixels. */
	panBy( dx, dy ) {
		if ( ! Number.isFinite( dx + dy ) ) {
			return;
		}
		this.x += dx / this.width * 2;
		this.y -= dy / this.height * 2;
		this.#keepCovered();
	}

	/** The picture always covers the whole view: its edges never come inside it. */
	#keepCovered() {
		const reach = this.scale - 1;
		this.x = clamp( this.x, -reach, reach );
		this.y = clamp( this.y, -reach, reach );
	}

	// ---- Pointers: a press, its moves and its end ----

	press( id, x, y ) {
		if ( this.fingers.size === 0 ) {
			this.pressed = [ x, y ];
			this.gesture = false;
		}
		this.fingers.set( id, [ x, y ] );
		this.gesture ||= this.fingers.size > 1;
	}

	/**
	 * A pressed pointer moved to x, y. Two fingers zoom round their middle and move it with them; one finger moves a
	 * zoomed picture. Returns whether the zoom took the move (otherwise it is the hall's: a look round).
	 */
	drag( id, x, y ) {
		const was = this.fingers.get( id );
		if ( ! was ) {
			return false;
		}
		const other = [ ...this.fingers ].find( ( [ key ] ) => key !== id )?.[ 1 ];
		this.fingers.set( id, [ x, y ] );
		this.gesture ||= Math.hypot( x - this.pressed[ 0 ], y - this.pressed[ 1 ] ) > TAP_PX;
		if ( other ) {
			const apart = Math.hypot( was[ 0 ] - other[ 0 ], was[ 1 ] - other[ 1 ] );
			const middle = [ ( was[ 0 ] + other[ 0 ] ) / 2, ( was[ 1 ] + other[ 1 ] ) / 2 ];
			this.zoomAt( middle[ 0 ], middle[ 1 ], apart > 0 ? Math.hypot( x - other[ 0 ], y - other[ 1 ] ) / apart : 1 );
			this.panBy( ( x + other[ 0 ] ) / 2 - middle[ 0 ], ( y + other[ 1 ] ) / 2 - middle[ 1 ] );
			return true;
		}
		if ( ! this.zoomed ) {
			return false;
		}
		this.panBy( x - was[ 0 ], y - was[ 1 ] );
		return true;
	}

	/** A pointer went up (or was cancelled). */
	release( id ) {
		if ( ! this.fingers.delete( id ) ) {
			return;
		}
		if ( this.fingers.size === 0 ) {
			this.tapped = ! this.gesture;
		}
	}
}
