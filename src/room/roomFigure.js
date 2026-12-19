// The people of the hall of roulettes: two low-poly mannequins of one tone each, a man (broad shoulders, straight
// jacket, short hair) and a woman (narrow shoulders, a flared dress to the knee, long hair). Both are the same
// pieces with other measures, so both have as many vertices and the same indices: the renderer draws everybody in
// one call. A figure is built once, standing at rest and looking along -z; poseFigure() writes it walking or
// seated at a place of the hall into the renderer's vertices, without allocating anything.
import { ballMesh } from '../space/shapes3d.js';
import { STOOL } from './roomData.js';
import { KIND, STRIDE, shaped, solid } from './roomGeometry.js';

export const FIGURES = Object.freeze( [ 'male', 'female' ] );

// The pieces that move on their own; a shin hangs on its thigh.
const PART = Object.freeze( { body: 0, lap: 1, thighL: 2, shinL: 3, thighR: 4, shinR: 5, armL: 6, armR: 7 } );
const PARTS = 8;
const HEAD = 0.11; // its radius
const ARM_LENGTH = 0.62;
const QUARTER = Math.PI / 2;
// The gait: how far a thigh and an arm swing, how far the knee of the leg behind bends; seated: the arms on the table.
const GAIT = Object.freeze( { thigh: 0.6, knee: 0.35, arm: 0.5, bob: 0.02, seatedArm: 0.95, seatedShin: 0.12 } );

/**
 * A figure's measures in metres (widths and depths are halves): where its hips and knees are, how wide its
 * shoulders, waist and hips, its hem (how wide, how deep, how long; `flows`: a dress, which lies on the lap when
 * seated), its legs and arms (thick at the top, thin at the end), its hair (how wide, how far down the back).
 */
const BUILDS = Object.freeze( {
	male: { tone: [ 0.16, 0.42, 0.72 ], height: 1.8, hip: 0.93, knee: 0.5, shoulder: 0.25, waist: 0.175, hips: 0.18, hem: [ 0.19, 0.115, 0.1 ], flows: false, leg: [ 0.085, 0.06 ], legApart: 0.095, arm: [ 0.06, 0.045 ], hair: [ 0.118, 0.1 ] },
	female: { tone: [ 0.82, 0.24, 0.5 ], height: 1.68, hip: 0.88, knee: 0.47, shoulder: 0.185, waist: 0.12, hips: 0.165, hem: [ 0.31, 0.2, 0.46 ], flows: true, leg: [ 0.062, 0.045 ], legApart: 0.08, arm: [ 0.045, 0.036 ], hair: [ 0.135, 0.5 ] },
} );

/** A solid between two levels, each [y, half width, half depth], round x and z. */
function slab( mesh, [ lowY, lowWidth, lowDepth ], [ highY, highWidth, highDepth ], paint, x = 0, z = 0 ) {
	const level = ( y, width, depth ) => [ [ x - width, y, z - depth ], [ x + width, y, z - depth ], [ x + width, y, z + depth ], [ x - width, y, z + depth ] ];
	solid( mesh, level( lowY, lowWidth, lowDepth ), level( highY, highWidth, highDepth ), paint );
}

/** The pieces of a figure, each drawn round its own joint: [part, mesh, the joint's place in the figure]. */
function pieces( build ) {
	const { height, hip, knee, shoulder, waist, hips, hem, leg, legApart, arm, hair } = build;
	const paint = [ ...build.tone, KIND.paint ];
	const dark = [ ...build.tone.map( ( value ) => value * 0.45 ), KIND.paint ];
	const piece = () => ( { vertices: [], indices: [] } );
	const shoulderY = height - 0.31;

	const body = piece();
	slab( body, [ hip, waist, 0.095 ], [ shoulderY, shoulder, 0.115 ], paint );
	slab( body, [ shoulderY, 0.048, 0.048 ], [ height - 2 * HEAD + 0.02, 0.045, 0.045 ], paint ); // the neck
	shaped( body, ballMesh( 5, 8 ), paint, { scale: HEAD, at: [ 0, height - HEAD, 0 ] } );
	slab( body, [ height - HEAD - hair[ 1 ], hair[ 0 ], 0.06 ], [ height + 0.012, hair[ 0 ] - 0.012, 0.075 ], dark, 0, 0.062 );

	const lap = piece();
	slab( lap, [ -hem[ 2 ], hem[ 0 ], hem[ 1 ] ], [ 0, hips, 0.11 ], paint );

	const thigh = piece();
	slab( thigh, [ knee - hip, ( leg[ 0 ] + leg[ 1 ] ) / 2, ( leg[ 0 ] + leg[ 1 ] ) / 2 ], [ 0, leg[ 0 ], leg[ 0 ] ], paint );
	const shin = piece();
	slab( shin, [ 0.06 - knee, leg[ 1 ], leg[ 1 ] ], [ 0, ( leg[ 0 ] + leg[ 1 ] ) / 2, ( leg[ 0 ] + leg[ 1 ] ) / 2 ], paint );
	slab( shin, [ -knee, leg[ 1 ] + 0.012, 0.125 ], [ 0.07 - knee, leg[ 1 ] + 0.005, 0.11 ], dark, 0, -0.05 ); // the shoe, toes forward

	const limb = piece();
	slab( limb, [ -ARM_LENGTH, arm[ 1 ], arm[ 1 ] ], [ 0, arm[ 0 ], arm[ 0 ] ], paint );

	const armAt = shoulder + arm[ 0 ] - 0.012;
	return [
		[ PART.body, body, [ 0, 0, 0 ] ], [ PART.lap, lap, [ 0, hip, 0 ] ],
		[ PART.thighL, thigh, [ -legApart, hip, 0 ] ], [ PART.shinL, shin, [ -legApart, knee, 0 ] ],
		[ PART.thighR, thigh, [ legApart, hip, 0 ] ], [ PART.shinR, shin, [ legApart, knee, 0 ] ],
		[ PART.armL, limb, [ -armAt, shoulderY - 0.045, 0 ] ], [ PART.armR, limb, [ armAt, shoulderY - 0.045, 0 ] ],
	];
}

/**
 * A figure, built once.
 *
 * @param {string} name male or female
 * @return {{count: number, rest: Float32Array, part: Uint8Array, indices: Uint16Array, joints: Float32Array, thigh: number, hip: number, flows: boolean}}
 *   rest: the vertices (STRIDE numbers each) round their part's joint; part: which part a vertex belongs to;
 *   joints: where each part's joint is in the standing figure (x, y, z)
 */
export function figureMesh( name ) {
	const build = BUILDS[ name ];
	if ( ! build ) {
		throw new Error( `no such figure: ${ name }` );
	}
	const all = pieces( build );
	const count = all.reduce( ( sum, [ , { vertices } ] ) => sum + vertices.length / STRIDE, 0 );
	const figure = { count, rest: new Float32Array( count * STRIDE ), part: new Uint8Array( count ), indices: [], joints: new Float32Array( PARTS * 3 ), thigh: build.hip - build.knee, hip: build.hip, flows: build.flows };
	let first = 0;
	for ( const [ part, { vertices, indices }, joint ] of all ) {
		figure.rest.set( vertices, first * STRIDE );
		figure.part.fill( part, first, first + vertices.length / STRIDE );
		figure.joints.set( joint, part * 3 );
		indices.forEach( ( index ) => figure.indices.push( first + index ) );
		first += vertices.length / STRIDE;
	}
	figure.indices = new Uint16Array( figure.indices );
	return figure;
}

/** Both figures, by name. */
export const FIGURE_MESHES = Object.freeze( Object.fromEntries( FIGURES.map( ( name ) => [ name, figureMesh( name ) ] ) ) );

/** How many vertices and indices one figure has (either: they are the same pieces). */
export const FIGURE_VERTICES = FIGURE_MESHES.male.count;
export const FIGURE_INDICES = FIGURE_MESHES.male.indices.length;

// Every part's turn round the axis through its joint (from shoulder to shoulder) and where that joint is, for the
// figure being posed: written anew by each poseFigure().
const SIN = new Float32Array( PARTS );
const COS = new Float32Array( PARTS );
const JOINT_Y = new Float32Array( PARTS );
const JOINT_Z = new Float32Array( PARTS );

/** A part hangs from its joint turned by this angle (forward is positive). */
function turn( part, angle, y, z ) {
	SIN[ part ] = Math.sin( angle );
	COS[ part ] = Math.cos( angle );
	JOINT_Y[ part ] = y;
	JOINT_Z[ part ] = z;
}

/** A leg: the thigh swung from the hip, the shin from where that puts the knee. */
function leg( figure, thigh, thighAngle, shinAngle ) {
	const hipY = figure.joints[ thigh * 3 + 1 ];
	turn( thigh, thighAngle, hipY, 0 );
	turn( thigh + 1, shinAngle, hipY - Math.cos( thighAngle ) * figure.thigh, -Math.sin( thighAngle ) * figure.thigh );
}

/**
 * Writes one person into the renderer's vertices, as they are now.
 *
 * @param {Float32Array} out the vertices of everybody (FIGURE_VERTICES × STRIDE numbers a person)
 * @param {number} slot which person of them this is
 * @param {Object} figure one of FIGURE_MESHES
 * @param {{x: number, z: number, dir: number, phase: number, pace: number, seat: ?Object}} person where they stand
 *   and look (dir: 0 along -z, as the camera's yaw), how far into the stride they are (radians) and how much they
 *   walk (0 standing to 1), or the seat (of roomData's SEATS) they sit on
 */
export function poseFigure( out, slot, figure, person ) {
	const { seat } = person;
	const swing = seat ? 0 : Math.sin( person.phase ) * person.pace;
	if ( seat ) {
		leg( figure, PART.thighL, QUARTER, GAIT.seatedShin );
		leg( figure, PART.thighR, QUARTER, GAIT.seatedShin );
	} else {
		leg( figure, PART.thighL, swing * GAIT.thigh, swing * GAIT.thigh - Math.max( 0, -swing ) * GAIT.knee );
		leg( figure, PART.thighR, -swing * GAIT.thigh, -swing * GAIT.thigh - Math.max( 0, swing ) * GAIT.knee );
	}
	turn( PART.body, 0, 0, 0 );
	turn( PART.lap, seat && figure.flows ? QUARTER : 0, figure.hip, 0 );
	turn( PART.armL, seat ? GAIT.seatedArm : -swing * GAIT.arm, figure.joints[ PART.armL * 3 + 1 ], 0 );
	turn( PART.armR, seat ? GAIT.seatedArm : swing * GAIT.arm, figure.joints[ PART.armR * 3 + 1 ], 0 );

	const yaw = seat ? seat.yaw : person.dir;
	const sinYaw = Math.sin( yaw );
	const cosYaw = Math.cos( yaw );
	const placeX = seat ? seat.x : person.x;
	const placeZ = seat ? seat.z : person.z;
	// Seated, the thighs lie on the stool; walking, the body rises and sinks a little with every step.
	const placeY = seat ? STOOL.seatY + 0.08 - figure.hip : Math.abs( Math.cos( person.phase ) ) * person.pace * GAIT.bob;
	const { rest, part, joints } = figure;
	let to = slot * figure.count * STRIDE;
	for ( let vertex = 0, from = 0; vertex < figure.count; vertex++, from += STRIDE, to += STRIDE ) {
		const piece = part[ vertex ];
		const sin = SIN[ piece ];
		const cos = COS[ piece ];
		const x = rest[ from ] + joints[ piece * 3 ];
		const y = rest[ from + 1 ] * cos - rest[ from + 2 ] * sin + JOINT_Y[ piece ];
		const z = rest[ from + 1 ] * sin + rest[ from + 2 ] * cos + JOINT_Z[ piece ];
		const normalY = rest[ from + 4 ] * cos - rest[ from + 5 ] * sin;
		const normalZ = rest[ from + 4 ] * sin + rest[ from + 5 ] * cos;
		out[ to ] = x * cosYaw - z * sinYaw + placeX;
		out[ to + 1 ] = y + placeY;
		out[ to + 2 ] = x * sinYaw + z * cosYaw + placeZ;
		out[ to + 3 ] = rest[ from + 3 ] * cosYaw - normalZ * sinYaw;
		out[ to + 4 ] = normalY;
		out[ to + 5 ] = rest[ from + 3 ] * sinYaw + normalZ * cosYaw;
		for ( let rest6 = 6; rest6 < STRIDE; rest6++ ) {
			out[ to + rest6 ] = rest[ from + rest6 ];
		}
	}
}
