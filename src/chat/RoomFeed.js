import { ChatCrypto } from './ChatCrypto.js';

/**
 * A text chat room through the PHP server, without direct connections between the browsers: a message is posted to
 * the server, and the server passes who is in the room and the new messages on at once over a stream of server-sent
 * events (/api/chat/events, fed by the live hub). While the hub is down the stream is refused, and the browser asks
 * the server once a second instead (and tries the stream again every minute).
 * With a room password the texts are encrypted with the room key in the browser, so the server holds what it cannot read.
 *
 * Events (the same as PeerMesh, so the page treats both alike): "peer" { id, nick, state: connected|left },
 * "message" { id, nick, text }, "closed" (this browser is no longer in the room).
 */
export class RoomFeed extends EventTarget {
	static POLL_MS = 1000;
	/** After a stream that worked ended: how soon the next one is opened. */
	static RECONNECT_MS = 1000;
	/** While asking once a second: how often the stream is tried again. */
	static RETRY_STREAM_MS = 60_000;

	/**
	 * @param {object} options
	 * @param {import('./Signaling.js').Signaling} options.signaling
	 * @param {string} options.room
	 * @param {CryptoKey|null} options.key room key (null: no room password)
	 * @param {typeof EventSource} [options.EventSource] (tests pass their own)
	 */
	constructor( { signaling, room, key = null, EventSource = globalThis.EventSource } ) {
		super();
		Object.assign( this, { signaling, room, key, EventSource } );
		this.peers = new Map(); // id => nick
		this.after = 0; // the highest message id this browser has
		this.stopped = false;
		this.timer = 0;
		this.source = null;
		this.streamAt = 0; // while polling: when the stream is tried again
		this.queue = Promise.resolve(); // news are shown in the order they came
	}

	start() {
		this.#listen();
	}

	/** Stops listening and asking, without further events. */
	stop() {
		this.stopped = true;
		clearTimeout( this.timer );
		this.source?.close();
		this.source = null;
	}

	/** Sends a text to the room; rejects when the server did not take it. */
	async send( text ) {
		await this.signaling.send( this.room, this.key ? await ChatCrypto.seal( this.key, text ) : text );
	}

	#listen() {
		const source = new this.EventSource( this.signaling.eventsUrl( this.room, this.after ) );
		let heard = false;
		this.source = source;
		source.onmessage = ( event ) => {
			heard = true;
			this.#news( JSON.parse( event.data ) );
		};
		source.addEventListener( 'closed', () => this.#closed() );
		// The stream ended (its time is up, or the hub went) or was refused: reopened with the newest message id,
		// or, when it never worked, replaced by asking once a second.
		source.onerror = () => {
			source.close();
			if ( this.stopped || this.source !== source ) {
				return;
			}
			this.source = null;
			if ( heard ) {
				this.timer = setTimeout( () => this.#listen(), RoomFeed.RECONNECT_MS );
				return;
			}
			console.warn( '[RoomFeed] no live stream (is the live hub down?): asking once a second instead' );
			this.streamAt = Date.now() + RoomFeed.RETRY_STREAM_MS;
			this.#poll();
		};
	}

	async #poll() {
		try {
			const news = await this.signaling.poll( this.room, this.after );
			if ( this.stopped ) {
				return;
			}
			await this.#news( news );
		} catch ( error ) {
			if ( this.stopped ) {
				return;
			}
			if ( error.status === 410 || error.status === 404 ) {
				this.#closed();
				return;
			}
			console.warn( '[RoomFeed] poll failed, retrying', error );
		}
		if ( Date.now() >= this.streamAt ) {
			this.#listen();
			return;
		}
		this.timer = setTimeout( () => this.#poll(), RoomFeed.POLL_MS );
	}

	#closed() {
		this.stop();
		this.dispatchEvent( new CustomEvent( 'closed' ) );
	}

	/** Who is in the room and the new messages, after the news before them; a message this browser has is skipped. */
	#news( { peers, messages } ) {
		this.queue = this.queue.then( async () => {
			if ( this.stopped ) {
				return;
			}
			this.#people( peers );
			for ( const message of messages ) {
				if ( message.id > this.after ) {
					this.after = message.id;
					await this.#receive( message );
				}
			}
		} ).catch( ( error ) => console.error( '[RoomFeed] news could not be shown', error ) );
		return this.queue;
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
