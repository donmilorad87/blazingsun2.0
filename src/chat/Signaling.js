/** Calls the PHP signaling API (/api/chat) for one kind of room ("chat" or "video"). */
export class Signaling {
	constructor( kind, base = '/api/chat' ) {
		this.kind = kind;
		this.base = base;
	}

	async #call( method, path, body ) {
		const response = await fetch( this.base + path, {
			method,
			credentials: 'same-origin',
			cache: 'no-store',
			keepalive: path === '/leave', // must survive the page closing
			...( body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { kind: this.kind, ...body } ) } ),
		} );
		const payload = await response.json().catch( () => ( {} ) );
		if ( ! response.ok ) {
			throw Object.assign( new Error( payload.error || `Request failed (${ response.status })` ), { status: response.status } );
		}
		return payload;
	}

	/** Names of the rooms of this kind that this browser session created or joined. */
	async rooms() {
		const { rooms } = await this.#call( 'GET', '/rooms' );
		return rooms.filter( ( room ) => room.kind === this.kind ).map( ( room ) => room.name );
	}

	/** Creates or joins a room; resolves to this browser's peer id. */
	async enter( room, nick, verifier, create ) {
		return ( await this.#call( 'POST', '/enter', { room, nick, verifier, create } ) ).peer;
	}

	poll( room ) {
		return this.#call( 'GET', `/poll?kind=${ this.kind }&room=${ encodeURIComponent( room ) }` );
	}

	signal( room, to, data ) {
		return this.#call( 'POST', '/signal', { room, to, data } );
	}

	leave( room ) {
		return this.#call( 'POST', '/leave', { room } );
	}
}
