import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPIN_MS, layoutCells, pocketAngle, pocketColour, wheelTurn } from '../../src/room/roomWheel.js';

// The wheels as RouletteGame.php has them (the page hands them to the hall).
const MINI = [ '0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4' ];
const FRENCH = [ '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13', '36', '11', '30', '8', '23', '10', '5', '24', '16', '33', '1', '20', '14', '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26' ];
const TRIPLE = [ '0', '000', '00', ...FRENCH.slice( 1 ) ];

test( 'a pocket is green (the zeros), red or black; on the mini wheel the odd numbers are red', () => {
	assert.deepEqual( [ '0', '00', '000' ].map( ( number ) => pocketColour( number, 'triple' ) ), [ 'green', 'green', 'green' ] );
	assert.deepEqual( [ '1', '2', '11', '12', '19', '36' ].map( ( number ) => pocketColour( number, 'french' ) ), [ 'red', 'black', 'black', 'red', 'red', 'red' ] );
	assert.deepEqual( [ '1', '2', '11', '12' ].map( ( number ) => pocketColour( number, 'mini' ) ), [ 'red', 'black', 'red', 'black' ] );
	// Half of the numbers are red on every wheel.
	assert.equal( FRENCH.filter( ( number ) => pocketColour( number, 'french' ) === 'red' ).length, 18 );
	assert.equal( MINI.filter( ( number ) => pocketColour( number, 'mini' ) === 'red' ).length, 6 );
} );

test( 'the pockets stand evenly round the wheel in its order', () => {
	assert.equal( pocketAngle( FRENCH, '0' ), 0 );
	assert.ok( Math.abs( pocketAngle( FRENCH, '32' ) - Math.PI * 2 / 37 ) < 1e-12 );
	assert.ok( Math.abs( pocketAngle( MINI, '4' ) - Math.PI * 2 * 12 / 13 ) < 1e-12 );
	assert.equal( pocketAngle( FRENCH, '00' ), null, 'no such pocket on this wheel' );
	assert.equal( pocketAngle( [], '0' ), null );
} );

test( 'the layout of a terminal has every pocket once, inside the picture, and no two fields overlap', () => {
	for ( const [ order, columns, zeros ] of [ [ FRENCH, 12, 1 ], [ TRIPLE, 12, 3 ], [ MINI, 4, 1 ] ] ) {
		const cells = layoutCells( order );
		const numbers = cells.filter( ( cell ) => order.includes( cell.label ) );
		assert.deepEqual( numbers.map( ( cell ) => cell.label ).sort(), [ ...order ].sort() );
		assert.equal( cells.length, order.length + 6, 'and the six even chances' );
		assert.equal( numbers.filter( ( cell ) => cell.colour === 'green' ).length, zeros );
		for ( const cell of cells ) {
			assert.ok( cell.x >= 0 && cell.y >= 0 && cell.x + cell.w <= 1 + 1e-9 && cell.y + cell.h <= 1 + 1e-9 && cell.w > 0 && cell.h > 0, cell.label );
		}
		cells.forEach( ( a, index ) => {
			for ( const b of cells.slice( index + 1 ) ) {
				const apart = a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9;
				assert.ok( apart, `${ a.label } and ${ b.label }` );
			}
		} );
		// As on a real table: 1, 2, 3 in the first column from the bottom up, the last number top right.
		const at = ( label ) => cells.find( ( cell ) => cell.label === label );
		assert.ok( at( '1' ).y > at( '2' ).y && at( '2' ).y > at( '3' ).y && at( '1' ).x === at( '3' ).x );
		assert.ok( Math.abs( at( String( columns * 3 ) ).x + at( '1' ).w - 1 ) < 1e-9 && at( String( columns * 3 ) ).y === 0 );
		assert.ok( at( '0' ).x === 0 );
	}
} );

test( 'a wheel turns idly by the clock alone, so every viewer sees it at the same angle; a spin adds whole turns', () => {
	const idle = wheelTurn( 10_000, null ) - wheelTurn( 0, null );
	assert.ok( idle > 0 && idle < Math.PI * 2 * 10, 'a calm turn' );
	const spin = { atMs: 50_000 };
	assert.equal( wheelTurn( 40_000, spin ), wheelTurn( 40_000, null ), 'not yet thrown' );
	// It never jumps or turns back while it spins.
	let before = wheelTurn( 50_000, spin );
	assert.equal( before, wheelTurn( 50_000, null ) );
	for ( let ms = 50_100; ms <= 50_000 + SPIN_MS + 1000; ms += 100 ) {
		const now = wheelTurn( ms, spin );
		assert.ok( now > before && now - before < 1.5, `at ${ ms }` );
		before = now;
	}
	// Afterwards it is where the idle wheel is, whole turns later: dropping the spin moves nothing.
	const extra = ( wheelTurn( 50_000 + SPIN_MS + 5000, spin ) - wheelTurn( 50_000 + SPIN_MS + 5000, null ) ) / ( Math.PI * 2 );
	assert.ok( extra >= 1 && Math.abs( extra - Math.round( extra ) ) < 1e-9 );
	assert.equal( wheelTurn( 1000, { atMs: Number.NaN } ), wheelTurn( 1000, null ), 'a broken spin is no spin' );
} );
