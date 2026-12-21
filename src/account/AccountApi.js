/**
 * Calls the PHP API of the Blazing Sun account (/api/account) and of the games that use it (/api/bingo, /api/dominoes).
 * Errors carry the server's message, HTTP status and, for 422, the invalid fields ({ phone: 'message' }).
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
			throw Object.assign( new Error( payload.error || `Request failed (${ response.status })` ), { status: response.status, fields: payload.fields || {} } );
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

	/** age: the visitor confirmed the minimum age; marketing: the optional opt-in (GDPR §8). */
	register( username, email, password, agree, age = false, marketing = false ) {
		return this.#call( 'POST', '/account/register', { username, email, password, agree, age, marketing } );
	}

	/** { policies: { privacy: { version, title, url }, terms: … }, minimum_age } — what a registration accepts. */
	policies() {
		return this.#call( 'GET', '/gdpr/policies' );
	}

	/** Everything the privacy page shows (GdprController::privacy). */
	privacy() {
		return this.#call( 'GET', '/account/privacy' );
	}

	/** { full_name, phone, address, info, marketing_opt_in } → { details } */
	saveDetails( details ) {
		return this.#call( 'POST', '/account/privacy/details', details );
	}

	/** A restriction, objection, rectification or other request → { request } */
	accountRequest( type, details ) {
		return this.#call( 'POST', '/account/privacy/request', { type, details } );
	}

	/** Erases the account; the session ends with it. */
	async deleteAccount( password ) {
		await this.#call( 'POST', '/account/privacy/delete', { password, confirm: true } );
		AccountApi.#remember( null );
	}

	/** A visitor's privacy request, confirmed by the link e-mailed to it. */
	guestRequest( request ) {
		return this.#call( 'POST', '/gdpr/requests', request );
	}

	/** Opens the e-mailed link: { reference, due_at } */
	verifyRequest( token ) {
		return this.#call( 'POST', '/gdpr/requests/verify', { token } );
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

	/** The game room's domino tables as everybody sees them: { tables: [ null (free) or the game without hands, … ] }. */
	dominoesTables() {
		return this.#call( 'GET', '/dominoes/tables' );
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
