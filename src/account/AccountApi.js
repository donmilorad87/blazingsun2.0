/**
 * Calls the PHP API of the Blazing Sun account (/api/account) and of the games that use it (/api/bingo, /api/dominoes).
 * Errors carry the server's message and HTTP status.
 */
export class AccountApi {
	/** Where the header remembers that someone is logged in (src/js/AccountLink.js): the username, nothing secret. */
	static STORAGE_KEY = 'blazing-account';

	constructor( base = '/api' ) {
		this.base = base;
	}

	async #call( method, path, body ) {
		const isForm = body instanceof FormData;
		const response = await fetch( this.base + path, {
			method,
			credentials: 'same-origin',
			cache: 'no-store',
			...( body && { body: isForm ? body : JSON.stringify( body ) } ),
			...( body && ! isForm && { headers: { 'Content-Type': 'application/json' } } ),
		} );
		const payload = await response.json().catch( () => ( {} ) );
		if ( ! response.ok ) {
			throw Object.assign( new Error( payload.error || `Request failed (${ response.status })` ), { status: response.status } );
		}
		return payload;
	}

	/** Keeps the header's "Log in" / username link in step with the session. */
	static #remember( user ) {
		try {
			if ( user ) {
				localStorage.setItem( AccountApi.STORAGE_KEY, user.username );
			} else {
				localStorage.removeItem( AccountApi.STORAGE_KEY );
			}
		} catch ( error ) {
			console.warn( '[AccountApi] could not store the login marker', error );
		}
		return user;
	}

	/** { user: { username, email, credits, avatar } | null, gift } */
	async session() {
		const session = await this.#call( 'GET', '/account/session' );
		AccountApi.#remember( session.user );
		return session;
	}

	register( username, email, password, agree ) {
		return this.#call( 'POST', '/account/register', { username, email, password, agree } );
	}

	activate( token ) {
		return this.#call( 'POST', '/account/activate', { token } );
	}

	async login( username, password ) {
		return AccountApi.#remember( ( await this.#call( 'POST', '/account/login', { username, password } ) ).user );
	}

	async logout() {
		await this.#call( 'POST', '/account/logout', {} );
		AccountApi.#remember( null );
	}

	forgotPassword( email ) {
		return this.#call( 'POST', '/account/forgot', { email } );
	}

	resetPassword( token, password ) {
		return this.#call( 'POST', '/account/reset', { token, password } );
	}

	async rename( username ) {
		return AccountApi.#remember( ( await this.#call( 'POST', '/account/username', { username } ) ).user );
	}

	changePassword( current, password ) {
		return this.#call( 'POST', '/account/password', { current, password } );
	}

	/** Uploads a new profile picture (a File); resolves to the account. */
	async uploadAvatar( file ) {
		const form = new FormData();
		form.append( 'file', file );
		return ( await this.#call( 'POST', '/account/avatar', form ) ).user;
	}

	async removeAvatar() {
		return ( await this.#call( 'POST', '/account/avatar/remove', {} ) ).user;
	}

	/** { user, rules } of the bingo game */
	async bingoSession() {
		const session = await this.#call( 'GET', '/bingo/session' );
		AccountApi.#remember( session.user );
		return session;
	}

	/** One bingo draw: { drawn, tickets: [ { hits, win } ], credits } */
	playBingo( tickets ) {
		return this.#call( 'POST', '/bingo/play', { tickets } );
	}

	/** Creates a dominoes room (size: the highest double of its set; target: the points that lose the game) or, without a size, joins one; resolves to the game. */
	enterDominoes( room, password, size = null, target = 101 ) {
		return this.#call( 'POST', '/dominoes/enter', { room, password, create: size !== null, size, target } );
	}

	/** The dominoes game as this player sees it now. */
	dominoesState( room ) {
		return this.#call( 'GET', `/dominoes/state?room=${ encodeURIComponent( room ) }` );
	}

	/**
	 * The dominoes game as it changes: an open connection on which the server sends the game (JSON, as a message)
	 * at once when either player did something. Closed (readyState 2) at once when live updates are not available.
	 *
	 * @return {EventSource}
	 */
	dominoesEvents( room ) {
		return new EventSource( `${ this.base }/dominoes/events?room=${ encodeURIComponent( room ) }` );
	}

	/** One action in a dominoes game: 'play' (tile [ low, high ] at place [ x, y, direction ]), 'draw', 'pass' or 'next'; resolves to the game. */
	playDominoes( room, action, tile = [ 0, 0 ], place = [ 0, 0, 0 ] ) {
		return this.#call( 'POST', '/dominoes/act', { room, action, tile, place } );
	}
}
