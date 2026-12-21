// The graphics card's own time for each part of a picture (the frame meter, ?fps): WebGL 2's timer queries
// (EXT_disjoint_timer_query_webgl2) round each part, read back a few frames later when the card has the answer, and
// summed over a window of frames. Unlike the frame rate, this does not change with what else the computer is doing.
// shortcut: WebGL 2 only (no WebGL 1 variant of the extension); without it the meter says nothing of the card's time.

const WINDOW = 60; // frames a reading is averaged over
const MAX_PENDING = 256; // queries waiting for their answer at most (beyond: a part is not timed that frame)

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
		this.pending = []; // [query, label, frame]
		this.open = null; // the query running now
		this.frame = 0;
		this.sums = new Map(); // label => nanoseconds in this window
		this.frames = new Set(); // the frames whose answers are in this window
		this.reading = ''; // the last window's line
	}

	/** Times what is drawn from now until end() under this label (one at a time). */
	begin( label ) {
		if ( this.open || this.pending.length >= MAX_PENDING ) {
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

	/** A picture is done: takes the answers the card has, and closes a window every WINDOW frames of them. */
	finish() {
		const { gl } = this;
		this.frame++;
		const disjoint = gl.getParameter( this.ext.GPU_DISJOINT_EXT ); // the card's clock jumped: these answers are wrong
		let taken = 0;
		for ( ; taken < this.pending.length; taken++ ) {
			const [ query, label, frame ] = this.pending[ taken ];
			if ( ! gl.getQueryParameter( query, gl.QUERY_RESULT_AVAILABLE ) ) {
				break; // they are answered in order
			}
			if ( ! disjoint ) {
				this.sums.set( label, ( this.sums.get( label ) ?? 0 ) + gl.getQueryParameter( query, gl.QUERY_RESULT ) );
				this.frames.add( frame );
			}
			this.free.push( query );
		}
		this.pending.splice( 0, taken );
		if ( this.frames.size >= WINDOW ) {
			this.reading = GpuTimer.line( this.sums, this.frames.size );
			this.sums.clear();
			this.frames.clear();
		}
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
