import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSES } from '../../src/room/roomWalk.js';
import { Allowance, CONNECT_MS, MAX_TEXT, PEER_RATE, POLL_MS, RETRY_MS, RoomMesh, SEND_MS, STILL_MS, decodeMove, encodeMove, needsRelay } from '../../src/room/RoomMesh.js';

test( 'a move goes over a channel and comes back as it was sent, rounded to the centimetre', () => {
	const text = encodeMove( 7, 1.23456, -3.5, 1.5707963, 'female', 'crouch' );
	assert.equal( text, '["m",7,1.23,-3.5,1.571,1,2]' );
	assert.deepEqual( decodeMove( text ), { seq: 7, x: 1.23, z: -3.5, dir: 1.571, figure: 'female', pose: 'crouch' } );
	assert.ok( text.length < MAX_TEXT );
	for ( const pose of POSES ) {
		assert.equal( decodeMove( encodeMove( 1, 0, 0, 0, 'male', pose ) ).pose, pose );
	}
	assert.equal( decodeMove( encodeMove( 1, 0, 0, 0, 'male', 'fly' ) ).pose, 'stand', 'what is no pose goes as standing' );
} );

test( 'a peer\'s move is kept inside the rooms and its direction within a turn', () => {
	assert.deepEqual( decodeMove( '["m",1,999,-999,99,0,0]' ), { seq: 1, x: 46, z: -56, dir: 3.15, figure: 'male', pose: 'stand' } );
	assert.deepEqual( decodeMove( '["m",2,30,60,0,0,0]' ), { seq: 2, x: 30, z: 46, dir: 0, figure: 'male', pose: 'stand' }, 'off the rooms: the nearest point of them' );
} );

test( 'anything that is not a move is refused', () => {
	const refused = [
		undefined, 42, '', 'not json', '{"m":1}', '["m",1,0,0,0]', '["m",1,0,0,0,0]', '["x",1,0,0,0,0,0]', '["m",-1,0,0,0,0,0]', '["m",1.5,0,0,0,0,0]',
		'["m",1,"0",0,0,0,0]', '["m",1,null,0,0,0,0]', '["m",1,0,0,0,7,0]', '["m",1,0,0,0,0.5,0]', `["m",1,0,0,0,0,0,"${ 'x'.repeat( MAX_TEXT ) }"]`,
		'["m",1,1e400,0,0,0,0]', '["m",1,0,0,0,0,6]', '["m",1,0,0,0,0,-1]', '["m",1,0,0,0,0,"jump"]', '["m",1,0,0,0,0,1.5]',
	];
	for ( const text of refused ) {
		assert.equal( decodeMove( text ), null, String( text ) );
	}
} );

test( 'a peer may send a burst of PEER_RATE moves, then PEER_RATE a second', () => {
	const allowance = new Allowance( PEER_RATE, 0 );
	const taken = Array.from( { length: PEER_RATE + 5 }, () => allowance.take( 0 ) ).filter( Boolean ).length;
	assert.equal( taken, PEER_RATE );
	assert.equal( allowance.take( 10 ), false, 'a tenth of a move later' );
	assert.equal( allowance.take( 1000 / PEER_RATE ), true, 'one move\'s time later' );
	assert.equal( allowance.take( 1000 / PEER_RATE ), false );
	// A clock that goes back gives nothing.
	assert.equal( allowance.take( 0 ), false );
} );

test( 'the hub carries one\'s moves too while somebody is being connected to or has no open channel', () => {
	const open = [ { user: 2, state: 'connected' }, { user: 3, state: 'connected' } ];
	assert.equal( needsRelay( open, [ { id: 2 }, { id: 3 } ] ), false, 'everybody over a channel' );
	assert.equal( needsRelay( [], [] ), false, 'nobody to tell' );
	assert.equal( needsRelay( open, [ { id: 2 }, { id: 4 } ] ), true, 'somebody heard of only through the hub' );
	assert.equal( needsRelay( [ ...open, { user: 4, state: 'connecting' } ], [ { id: 2 } ] ), true, 'a newcomer' );
	assert.equal( needsRelay( [ { user: 2, state: 'failed' } ], [ { id: 2 } ] ), true, 'a pair that could not connect' );
	assert.equal( needsRelay( [ { user: 2, state: 'left' } ], [] ), false, 'gone' );
} );

/** A PeerMesh the test drives: it records what is sent. */
class FakeMesh extends EventTarget {
	constructor( options ) {
		super();
		this.options = options;
		this.sent = [];
		this.peers = new Map();
		FakeMesh.last = this;
	}
	start() {
		this.started = true;
	}
	stop() {
		this.stopped = true;
	}
	send( text ) {
		this.sent.push( text );
	}
	tell( name, detail ) {
		this.dispatchEvent( new CustomEvent( name, { detail } ) );
	}
}

/** A mesh of account 1, started against fake answers. */
async function started( { ice = [ 200, { iceServers: [ { urls: [ 'stun:stun.test:3478' ] } ] } ], enter = 'aaaaaaaaaaaaaaaa', relay = false } = {} ) {
	const timers = [];
	const asked = [];
	const signaling = {
		left: 0,
		enter: async () => {
			asked.push( 'enter' );
			if ( enter instanceof Error ) {
				throw enter;
			}
			return enter;
		},
		leave: async () => {
			signaling.left++;
		},
	};
	const mesh = new RoomMesh( 1, {
		relay,
		Mesh: FakeMesh,
		signaling,
		fetch: async () => asked.push( 'ice' ) && ( { ok: ice[ 0 ] < 400, status: ice[ 0 ], json: async () => ice[ 1 ] } ),
		setTimeout: ( callback, ms ) => timers.push( { callback, ms } ),
		clearTimeout: () => {},
	} );
	const heard = [];
	mesh.addEventListener( 'pos', ( { detail } ) => heard.push( detail ) );
	await mesh.start();
	return { mesh, heard, timers, signaling, asked, fake: FakeMesh.last };
}

test( 'the page enters the mesh before it asks for the ICE servers (the server gives TURN credentials only to a page in the mesh)', async () => {
	assert.deepEqual( ( await started() ).asked, [ 'enter', 'ice' ] );
	assert.deepEqual( ( await started( { enter: Object.assign( new Error( 'full' ), { status: 409 } ) } ) ).asked, [ 'enter' ] );
	const refused = await started( { ice: [ 403, { error: 'Join the hall first.' } ] } );
	assert.deepEqual( refused.fake.options.iceServers, [], 'refused: the LAN only' );
} );

test( 'the mesh starts with an unordered channel that does not resend; without a TURN server it gives out no STUN address', async () => {
	const { fake } = await started();
	assert.equal( fake.started, true );
	// A STUN server would put this page's public address into the offers every other account reads: host only (the LAN).
	assert.deepEqual( fake.options.iceServers, [] );
	assert.deepEqual( fake.options.channel, { ordered: false, maxRetransmits: 0 } );
	assert.equal( fake.options.connectMs, CONNECT_MS, 'slow pages get longer to open a channel' );
	assert.equal( fake.options.selfId, 'aaaaaaaaaaaaaaaa' );
	assert.equal( fake.options.pollMs, POLL_MS );
	assert.equal( fake.options.policy, 'all' );
} );

test( 'with a TURN server the connections go only through it, so no peer learns this page\'s address', async () => {
	const turn = { urls: [ 'turn:turn.test:3478?transport=udp' ], username: '1:1', credential: 'c' };
	const { fake } = await started( { ice: [ 200, { iceServers: [ { urls: [ 'stun:stun.test:3478' ] }, turn ] } ] } );
	assert.deepEqual( fake.options.iceServers, [ turn ] );
	assert.equal( fake.options.policy, 'relay' );
	const single = await started( { ice: [ 200, { iceServers: [ { urls: 'turns:turn.test:5349', username: 'u', credential: 'c' } ] } ] } );
	assert.equal( single.fake.options.policy, 'relay' );
} );

test( 'with ?relay the connections go only through the TURN server, and the meter says so', async () => {
	const { mesh, fake } = await started( { relay: true } );
	assert.equal( fake.options.policy, 'relay' );
	fake.peers.set( 'bbbbbbbbbbbbbbbb', { state: 'connected', pc: { getStats: async () => new Map( [
		[ 'p', { type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.004, localCandidateId: 'l' } ],
		[ 'l', { type: 'local-candidate', candidateType: 'relay' } ],
	] ) } } );
	fake.tell( 'peer', { id: 'bbbbbbbbbbbbbbbb', nick: '34', state: 'connected' } );
	await mesh.measure();
	assert.match( mesh.summary(), /^p2p 1\/1 peers via relay \(relay only\), rtt 4\.0 ms · / );
} );

test( 'a channel moves the figure of the account the server named for it, whatever the move says, and only newer moves', async () => {
	const { mesh, heard, fake } = await started();
	fake.tell( 'peer', { id: 'bbbbbbbbbbbbbbbb', nick: '34', state: 'connecting' } );
	fake.tell( 'peer', { id: 'bbbbbbbbbbbbbbbb', nick: '34', state: 'connected' } );
	assert.equal( mesh.connected( 34 ), true );
	assert.equal( mesh.connected( 35 ), false );

	fake.tell( 'message', { id: 'bbbbbbbbbbbbbbbb', nick: '34', text: '["m",5,1,2,0.5,1,3]' } );
	fake.tell( 'message', { id: 'bbbbbbbbbbbbbbbb', nick: '34', text: '["m",4,9,9,0,1,0]' } ); // overtaken
	fake.tell( 'message', { id: 'bbbbbbbbbbbbbbbb', nick: '34', text: '["m",5,9,9,0,1,0]' } ); // the same again
	fake.tell( 'message', { id: 'cccccccccccccccc', nick: '35', text: '["m",1,9,9,0,1,0]' } ); // never introduced
	fake.tell( 'message', { id: 'bbbbbbbbbbbbbbbb', nick: '34', text: '{"e":"pos","id":35,"x":1,"z":1,"dir":0}' } ); // somebody else's
	assert.deepEqual( heard, [ { e: 'pos', id: 34, x: 1, z: 2, dir: 0.5, figure: 'female', pose: 'jump' } ] );
	assert.deepEqual( mesh.counts, { p2p: 1, hub: 0, dropped: 4 } );

	// A peer that floods is cut down to PEER_RATE moves.
	for ( let seq = 6; seq < 6 + PEER_RATE * 3; seq++ ) {
		fake.tell( 'message', { id: 'bbbbbbbbbbbbbbbb', nick: '34', text: `["m",${ seq },1,2,0.5,1,0]` } );
	}
	assert.ok( heard.length <= PEER_RATE + 1, `${ heard.length } moves taken` );
} );

test( 'a peer that names no other account (one\'s own, or none) is no peer', async () => {
	const { mesh, heard, fake } = await started();
	for ( const nick of [ '1', '', 'x', '-3', '1.5' ] ) {
		fake.tell( 'peer', { id: 'dddddddddddddddd', nick, state: 'connected' } );
		fake.tell( 'message', { id: 'dddddddddddddddd', nick, text: '["m",1,1,2,0,0,0]' } );
	}
	assert.deepEqual( heard, [] );
	assert.equal( mesh.peers.size, 0 );
} );

test( 'one\'s moves go to the peers at most every SEND_MS while walking and every STILL_MS when still', async () => {
	const { mesh, fake } = await started();
	mesh.tell( 0, 1, 2, 0, 'male', 'stand' );
	mesh.tell( SEND_MS - 1, 1.5, 2, 0, 'male', 'stand' ); // too soon
	mesh.tell( SEND_MS, 1.5, 2, 0, 'male', 'stand' );
	mesh.tell( SEND_MS * 2, 1.5, 2, 0, 'male', 'stand' ); // still
	mesh.tell( SEND_MS * 3, 1.5, 2, 0, 'male', 'jump' ); // a jump on the spot is a move
	mesh.tell( SEND_MS * 3 + STILL_MS, 1.5, 2, 0, 'male', 'jump' );
	assert.deepEqual( fake.sent, [ '["m",0,1,2,0,0,0]', '["m",1,1.5,2,0,0,0]', '["m",2,1.5,2,0,0,3]', '["m",3,1.5,2,0,0,3]' ] );
} );

test( 'while the mesh does not run, every move goes through the hub; it is tried again later, but not without a login', async () => {
	const down = await started( { enter: Object.assign( new Error( 'full' ), { status: 409 } ) } );
	assert.equal( down.mesh.needsRelay( [] ), true );
	down.mesh.tell( 0, 1, 2, 0, 'male' ); // nothing to send with, nothing breaks
	assert.deepEqual( down.timers.map( ( { ms } ) => ms ), [ RETRY_MS ] );

	const out = await started( { ice: [ 401, { error: 'Please log in' } ] } );
	assert.equal( out.mesh.needsRelay( [] ), true );
	assert.deepEqual( out.timers, [] );

	// No ICE servers from the server (any other refusal): the mesh runs on the LAN only, with no public STUN server.
	const { fake } = await started( { ice: [ 429, { error: 'Too many requests' } ] } );
	assert.deepEqual( fake.options.iceServers, [] );
	assert.equal( fake.options.policy, 'all' );
} );

test( 'a mesh the server closed is joined again later; stopped, it leaves and stays stopped', async () => {
	const { mesh, timers, fake, signaling } = await started();
	fake.tell( 'peer', { id: 'bbbbbbbbbbbbbbbb', nick: '34', state: 'connected' } );
	fake.tell( 'closed' );
	assert.equal( fake.stopped, true );
	assert.equal( mesh.connected( 34 ), false );
	assert.deepEqual( timers.map( ( { ms } ) => ms ), [ RETRY_MS ] );
	await timers[ 0 ].callback();
	const again = FakeMesh.last;
	assert.notEqual( again, fake );
	mesh.stop();
	assert.equal( again.stopped, true );
	assert.equal( signaling.left, 1 );
} );
