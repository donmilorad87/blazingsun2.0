import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEARTBEAT_MS, MOVE_MS, MoveThrottle, RETRY_MS, RoomLink } from '../../src/room/RoomLink.js';

/** An EventSource the test drives. */
class FakeSource {
	constructor( url ) {
		this.url = url;
		this.listeners = {};
		this.readyState = 0;
	}
	addEventListener( name, listener ) {
		this.listeners[ name ] = listener;
	}
	close() {
		this.closed = true;
	}
}

/** A link with its requests answered from `answers` (path => [status, body]) and everything it did in `log`. */
function link( answers = {} ) {
	const log = [];
	const sources = [];
	const timers = [];
	const room = new RoomLink( {
		fetch: async ( url, { method = 'GET', body, signal } = {} ) => {
			log.push( `${ method } ${ url }${ body ? ` ${ body }` : '' }` );
			const [ status, payload ] = answers[ `${ method } ${ url }` ] ?? [ 200, {} ];
			if ( status === 0 ) {
				throw new Error( 'no network' );
			}
			return { ok: status < 400, status, json: async () => payload, signal };
		},
		EventSource: class extends FakeSource {
			constructor( url ) {
				super( url );
				log.push( `stream ${ url }` );
				sources.push( this );
			}
		},
		setTimeout: ( run, ms ) => timers.push( { run, ms } ),
	} );
	for ( const name of [ 'state', 'event', 'offline', 'live' ] ) {
		room.addEventListener( name, ( { detail } ) => log.push( `${ name }: ${ JSON.stringify( detail ?? null ) }` ) );
	}
	return { room, log, sources, timers };
}
const settled = () => new Promise( ( resolve ) => setImmediate( resolve ) );

test( 'the stream is opened first, the state asked when it is open, and again after every reconnect', async () => {
	const { room, log, sources } = link( { 'GET /api/roulette-room/state': [ 200, { now_ms: 5 } ] } );
	room.open();
	assert.deepEqual( log, [ 'stream /api/roulette-room/events' ], 'no state before the stream is open' );
	sources[ 0 ].listeners.open();
	await settled();
	assert.deepEqual( log.slice( 1 ), [ 'live: null', 'GET /api/roulette-room/state', 'state: {"now_ms":5}' ] );
	// The stream drops and the browser reconnects by itself (readyState CONNECTING): nothing is asked until it is open again.
	sources[ 0 ].listeners.error();
	await settled();
	assert.equal( log.length, 4 );
	sources[ 0 ].listeners.open();
	await settled();
	assert.deepEqual( log.slice( 4 ), [ 'live: null', 'GET /api/roulette-room/state', 'state: {"now_ms":5}' ] );
} );

test( 'a state is told with when it was asked, so an answer that overtook a later sit or stand can be known as older', async () => {
	let release;
	const room = new RoomLink( { fetch: () => new Promise( ( resolve ) => {
		release = resolve;
	} ), EventSource: FakeSource } );
	const before = performance.now();
	const told = room.refresh();
	const changed = performance.now(); // a sit, taken while the state was on its way
	let askedMs = null;
	room.addEventListener( 'state', () => {
		askedMs = room.stateAskedMs;
	} );
	release( { ok: true, status: 200, json: async () => ( {} ) } );
	await told;
	assert.ok( askedMs >= before && askedMs <= changed, `asked at ${ askedMs }, between ${ before } and ${ changed }` );
} );

test( 'events are passed on as they come; what is not JSON is dropped', async ( t ) => {
	t.mock.method( console, 'warn', () => {} );
	const { room, log, sources } = link();
	room.open();
	sources[ 0 ].listeners.message( { data: '{"e":"pos","id":12,"x":1.25,"z":-3.5,"dir":1.57}' } );
	sources[ 0 ].listeners.message( { data: 'not json' } );
	sources[ 0 ].listeners.message( { data: '7' } );
	assert.deepEqual( log.slice( 1 ), [ 'event: {"e":"pos","id":12,"x":1.25,"z":-3.5,"dir":1.57}' ] );
	assert.equal( console.warn.mock.callCount(), 1 );
} );

test( 'a refused stream is asked why once, the state is asked instead, and the stream is tried again', async () => {
	const { room, log, sources, timers } = link( { 'GET /api/roulette-room/events': [ 409, { error: 'The hall is full.' } ] } );
	room.open();
	sources[ 0 ].readyState = 2;
	sources[ 0 ].listeners.error();
	await settled();
	assert.deepEqual( log.slice( 1 ), [ 'GET /api/roulette-room/events', 'offline: {"status":409}', 'GET /api/roulette-room/state', 'state: {}' ] );
	assert.deepEqual( timers.map( ( { ms } ) => ms ), [ RETRY_MS ] );
	timers[ 0 ].run();
	assert.equal( sources.length, 2 );
	assert.equal( sources[ 0 ].closed, true );
	sources[ 1 ].readyState = 2;
	sources[ 1 ].listeners.error();
	await settled();
	assert.deepEqual( log.slice( 5 ), [ 'stream /api/roulette-room/events', 'offline: {"status":409}', 'GET /api/roulette-room/state', 'state: {}' ], 'the reason is known: not asked again' );
	// Once it opens, the next refusal is asked about again.
	timers[ 1 ].run();
	sources[ 2 ].listeners.open();
	assert.equal( room.refused, 0 );
} );

test( 'not logged in: said once, and nothing is tried again', async ( t ) => {
	t.mock.method( console, 'warn', () => {} );
	const { room, log, sources, timers } = link( { 'GET /api/roulette-room/events': [ 401, { error: 'Not logged in' } ] } );
	room.open();
	sources[ 0 ].readyState = 2;
	sources[ 0 ].listeners.error();
	await settled();
	assert.deepEqual( log.slice( 1 ), [ 'GET /api/roulette-room/events', 'offline: {"status":401}' ] );
	assert.equal( timers.length, 0 );
	assert.equal( room.source, null );
	// The same when the session ends while the stream is open: the state says so.
	const later = link( { 'GET /api/roulette-room/state': [ 401, { error: 'Not logged in' } ] } );
	later.room.open();
	later.sources[ 0 ].listeners.open();
	await settled();
	assert.deepEqual( later.log.slice( 1 ), [ 'live: null', 'GET /api/roulette-room/state', 'offline: {"status":401}' ] );
	assert.equal( later.sources[ 0 ].closed, true );
} );

test( 'a stream that does not answer at all is tried again too, and a closed link stays closed', async ( t ) => {
	t.mock.method( console, 'warn', () => {} );
	const { room, log, sources, timers } = link( { 'GET /api/roulette-room/events': [ 0 ] } );
	room.open();
	sources[ 0 ].readyState = 2;
	sources[ 0 ].listeners.error();
	await settled();
	assert.ok( log.includes( 'offline: {"status":0}' ) && timers.length === 1 );
	const gone = link( { 'GET /api/roulette-room/events': [ 503, {} ] } );
	gone.room.open();
	gone.sources[ 0 ].readyState = 2;
	gone.sources[ 0 ].listeners.error();
	gone.room.close();
	await settled();
	assert.deepEqual( gone.log.slice( 1 ), [ 'GET /api/roulette-room/events' ], 'closed while asking why: nothing more' );
	assert.equal( gone.timers.length, 0 );
} );

test( 'sit, stand and move ask what the contract says, and a refusal is thrown with its message and status', async () => {
	const { room, log } = link( { 'POST /api/roulette-room/sit': [ 409, { error: 'This seat is taken.' } ], 'POST /api/roulette-room/move': [ 200, { ok: true, seated: false } ] } );
	await assert.rejects( room.sit( 'french', 2, 'female' ), ( error ) => error.message === 'This seat is taken.' && error.status === 409 );
	assert.deepEqual( await room.move( 1.25, -3.5, 1.57, 'female', 'crouch' ), { ok: true, seated: false } );
	await room.stand();
	assert.deepEqual( log, [
		'POST /api/roulette-room/sit {"table":"french","seat":2,"figure":"female"}',
		'POST /api/roulette-room/move {"x":1.25,"z":-3.5,"dir":1.57,"figure":"female","pose":"crouch"}',
		'POST /api/roulette-room/stand',
	] );
} );

test( 'moves are told at most five times a second while walking, and every five seconds when still', () => {
	const throttle = new MoveThrottle();
	assert.equal( throttle.due( 0, 1, 2, 0 ), true, 'the first one at once' );
	let sent = 0;
	// A second of walking at 60 frames.
	for ( let frame = 0; frame < 60; frame++ ) {
		const now = frame * 1000 / 60;
		if ( throttle.due( now, frame * 0.05, 2, 0 ) ) {
			throttle.sent( now, frame * 0.05, 2, 0 );
			sent++;
		}
	}
	assert.equal( sent, 5 );
	assert.ok( MOVE_MS >= 200 );
	// Standing still: nothing until the heartbeat.
	throttle.sent( 10_000, 1, 2, 0 );
	assert.equal( throttle.due( 10_000 + MOVE_MS, 1, 2, 0 ), false );
	assert.equal( throttle.due( 10_000 + HEARTBEAT_MS - 1, 1, 2, 0 ), false );
	assert.equal( throttle.due( 10_000 + HEARTBEAT_MS, 1, 2, 0 ), true );
	// A turn on the spot is a move; too soon after the last one it waits.
	assert.equal( throttle.due( 10_000 + MOVE_MS - 1, 1, 2, 0.5 ), false );
	assert.equal( throttle.due( 10_000 + MOVE_MS, 1, 2, 0.5 ), true );
	// So is a jump or a crouch on the spot, and the pose is what was sent with it.
	assert.equal( throttle.due( 10_000 + MOVE_MS - 1, 1, 2, 0, true, 'jump' ), false );
	assert.equal( throttle.due( 10_000 + MOVE_MS, 1, 2, 0, true, 'jump' ), true );
	throttle.sent( 20_000, 1, 2, 0, 'crouch' );
	assert.equal( throttle.due( 20_000 + MOVE_MS, 1, 2, 0, true, 'crouch' ), false );
	assert.equal( throttle.due( 20_000 + MOVE_MS, 1, 2, 0, true, 'stand' ), true );
	throttle.sent( 10_000, 1, 2, 0 );
	// Everybody hears the moves peer to peer: only the heartbeat goes to the server.
	assert.equal( throttle.due( 10_000 + MOVE_MS, 3, 2, 0.5, false ), false );
	assert.equal( throttle.due( 10_000 + HEARTBEAT_MS, 3, 2, 0.5, false ), true );
	throttle.reset();
	assert.equal( throttle.due( 10_001, 1, 2, 0 ), true, 'after a reset the next one is due at once' );
} );
