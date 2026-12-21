import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PeerMesh } from '../../src/chat/PeerMesh.js';

/** A browser's RTCPeerConnection, as far as PeerMesh uses it: descriptions are made at once, a channel never opens by itself. */
class FakeConnection extends EventTarget {
	static made = [];

	constructor( config ) {
		super();
		Object.assign( this, { config, localDescription: null, remoteDescription: null, iceGatheringState: 'new', connectionState: 'new', closed: false, channel: null } );
		FakeConnection.made.push( this );
	}
	createDataChannel( label, init ) {
		this.channel = { label, init, readyState: 'connecting', sent: [], send( text ) {
			this.sent.push( text );
		} };
		return this.channel;
	}
	async setLocalDescription() {
		this.localDescription = { type: this.remoteDescription?.type === 'offer' ? 'answer' : 'offer', sdp: `sdp-${ FakeConnection.made.indexOf( this ) }` };
		this.iceGatheringState = 'complete';
	}
	async setRemoteDescription( description ) {
		this.remoteDescription = description;
	}
	close() {
		this.closed = true;
	}
	getSenders() {
		return [];
	}
}

/** Lets the mesh's awaited requests and descriptions finish. */
const settle = async () => {
	for ( let i = 0; i < 10; i++ ) {
		await new Promise( ( resolve ) => setImmediate( resolve ) );
	}
};

/**
 * A mesh of this browser ($selfId) against a server that lists $listed()'s peers and hands out the queued signals.
 * Its timers are the test's (mock.timers): tick() moves the clock.
 */
function meshOf( selfId, listed ) {
	FakeConnection.made = [];
	globalThis.RTCPeerConnection = FakeConnection;
	const queued = [];
	const sent = [];
	const signaling = {
		poll: async () => ( { peers: listed(), signals: queued.splice( 0 ) } ),
		signal: async ( room, to, data ) => sent.push( { to, ...JSON.parse( data ) } ),
	};
	const mesh = new PeerMesh( { signaling, room: 'hall', selfId, iceServers: [], pollMs: 1000 } );
	const states = [];
	mesh.addEventListener( 'peer', ( { detail } ) => states.push( `${ detail.id }:${ detail.state }` ) );
	return { mesh, sent, states, queued };
}

test( 'a peer that could not be connected is called again, on a new connection, while the server still lists it', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	const { mesh, sent, states } = meshOf( 'a', () => [ { id: 'b', nick: '2' } ] );
	mesh.start();
	await settle();
	assert.deepEqual( sent.map( ( { to, type } ) => `${ to }:${ type }` ), [ 'b:offer' ], 'the lower id calls' );
	t.mock.timers.tick( PeerMesh.CONNECT_TIMEOUT_MS );
	await settle();
	assert.ok( states.includes( 'b:failed' ) );
	assert.equal( FakeConnection.made[ 0 ].closed, true );
	// Not at once: an unreachable peer is not called on every poll.
	assert.equal( sent.length, 1, 'no new call right after it failed' );
	t.mock.timers.tick( PeerMesh.RETRY_MS );
	await settle();
	t.mock.timers.tick( 1000 );
	await settle();
	assert.deepEqual( sent.map( ( { to, type } ) => `${ to }:${ type }` ), [ 'b:offer', 'b:offer' ], 'called again' );
	assert.equal( FakeConnection.made.length, 2, 'on a new connection' );
	assert.equal( states.at( -1 ), 'b:connecting' );
	mesh.stop();
} );

test( 'a peer whose open channel closed is called again while it is still listed; one the server no longer lists is not', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	let listed = [ { id: 'b', nick: '2' }, { id: 'c', nick: '3' } ];
	const { mesh, sent, states } = meshOf( 'a', () => listed );
	mesh.start();
	await settle();
	const [ toB, toC ] = FakeConnection.made.map( ( pc ) => pc.channel );
	toB.readyState = toC.readyState = 'open';
	toB.onopen();
	toC.onopen();
	assert.deepEqual( states.slice( -2 ), [ 'b:connected', 'c:connected' ] );
	listed = [ { id: 'b', nick: '2' } ]; // c's page is closed
	toB.onclose();
	toC.onclose();
	assert.deepEqual( states.slice( -2 ), [ 'b:left', 'c:left' ] );
	t.mock.timers.tick( PeerMesh.RETRY_MS );
	await settle();
	t.mock.timers.tick( 1000 );
	await settle();
	assert.deepEqual( sent.map( ( { to } ) => to ), [ 'b', 'c', 'b' ], 'b again, c never' );
	mesh.stop();
} );

test( 'the called side answers a new offer of a peer it had given up on, on a new connection', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	const { mesh, sent, states, queued } = meshOf( 'b', () => [ { id: 'a', nick: '1' } ] );
	mesh.start();
	await settle();
	assert.deepEqual( sent, [], 'the higher id waits to be called' );
	queued.push( { from: 'a', data: JSON.stringify( { type: 'offer', sdp: 'first' } ) } );
	t.mock.timers.tick( 1000 );
	await settle();
	assert.deepEqual( sent.map( ( { to, type } ) => `${ to }:${ type }` ), [ 'a:answer' ] );
	t.mock.timers.tick( PeerMesh.CONNECT_TIMEOUT_MS );
	await settle();
	assert.ok( states.includes( 'a:failed' ) );
	// The caller tries again before this side would have: its offer is answered all the same.
	queued.push( { from: 'a', data: JSON.stringify( { type: 'offer', sdp: 'second' } ) } );
	t.mock.timers.tick( 1000 );
	await settle();
	assert.deepEqual( sent.map( ( { to, type } ) => `${ to }:${ type }` ), [ 'a:answer', 'a:answer' ] );
	const fresh = FakeConnection.made.at( -1 );
	assert.equal( fresh.remoteDescription.sdp, 'second' );
	assert.notEqual( fresh, FakeConnection.made[ 0 ] );
	assert.equal( states.at( -1 ), 'a:connecting' );
	mesh.stop();
} );

test( 'a caller that started over while this side still waited on its first offer gets a new connection, not the old one', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	const { mesh, sent, queued } = meshOf( 'b', () => [ { id: 'a', nick: '1' } ] );
	mesh.start();
	await settle();
	queued.push( { from: 'a', data: JSON.stringify( { type: 'offer', sdp: 'first' } ) } );
	t.mock.timers.tick( 1000 );
	await settle();
	queued.push( { from: 'a', data: JSON.stringify( { type: 'offer', sdp: 'second' } ) } );
	t.mock.timers.tick( 1000 );
	await settle();
	assert.equal( sent.length, 2 );
	assert.equal( FakeConnection.made[ 0 ].closed, true, 'the stale connection is closed' );
	assert.equal( FakeConnection.made.at( -1 ).remoteDescription.sdp, 'second' );
	mesh.stop();
} );

test( 'an offer from a higher id (which never calls) is not taken as a new call', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	const { mesh, sent, queued } = meshOf( 'a', () => [ { id: 'b', nick: '2' } ] );
	mesh.start();
	await settle();
	queued.push( { from: 'b', data: JSON.stringify( { type: 'offer', sdp: 'odd' } ) } );
	t.mock.timers.tick( 1000 );
	await settle();
	assert.equal( FakeConnection.made.length, 1 );
	assert.deepEqual( sent.map( ( { type } ) => type ), [ 'offer' ], 'no answer, no new call' );
	mesh.stop();
} );

