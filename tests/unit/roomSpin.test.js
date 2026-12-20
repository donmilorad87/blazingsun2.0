import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wheelSpeed } from '../../src/space/BallPhysics.js';
import { LANDED_BY_S, LEAD_S, aimed, leadAngle, leadOf, seeded } from '../../src/room/roomSpin.js';

const AT = 1_766_230_000_000; // a throw's moment on the server's clock
const WHEELS = [ [ 'french', 37 ], [ 'american', 38 ], [ 'triple', 39 ], [ 'mini', 13 ] ];

test( 'a seed gives the same numbers again, between 0 and 1; another seed gives others', () => {
	const [ a, b, c ] = [ seeded( 7 ), seeded( 7 ), seeded( 8 ) ];
	const first = Array.from( { length: 50 }, () => a() );
	assert.deepEqual( first, Array.from( { length: 50 }, () => b() ) );
	assert.notDeepEqual( first, Array.from( { length: 50 }, () => c() ) );
	assert.ok( first.every( ( value ) => value >= 0 && value < 1 ) );
} );

test( 'how a table\'s wheel is brought up to speed is a matter of the table and the throw\'s moment alone', () => {
	const lead = leadOf( 1, AT );
	assert.deepEqual( leadOf( 1, AT ), lead, 'every page works out the same' );
	assert.notEqual( leadOf( 2, AT ).seed, lead.seed, 'another table' );
	assert.notEqual( leadOf( 1, AT + 145_000 ).seed, lead.seed, 'another round' );
	assert.ok( lead.pace >= 1 && lead.pace <= 1.3 && lead.strength >= 1.1 && lead.strength <= 1.6 );
	assert.equal( lead.speed, wheelSpeed( 0, lead.pace ) );
	// Without a number yet the wheel starts from where it stood and is as fast as the throw wants it when the ball goes.
	assert.ok( lead.from >= 0 && lead.from < Math.PI * 2 );
	assert.equal( leadAngle( lead, 0 ), lead.from );
	assert.equal( leadAngle( lead, -3 ), lead.from );
	const step = 1e-4;
	assert.ok( Math.abs( ( leadAngle( lead, LEAD_S ) - leadAngle( lead, LEAD_S - step ) ) / step - lead.speed ) < 0.01 );
	assert.equal( leadOf( 1, NaN ), null );
	assert.equal( leadOf( 1.5, AT ), null );
} );

test( 'the throw ends in the round\'s pocket on every wheel, the same on every page, and all lies still in time', () => {
	for ( const [ name, slots ] of WHEELS ) {
		for ( let round = 0; round < 6; round++ ) {
			const winning = ( round * 7 + 3 ) % slots;
			const lead = leadOf( round % 4, AT + round * 145_000 );
			const spin = aimed( lead, winning, slots );
			assert.equal( spin.thrown.pocket, winning, `${ name }, round ${ round }` );
			assert.ok( spin.restS <= LANDED_BY_S, `${ name }, round ${ round }: at rest after ${ spin.restS } s` );
			assert.ok( spin.extra >= 0 && spin.extra < Math.PI * 2 + 1e-9 );
			const again = aimed( leadOf( round % 4, AT + round * 145_000 ), winning, slots );
			assert.equal( again.wheelStart, spin.wheelStart );
			assert.deepEqual( again.thrown.path, spin.thrown.path );
		}
	}
	assert.equal( aimed( leadOf( 0, AT ), 40, 37 ), null, 'no such pocket' );
	assert.equal( aimed( null, 1, 37 ), null );
} );

test( 'the number may come late: until the wheel is aimed it turns the same whatever the number, and never jumps', () => {
	const lead = leadOf( 3, AT );
	const [ one, other ] = [ aimed( lead, 5, 37 ), aimed( lead, 30, 37 ) ];
	assert.notEqual( one.wheelStart, other.wheelStart );
	for ( let seconds = 0; seconds <= 2; seconds += 0.1 ) {
		assert.equal( leadAngle( one, seconds ), leadAngle( lead, seconds ) );
		assert.equal( leadAngle( other, seconds ), leadAngle( lead, seconds ) );
	}
	// When the ball is let go the wheel is where the throw was planned from.
	assert.ok( Math.abs( leadAngle( one, LEAD_S ) - one.wheelStart ) < 1e-9 );
	assert.ok( Math.abs( leadAngle( other, LEAD_S ) - other.wheelStart ) < 1e-9 );
	let before = leadAngle( one, 0 );
	for ( let seconds = 0.02; seconds <= LEAD_S; seconds += 0.02 ) {
		const now = leadAngle( one, seconds );
		assert.ok( now >= before && now - before < 0.25, `at ${ seconds }` );
		before = now;
	}
} );

test( 'a wheel that stood elsewhere is turned on from there, forwards, and is with the others when the wheel is aimed', () => {
	const spin = aimed( leadOf( 2, AT ), 11, 38 );
	for ( const stoodAt of [ spin.from - 1, spin.from + 2, spin.from - 40 ] ) {
		const turn = ( leadAngle( spin, 0, stoodAt ) - stoodAt ) / ( Math.PI * 2 );
		assert.ok( Math.abs( turn - Math.round( turn ) ) < 1e-9, 'it starts where it stood (whole turns apart)' );
		let before = leadAngle( spin, 0, stoodAt );
		for ( let seconds = 0.02; seconds <= LEAD_S; seconds += 0.02 ) {
			const now = leadAngle( spin, seconds, stoodAt );
			assert.ok( now >= before - 1e-12, `forwards at ${ seconds }` );
			before = now;
		}
		assert.equal( leadAngle( spin, 2, stoodAt ), leadAngle( spin, 2 ) );
		assert.equal( leadAngle( spin, LEAD_S, stoodAt ), leadAngle( spin, LEAD_S ) );
	}
} );
