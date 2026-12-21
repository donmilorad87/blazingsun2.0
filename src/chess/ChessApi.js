import { AccountApi } from '../account/AccountApi.js';

/**
 * The chess API (/api/chess) next to the account's (session()). Every answer is the game as this player sees it.
 * Errors carry the server's message and HTTP status, as AccountApi's do.
 */
export class ChessApi extends AccountApi {
	async #send( method, path, body ) {
		const response = await fetch( this.base + path, {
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

	/** Creates a room (create: true; on a clock of `minutes` each, `increment` seconds a press, or none: null) or joins one. */
	enterChess( room, password, create, minutes = null, increment = 0 ) {
		return this.#send( 'POST', '/chess/enter', { room, password, create, ...( create && minutes !== null && { minutes, increment } ) } );
	}

	/** The game room's chess tables as everybody sees them: { tables: [ null (free) or position, players and clock, … ] }. */
	chessTables() {
		return this.#send( 'GET', '/chess/tables' );
	}

	chessState( room ) {
		return this.#send( 'GET', `/chess/state?room=${ encodeURIComponent( room ) }` );
	}

	/** An open connection on which the server sends the game (JSON, as a message) whenever it changes. */
	chessEvents( room ) {
		return new EventSource( `${ this.base }/chess/events?room=${ encodeURIComponent( room ) }` );
	}

	/** action: 'move' (move: 'e2e4', 'e7e8q'), 'press' (the clock, after one's move), 'resign', 'offer', 'accept', 'decline' or 'rematch'. */
	playChess( room, action, move = '' ) {
		return this.#send( 'POST', '/chess/act', { room, action, move } );
	}
}
