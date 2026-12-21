import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BetBatch, MAX_BATCH, TableBets } from '../../src/room/roomBets.js';
import { boardFields } from '../../src/room/roomBoard.js';
import { seatStacks } from '../../src/room/roomChips.js';

const MINI = [ '0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4' ];
const FIELDS = boardFields( 'mini', MINI );
const field = ( key ) => FIELDS.find( ( one ) => one.key === key );
const ME = 12;
// The chips other seats have on a field (their own terminals show them: roomChips.js), mine of other seats among them.
const onOtherSeats = ( bets, key ) => seatStacks( bets.others, null ).filter( ( stack ) => stack.key === key ).reduce( ( sum, { tokens } ) => sum + tokens, 0 );
const straight = ( number, chip, tokens, stake ) => ( { type: 'straight', value: null, targets: [ number ], tokens, chip, ...( stake && { stake } ) } );
// A state of the hall with this table in round 50: seat 3 (account 7) has chips on it, and so have I.
const state = ( overrides = {} ) => ( {
	tables: [ { key: 'mini', round_no: 50, bets: [
		{ e: 'bets', table: 'mini', seat: 3, id: 7, round_no: 50, bets: [ straight( '5', 10, 2 ), { type: 'color', value: 'red', targets: [ '1' ], tokens: 1, chip: 100 } ] },
		{ e: 'bets', table: 'mini', seat: 0, id: ME, round_no: 50, bets: [ straight( '5', 5, 1 ) ] },
	] } ],
	me: { id: ME, credits: 995, seat: { table: 'mini', seat: 0 }, bets: [ { table: 'mini', seat: 0, ...straight( '5', 5, 1, 5 ) } ] },
	...overrides,
} );

test( 'chips clicked together go as one request: the same chip on the same field is one bet of more chips', () => {
	const batch = new BetBatch();
	batch.add( field( 'straight-5' ), 10 );
	batch.add( field( 'straight-5' ), 10 );
	batch.add( field( 'straight-5' ), 20 );
	batch.add( field( 'color-red' ), 10 );
	assert.equal( batch.size, 3 );
	assert.deepEqual( batch.take(), [
		{ type: 'straight', key: 'straight-5', tokens: 2, multiplier: 10, targets: [ '5' ] },
		{ type: 'straight', key: 'straight-5', tokens: 1, multiplier: 20, targets: [ '5' ] },
		{ type: 'color', key: 'color-red', tokens: 1, multiplier: 10, value: 'red' },
	] );
	assert.equal( batch.size, 0, 'taken once' );
	assert.deepEqual( batch.take(), [] );
} );

test( 'a request carries no more bets than the server takes; the rest go with the next one', () => {
	const batch = new BetBatch();
	for ( let chip = 1; chip <= MAX_BATCH + 5; chip++ ) {
		batch.add( field( 'straight-5' ), chip );
	}
	assert.equal( batch.take().length, MAX_BATCH );
	assert.equal( batch.take().length, 5 );
	batch.add( field( 'straight-5' ), 1 );
	batch.clear();
	assert.equal( batch.size, 0 );
} );

test( 'the state puts my seat\'s chips on my board, and keeps the other seats\' for their own terminals', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	assert.equal( bets.credits, null );
	bets.state( state() );
	assert.deepEqual( [ bets.roundNo, bets.credits, bets.stake ], [ 50, 995, 5 ] );
	assert.deepEqual( Object.fromEntries( bets.fields() ), {
		'straight-5': { stake: 5, chip: 5 },
	} );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 2, 'the other seats\' chips are kept, not on my board' );
	assert.equal( onOtherSeats( bets, 'color-red' ), 1 );
	// Bets of the same seat of another table are not this table's.
	const elsewhere = new TableBets( 'mini', ME, 0 );
	elsewhere.state( state( { me: { id: ME, credits: 995, seat: { table: 'mini', seat: 0 }, bets: [ { table: 'french', seat: 0, ...straight( '5', 5, 1, 5 ) } ] } } ) );
	assert.equal( elsewhere.stake, 0 );
	// A state without this table changes nothing.
	bets.state( { tables: [] } );
	bets.state( null );
	assert.equal( bets.stake, 5 );
} );

test( 'only what the server answered is mine: its list of my bets and its credits', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state() );
	bets.placed( { round_no: 50, credits: 975, stake: 25, bets: [ straight( '5', 5, 1, 5 ), straight( '7', 20, 1, 20 ) ] } );
	assert.deepEqual( [ bets.credits, bets.stake ], [ 975, 25 ] );
	assert.deepEqual( bets.fields().get( 'straight-7' ), { stake: 20, chip: 20 } );
	bets.cleared( { round_no: 50, credits: 1000, refunded: 25 } );
	assert.deepEqual( [ bets.credits, bets.stake ], [ 1000, 0 ] );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 2, 'the others\' chips stay' );
	assert.equal( bets.fields().has( 'straight-5' ), false, 'and my board is empty' );
	// An answer of a round that is over says nothing about this one; neither does one that is not an answer.
	bets.placed( { round_no: 49, credits: 1, bets: [ straight( '1', 1, 1, 1 ) ] } );
	bets.placed( null );
	bets.cleared( { round_no: 49, credits: 2 } );
	assert.deepEqual( [ bets.credits, bets.stake ], [ 1000, 0 ] );
	bets.paid( { won: 396, credits: 1396 } );
	bets.paid( { credits: 'many' } );
	assert.equal( bets.credits, 1396 );
} );

test( 'the hall\'s events add and take back the other seats\' chips; my own events and other tables\' are let pass', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state() );
	bets.hear( { e: 'bets', table: 'mini', seat: 5, id: 9, round_no: 50, bets: [ straight( '5', 1, 3 ) ] } );
	bets.hear( { e: 'bets', table: 'mini', seat: 3, id: 7, round_no: 50, bets: [ straight( '9', 2, 1 ) ] } );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 5 );
	assert.equal( onOtherSeats( bets, 'straight-9' ), 1 );
	assert.equal( bets.fields().has( 'straight-9' ), false, 'another seat\'s chips are not on my board' );
	bets.hear( { e: 'clear', table: 'mini', seat: 3, id: 7, round_no: 50 } );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 3 );
	assert.equal( onOtherSeats( bets, 'straight-9' ), 0 );
	for ( const passed of [ { e: 'bets', table: 'mini', seat: 0, id: ME, round_no: 50, bets: [ straight( '5', 1, 9 ) ] }, { e: 'bets', table: 'french', seat: 1, id: 8, round_no: 50, bets: [ straight( '5', 1, 9 ) ] }, { e: 'bets', table: 'mini', seat: 1, id: 8, round_no: 49, bets: [ straight( '5', 1, 9 ) ] }, { e: 'bets', table: 'mini', id: 'x', round_no: 50, bets: [] }, { e: 'pos', id: 8 }, null ] ) {
		bets.hear( passed );
	}
	assert.equal( onOtherSeats( bets, 'straight-5' ), 3 );
	// A bet with no field on the terminal lies nowhere on it.
	bets.hear( { e: 'bets', table: 'mini', seat: 1, id: 8, round_no: 50, bets: [ { type: 'split', value: null, targets: [ '1' ], tokens: 1, chip: 5 }, { type: 'neighbours', value: null, targets: [ '1', '2' ], tokens: 1, chip: 5 } ] } );
	assert.equal( bets.fields().size, 1 );
} );

test( 'the next round starts with an empty table, whoever tells of it first', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state() );
	bets.round( 50 );
	assert.equal( bets.stake, 5, 'the same round: nothing is cleared' );
	bets.round( 51 );
	assert.deepEqual( [ bets.roundNo, bets.stake, bets.fields().size, bets.credits ], [ 51, 0, 0, 995 ] );
	// A state asked before the round turned does not bring the old chips back, but its credits are news.
	bets.state( state( { me: { id: ME, credits: 990, seat: { table: 'mini', seat: 0 }, bets: [ { table: 'mini', seat: 0, ...straight( '5', 5, 1, 5 ) } ] } } ) );
	assert.deepEqual( [ bets.roundNo, bets.stake, bets.fields().size, bets.credits ], [ 51, 0, 0, 990 ] );
	// An event of a later round clears the table too.
	bets.hear( { e: 'bets', table: 'mini', seat: 3, id: 7, round_no: 52, bets: [ straight( '1', 1, 1 ) ] } );
	assert.deepEqual( [ bets.roundNo, bets.fields().size, onOtherSeats( bets, 'straight-1' ) ], [ 52, 0, 1 ] ); // another seat's chip, of the new round
} );

// From the throw until the ball lies, nothing of what the round paid is shown (docs/roulette-room.md: the server
// settles at the throw, so its answers already carry the number, the winnings and the new credits).
const result = ( overrides = {} ) => ( { table: 'mini', round_no: 50, number: '5', color: 'red', won: 60, credits: 1055, ...overrides } );

test( 'while the ball rolls, the result and the credits it paid are kept back; they show when it lies', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state() );
	bets.hold( true ); // the throw
	bets.paid( result() );
	assert.equal( bets.payout, null );
	assert.equal( bets.credits, 995, 'as they were before the throw' );
	// A state fetched during the spin (a reconnect, the fallback without the hub) has the paid credits too.
	bets.state( state( { me: { ...state().me, credits: 1055 } } ) );
	assert.equal( bets.credits, 995 );
	bets.hold( true ); // told again with every reading of the clock
	assert.equal( bets.credits, 995 );
	bets.hold( false ); // the ball lies
	assert.deepEqual( bets.payout, { number: '5', color: 'red', won: 60 } );
	assert.equal( bets.credits, 1055 );
} );

test( 'a page loaded while the ball rolls shows what the credits were before the round paid', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.hold( true );
	bets.state( state( { me: { ...state().me, credits: 1055 } } ) );
	assert.equal( bets.credits, null, 'not told before the result says what was won' );
	assert.deepEqual( bets.fields().get( 'straight-5' ), { stake: 5, chip: 5 } );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 2, 'the chips are no secret' );
	bets.paid( result() );
	assert.equal( bets.credits, 995 );
	assert.equal( bets.payout, null );
	bets.hold( false );
	assert.equal( bets.credits, 1055 );
	assert.equal( bets.payout.number, '5' );
} );

test( 'on such a page the result may come before the state: the credits are told from the result alone', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.round( 50 );
	bets.hold( true );
	bets.paid( result() );
	assert.equal( bets.credits, 995 );
	bets.paid( result( { credits: undefined } ) ); // an answer without credits changes nothing
	assert.equal( bets.credits, 995 );
	bets.hold( false );
	assert.equal( bets.credits, 1055 );
} );

test( 'a result is the running round\'s only; a new round forgets it, and without a hold it shows at once', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state() );
	bets.paid( result( { round_no: 49, credits: 1000 } ) ); // an answer that came late: the credits are news all the same
	assert.equal( bets.payout, null );
	assert.equal( bets.credits, 1000 );
	bets.paid( result( { won: 'much', number: 5 } ) );
	assert.deepEqual( bets.payout, { number: '5', color: 'red', won: 0 } );
	assert.equal( bets.credits, 1055 );
	bets.round( 51 );
	assert.equal( bets.payout, null );
	// A hold that is still on when the next round begins lets go of what it kept.
	bets.hold( true );
	bets.paid( result( { round_no: 51, credits: 2000 } ) );
	bets.round( 52 );
	bets.hold( false );
	assert.equal( bets.payout, null );
	assert.equal( bets.credits, 2000 );
} );

test( 'chips between the numbers lie on their own fields, mine and the others\'', () => {
	const bets = new TableBets( 'mini', ME, 0 );
	bets.state( state( {
		tables: [ { key: 'mini', round_no: 50, bets: [ { e: 'bets', table: 'mini', seat: 3, id: 7, round_no: 50, bets: [ { type: 'corner', value: null, targets: [ '8', '9', '11', '12' ], tokens: 3, chip: 20 } ] } ] } ],
		me: { id: ME, credits: 990, seat: { table: 'mini', seat: 0 }, bets: [ { table: 'mini', seat: 0, type: 'split', value: null, targets: [ '8', '11' ], tokens: 1, chip: 10, stake: 10 } ] },
	} ) );
	assert.deepEqual( Object.fromEntries( bets.fields() ), { 'split-8-11': { stake: 10, chip: 10 } } );
	assert.equal( onOtherSeats( bets, 'corner-8-9-11-12' ), 3 );
	assert.ok( [ 'split-8-11', 'corner-8-9-11-12' ].every( ( key ) => field( key ) ), 'fields of the mini terminal' );
} );

test( 'at my seat my bets are those placed from it; my chips at another seat of the table lie there, as anybody\'s', () => {
	const bets = new TableBets( 'mini', ME, 3 );
	bets.state( state( { me: { id: ME, credits: 980, seat: { table: 'mini', seat: 3 }, bets: [ { table: 'mini', seat: 0, ...straight( '5', 5, 1, 5 ) }, { table: 'mini', seat: 3, ...straight( '7', 10, 1, 10 ) } ] } } ) );
	assert.equal( bets.stake, 10, 'the stake of this seat only' );
	assert.deepEqual( bets.fields().get( 'straight-7' ), { stake: 10, chip: 10 } );
	assert.equal( bets.fields().has( 'straight-5' ), false, 'seat 0\'s chips, mine among them, are not on my board of another seat' );
	assert.equal( onOtherSeats( bets, 'straight-5' ), 3, 'they are on seat 0' );
	// My own events: those from this seat come with the server's answers, those from my other seat are that seat's.
	bets.hear( { e: 'bets', table: 'mini', seat: 3, id: ME, round_no: 50, bets: [ straight( '9', 1, 4 ) ] } );
	bets.hear( { e: 'bets', table: 'mini', seat: 0, id: ME, round_no: 50, bets: [ straight( '1', 1, 2 ) ] } );
	assert.equal( bets.fields().has( 'straight-9' ), false );
	assert.equal( onOtherSeats( bets, 'straight-1' ), 2 );
	// What the round paid is shown at the seat that won it.
	bets.paid( { round_no: 50, number: '7', color: 'red', won: 540, seats: [ { seat: 0, won: 180 }, { seat: 3, won: 360 } ], credits: 1520 } );
	assert.equal( bets.payout.won, 360 );
	bets.paid( { round_no: 50, number: '5', color: 'red', won: 180, seats: [ { seat: 0, won: 180 } ], credits: 1160 } );
	assert.equal( bets.payout.won, 0, 'nothing won at this seat' );
} );

test( 'one account\'s chips at two seats lie at each seat; a clear takes back one seat\'s', () => {
	const hall = new TableBets( 'mini', null );
	hall.hear( { e: 'bets', table: 'mini', seat: 2, id: ME, round_no: 50, bets: [ straight( '5', 10, 1 ) ] } );
	hall.hear( { e: 'bets', table: 'mini', seat: 3, id: ME, round_no: 50, bets: [ straight( '7', 5, 2 ) ] } );
	assert.deepEqual( seatStacks( hall.others, null ), [ { seat: 2, key: 'straight-5', chip: 10, tokens: 1 }, { seat: 3, key: 'straight-7', chip: 5, tokens: 2 } ] );
	assert.deepEqual( seatStacks( hall.others, 3 ), [ { seat: 2, key: 'straight-5', chip: 10, tokens: 1 } ], 'sitting at seat 3, the live board shows its chips' );
	hall.hear( { e: 'clear', table: 'mini', seat: 3, id: ME, round_no: 50 } );
	assert.deepEqual( seatStacks( hall.others, null ), [ { seat: 2, key: 'straight-5', chip: 10, tokens: 1 } ] );
	// The state tells them apart the same way.
	hall.state( { tables: [ { key: 'mini', round_no: 50, bets: [ { e: 'bets', table: 'mini', seat: 2, id: ME, round_no: 50, bets: [ straight( '5', 10, 1 ) ] }, { e: 'bets', table: 'mini', seat: 6, id: ME, round_no: 50, bets: [ straight( '8', 1, 1 ) ] } ] } ] } );
	assert.deepEqual( seatStacks( hall.others, null ).map( ( { seat } ) => seat ), [ 2, 6 ] );
} );
