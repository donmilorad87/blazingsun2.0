import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomFeed } from '../../src/chat/RoomFeed.js';

/** An EventSource the test drives: the last one opened is FakeSource.last. */
class FakeSource {
	static opened = [];
	constructor( url ) {
		this.url = url;
		this.listeners = {};
		this.closed = false;
		FakeSource.opened.push( this );
	}
	addEventListener( name, listener ) {
		this.listeners[ name ] = listener;
	}
	close() {
		this.closed = true;
	}
	emit( data ) {
		this.onmessage( { data: JSON.stringify( data ) } );
	}
}

function feed( polls = [] ) {
	FakeSource.opened = [];
	const signaling = {
		eventsUrl: ( room, after ) => `/events?room=${ room }&after=${ after }`,
		asked: 0,
		poll: async () => {
			signaling.asked++;
			const next = polls.shift();
			if ( next instanceof Error ) {
				throw next;
			}
			return next ?? { peers: [], messages: [] };
		},
	};
	const room = new RoomFeed( { signaling, room: 'Lobby', EventSource: FakeSource } );
	const heard = [];
	room.addEventListener( 'message', ( event ) => heard.push( event.detail ) );
	room.addEventListener( 'peer', ( event ) => heard.push( `${ event.detail.nick } ${ event.detail.state }` ) );
	room.addEventListener( 'closed', () => heard.push( 'closed' ) );
	return { room, signaling, heard };
}

const message = ( id, text ) => ( { id, nick: 'Ana', text, at: 1 } );

test( 'news from the stream arrive in order, each message once', async () => {
	const { room, heard } = feed();
	room.start();
	const source = FakeSource.opened[ 0 ];
	assert.equal( source.url, '/events?room=Lobby&after=0' );
	source.emit( { peers: [ { id: 'a', nick: 'Ana' } ], messages: [ message( 1, 'hi' ), message( 2, 'there' ) ] } );
	source.emit( { peers: [ { id: 'a', nick: 'Ana' } ], messages: [ message( 2, 'there' ), message( 3, 'again' ) ] } );
	await room.queue;
	assert.deepEqual( heard.map( ( item ) => item.text ?? item ), [ 'Ana connected', 'hi', 'there', 'again' ] );
	room.stop();
	assert.equal( source.closed, true );
} );

test( 'a stream that ended is opened again after the newest message', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout' ] } );
	const { room } = feed();
	room.start();
	FakeSource.opened[ 0 ].emit( { peers: [], messages: [ message( 7, 'x' ) ] } );
	await room.queue;
	FakeSource.opened[ 0 ].onerror();
	t.mock.timers.tick( RoomFeed.RECONNECT_MS );
	assert.equal( FakeSource.opened.length, 2 );
	assert.equal( FakeSource.opened[ 1 ].url, '/events?room=Lobby&after=7' );
	room.stop();
} );

test( 'a refused stream (no live hub) falls back to asking once a second, and tries the stream again later', async ( t ) => {
	t.mock.timers.enable( { apis: [ 'setTimeout', 'Date' ] } );
	const { room, signaling, heard } = feed( [ { peers: [], messages: [ message( 1, 'polled' ) ] } ] );
	t.mock.method( console, 'warn', () => {} );
	room.start();
	FakeSource.opened[ 0 ].onerror();
	await room.queue;
	await new Promise( ( resolve ) => setImmediate( resolve ) );
	assert.equal( signaling.asked, 1 );
	assert.equal( heard[ 0 ].text, 'polled' );
	assert.equal( console.warn.mock.callCount(), 1, 'the fallback is logged' );
	for ( let second = 0; second < 60; second++ ) {
		t.mock.timers.tick( RoomFeed.POLL_MS );
		await new Promise( ( resolve ) => setImmediate( resolve ) );
	}
	assert.ok( signaling.asked >= 59 );
	assert.equal( FakeSource.opened.length, 2, 'the stream is tried again after a minute' );
	assert.equal( FakeSource.opened[ 1 ].url, '/events?room=Lobby&after=1' );
	room.stop();
} );

test( 'a browser that is no longer in the room is told so, by the stream or by a poll', async () => {
	const { room, heard } = feed();
	room.start();
	FakeSource.opened[ 0 ].listeners.closed();
	assert.deepEqual( heard, [ 'closed' ] );

	const other = feed( [ Object.assign( new Error( 'gone' ), { status: 410 } ) ] );
	other.room.start();
	const warn = console.warn;
	console.warn = () => {};
	FakeSource.opened[ 0 ].onerror();
	await new Promise( ( resolve ) => setImmediate( resolve ) );
	console.warn = warn;
	assert.deepEqual( other.heard, [ 'closed' ] );
} );
