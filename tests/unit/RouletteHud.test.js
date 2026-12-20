import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hudState } from '../../src/space/RouletteHud.js';

// What hudState reads of the game (MiniRouletteGame.js), as the game has it.
const game = ( overrides = {} ) => ( {
	state: { credits: 1000, placements: [] },
	calculateTotalBet: () => 30,
	betMultiplier: 1,
	activeMultiplier: 'x1',
	currentChipValue: 5,
	removeMode: false,
	winningDisplayState: 'welcome',
	lastWinningNumber: null,
	lastWonCredits: 0,
	winningHistory: [],
	controlButtons: [ { key: 'spin', enabled: false }, { key: 'undo', enabled: true } ],
	getChipColor: ( value ) => ( value === 5 ? '#c00' : '#00c' ),
	getNumberColorClass: ( value ) => ( value === '0' ? 'green' : [ '1', '3', '17' ].includes( value ) ? 'red' : 'black' ),
	...overrides,
} );

test( 'the coins left after the bets on the table, the bet and its multiplier', () => {
	assert.deepEqual( [ 'coins', 'bet' ].map( ( name ) => hudState( game(), [ 1, 5 ] )[ name ] ), [ '970', '30' ] );
	assert.equal( hudState( game( { betMultiplier: 3 } ), [ 1 ] ).bet, '30 ×3' );
	assert.equal( hudState( game( { calculateTotalBet: () => 2000 } ), [ 1 ] ).coins, '0', 'never below nothing' );
} );

test( 'the chips: each value with its colour, the chosen one pressed', () => {
	assert.deepEqual( hudState( game(), [ 1, 5 ] ).chips, [ { value: 1, colour: '#00c', pressed: false }, { value: 5, colour: '#c00', pressed: true } ] );
} );

test( 'the buttons are enabled as the game has them; the multiplier and remove mode are pressed', () => {
	const { buttons } = hudState( game( { activeMultiplier: 'x3', removeMode: true } ), [ 1 ] );
	assert.equal( buttons.spin.enabled, false );
	assert.equal( buttons.undo.enabled, true );
	assert.equal( buttons.redo.enabled, false, 'not drawn by the game yet: not enabled' );
	assert.deepEqual( [ 'x1', 'x3' ].map( ( key ) => buttons[ key ].pressed ), [ false, true ] );
	assert.equal( buttons.x2.enabled, true, 'multipliers can always be chosen' );
	assert.equal( buttons.remove.pressed, true );
	assert.equal( buttons.remove.label, 'Stop removing' );
} );

test( 'the winning number: none at first, then while it spins, then the number with its colour, parity and winnings', () => {
	assert.deepEqual( hudState( game(), [] ).win, { number: '–', colour: 'none', note: 'Place your bets' } );
	assert.deepEqual( hudState( game( { winningDisplayState: 'spinning' } ), [] ).win, { number: '…', colour: 'none', note: 'Spinning' } );
	const result = ( number, won ) => hudState( game( { winningDisplayState: 'result', lastWinningNumber: number, lastWonCredits: won } ), [] ).win;
	assert.deepEqual( result( '17', 40 ), { number: '17', colour: 'red', note: 'Red · Odd · Won 40' } );
	assert.deepEqual( result( '0', 0 ), { number: '0', colour: 'green', note: 'Green · Won 0' } );
} );

test( 'the history: the last twelve numbers, newest first, each with its colour', () => {
	const winningHistory = Array.from( { length: 20 }, ( _, index ) => String( index ) );
	const { history } = hudState( game( { winningHistory } ), [] );
	assert.equal( history.length, 12 );
	assert.deepEqual( history.slice( 0, 2 ), [ { number: '0', colour: 'green' }, { number: '1', colour: 'red' } ] );
} );

test( 'with free physics the wheel may be spun without chips on the table, but not while it spins', () => {
	assert.equal( hudState( game( { freePhysics: true } ), [] ).buttons.spin.enabled, true );
	assert.equal( hudState( game( { freePhysics: true, isSpinning: true } ), [] ).buttons.spin.enabled, false );
	assert.equal( hudState( game( { freePhysics: true, wheelAnimating: true } ), [] ).buttons.spin.enabled, false );
	assert.equal( hudState( game(), [] ).buttons.spin.enabled, false );
} );

test( 'credits not told yet are shown as not known, never as 0 (the hall\'s terminal on a page loaded mid-spin)', () => {
	assert.equal( hudState( game( { state: { credits: null } } ), [] ).coins, '–' );
	assert.equal( hudState( game( { state: { credits: 0 } } ), [] ).coins, '0' );
} );
