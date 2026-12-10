import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHYSICS, PHYSICS_DEFAULTS } from '../../src/space/BallPhysics.js';
import { PHYSICS_CONTROLS, parsePhysicsJson, restorePhysics } from '../../src/space/PhysicsSettings.js';

test( 'every tunable value has a control whose range holds its default', () => {
	assert.deepEqual( PHYSICS_CONTROLS.map( ( control ) => control.key ).sort(), Object.keys( PHYSICS_DEFAULTS ).sort() );
	for ( const { key, min, max, step } of PHYSICS_CONTROLS ) {
		assert.ok( min <= PHYSICS_DEFAULTS[ key ] && PHYSICS_DEFAULTS[ key ] <= max && step > 0, key );
	}
} );

test( 'kept settings are put back, clamped to their ranges; anything else is left out', () => {
	try {
		restorePhysics( JSON.stringify( { slopeGravity: 4.2, bounce: 99, hopGravity: 'x', unknown: 5, fretHeight: -1 } ) );
		const bounce = PHYSICS_CONTROLS.find( ( control ) => control.key === 'bounce' );
		const fret = PHYSICS_CONTROLS.find( ( control ) => control.key === 'fretHeight' );
		assert.equal( PHYSICS.slopeGravity, 4.2 );
		assert.equal( PHYSICS.bounce, bounce.max );
		assert.equal( PHYSICS.fretHeight, fret.min );
		assert.equal( PHYSICS.hopGravity, PHYSICS_DEFAULTS.hopGravity );
		assert.equal( 'unknown' in PHYSICS, false );
	} finally {
		Object.assign( PHYSICS, PHYSICS_DEFAULTS );
	}
	for ( const broken of [ null, '', 'not json', '[1,2]', '42' ] ) {
		assert.doesNotThrow( () => restorePhysics( broken ) );
		assert.deepEqual( { ...PHYSICS }, { ...PHYSICS_DEFAULTS } );
	}
} );

test( 'the inner ring is never lifted off the wooden wall it slides along: its slider stops at Wheel3D.RING_GUIDE', async () => {
	const { RING_GUIDE } = await import( '../../src/space/Wheel3D.js' );
	const lift = PHYSICS_CONTROLS.find( ( control ) => control.key === 'ringLift' );
	assert.ok( lift.max <= RING_GUIDE + 1e-9, `${ lift.max } > ${ RING_GUIDE }` );
} );

test( 'pasted settings are read as an object of named numbers, or refused with a reason', () => {
	assert.deepEqual( parsePhysicsJson( ' {"bounce": 1.2, "slopeGravity": 3} ' ), { bounce: 1.2, slopeGravity: 3 } );
	for ( const [ text, reason ] of [ [ '', /paste/i ], [ '{not json', /json/i ], [ '[1,2]', /object/i ], [ '{}', /object/i ], [ '{"bounce": "1"}', /bounce/ ], [ '{"bounce": null}', /bounce/ ] ] ) {
		assert.throws( () => parsePhysicsJson( text ), reason, text );
	}
} );
