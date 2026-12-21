// The people of the hall of roulettes: two smooth mannequins of one tone each, a man (broad shoulders, straight
// jacket, short hair) and a woman (narrow shoulders, a flared dress to the knee, long hair). Each is a few rounded
// pieces: a head, and a trunk and limbs that taper (rings of ellipses under one skin, with the normals of a round
// body, so the light runs softly over them). Both are the same pieces with other measures, so both have as many
// vertices and the same indices: the renderer draws everybody in one call. A figure is built once, standing at rest
// and looking along -z; poseFigure() writes it walking or seated at a place of the hall into the renderer's
// vertices, without allocating anything.
import { gridIndices } from '../space/shapes3d.js';
import { STOOL } from './roomData.js';
import { KIND, STRIDE } from './roomGeometry.js';

export const FIGURES = Object.freeze( [ 'male', 'female' ] );

// The pieces that move on their own; a shin hangs on its thigh. The head (with the hair) is a piece of its own so
// that one's own figure, seen from its eyes, can be drawn without it.
const PART = Object.freeze( { body: 0, lap: 1, thighL: 2, shinL: 3, thighR: 4, shinR: 5, armL: 6, armR: 7, head: 8 } );
const PARTS = 9;
const HEAD = 0.11; // its radius
const ARM_LENGTH = 0.62;
const ARM_DROP = 0.075; // the arm turns in the shoulder, this far under the shoulders' line
const QUARTER = Math.PI / 2;
const NO_PICTURE = -1;
// The gait: how far a thigh and an arm swing, how far the knee of the leg behind bends; seated: the arms on the table.
// Running swings further (run*), crouched the thighs come forward and the shins back (crouch*), in the air the knees
// are drawn up (tuck*, fully from tuckAt metres up).
const GAIT = Object.freeze( {
	thigh: 0.6, knee: 0.35, arm: 0.5, bob: 0.02, seatedArm: 0.95, seatedShin: 0.12,
	runThigh: 0.35, runKnee: 0.6, runArm: 0.4, runBob: 0.03,
	crouchThigh: 1.25, crouchShin: 0.95, crouchArm: 0.5, crouchStep: 0.5,
	tuckThigh: 0.6, tuckShin: 0.5, tuckArm: 0.7, tuckAt: 0.2,
	// Crawling, on all fours: the trunk tipped forward (crawlPitch), the thighs and arms straight down to the floor, the
	// shins lying back along it; the limbs step a little (crawlStep of the walking swing).
	crawlPitch: 1.45, crawlStep: 0.35, crawlKnee: 0.07, crawlFeet: 0.35,
} );

/**
 * A figure's measures in metres (widths and depths are halves): where its hips and knees are, how wide its
 * shoulders, waist and hips, its hem (how wide, how deep, how long; `flows`: a dress, which lies on the lap when
 * seated), its legs and arms (thick at the top, thin at the end), its hair (how wide, how far down the back).
 */
const BUILDS = Object.freeze( {
	male: { tone: [ 0.16, 0.42, 0.72 ], height: 1.8, hip: 0.93, knee: 0.5, shoulder: 0.25, waist: 0.175, hips: 0.18, hem: [ 0.19, 0.115, 0.1 ], flows: false, leg: [ 0.085, 0.06 ], legApart: 0.095, arm: [ 0.06, 0.045 ], hair: [ 0.118, 0.1 ] },
	female: { tone: [ 0.82, 0.24, 0.5 ], height: 1.68, hip: 0.88, knee: 0.47, shoulder: 0.185, waist: 0.12, hips: 0.165, hem: [ 0.31, 0.2, 0.46 ], flows: true, leg: [ 0.062, 0.045 ], legApart: 0.08, arm: [ 0.045, 0.036 ], hair: [ 0.135, 0.5 ] },
} );

/**
 * A skin over rings of ellipses, from the bottom up: each ring [y, half width, half depth], round x and z. The
 * normals are a round body's (out of the ellipse, tilted where the skin widens or narrows), so it is shaded smooth.
 * A small first or last ring closes that end like the end of a capsule.
 */
function skin( mesh, rings, paint, { x = 0, z = 0, sides = 8 } = {} ) {
	const first = mesh.vertices.length / STRIDE;
	rings.forEach( ( [ y, width, depth ], ring ) => {
		const [ below, above ] = [ rings[ Math.max( 0, ring - 1 ) ], rings[ Math.min( rings.length - 1, ring + 1 ) ] ];
		// How fast the skin widens going up: the more, the more its normal looks down.
		const widening = ( above[ 1 ] + above[ 2 ] - below[ 1 ] - below[ 2 ] ) / 2 / Math.max( 1e-6, above[ 0 ] - below[ 0 ] );
		for ( let side = 0; side <= sides; side++ ) {
			const angle = side / sides * Math.PI * 2;
			const [ cos, sin ] = [ Math.cos( angle ), Math.sin( angle ) ];
			const flat = Math.hypot( cos * depth, sin * width ) || 1;
			const [ nx, nz ] = [ cos * depth / flat, sin * width / flat ];
			const length = Math.hypot( 1, widening );
			mesh.vertices.push( x + cos * width, y, z + sin * depth, nx / length, -widening / length, nz / length, NO_PICTURE, NO_PICTURE, ...paint );
		}
	} );
	gridIndices( rings.length, sides ).forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** A ball pressed to these half sizes [x, y, z] round its middle: a head, a head of hair, a shoe. */
function ball( mesh, [ cx, cy, cz ], [ rx, ry, rz ], paint, rings = 4, sides = 6 ) {
	const first = mesh.vertices.length / STRIDE;
	for ( let ring = 0; ring <= rings; ring++ ) {
		const tilt = ring / rings * Math.PI;
		for ( let side = 0; side <= sides; side++ ) {
			const turn = side / sides * Math.PI * 2;
			const [ x, y, z ] = [ Math.sin( tilt ) * Math.cos( turn ), Math.cos( tilt ), Math.sin( tilt ) * Math.sin( turn ) ];
			const length = Math.hypot( x / rx, y / ry, z / rz );
			mesh.vertices.push( cx + x * rx, cy + y * ry, cz + z * rz, x / rx / length, y / ry / length, z / rz / length, NO_PICTURE, NO_PICTURE, ...paint );
		}
	}
	gridIndices( rings + 1, sides ).forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** A limb hanging from its joint (at 0) down to -length: thick at the top, thin at the end, round at both. */
function limb( mesh, length, [ thick, thin ], paint ) {
	skin( mesh, [ [ -length, thin * 0.55, thin * 0.55 ], [ 0.03 - length, thin, thin ], [ -0.03, thick, thick ], [ 0, thick * 0.6, thick * 0.6 ] ], paint, { sides: 6 } );
}

/** The pieces of a figure, each drawn round its own joint: [part, mesh, the joint's place in the figure]. */
function pieces( build ) {
	const { height, hip, knee, shoulder, waist, hips, hem, leg, legApart, arm, hair } = build;
	const paint = [ ...build.tone, KIND.paint ];
	const dark = [ ...build.tone.map( ( value ) => value * 0.45 ), KIND.paint ];
	const piece = () => ( { vertices: [], indices: [] } );
	const shoulderY = height - 0.31;
	const headY = height - HEAD;
	const neckY = height - 2 * HEAD + 0.02;
	const kneeWidth = ( leg[ 0 ] + leg[ 1 ] ) / 2;

	const body = piece();
	// The trunk, from the hips over the waist and the chest to the shoulders, and on into the neck.
	skin( body, [ [ hip - 0.03, hips * 0.7, 0.07 ], [ hip + 0.04, hips, 0.105 ], [ hip + ( shoulderY - hip ) * 0.42, waist, 0.092 ], [ shoulderY - 0.13, shoulder * 0.94, 0.115 ], [ shoulderY, shoulder, 0.1 ], [ shoulderY + 0.045, shoulder * 0.5, 0.07 ], [ neckY, 0.046, 0.046 ] ], paint );

	// The head, round the top of the neck.
	const head = piece();
	const [ face, hung ] = [ headY - neckY, headY - neckY - hair[ 1 ] ];
	ball( head, [ 0, face, 0 ], [ HEAD * 0.93, HEAD, HEAD ], paint, 5, 8 );
	// The hair: a cap over the top and the back of the head, and what hangs from it down the back.
	ball( head, [ 0, face + 0.022, 0.03 ], [ hair[ 0 ] - 0.012, HEAD - 0.012, HEAD + 0.005 ], dark );
	skin( head, [ [ hung, hair[ 0 ] * 0.7, 0.03 ], [ face - hair[ 1 ] * 0.5, hair[ 0 ] * 0.85, 0.04 ], [ face, hair[ 0 ] - 0.02, 0.045 ] ], dark, { z: 0.085, sides: 6 } );

	// The hem of a jacket, or a dress that flares out to the knee.
	const lap = piece();
	skin( lap, [ [ -hem[ 2 ], hem[ 0 ] * 0.8, hem[ 1 ] * 0.8 ], [ -hem[ 2 ], hem[ 0 ], hem[ 1 ] ], [ -hem[ 2 ] * 0.45, ( hem[ 0 ] + hips ) / 2, ( hem[ 1 ] + 0.11 ) / 2 ], [ 0.02, hips, 0.108 ] ], paint );

	const thigh = piece();
	limb( thigh, hip - knee, [ leg[ 0 ], kneeWidth ], paint );
	const shin = piece();
	limb( shin, knee - 0.05, [ kneeWidth, leg[ 1 ] ], paint );
	ball( shin, [ 0, 0.035 - knee, -0.05 ], [ leg[ 1 ] + 0.012, 0.035, 0.125 ], dark ); // the shoe, toes forward

	const arms = piece();
	limb( arms, ARM_LENGTH, arm, paint );

	const armAt = shoulder + arm[ 0 ] * 0.6; // the arm's top lies in the shoulder
	return [
		[ PART.body, body, [ 0, 0, 0 ] ], [ PART.lap, lap, [ 0, hip, 0 ] ],
		[ PART.thighL, thigh, [ -legApart, hip, 0 ] ], [ PART.shinL, shin, [ -legApart, knee, 0 ] ],
		[ PART.thighR, thigh, [ legApart, hip, 0 ] ], [ PART.shinR, shin, [ legApart, knee, 0 ] ],
		[ PART.armL, arms, [ -armAt, shoulderY - ARM_DROP, 0 ] ], [ PART.armR, arms, [ armAt, shoulderY - ARM_DROP, 0 ] ],
		[ PART.head, head, [ 0, neckY, 0 ] ],
	];
}

/**
 * A figure, built once.
 *
 * @param {string} name male or female
 * @return {{count: number, rest: Float32Array, part: Uint8Array, indices: Uint16Array, joints: Float32Array, thigh: number, hip: number, eyes: number, flows: boolean}}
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
	const figure = { count, rest: new Float32Array( count * STRIDE ), part: new Uint8Array( count ), indices: [], joints: new Float32Array( PARTS * 3 ), thigh: build.hip - build.knee, hip: build.hip, eyes: build.height - HEAD, flows: build.flows };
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
 * How far the hips sink when the thighs come forward by `thigh` and the shins go back by `shin` (radians): as far as
 * keeps the lowest point of the shoes (the toes, once the heels lift) on the floor.
 */
function sink( figure, thigh, shin ) {
	if ( thigh === 0 && shin === 0 ) {
		return 0;
	}
	const [ cos, sin ] = [ Math.cos( shin ), Math.sin( shin ) ];
	const { rest, part } = figure;
	let low = 0; // under the knee, the lowest point of the shin turned so
	for ( let vertex = 0, from = 0; vertex < figure.count; vertex++, from += STRIDE ) {
		if ( part[ vertex ] === PART.shinL ) {
			low = Math.min( low, rest[ from + 1 ] * cos - rest[ from + 2 ] * sin );
		}
	}
	return figure.hip - figure.thigh * Math.cos( thigh ) + low;
}

/**
 * Writes one person into the renderer's vertices, as they are now.
 *
 * @param {Float32Array} out the vertices of everybody (FIGURE_VERTICES × STRIDE numbers a person)
 * @param {number} slot which person of them this is
 * @param {Object} figure one of FIGURE_MESHES
 * @param {{x: number, z: number, dir: number, phase: number, pace: number, seat: ?Object}} person where they stand
 *   and look (dir: 0 along -z, as the camera's yaw), how far into the stride they are (radians) and how much they
 *   walk (0 standing to 1), or the seat they sit on (a stool of roomData's SEATS, or `chair`: a chair of
 *   roomGameTables' GAME_CHAIRS; either has x, z, yaw and the seat's height y); and, if given, how much they run and
 *   crouch (0 to 1) and how high a jump has them (lift, metres), as roomWalk's stepGait() writes them
 * @param {boolean} [headless] seen from its own eyes: the head is folded into the top of the neck, and not drawn
 */
export function poseFigure( out, slot, figure, person, headless = false ) {
	const seat = person.seat ?? person.chair ?? null;
	const crawl = seat ? 0 : person.crawl || 0;
	const crouch = seat ? 0 : ( person.crouch || 0 ) * ( 1 - crawl );
	const run = seat ? 0 : person.run || 0;
	const lift = seat ? 0 : person.lift || 0;
	const tuck = Math.min( 1, lift / GAIT.tuckAt );
	const swing = seat ? 0 : Math.sin( person.phase ) * person.pace * ( 1 - crouch * GAIT.crouchStep ) * ( 1 - crawl * ( 1 - GAIT.crawlStep ) );
	const pitch = crawl * GAIT.crawlPitch; // how far the whole figure tips forward round its hips
	if ( seat ) {
		leg( figure, PART.thighL, QUARTER, GAIT.seatedShin );
		leg( figure, PART.thighR, QUARTER, GAIT.seatedShin );
	} else {
		const [ thigh, knee ] = [ GAIT.thigh + run * GAIT.runThigh, GAIT.knee + run * GAIT.runKnee ];
		// Crawling, the angles are the figure's own: tipped forward by `pitch`, a thigh at `pitch` hangs straight down.
		const bentThigh = crouch * GAIT.crouchThigh + tuck * GAIT.tuckThigh + pitch;
		const bentShin = -crouch * GAIT.crouchShin - tuck * GAIT.tuckShin + crawl * ( GAIT.crawlPitch - QUARTER - GAIT.crawlFeet ); // the feet a little raised
		leg( figure, PART.thighL, bentThigh + swing * thigh, bentShin + swing * thigh - Math.max( 0, -swing ) * knee );
		leg( figure, PART.thighR, bentThigh - swing * thigh, bentShin - swing * thigh - Math.max( 0, swing ) * knee );
	}
	// Crawling, the arms reach forward as far as puts the hands on the floor from the shoulders' height.
	const shoulder = figure.thigh + GAIT.crawlKnee + ( figure.joints[ PART.armL * 3 + 1 ] - figure.hip ) * Math.cos( GAIT.crawlPitch );
	const reach = Math.acos( Math.min( 1, ( shoulder - 0.045 ) / ARM_LENGTH ) );
	const arm = seat ? GAIT.seatedArm : crouch * GAIT.crouchArm + tuck * GAIT.tuckArm + crawl * ( GAIT.crawlPitch + reach );
	const armSwing = swing * ( GAIT.arm + run * GAIT.runArm );
	turn( PART.body, 0, 0, 0 );
	turn( PART.head, -pitch * 0.2, figure.joints[ PART.head * 3 + 1 ], 0 ); // crawling, the face still looks ahead
	turn( PART.lap, seat && figure.flows ? QUARTER : 0, figure.hip, 0 );
	turn( PART.armL, arm - armSwing, figure.joints[ PART.armL * 3 + 1 ], 0 );
	turn( PART.armR, arm + armSwing, figure.joints[ PART.armR * 3 + 1 ], 0 );

	const yaw = seat ? seat.yaw : person.dir;
	const sinYaw = Math.sin( yaw );
	const cosYaw = Math.cos( yaw );
	const placeX = seat ? seat.x : person.x;
	const placeZ = seat ? seat.z : person.z;
	// Seated, the thighs lie on the stool; walking, the body rises and sinks a little with every step (more running),
	// crouched it sinks on its bent legs, and a jump lifts it.
	const bob = Math.abs( Math.cos( person.phase ) ) * person.pace * ( GAIT.bob + run * GAIT.runBob );
	const upright = seat ? ( seat.y ?? STOOL.seatY ) + 0.08 - figure.hip : bob + lift - sink( figure, crouch * GAIT.crouchThigh, -crouch * GAIT.crouchShin );
	// On all fours the hips are a thigh and a knee over the floor.
	const placeY = upright + ( figure.thigh + GAIT.crawlKnee - figure.hip - upright ) * crawl;
	const [ tipSin, tipCos ] = [ Math.sin( -pitch ), Math.cos( -pitch ) ];
	const { rest, part, joints } = figure;
	let to = slot * figure.count * STRIDE;
	for ( let vertex = 0, from = 0; vertex < figure.count; vertex++, from += STRIDE, to += STRIDE ) {
		const piece = part[ vertex ];
		const kept = headless && piece === PART.head ? 0 : 1;
		const sin = SIN[ piece ] * kept;
		const cos = COS[ piece ] * kept;
		const x = rest[ from ] * kept + joints[ piece * 3 ];
		const upY = rest[ from + 1 ] * cos - rest[ from + 2 ] * sin + JOINT_Y[ piece ] - figure.hip;
		const upZ = rest[ from + 1 ] * sin + rest[ from + 2 ] * cos + JOINT_Z[ piece ];
		const upNormalY = rest[ from + 4 ] * cos - rest[ from + 5 ] * sin;
		const upNormalZ = rest[ from + 4 ] * sin + rest[ from + 5 ] * cos;
		// The whole figure tipped forward round its hips (crawling; nothing turns otherwise).
		const y = upY * tipCos - upZ * tipSin + figure.hip;
		const z = upY * tipSin + upZ * tipCos;
		const normalY = upNormalY * tipCos - upNormalZ * tipSin;
		const normalZ = upNormalY * tipSin + upNormalZ * tipCos;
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
