import { AccountApi } from '../account/AccountApi.js';

/**
 * Calls the PHP API of the Jamb game (/api/jamb). Errors carry the server's message and HTTP status, like
 * AccountApi, whose session() it uses.
 */
export class JambApi {
	constructor( base = '/api' ) {
		this.base = base;
		this.account = new AccountApi( base );
	}

	async #call( method, path, body ) {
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

	session() {
		return this.account.session();
	}

	/** Creates a room (hand: whether its sheets have the hand column) or, with hand null, joins one; resolves to the game. */
	enter( room, password, hand = null ) {
		return this.#call( 'POST', '/jamb/enter', { room, password, create: hand !== null, hand: hand ?? true } );
	}

	/** The game as this player sees it now. */
	state( room ) {
		return this.#call( 'GET', `/jamb/state?room=${ encodeURIComponent( room ) }` );
	}

	/** @return {EventSource} the game (JSON, as a message) whenever either player did something */
	events( room ) {
		return new EventSource( `${ this.base }/jamb/events?room=${ encodeURIComponent( room ) }` );
	}

	/** One action: 'roll', 'hold' (held: six booleans), 'announce' (row), 'write' (column, row) or 'rematch'. */
	act( room, action, { column = '', row = '', held = [] } = {} ) {
		return this.#call( 'POST', '/jamb/act', { room, action, column, row, held } );
	}
}
