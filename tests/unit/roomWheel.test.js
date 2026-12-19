import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPIN_MS, ballAt, layoutCells, pocketAngle, pocketColour, pocketUnder, wheelTurn } from '../../src/room/roomWheel.js';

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

// A spin as RoomApp.spinTo() makes it: thrown at a moment of the clock, into the pocket at this angle on the wheel.
const spinOf = ( order, number, atMs ) => ( { number, atMs, endMs: atMs + SPIN_MS, angle: pocketAngle( order, number ) } );
const ballOf = ( nowMs, spin ) => {
	const out = [ 0, 0, 0 ];
	return ballAt( out, nowMs, spin ) ? out : null;
};

test( 'the ball of a spin ends in the spin\'s pocket, on every wheel and for every number, and rides with the wheel from then on', () => {
	for ( const order of [ FRENCH, TRIPLE, MINI ] ) {
		for ( const number of order ) {
			const spin = spinOf( order, number, 1_700_000_123_000 );
			for ( const after of [ SPIN_MS * 0.8, SPIN_MS, SPIN_MS + 1, SPIN_MS + 77_000 ] ) {
				const now = spin.atMs + after;
				const [ angle, radius, height ] = ballOf( now, spin );
				assert.equal( pocketUnder( order, angle - wheelTurn( now, spin ) ), number );
				assert.equal( radius, 0.6, 'where a ball lies in its pocket' );
				assert.ok( height < 0.02 && height > -0.05, 'down in the pocket' );
			}
		}
	}
} );

test( 'thrown, the ball circles under the rim against the wheel; then it comes down', () => {
	const spin = spinOf( FRENCH, '17', 5_000_000 );
	const [ startAngle, startRadius, startHeight ] = ballOf( spin.atMs, spin );
	assert.equal( startRadius, 1.17 );
	assert.ok( startHeight > 0.275, 'on the track, above the wheel' );
	const [ laterAngle, laterRadius ] = ballOf( spin.atMs + 1000, spin );
	assert.ok( laterAngle < startAngle - Math.PI, 'more than half a turn against the wheel in the first second' );
	assert.equal( laterRadius, 1.17 );
	assert.ok( wheelTurn( spin.atMs + 1000, spin ) > wheelTurn( spin.atMs, spin ), 'while the wheel turns the other way' );
	const radii = [ 0, 4, 8, 10, 12, 14, 16, 20 ].map( ( seconds ) => ballOf( spin.atMs + seconds * 1000, spin )[ 1 ] );
	assert.deepEqual( radii, [ ...radii ].sort( ( a, b ) => b - a ), 'never back up the slope' );
	assert.ok( radii[ 3 ] < 1.17 && radii[ 3 ] > 0.6, 'half way through the spin it is on its way down' );
} );

test( 'the ball\'s way has no jumps, and a page that opens in the middle of a spin shows the same ball', () => {
	const spin = spinOf( TRIPLE, '000', 9_000_000 );
	let before = ballOf( spin.atMs, spin );
	for ( let ms = 16; ms <= SPIN_MS + 2000; ms += 16 ) {
		const ball = ballOf( spin.atMs + ms, spin );
		assert.ok( Math.abs( ball[ 0 ] - before[ 0 ] ) < 0.4 && Math.abs( ball[ 1 ] - before[ 1 ] ) < 0.01 && Math.abs( ball[ 2 ] - before[ 2 ] ) < 0.02, `a jump at ${ ms } ms` );
		before = ball;
	}
	// Another page, another object for the same spin, asked once in the middle of it: the very same place.
	const joined = spinOf( TRIPLE, '000', 9_000_000 );
	assert.deepEqual( ballOf( spin.atMs + 7777, joined ), ballOf( spin.atMs + 7777, spin ) );
	assert.notDeepEqual( ballOf( spin.atMs + 7777, spinOf( TRIPLE, '00', 9_000_000 ) ), ballOf( spin.atMs + 7777, spin ), 'another number, another way' );
} );

test( 'no spin, no ball; a pocket is told from an angle on the wheel', () => {
	assert.equal( ballOf( 5, null ), null );
	assert.equal( ballOf( 5, { atMs: NaN, angle: 0 } ), null );
	assert.equal( ballOf( NaN, spinOf( MINI, '5', 0 ) ), null );
	assert.equal( pocketUnder( MINI, 0 ), '0' );
	assert.equal( pocketUnder( MINI, -Math.PI * 2 / 13 ), '4' );
	assert.equal( pocketUnder( MINI, Math.PI * 2 * 5 + Math.PI * 2 / 13 * 1.4 ), '5' );
	assert.equal( pocketUnder( [], 0 ), null );
	assert.equal( pocketUnder( MINI, NaN ), null );
} );
