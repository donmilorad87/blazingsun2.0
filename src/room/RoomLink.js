// The hall of roulettes' line to its server (docs/roulette-room.md): the live stream of events first, then the
// state (and the state again whenever the stream comes back, because the stream replays nothing), and what a player
// asks for: to sit, to stand, to tell where they walk, to bet and to hear what a round threw. It tells the page with
// events of its own:
//   'state'   detail: what GET state answered
//   'event'   detail: one event of the hall (pos, sit, stand, bets, clear, result)
//   'offline' detail: { status }: the stream was refused (401 not logged in, 409 the hall is full, 503 no live hub,
//             0 no answer); but for 401 it is tried again, and the state is asked meanwhile
//   'live'    the stream is open

export const MOVE_MS = 220; // between two moves told while walking: under the server's 5 a second
export const HEARTBEAT_MS = 5000; // standing or sitting still: "I am here", which also keeps the seat
export const RETRY_MS = 5000; // a refused stream is tried again, and the state asked, this often
const CLOSED = 2; // EventSource.CLOSED: the browser has given the stream up (it was refused)

/** When the next POST move is due: at once when walking (but not too often), now and then when still. */
export class MoveThrottle {
	constructor() {
		this.reset();
	}

	/** The next ask is due at once (the figure changed, a seat was taken). */
	reset() {
		this.sentMs = -Infinity;
		this.x = NaN;
		this.z = NaN;
		this.dir = NaN;
		this.pose = '';
	}

	/**
	 * @param {boolean} moves false: only the heartbeat is due (everybody hears the moves peer to peer, RoomMesh)
	 * @param {string} pose what the figure does (roomWalk's POSES): a change is a move
	 */
	due( nowMs, x, z, dir, moves = true, pose = 'stand' ) {
		const since = nowMs - this.sentMs;
		const moved = x !== this.x || z !== this.z || dir !== this.dir || pose !== this.pose;
		return since >= HEARTBEAT_MS || ( moves && moved && since >= MOVE_MS );
	}

	sent( nowMs, x, z, dir, pose = 'stand' ) {
		Object.assign( this, { sentMs: nowMs, x, z, dir, pose } );
	}
}

export class RoomLink extends EventTarget {
	/**
	 * @param {Object} [options] the tests' own fetch, EventSource and timer
	 */
	constructor( { base = '/api/roulette-room', fetch = ( ...request ) => window.fetch( ...request ), EventSource = globalThis.EventSource, setTimeout = ( ...timer ) => globalThis.setTimeout( ...timer ) } = {} ) {
		super();
		Object.assign( this, { base, fetch, EventSource, setTimeout } );
		this.source = null;
		this.timer = 0;
		this.refused = 0; // why the stream was refused last, until it opens again
	}

	/** Opens the stream; the state is asked as soon as (and whenever) it is open. */
	open() {
		this.close();
		const source = new this.EventSource( `${ this.base }/events` );
		this.source = source;
		source.addEventListener( 'open', () => {
			this.refused = 0;
			this.#tell( 'live' );
			this.refresh();
		} );
		source.addEventListener( 'message', ( { data } ) => this.#heard( data ) );
		source.addEventListener( 'error', () => this.#failed( source ) );
	}

	/** Stops listening and trying. */
	close() {
		this.source?.close();
		this.source = null;
		clearTimeout( this.timer );
	}

	/** Asks the state and tells it; null when it could not be had. */
	async refresh() {
		const askedMs = performance.now();
		try {
			const state = await this.#send( 'GET', '/state' );
			this.stateAskedMs = askedMs; // while 'state' is told: when it was asked (an answer can overtake a later change)
			this.#tell( 'state', state );
			return state;
		} catch ( error ) {
			console.warn( '[Roulette room] the state could not be read:', error );
			if ( error.status === 401 ) {
				this.close();
				this.#tell( 'offline', { status: 401 } );
			}
			return null;
		}
	}

	/** Takes a seat: answers { table, seat, figure, expires_in }, or throws the server's refusal (message, status). */
	sit( table, seat, figure ) {
		return this.#send( 'POST', '/sit', { table, seat, figure } );
	}

	stand() {
		return this.#send( 'POST', '/stand' );
	}

	/** Tells where the figure is and what it does (roomWalk's POSES): answers { ok, seated }. */
	move( x, z, dir, figure, pose ) {
		return this.#send( 'POST', '/move', { x, z, dir, figure, pose } );
	}

	/** Places chips at the table one sits at: answers { round_no, credits, stake, bets }, or throws the refusal. */
	bets( table, bets ) {
		return this.#send( 'POST', '/bets', { table, bets } );
	}

	/** Takes one's chips of the running round back: answers { round_no, credits, refunded }. */
	clear( table ) {
		return this.#send( 'POST', '/bets/clear', { table } );
	}

	/** What a round threw and paid: answers { table, round_no, number, color, won, credits }; 409 before the throw. */
	result( table, round ) {
		return this.#send( 'GET', `/result?table=${ encodeURIComponent( table ) }&round=${ encodeURIComponent( round ) }` );
	}

	#tell( name, detail ) {
		this.dispatchEvent( new CustomEvent( name, { detail } ) );
	}

	#heard( data ) {
		let event = null;
		try {
			event = JSON.parse( data );
		} catch ( error ) {
			console.warn( '[Roulette room] an event that is not JSON:', error );
		}
		if ( event && typeof event === 'object' ) {
			this.#tell( 'event', event );
		}
	}

	/** The stream broke. While the browser reconnects by itself there is nothing to do; a refused one is asked why. */
	async #failed( source ) {
		if ( source !== this.source || source.readyState !== CLOSED ) {
			return;
		}
		this.refused ||= await this.#why();
		if ( source !== this.source ) {
			return; // closed, or opened anew, while asking
		}
		if ( this.refused !== 200 ) {
			this.#tell( 'offline', { status: this.refused } );
		}
		if ( this.refused === 401 ) {
			this.close();
			return;
		}
		if ( this.refused === 200 ) {
			this.refused = 0; // it would have opened: a passing fault
		}
		this.refresh();
		this.timer = this.setTimeout( () => this.open(), RETRY_MS );
	}

	/** The status the stream answers with (EventSource does not show it): asked once with fetch, and let go at once. */
	async #why() {
		const asked = new AbortController();
		try {
			return ( await this.fetch( `${ this.base }/events`, { credentials: 'same-origin', cache: 'no-store', signal: asked.signal } ) ).status;
		} catch ( error ) {
			console.warn( '[Roulette room] the live stream does not answer:', error );
			return 0;
		} finally {
			asked.abort();
		}
	}

	async #send( method, path, body ) {
		const response = await this.fetch( this.base + path, {
			method,
			credentials: 'same-origin',
			cache: 'no-store',
			...( body && { body: JSON.stringify( body ), headers: { 'Content-Type': 'application/json' } } ),
		} );
		const payload = await response.json().catch( () => ( {} ) );
		if ( ! response.ok ) {
			throw Object.assign( new Error( payload.error || `Request failed (${ response.status })` ), { status: response.status } );
		}
		return payload;
	}
}
