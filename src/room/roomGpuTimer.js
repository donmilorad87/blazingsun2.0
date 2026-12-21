// The graphics card's own time for each part of a picture (the frame meter, ?fps): WebGL 2's timer queries
// (EXT_disjoint_timer_query_webgl2) round each part, read back frames later when the card has the answer, and summed
// over a window of frames. Unlike the frame rate, this does not change with what else the computer is doing.
// Nothing here may make the browser wait for the card: a query is asked about only from the frame after it ended, only
// whether it is answered before its answer is read, and a card that keeps them waiting too long is no longer timed.
// shortcut: WebGL 2 only (no WebGL 1 variant of the extension); without it the meter says nothing of the card's time.

const WINDOW = 60; // frames a reading is averaged over
const MAX_FRAMES_WAITING = 8; // frames of queries in flight at most: beyond, no part is timed until they are answered
const GIVE_UP_FRAMES = 240; // a query unanswered this many frames later: the card is not timed any more

export class GpuTimer {
	/**
	 * @param {WebGL2RenderingContext|WebGLRenderingContext} gl
	 * @return {GpuTimer|null} null where the card's time cannot be read
	 */
	static create( gl ) {
		const isSecond = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
		const ext = isSecond ? gl.getExtension( 'EXT_disjoint_timer_query_webgl2' ) : null;
		return ext ? new GpuTimer( gl, ext ) : null;
	}

	constructor( gl, ext ) {
		this.gl = gl;
		this.ext = ext;
		this.free = []; // queries to use again
		this.pending = []; // [query, label, frame], oldest first
		this.open = null; // the query running now
		this.frame = 0;
		this.timing = true; // whether this frame's parts are timed
		this.gaveUp = false;
		this.sums = new Map(); // label => nanoseconds in this window
		this.frames = new Set(); // the frames whose answers are in this window
		this.reading = ''; // the last window's line
	}

	/** Times what is drawn from now until end() under this label (one at a time). */
	begin( label ) {
		if ( this.open || ! this.timing ) {
			return;
		}
		const query = this.free.pop() ?? this.gl.createQuery();
		this.gl.beginQuery( this.ext.TIME_ELAPSED_EXT, query );
		this.open = [ query, label, this.frame ];
	}

	end() {
		if ( ! this.open ) {
			return;
		}
		this.gl.endQuery( this.ext.TIME_ELAPSED_EXT );
		this.pending.push( this.open );
		this.open = null;
	}

	/** A picture is done: takes the answers of earlier frames the card has, and closes a window every WINDOW frames. */
	finish() {
		const { gl } = this;
		let answered = 0;
		// Oldest first, and only of frames before this one; they are answered in order.
		while ( answered < this.pending.length && this.pending[ answered ][ 2 ] < this.frame && gl.getQueryParameter( this.pending[ answered ][ 0 ], gl.QUERY_RESULT_AVAILABLE ) ) {
			answered++;
		}
		// The card's clock jumped (it slept, its speed changed) while these were timed: their answers are wrong.
		const disjoint = answered > 0 && gl.getParameter( this.ext.GPU_DISJOINT_EXT );
		for ( let index = 0; index < answered; index++ ) {
			const [ query, label, frame ] = this.pending[ index ];
			if ( ! disjoint ) {
				this.sums.set( label, ( this.sums.get( label ) ?? 0 ) + gl.getQueryParameter( query, gl.QUERY_RESULT ) );
				this.frames.add( frame );
			}
			this.free.push( query );
		}
		this.pending.splice( 0, answered );
		if ( this.frames.size >= WINDOW ) {
			this.reading = GpuTimer.line( this.sums, this.frames.size );
			this.sums.clear();
			this.frames.clear();
		}
		this.frame++;
		const oldest = this.pending.length > 0 ? this.pending[ 0 ][ 2 ] : this.frame;
		if ( this.frame - oldest >= GIVE_UP_FRAMES && ! this.gaveUp ) {
			this.gaveUp = true;
			console.warn( '[Roulette room] the graphics card does not answer its timer queries: its time is not measured' );
		}
		this.timing = ! this.gaveUp && this.frame - oldest < MAX_FRAMES_WAITING;
	}

	/**
	 * The meter's line: the card's milliseconds a frame in all, then each part's, the largest first.
	 *
	 * @param {Map<string, number>} sums label => nanoseconds
	 * @param {number} frames how many frames they are of
	 */
	static line( sums, frames ) {
		if ( ! ( frames > 0 ) || sums.size === 0 ) {
			return '';
		}
		const ms = ( nanoseconds ) => ( nanoseconds / frames / 1e6 ).toFixed( 2 );
		const total = [ ...sums.values() ].reduce( ( sum, value ) => sum + value, 0 );
		const parts = [ ...sums ].sort( ( a, b ) => b[ 1 ] - a[ 1 ] ).map( ( [ label, value ] ) => `${ label } ${ ms( value ) }` );
		return `gpu ${ ms( total ) } ms (${ parts.join( ', ' ) })`;
	}
}
