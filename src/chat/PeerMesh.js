import { ChatCrypto } from './ChatCrypto.js';

/**
 * Direct browser-to-browser (WebRTC) connections to everyone in a room: a data channel for text and, in video
 * rooms, camera and microphone. The server only introduces the browsers (signaling); nothing else passes through it.
 * With a room password the introductions are encrypted with the room key, so only people who know the password
 * can connect and the server cannot put itself in the middle.
 *
 * Events: "peer" { id, nick, state: connecting|connected|failed|left, stream }, "message" { id, nick, text },
 * "closed" (this browser is no longer in the room).
 */
export class PeerMesh extends EventTarget {
	static POLL_MS = 2500;

	static CONNECT_TIMEOUT_MS = 25_000;

	/** A peer that failed, or whose channel closed, is connected afresh after this while the server still lists it. */
	static RETRY_MS = 10_000;

	/** Addresses are sent in one go with the offer/answer (fewer requests); stop waiting for slow ones after this. */
	static ICE_WAIT_MS = 2500;

	// STUN only tells a browser its public address. No TURN relay: people behind strict networks may fail to connect.
	static ICE_SERVERS = [ { urls: 'stun:stun.l.google.com:19302' } ];

	/**
	 * @param {object} options
	 * @param {import('./Signaling.js').Signaling} options.signaling
	 * @param {string} options.room
	 * @param {string} options.selfId this browser's peer id
	 * @param {CryptoKey|null} options.key room key (null: no room password)
	 * @param {boolean} options.media true in video rooms
	 * @param {MediaStream|null} options.stream this browser's camera and microphone
	 * @param {RTCIceServer[]} options.iceServers
	 * @param {RTCDataChannelInit} options.channel how the data channel delivers (default: reliable, in order)
	 * @param {number} options.pollMs how often the server is asked for newcomers and signals
	 * @param {number} options.connectMs how long a connection may take to open before it counts as failed
	 * @param {RTCIceTransportPolicy} options.policy 'relay': only through a TURN server (to test one)
	 */
	constructor( { signaling, room, selfId, key = null, media = false, stream = null, iceServers = PeerMesh.ICE_SERVERS, channel = {}, pollMs = PeerMesh.POLL_MS, connectMs = PeerMesh.CONNECT_TIMEOUT_MS, policy = 'all' } ) {
		super();
		Object.assign( this, { signaling, room, selfId, key, media, stream, iceServers, channel, pollMs, connectMs, policy } );
		this.peers = new Map();
		this.screen = null; // a shared screen track, sent instead of the camera while set
		this.stopped = false;
		this.timer = 0;
	}

	start() {
		this.#poll();
	}

	/** Closes every connection without further events. */
	stop() {
		this.stopped = true;
		clearTimeout( this.timer );
		for ( const peer of this.peers.values() ) {
			clearTimeout( peer.timer );
			peer.state = 'left';
			peer.pc.close();
		}
	}

	/** Sends a text to everyone connected. */
	send( text ) {
		for ( const peer of this.peers.values() ) {
			if ( peer.channel?.readyState === 'open' ) {
				peer.channel.send( text );
			}
		}
	}

	/** Swaps this browser's camera or microphone track on every connection (no reconnect needed). */
	async replaceTrack( oldTrack, newTrack ) {
		const senders = [ ...this.peers.values() ].flatMap( ( peer ) => peer.pc.getSenders() ).filter( ( sender ) => sender.track === oldTrack );
		await Promise.all( senders.map( ( sender ) => sender.replaceTrack( newTrack ) ) );
	}

	async #poll() {
		try {
			const { peers, signals } = await this.signaling.poll( this.room );
			if ( this.stopped ) {
				return;
			}
			const listed = new Set( peers.map( ( peer ) => peer.id ) );
			for ( const peer of this.peers.values() ) {
				if ( peer.endedAt <= Date.now() - PeerMesh.RETRY_MS && listed.has( peer.id ) ) {
					this.peers.delete( peer.id ); // a slow page or a dropped link: try again (re-added just below)
				}
			}
			peers.filter( ( peer ) => ! this.peers.has( peer.id ) ).forEach( ( peer ) => this.#add( peer ) );
			for ( const signal of signals ) {
				await this.#receive( signal );
			}
			for ( const peer of this.peers.values() ) {
				if ( peer.state === 'connecting' && ! listed.has( peer.id ) ) {
					this.#end( peer, 'left' );
				}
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
			console.warn( '[PeerMesh] poll failed, retrying', error );
		}
		this.timer = setTimeout( () => this.#poll(), this.pollMs );
	}

	#add( { id, nick } ) {
		const pc = new RTCPeerConnection( { iceServers: this.iceServers, iceTransportPolicy: this.policy } );
		const peer = { id, nick, pc, channel: null, state: 'connecting', stream: null, timer: 0, endedAt: Infinity };
		this.peers.set( id, peer );
		this.stream?.getTracks().forEach( ( track ) => pc.addTrack( ( track.kind === 'video' && this.screen ) || track, this.stream ) );
		pc.ontrack = ( event ) => {
			peer.stream = event.streams[ 0 ];
			this.#announce( peer );
		};
		pc.ondatachannel = ( event ) => this.#useChannel( peer, event.channel );
		pc.onconnectionstatechange = () => {
			if ( pc.connectionState === 'failed' ) {
				this.#end( peer, peer.state === 'connected' ? 'left' : 'failed' );
			}
		};
		peer.timer = setTimeout( () => this.#end( peer, 'failed' ), this.connectMs );
		this.#announce( peer );
		// Of two peers exactly one calls the other: the one with the lower id.
		if ( this.selfId < id ) {
			this.#call( peer ).catch( ( error ) => this.#fail( peer, error ) );
		}
		return peer;
	}

	async #call( peer ) {
		this.#useChannel( peer, peer.pc.createDataChannel( 'chat', this.channel ) );
		if ( this.media && ! this.stream ) {
			// No camera here, but still ask to receive the other side's audio and video.
			peer.pc.addTransceiver( 'audio', { direction: 'recvonly' } );
			peer.pc.addTransceiver( 'video', { direction: 'recvonly' } );
		}
		await this.#describe( peer );
	}

	/** Creates this side's offer or answer, waits for its network addresses and sends it through the server. */
	async #describe( peer ) {
		const { pc } = peer;
		await pc.setLocalDescription();
		if ( pc.iceGatheringState !== 'complete' ) {
			await new Promise( ( resolve ) => {
				pc.addEventListener( 'icegatheringstatechange', () => pc.iceGatheringState === 'complete' && resolve() );
				setTimeout( resolve, PeerMesh.ICE_WAIT_MS );
			} );
		}
		const description = { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
		await this.signaling.signal( this.room, peer.id, this.key ? await ChatCrypto.seal( this.key, description ) : JSON.stringify( description ) );
	}

	async #receive( { from, data } ) {
		let peer = this.peers.get( from );
		if ( ! peer ) {
			return;
		}
		try {
			const description = this.key ? await ChatCrypto.open( this.key, data ) : JSON.parse( data );
			if ( description.type === 'offer' && ( this.selfId < from || this.stopped ) ) {
				return; // the lower id calls: this side never takes an offer from a higher one
			}
			if ( description.type === 'offer' && ( peer.state !== 'connecting' || peer.pc.remoteDescription ) ) {
				peer = this.#renew( peer ); // the caller started over (its side failed or closed): a new connection
			}
			if ( peer.state !== 'connecting' ) {
				return;
			}
			await peer.pc.setRemoteDescription( description );
			if ( description.type === 'offer' ) {
				await this.#describe( peer );
			}
		} catch ( error ) {
			this.#fail( peer, error );
		}
	}

	/** Drops a peer's connection without an event and makes a new one, which waits for the caller's offer. */
	#renew( peer ) {
		clearTimeout( peer.timer );
		peer.state = 'left'; // so its closing channel ends nothing
		peer.pc.close();
		this.peers.delete( peer.id );
		return this.#add( peer );
	}

	#useChannel( peer, channel ) {
		peer.channel = channel;
		channel.onopen = () => {
			clearTimeout( peer.timer );
			peer.state = 'connected';
			this.#announce( peer );
		};
		channel.onclose = () => this.#end( peer, peer.state === 'connected' ? 'left' : 'failed' );
		channel.onmessage = ( event ) => this.dispatchEvent( new CustomEvent( 'message', { detail: { id: peer.id, nick: peer.nick, text: event.data } } ) );
	}

	#fail( peer, error ) {
		console.warn( `[PeerMesh] could not connect to ${ peer.id }`, error );
		this.#end( peer, 'failed' );
	}

	/** Final state of a peer (failed or left). It stays in the map until RETRY_MS later, so it is not called on every poll. */
	#end( peer, state ) {
		if ( peer.state === 'failed' || peer.state === 'left' ) {
			return;
		}
		clearTimeout( peer.timer );
		peer.state = state;
		peer.endedAt = Date.now();
		peer.pc.close();
		this.#announce( peer );
	}

	#announce( { id, nick, state, stream } ) {
		this.dispatchEvent( new CustomEvent( 'peer', { detail: { id, nick, state, stream } } ) );
	}
}
