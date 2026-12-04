/**
 * Calls the PHP API of the Blazing Sun account (/api/account) and of the games that use it (/api/bingo).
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
}
