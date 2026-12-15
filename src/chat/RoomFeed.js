import { ChatCrypto } from './ChatCrypto.js';

/**
 * A text chat room through the PHP server, without direct connections between the browsers: a message is posted to
 * the server, and once a second every browser asks it who is in the room and for the messages it does not have yet.
 * With a room password the texts are encrypted with the room key in the browser, so the server holds what it cannot read.
 *
 * Events (the same as PeerMesh, so the page treats both alike): "peer" { id, nick, state: connected|left },
 * "message" { id, nick, text }, "closed" (this browser is no longer in the room).
 */
export class RoomFeed extends EventTarget {
	static POLL_MS = 1000;

	/**
	 * @param {object} options
	 * @param {import('./Signaling.js').Signaling} options.signaling
	 * @param {string} options.room
	 * @param {CryptoKey|null} options.key room key (null: no room password)
	 */
	constructor( { signaling, room, key = null } ) {
		super();
		Object.assign( this, { signaling, room, key } );
		this.peers = new Map(); // id => nick
		this.after = 0; // the highest message id this browser has
		this.stopped = false;
		this.timer = 0;
	}

	start() {
		this.#poll();
	}

	/** Stops asking, without further events. */
	stop() {
		this.stopped = true;
		clearTimeout( this.timer );
	}

	/** Sends a text to the room; rejects when the server did not take it. */
	async send( text ) {
		await this.signaling.send( this.room, this.key ? await ChatCrypto.seal( this.key, text ) : text );
	}

	async #poll() {
		try {
			const { peers, messages } = await this.signaling.poll( this.room, this.after );
			if ( this.stopped ) {
				return;
			}
			this.#people( peers );
			for ( const message of messages ) {
				this.after = Math.max( this.after, message.id );
				await this.#receive( message );
			}
		} catch ( error ) {
			if ( this.stopped ) {
				return;
			}
			if ( error.status === 410 || error.status === 404 ) {
				this.stop();
				this.dispatchEvent( new CustomEvent( 'closed' ) );
				return;
			}
			console.warn( '[RoomFeed] poll failed, retrying', error );
		}
		this.timer = setTimeout( () => this.#poll(), RoomFeed.POLL_MS );
	}

	/** Who came and who went since the last answer. */
	#people( peers ) {
		const listed = new Map( peers.map( ( peer ) => [ peer.id, peer.nick ] ) );
		for ( const [ id, nick ] of listed ) {
			if ( ! this.peers.has( id ) ) {
				this.peers.set( id, nick );
				this.dispatchEvent( new CustomEvent( 'peer', { detail: { id, nick, state: 'connected', stream: null } } ) );
			}
		}
		for ( const [ id, nick ] of this.peers ) {
			if ( ! listed.has( id ) ) {
				this.peers.delete( id );
				this.dispatchEvent( new CustomEvent( 'peer', { detail: { id, nick, state: 'left', stream: null } } ) );
			}
		}
	}

	async #receive( { id, nick, text } ) {
		let plain = text;
		if ( this.key ) {
			try {
				plain = await ChatCrypto.open( this.key, text );
			} catch ( error ) {
				// Not written with this room's key: nothing this browser can show.
				console.warn( `[RoomFeed] message ${ id } could not be decrypted`, error );
				return;
			}
		}
		this.dispatchEvent( new CustomEvent( 'message', { detail: { id, nick, text: plain } } ) );
	}
}
