// The ball's physics and the heights of the wheel's parts (BallPhysics' PHYSICS) as the roulette's Options tune them:
// a slider for each, within its range. What the player set is kept in this browser (restorePhysics puts it back).
import { PHYSICS } from './BallPhysics.js';

export const PHYSICS_KEY = 'roulette-physics';

/** Each tunable value: its slider's label, range and step; geometry: the wheel is drawn again when it changes. */
export const PHYSICS_CONTROLS = [
	{ key: 'slopeGravity', label: 'Gravity on the slope', min: 0.5, max: 10, step: 0.1 },
	{ key: 'hopGravity', label: 'Gravity in the air', min: 5, max: 40, step: 0.5 },
	{ key: 'centrifugal', label: 'Centrifugal force', min: 0.3, max: 2.5, step: 0.05 },
	{ key: 'centripetal', label: 'Centripetal pull (wheel)', min: 0, max: 4, step: 0.1 },
	{ key: 'bounce', label: 'Bounce', min: 0, max: 2.5, step: 0.05 },
	{ key: 'slowing', label: 'Friction (ball slowing)', min: 0.05, max: 1, step: 0.01 },
	{ key: 'inertia', label: 'Inertia (in the pocket)', min: 0, max: 3, step: 0.05 },
	{ key: 'wildShare', label: 'Wild throws (share)', min: 0, max: 0.3, step: 0.01 },
	{ key: 'livelyShare', label: 'Lively throws (share)', min: 0, max: 0.5, step: 0.01 },
	{ key: 'fretHeight', label: 'Pocket bars height', min: 0.005, max: 0.05, step: 0.001, geometry: true },
	{ key: 'ridgeHeight', label: 'Bars between numbers height', min: 0, max: 0.02, step: 0.0005, geometry: true },
	{ key: 'seatRingHeight', label: 'Ring numbers–pockets height', min: 0, max: 0.03, step: 0.0005, geometry: true },
	{ key: 'woodRingHeight', label: 'Ring numbers–wood height', min: 0, max: 0.04, step: 0.0005, geometry: true },
	{ key: 'deflectorHeight', label: 'Diamonds height', min: 0.005, max: 0.08, step: 0.001, geometry: true },
	{ key: 'pocketDrop', label: 'Pockets tilt (drop inwards)', min: 0, max: 0.03, step: 0.0005, geometry: true },
	{ key: 'innerRingHeight', label: 'Inner ring height', min: 0.01, max: 0.07, step: 0.001, geometry: true },
	{ key: 'ringLift', label: 'Inner ring lift (ring exit)', min: 0.07, max: 0.082, step: 0.001 }, // at most Wheel3D's RING_GUIDE
	{ key: 'turretHeight', label: 'Turret height', min: 0.5, max: 2, step: 0.05, geometry: true },
	{ key: 'turretWidth', label: 'Turret width', min: 0.5, max: 1.8, step: 0.05, geometry: true },
	{ key: 'handleLength', label: 'Handles length', min: 0.5, max: 1.6, step: 0.05, geometry: true },
	{ key: 'handleThickness', label: 'Handles thickness', min: 0.5, max: 3, step: 0.05, geometry: true },
	{ key: 'knobSize', label: 'Handle knobs size', min: 0.5, max: 2.5, step: 0.05, geometry: true },
];

/** Puts back the settings kept as JSON: known keys only, numbers only, each clamped to its range. */
export function restorePhysics( json ) {
	let kept = null;
	try {
		kept = JSON.parse( json ?? 'null' );
	} catch ( error ) {
		console.warn( '[Roulette] the kept physics settings cannot be read:', error );
		return;
	}
	if ( ! kept || typeof kept !== 'object' || Array.isArray( kept ) ) {
		return;
	}
	for ( const { key, min, max } of PHYSICS_CONTROLS ) {
		if ( typeof kept[ key ] === 'number' && Number.isFinite( kept[ key ] ) ) {
			PHYSICS[ key ] = Math.min( max, Math.max( min, kept[ key ] ) );
		}
	}
}

/**
 * The settings pasted into the roulette's admin page (as Copy settings gives them): an object of named numbers.
 *
 * @throws {Error} with a reason to show when they are not
 */
export function parsePhysicsJson( text ) {
	if ( ! String( text ).trim() ) {
		throw new Error( 'Paste the settings first (Options → Physics → Copy settings).' );
	}
	let settings;
	try {
		settings = JSON.parse( text );
	} catch ( error ) {
		throw new Error( `That is not valid JSON: ${ error.message }` );
	}
	if ( ! settings || typeof settings !== 'object' || Array.isArray( settings ) || Object.keys( settings ).length === 0 ) {
		throw new Error( 'The settings must be an object of named numbers.' );
	}
	for ( const [ name, value ] of Object.entries( settings ) ) {
		if ( typeof value !== 'number' || ! Number.isFinite( value ) ) {
			throw new Error( `The setting ${ name } must be a number.` );
		}
	}
	return settings;
}
