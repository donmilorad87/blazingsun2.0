import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEATS, seatOf } from '../../src/room/roomData.js';
import { MAX_PEOPLE, RoomPeople, SEATED_SILENCE_MS, SILENCE_MS } from '../../src/room/RoomPeople.js';
import { GAME_CHAIRS } from '../../src/room/roomGameTables.js';

test( 'somebody told sitting on a chair of the game room sits on it; told standing, or sitting elsewhere, on none', () => {
	const people = new RoomPeople( 7 );
	const chair = GAME_CHAIRS[ 5 ];
	people.hear( { e: 'pos', id: 12, nick: 'player_12', figure: 'female', x: chair.x, z: chair.z, dir: 0, pose: 'sit' }, 1000 );
	const [ person ] = people.list;
	assert.equal( person.chair, chair );
	assert.equal( people.onChair( chair ), person );
	assert.equal( people.onChair( GAME_CHAIRS[ 4 ] ), undefined );
	people.hear( { e: 'pos', id: 12, x: chair.x, z: chair.z, dir: 0 }, 2000 );
	assert.equal( person.chair, null, 'up again' );
	people.hear( { e: 'pos', id: 12, x: 0, z: 0, dir: 0, pose: 'sit' }, 3000 );
	assert.equal( person.chair, null, 'no chair there' );
} );

const ME = 7;
const pos = ( id, x, z, more = {} ) => ( { e: 'pos', id, nick: `player_${ id }`, figure: 'female', x, z, dir: 0, ...more } );
const FRENCH_2 = SEATS.indexOf( seatOf( 'french', 2 ) );

test( 'somebody heard of for the first time stands there at once; my own events are nobody', () => {
	const people = new RoomPeople( ME );
	people.hear( pos( 12, 1.25, -3.5, { dir: 1.57 } ), 1000 );
	people.hear( pos( ME, 0, 0 ), 1000 );
	assert.equal( people.list.length, 1 );
	const [ person ] = people.list;
	assert.deepEqual( [ person.id, person.nick, person.figure, person.x, person.z, person.dir, person.seat ], [ 12, 'player_12', 'female', 1.25, -3.5, 1.57, null ] );
} );

test( 'a hub event of somebody whose moves come peer to peer tells their name and that they are here, not their place', () => {
	const people = new RoomPeople( ME );
	people.hear( { e: 'pos', id: 12, x: 2, z: 3, dir: 0.5, figure: 'male' }, 1000 ); // first heard over a channel: no name
	people.hear( pos( 12, -5, -5 ), 4000, false ); // the hub's late news
	const [ person ] = people.list;
	assert.deepEqual( [ person.nick, person.figure, person.tx, person.tz, person.tdir, person.heardMs ], [ 'player_12', 'female', 2, 3, 0.5, 4000 ] );
} );

test( 'between two positions a figure is eased there, its legs walking; a leap is not walked', () => {
	const people = new RoomPeople( ME );
	people.hear( pos( 12, 0, 0 ), 0 );
	people.hear( pos( 12, 1, 0, { dir: 1 } ), 200 );
	const [ person ] = people.list;
	assert.equal( person.x, 0, 'not there yet' );
	let last = 0;
	for ( let frame = 0; frame < 12; frame++ ) {
		people.step( 1 / 60 );
		assert.ok( person.x > last && person.x < 1, `frame ${ frame }: ${ person.x }` );
		last = person.x;
	}
	assert.ok( person.x > 0.7 && person.phase > 0 && person.pace > 0 && person.dir > 0.7 && person.dir < 1, 'most of the way after a fifth of a second' );
	for ( let frame = 0; frame < 120; frame++ ) {
		people.step( 1 / 60 );
	}
	assert.ok( Math.abs( person.x - 1 ) < 1e-3 && person.pace < 0.01, 'arrived, and standing' );
	// The short way round: from just under a half turn to just over it is not a whole turn back.
	people.hear( pos( 12, 1, 0, { dir: 3.1 } ), 400 );
	for ( let frame = 0; frame < 300; frame++ ) {
		people.step( 1 / 60 );
	}
	people.hear( pos( 12, 1, 0, { dir: -3.1 } ), 600 );
	people.step( 1 / 60 );
	assert.ok( person.dir > 3.1, `turned on through the half turn (${ person.dir })` );
	// Somebody who is suddenly at the other end of the hall (a view's button) is simply there.
	const phase = person.phase;
	people.hear( pos( 12, -15, 9 ), 800 );
	people.step( 1 / 60 );
	assert.deepEqual( [ person.x, person.z, person.phase ], [ -15, 9, phase ] );
	people.step( 0 );
	people.step( NaN );
	assert.equal( person.x, -15 );
} );

test( 'a seat is taken and freed by the events, and one account has one seat', () => {
	const people = new RoomPeople( ME );
	people.hear( { e: 'sit', table: 'french', seat: 2, id: 12, nick: 'ana', figure: 'female' }, 0 );
	assert.deepEqual( people.takenBy( FRENCH_2 ), { id: 12, nick: 'ana' } );
	const [ ana ] = people.list;
	assert.equal( ana.seat, SEATS[ FRENCH_2 ] );
	assert.deepEqual( [ ana.x, ana.z, ana.figure ], [ SEATS[ FRENCH_2 ].x, SEATS[ FRENCH_2 ].z, 'female' ], 'never seen walking: she is at her seat' );
	// Her heartbeats come from the seat and do not move her off it.
	people.hear( pos( 12, 3, 3 ), 100 );
	assert.equal( ana.seat, SEATS[ FRENCH_2 ] );
	people.hear( { e: 'sit', table: 'mini', seat: 0, id: 12, nick: 'ana', figure: 'female' }, 200 );
	assert.equal( people.takenBy( FRENCH_2 ), undefined, 'her first seat is free' );
	assert.equal( ana.seat, seatOf( 'mini', 0 ) );
	people.hear( { e: 'stand', table: 'mini', seat: 0, id: 12 }, 300 );
	assert.equal( ana.seat, null );
	assert.equal( people.seats.size, 0 );
	// My own seat is taken too, though I am not one of the others.
	people.hear( { e: 'sit', table: 'french', seat: 2, id: ME, nick: 'me', figure: 'male' }, 400 );
	assert.equal( people.takenBy( FRENCH_2 ).id, ME );
	assert.equal( people.list.length, 1 );
} );

test( 'the seats of the state replace what was known', () => {
	const people = new RoomPeople( ME );
	people.hear( { e: 'sit', table: 'french', seat: 2, id: 12, nick: 'ana', figure: 'female' }, 0 );
	people.seated( [ { key: 'french', seats: [] }, { key: 'american', seats: [ { seat: 0, id: 13, username: 'bob', figure: 'male' } ] }, { key: 'nowhere', seats: [ { seat: 0, id: 14 } ] } ], 1000 );
	assert.equal( people.takenBy( FRENCH_2 ), undefined );
	assert.equal( people.byId.get( 12 ).seat, null );
	assert.deepEqual( people.takenBy( SEATS.indexOf( seatOf( 'american', 0 ) ) ), { id: 13, nick: 'bob' } );
	assert.deepEqual( [ people.byId.get( 13 ).nick, people.byId.get( 13 ).seat ], [ 'bob', seatOf( 'american', 0 ) ] );
	assert.equal( people.seats.size, 1, 'a table that does not exist has no seats' );
	people.seated( null, 1000 );
	assert.equal( people.seats.size, 0 );
} );

test( 'who is silent has left: after 15 seconds walking, after 30 seated, and their seat is free', () => {
	const people = new RoomPeople( ME );
	people.hear( pos( 12, 0, 0 ), 0 );
	people.hear( pos( 13, 1, 1 ), 0 );
	people.hear( { e: 'sit', table: 'french', seat: 2, id: 13, nick: 'bob', figure: 'male' }, 0 );
	people.hear( pos( 14, 2, 2 ), 10_000 );
	people.prune( SILENCE_MS );
	assert.equal( people.list.length, 3, 'exactly 15 seconds is not yet too long' );
	const version = people.version;
	people.prune( SILENCE_MS + 1 );
	assert.deepEqual( people.list.map( ( { id } ) => id ).sort(), [ 13, 14 ] );
	assert.ok( people.version > version, 'the page is told that somebody left' );
	people.prune( SEATED_SILENCE_MS + 1 );
	assert.deepEqual( people.list.map( ( { id } ) => id ), [], 'the seated one after 30 seconds, the late walker after their own 15' );
	assert.equal( people.takenBy( FRENCH_2 ), undefined );
	assert.equal( people.byId.size, 0 );
} );

test( 'somebody\'s pose is seen: a crouch and a run come and go smoothly, a jump is played once from the floor', () => {
	const people = new RoomPeople( ME );
	people.hear( pos( 12, 0, 0 ), 0 );
	const [ person ] = people.list;
	assert.deepEqual( [ person.pose, person.crouch, person.run, person.lift ], [ 'stand', 0, 0, 0 ], 'no pose: standing' );
	people.hear( pos( 12, 0, 0, { pose: 'crouch' } ), 100 );
	people.step( 1 / 60 );
	assert.ok( person.crouch > 0 && person.crouch < 0.3, `easing down (${ person.crouch })` );
	for ( let frame = 0; frame < 60; frame++ ) {
		people.step( 1 / 60 );
	}
	assert.ok( person.crouch > 0.99 );
	people.hear( pos( 12, 0, 0, { pose: 'run' } ), 200 );
	for ( let frame = 0; frame < 60; frame++ ) {
		people.step( 1 / 60 );
	}
	assert.ok( person.crouch < 0.01 && person.run > 0.99 );
	// A jump: many moves say so while it lasts, but it is one jump.
	let jumps = 0;
	for ( let frame = 0; frame < 60; frame++ ) {
		if ( frame % 3 === 0 && frame < 45 ) {
			people.hear( pos( 12, 0, 0, { pose: 'jump' } ), 300 + frame );
		}
		const before = person.lift;
		people.step( 1 / 60 );
		jumps += before === 0 && person.lift > 0 ? 1 : 0;
	}
	assert.equal( jumps, 1 );
	assert.equal( person.lift, 0, 'down again' );
	// A new jump after standing.
	people.hear( pos( 12, 0, 0, { pose: 'stand' } ), 400 );
	people.hear( pos( 12, 0, 0, { pose: 'jump' } ), 500 );
	for ( let frame = 0; frame < 20; frame++ ) {
		people.step( 1 / 60 );
	}
	assert.ok( person.lift > 0.3, 'jumping again' );
	// A hub event of somebody heard peer to peer does not set their pose; an unknown pose is standing.
	people.hear( pos( 12, 0, 0, { pose: 'crouch' } ), 600, false );
	assert.equal( person.pose, 'jump' );
	people.hear( pos( 12, 0, 0, { pose: 'fly' } ), 700 );
	assert.equal( person.pose, 'stand' );
} );

test( 'what is not an event of people changes nothing, and the hall holds 40', () => {
	const people = new RoomPeople( ME );
	for ( const event of [ null, 'pos', {}, { e: 'pos', id: '12', x: 0, z: 0, dir: 0 }, { e: 'pos', id: 12, x: 'a', z: 0, dir: 0 }, { e: 'pos', id: 12, x: 0, z: 0 }, { e: 'sit', id: 12, table: 'french', seat: 9 }, { e: 'sit', id: 12, table: 'x', seat: 0 }, { e: 'result', table: 'french', number: '7' }, { e: 'bets', id: 12, table: 'french', seat: 1 } ] ) {
		people.hear( event, 0 );
	}
	assert.equal( people.list.length, 0 );
	assert.equal( people.seats.size, 0 );
	people.hear( pos( 12, 0, 0, { nick: 'x'.repeat( 100 ), figure: 'robot' } ), 0 );
	assert.deepEqual( [ people.list[ 0 ].nick.length, people.list[ 0 ].figure ], [ 40, 'male' ], 'a long name is cut, an unknown figure is the first one' );
	for ( let id = 100; id < 100 + MAX_PEOPLE + 5; id++ ) {
		people.hear( pos( id, 0, 0 ), 0 );
	}
	assert.equal( people.list.length, MAX_PEOPLE );
} );
