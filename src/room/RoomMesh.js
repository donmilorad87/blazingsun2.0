// The hall of roulettes, peer to peer (docs/roulette-room.md, "Moves peer to peer"): where the figures walk goes
// straight from page to page over WebRTC data channels that drop late moves instead of waiting for them (unordered,
// no retransmits; the newest move wins). The server only introduces the pages (src/chat/PeerMesh.js with
// src/chat/Signaling.js on /api/roulette-room/mesh) and names the account behind every peer: a channel moves that
// account's figure and nobody else's, whatever its messages say. Where a page cannot be reached so, the hub's
// `pos` events (POST move) still carry the moves (RoomPlayer asks needsRelay()). Seats, bets and money never pass here.
//
// Events: 'pos' detail: { e: 'pos', id, x, z, dir, figure, pose }, as the hub's events, for RoomPeople.hear().
import { PeerMesh } from '../chat/PeerMesh.js';
import { Signaling } from '../chat/Signaling.js';
import { intoRooms } from './roomData.js';
import { FIGURES } from './roomFigure.js';
import { POSES } from './roomWalk.js';

export const SEND_MS = 50; // between two moves told to the peers while walking: 20 a second (the hub takes 5)
export const STILL_MS = 1000; // standing still: told this often, so a newcomer's channel soon shows where one is
export const PEER_RATE = 30; // moves taken from one peer in a second (and at once); more are dropped
export const POLL_MS = 4000; // how often the server is asked for newcomers and their offers
// An offer and its answer each wait for a poll (and their addresses), on pages that may draw 1 frame a second.
export const CONNECT_MS = 45_000; // a channel not open after this has failed (and is tried again: PeerMesh.RETRY_MS)
export const RETRY_MS = 15_000; // a mesh that could not start, or was closed by the server, is tried again after this
export const MAX_TEXT = 120; // the longest move taken from a peer
const KIND = 'm';
const MAX_DIR = 3.15;
const CHANNEL = { ordered: false, maxRetransmits: 0 };
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );

/** One move as it goes over a channel: ['m', seq, x, z, dir, figure's index, pose's index (roomWalk's POSES)]. */
export function encodeMove( seq, x, z, dir, figure, pose ) {
	return JSON.stringify( [ KIND, seq, Math.round( x * 100 ) / 100, Math.round( z * 100 ) / 100, Math.round( dir * 1000 ) / 1000, Math.max( 0, FIGURES.indexOf( figure ) ), Math.max( 0, POSES.indexOf( pose ) ) ] );
}

/** A peer's move, checked and kept inside the hall: { seq, x, z, dir, figure, pose }, or null for anything else. */
export function decodeMove( text ) {
	if ( typeof text !== 'string' || text.length > MAX_TEXT ) {
		return null;
	}
	let move = null;
	try {
		move = JSON.parse( text );
	} catch {
		return null;
	}
	if ( ! Array.isArray( move ) || move.length !== 7 || move[ 0 ] !== KIND ) {
		return null;
	}
	const [ , seq, x, z, dir, figure, pose ] = move;
	if ( ! Number.isSafeInteger( seq ) || seq < 0 || ! [ x, z, dir ].every( Number.isFinite ) || ! Number.isInteger( figure ) || ! FIGURES[ figure ] || ! Number.isInteger( pose ) || ! POSES[ pose ] ) {
		return null;
	}
	const [ inX, inZ ] = intoRooms( [ 0, 0 ], x, z, 0, POSES[ pose ] === 'crawl' ); // only a crawler is in a duct
	return { seq, x: inX, z: inZ, dir: clamp( dir, -MAX_DIR, MAX_DIR ), figure: FIGURES[ figure ], pose: POSES[ pose ] };
}

/** How many moves a peer may still send: `rate` a second, at most `rate` at once (a token bucket). */
export class Allowance {
	constructor( rate, nowMs ) {
		this.rate = rate;
		this.left = rate;
		this.atMs = nowMs;
	}

	/** Takes one; false when there is none left. */
	take( nowMs ) {
		this.left = Math.min( this.rate, this.left + Math.max( 0, nowMs - this.atMs ) * this.rate / 1000 );
		this.atMs = nowMs;
		if ( this.left < 1 ) {
			return false;
		}
		this.left -= 1;
		return true;
	}
}

/**
 * Whether one's moves must also go through the hub: somebody is being connected to, or somebody heard of in the hall
 * (an account id of RoomPeople) has no open channel to this page.
 *
 * @param {Iterable<{user: number, state: string}>} peers the mesh's peers
 * @param {Iterable<{id: number}>} heard everybody else in the hall
 */
export function needsRelay( peers, heard ) {
	const open = new Set();
	for ( const { user, state } of peers ) {
		if ( state === 'connecting' ) {
			return true;
		}
		if ( state === 'connected' ) {
			open.add( user );
		}
	}
	for ( const { id } of heard ) {
		if ( ! open.has( id ) ) {
			return true;
		}
	}
	return false;
}

/**
 * The ICE servers that keep this page's address from the other accounts (any logged-in account can join the hall's
 * mesh): a STUN server, or a TURN server used as one, puts the public address into every offer. With a TURN server
 * the connections go only through it; without one, there is no STUN either and only the LAN is reached.
 *
 * @param {RTCIceServer[]} iceServers as GET /api/roulette-room/ice answers
 * @returns {{ iceServers: RTCIceServer[], relayOnly: boolean }}
 */
export function privateIce( iceServers ) {
	const turn = iceServers.filter( ( { urls } ) => [ urls ].flat().some( ( url ) => /^turns?:/.test( url ) ) );
	return { iceServers: turn, relayOnly: turn.length > 0 };
}

export class RoomMesh extends EventTarget {
	/**
	 * @param {number} me the account's own id
	 * @param {Object} [options] relay: only through the TURN server (?relay in the address, to test it); the tests' own mesh, signaling, fetch and timers
	 */
	constructor( me, { relay = false, Mesh = PeerMesh, signaling = new Signaling( 'hall', '/api/roulette-room/mesh' ), fetch = ( ...request ) => window.fetch( ...request ), setTimeout = ( ...timer ) => globalThis.setTimeout( ...timer ), clearTimeout = ( id ) => globalThis.clearTimeout( id ) } = {} ) {
		super();
		Object.assign( this, { me, relay, Mesh, signaling, fetch, setTimeout, clearTimeout } );
		this.mesh = null;
		this.peers = new Map(); // peer id => { user, state, seq, allowance }
		this.stopped = false;
		this.timer = 0;
		this.seq = 0;
		this.sent = { atMs: -Infinity, x: NaN, z: NaN, dir: NaN, pose: '' };
		this.counts = { p2p: 0, hub: 0, dropped: 0 }; // moves of others taken over channels and from the hub, and refused
		this.rttMs = NaN; // the channels' round trip, as the browser measures it
		this.routes = ''; // how they go: host (the LAN), srflx (through NATs), relay (the TURN server)
		this.measuring = false;
	}

	/** Joins the hall's mesh: a peer id, then the ICE servers (TURN only for a page in the mesh), then the connections. Failing, it is tried again later. */
	async start() {
		try {
			const selfId = await this.signaling.enter( 'hall', '', '', false );
			const { iceServers, relayOnly } = privateIce( await this.#iceServers() );
			if ( this.stopped ) {
				return;
			}
			this.mesh = new this.Mesh( { signaling: this.signaling, room: 'hall', selfId, iceServers, channel: CHANNEL, pollMs: POLL_MS, connectMs: CONNECT_MS, policy: this.relay || relayOnly ? 'relay' : 'all' } );
			this.mesh.addEventListener( 'peer', ( { detail } ) => this.#peer( detail ) );
			this.mesh.addEventListener( 'message', ( { detail } ) => this.#heard( detail, performance.now() ) );
			this.mesh.addEventListener( 'closed', () => this.#restart() );
			this.mesh.start();
		} catch ( error ) {
			console.warn( '[Roulette room] the peer-to-peer mesh could not start; moves go through the hub:', error );
			if ( error.status !== 401 ) {
				this.#restart();
			}
		}
	}

	/** Closes every connection and leaves the mesh. */
	stop() {
		this.stopped = true;
		this.clearTimeout( this.timer );
		if ( this.mesh ) {
			this.mesh.stop();
			this.mesh = null;
			this.signaling.leave( 'hall' ).catch( ( error ) => console.warn( '[Roulette room] the mesh could not be left:', error ) );
		}
	}

	/** Tells the peers where one's figure is and what it does: while it moves (not too often), and now and then when it is still. */
	tell( nowMs, x, z, dir, figure, pose ) {
		const { sent } = this;
		const since = nowMs - sent.atMs;
		const moved = x !== sent.x || z !== sent.z || dir !== sent.dir || pose !== sent.pose;
		if ( ! this.mesh || ! ( since >= STILL_MS || ( moved && since >= SEND_MS ) ) ) {
			return;
		}
		Object.assign( sent, { atMs: nowMs, x, z, dir, pose } );
		this.mesh.send( encodeMove( this.seq++, x, z, dir, figure, pose ) );
	}

	/** Whether this account's figure moves over an open channel to this page (its hub moves are then late news). */
	connected( id ) {
		for ( const peer of this.peers.values() ) {
			if ( peer.user === id && peer.state === 'connected' ) {
				return true;
			}
		}
		return false;
	}

	/** Whether one's moves must go through the hub too (see needsRelay); always while the mesh is not running. */
	needsRelay( heard ) {
		return ! this.mesh || needsRelay( this.peers.values(), heard );
	}

	/** Measures the channels' round trip (for the frame meter): the mean of the open connections' current pairs. */
	async measure() {
		if ( this.measuring || ! this.mesh ) {
			return;
		}
		this.measuring = true;
		try {
			const open = [ ...this.mesh.peers.values() ].filter( ( peer ) => peer.state === 'connected' );
			const pairs = await Promise.all( open.map( async ( { pc } ) => {
				const stats = await pc.getStats();
				let pair = { trip: NaN, route: '' };
				stats.forEach( ( report ) => {
					if ( report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded' && Number.isFinite( report.currentRoundTripTime ) ) {
						pair = { trip: report.currentRoundTripTime * 1000, route: stats.get( report.localCandidateId )?.candidateType ?? '' };
					}
				} );
				return pair;
			} ) );
			const known = pairs.filter( ( { trip } ) => Number.isFinite( trip ) );
			this.rttMs = known.length ? known.reduce( ( sum, { trip } ) => sum + trip, 0 ) / known.length : NaN;
			this.routes = [ ...new Set( known.map( ( { route } ) => route ).filter( Boolean ) ) ].join( '+' );
		} catch ( error ) {
			console.warn( '[Roulette room] the channels could not be measured:', error );
		} finally {
			this.measuring = false;
		}
	}

	/** One line for the frame meter: the channels, their round trip and whose moves came which way. */
	summary() {
		const open = [ ...this.peers.values() ].filter( ( peer ) => peer.state === 'connected' ).length;
		const trip = Number.isFinite( this.rttMs ) ? `${ this.rttMs.toFixed( 1 ) } ms` : '–';
		const via = this.routes ? ` via ${ this.routes }` : '';
		return `p2p ${ open }/${ this.peers.size } peers${ via }${ this.relay ? ' (relay only)' : '' }, rtt ${ trip } · moves p2p ${ this.counts.p2p } / hub ${ this.counts.hub } (dropped ${ this.counts.dropped })`;
	}

	async #iceServers() {
		try {
			const response = await this.fetch( '/api/roulette-room/ice', { credentials: 'same-origin', cache: 'no-store' } );
			const payload = await response.json();
			if ( response.ok && Array.isArray( payload.iceServers ) ) {
				return payload.iceServers;
			}
			throw Object.assign( new Error( payload.error || `Request failed (${ response.status })` ), { status: response.status } );
		} catch ( error ) {
			if ( error.status === 401 ) {
				throw error;
			}
			console.warn( '[Roulette room] no ICE servers from the server, the mesh reaches the LAN only:', error );
			return [];
		}
	}

	#restart() {
		if ( this.stopped ) {
			return;
		}
		this.mesh?.stop();
		this.mesh = null;
		this.peers.clear();
		this.clearTimeout( this.timer );
		this.timer = this.setTimeout( () => this.start(), RETRY_MS );
	}

	/** A peer came, connected or went: bound to the account the server named for it (its nick), never to its messages. */
	#peer( { id, nick, state } ) {
		const user = Number( nick );
		if ( ! Number.isSafeInteger( user ) || user <= 0 || user === this.me ) {
			return;
		}
		const peer = this.peers.get( id );
		if ( peer ) {
			peer.state = state;
		} else {
			this.peers.set( id, { user, state, seq: -1, allowance: new Allowance( PEER_RATE, performance.now() ) } );
		}
	}

	#heard( { id, text }, nowMs ) {
		const peer = this.peers.get( id );
		const move = peer && peer.allowance.take( nowMs ) ? decodeMove( text ) : null;
		if ( ! move || move.seq <= peer.seq ) {
			this.counts.dropped++; // too many, not a move, or older than one already taken (the channel keeps no order)
			return;
		}
		peer.seq = move.seq;
		this.counts.p2p++;
		this.dispatchEvent( new CustomEvent( 'pos', { detail: { e: 'pos', id: peer.user, x: move.x, z: move.z, dir: move.dir, figure: move.figure, pose: move.pose } } ) );
	}
}
