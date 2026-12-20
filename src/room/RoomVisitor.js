// A visitor in the hall of roulettes (nobody is logged in): the wheels turn and the balls land as the rounds are
// played, from the public feed of the tables' clocks and last results (docs/roulette-room.md, GET public). The feed
// is asked when the page opens and then once per table and round, a moment after the throw (publicAskIn); there is
// no stream, and nothing of any account. A ball is thrown at its round's throw on the server's clock, as on the
// players' pages (RoomApp.spinTo); nothing else of a result is shown to a visitor.
import { TABLES } from './roomData.js';
import { publicAskIn, readClock, throwMsOf } from './roomRound.js';

const RETRY_MS = 30_000; // the feed did not answer (or too many asked from this address): tried again then

export class RoomVisitor {
	/**
	 * @param {RoomApp} app the hall
	 * @param {Object} [options] the tests' own fetch
	 */
	constructor( app, { url = '/api/roulette-room/public', fetch = ( ...request ) => window.fetch( ...request ) } = {} ) {
		Object.assign( this, { app, url, fetch } );
		this.offsetMs = 0; // the server's clock minus this page's
		this.timer = 0;
		this.left = false;
		app.now = () => Date.now() + this.offsetMs; // the wheels and balls turn on the server's clock
		// A page nobody looks at asks nothing; it asks at once when it is looked at again.
		this.listeners = new AbortController();
		document.addEventListener( 'visibilitychange', () => ! document.hidden && this.#ask(), { signal: this.listeners.signal } );
		this.#ask();
	}

	/** Stops asking (the page is left). */
	destroy() {
		this.left = true;
		clearTimeout( this.timer );
		this.listeners.abort();
	}

	/** Asks the feed, throws the balls it tells of, and sets the time of the next ask. */
	async #ask() {
		clearTimeout( this.timer );
		let wait = RETRY_MS;
		try {
			const response = await this.fetch( this.url, { headers: { Accept: 'application/json' } } );
			if ( ! response.ok ) {
				throw new Error( `status ${ response.status }` );
			}
			wait = this.#show( await response.json() );
		} catch ( error ) {
			console.warn( '[Roulette room] the public feed could not be read:', error );
		}
		if ( ! this.left && ! document.hidden ) {
			clearTimeout( this.timer );
			this.timer = setTimeout( () => this.#ask(), wait );
		}
	}

	/** The feed's answer: the clock is set by it and each table's last number is spun. Returns when to ask again. */
	#show( feed ) {
		const clock = readClock( feed?.clock );
		if ( ! clock || ! Number.isFinite( feed.now_ms ) || ! Array.isArray( feed.tables ) ) {
			console.warn( '[Roulette room] a public feed without a clock or tables:', feed );
			return RETRY_MS;
		}
		this.offsetMs = feed.now_ms - Date.now();
		for ( const table of feed.tables ) {
			const index = TABLES.findIndex( ( { key } ) => key === table?.key );
			const last = Array.isArray( table?.results ) ? table.results[ 0 ] : null;
			const atMs = throwMsOf( table, clock, last?.round_no );
			if ( index !== -1 ) {
				this.app.expect( table.key, throwMsOf( table, clock, table.round_no ), clock.cycle * 1000 );
			}
			if ( index === -1 || typeof last?.number !== 'string' || ! Number.isFinite( atMs ) ) {
				continue;
			}
			const running = this.app.spins[ index ];
			if ( running?.atMs !== atMs || running.number !== last.number ) {
				this.app.spinTo( table.key, last.number, atMs ); // one that is over by now simply lies in its pocket
			}
		}
		return publicAskIn( feed.tables, clock, feed.now_ms );
	}
}
