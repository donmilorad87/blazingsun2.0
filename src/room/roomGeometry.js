// The shapes of the hall of roulettes, built once: the hall, one electronic roulette (drawn four times), its turning
// wheel and its glass dome. A mesh is { vertices, indices }; a vertex is STRIDE numbers: x, y, z, normal x, y, z,
// u, v (in the atlas of pictures; u < 0: no picture), red, green, blue, kind (what it is made of: KIND).
// The roulette follows the cabinets the hall is modelled on: an octagon of red-brown wood with brass strips and a
// brass footrest, eight sloping black terminals with the layout, an orange-wood ring round the wheel, a glass dome.
import { BODY, SLOPE, TURRET, ballMesh, cross, lathe, normalize, turned } from '../space/shapes3d.js';
import { BALL_RADIUS } from '../space/BallPhysics.js';
import { HALL, SEATS_PER_TABLE, STOOL, TABLE } from './roomData.js';
import { BALL_SCALE } from './roomWheel.js';

export const STRIDE = 12;
export const KIND = Object.freeze( { paint: 0, wood: 1, brass: 2, carpet: 3, picture: 4, light: 5, screen: 6, leather: 7, glass: 8 } );

/**
 * The atlas of pictures (roomTextures.js draws it): a square of `size` pixels, a strip `strip` high for every table,
 * and in each strip the wheel from above, the layout of a terminal and the sign: [x, y, width, height].
 */
export const ATLAS = Object.freeze( { size: 2048, strip: 512, wheel: [ 0, 0, 512, 512 ], layout: [ 512, 0, 1024, 384 ], sign: [ 1536, 0, 512, 128 ] } );

const HALF_SIDE = Math.PI / SEATS_PER_TABLE; // from the middle of a side of the octagon to its corner
const ROUND = 24; // segments of a turned shape
const NO_PICTURE = [ -1, -1 ];
const made = ( colour, kind ) => [ ...colour, kind ];
const WOOD_RED = made( [ 0.44, 0.12, 0.055 ], KIND.wood );
const WOOD_PANEL = made( [ 0.66, 0.25, 0.09 ], KIND.wood );
const WOOD_DARK = made( [ 0.2, 0.06, 0.035 ], KIND.wood );
const WOOD_ORANGE = made( [ 0.74, 0.33, 0.09 ], KIND.wood );
const WOOD_RIB = made( [ 0.3, 0.08, 0.04 ], KIND.wood );
const WOOD_BOWL = made( [ 0.36, 0.15, 0.06 ], KIND.wood );
const BRASS = made( [ 0.95, 0.72, 0.3 ], KIND.brass );
const BLACK = made( [ 0.03, 0.03, 0.035 ], KIND.paint );
const GLASS_BLACK = made( [ 0.012, 0.012, 0.016 ], KIND.screen );
const SCREEN = made( [ 0.03, 0.05, 0.085 ], KIND.screen );
const LEATHER = made( [ 0.3, 0.035, 0.05 ], KIND.leather );
const LAMP = made( [ 1, 0.93, 0.78 ], KIND.light );
const WALL = made( [ 0.4, 0.1, 0.11 ], KIND.paint );
const CEILING = made( [ 0.075, 0.05, 0.05 ], KIND.paint );

// The terminals slope up from the rim towards the wheel: [apothem, height] at their outer and inner edge.
const PANEL = { outer: [ 1.385, TABLE.rimY + 0.003 ], inner: [ 0.68, 1.09 ] };
const panelY = ( apothem ) => PANEL.outer[ 1 ] + ( PANEL.outer[ 0 ] - apothem ) / ( PANEL.outer[ 0 ] - PANEL.inner[ 0 ] ) * ( PANEL.inner[ 1 ] - PANEL.outer[ 1 ] );
const FOOTREST = { apothem: 1.43, y: 0.24, half: 0.46 };

const empty = () => ( { vertices: [], indices: [] } );

/** A flat polygon with its own normal; uvs: one [u, v] for every corner, or none. */
function polygon( mesh, corners, paint, uvs = null ) {
	const edge = ( to ) => corners[ to ].map( ( value, axis ) => value - corners[ 0 ][ axis ] );
	const normal = normalize( cross( edge( 1 ), edge( 2 ) ) );
	const first = mesh.vertices.length / STRIDE;
	corners.forEach( ( corner, index ) => mesh.vertices.push( ...corner, ...normal, ...( uvs ? uvs[ index ] : NO_PICTURE ), ...paint ) );
	for ( let index = 2; index < corners.length; index++ ) {
		mesh.indices.push( first, first + index - 1, first + index );
	}
}

/** A solid between four corners below and the four above them (a box that may lean or slope). */
function solid( mesh, below, above, paint ) {
	polygon( mesh, above, paint );
	polygon( mesh, [ ...below ].reverse(), paint );
	for ( let index = 0; index < 4; index++ ) {
		const next = ( index + 1 ) % 4;
		polygon( mesh, [ below[ index ], below[ next ], above[ next ], above[ index ] ], paint );
	}
}

/** A box along the axes: its middle and half its sizes. */
function box( mesh, [ x, y, z ], [ hx, hy, hz ], paint ) {
	const level = ( at ) => [ [ x - hx, at, z - hz ], [ x + hx, at, z - hz ], [ x + hx, at, z + hz ], [ x - hx, at, z + hz ] ];
	solid( mesh, level( y - hy ), level( y + hy ), paint );
}

/** The corners of the octagon at this apothem and height; side k (towards seat k) lies between corner k - 1 and k. */
function octagon( apothem, y ) {
	const radius = apothem / Math.cos( HALF_SIDE );
	return Array.from( { length: SEATS_PER_TABLE }, ( _, corner ) => {
		const angle = HALF_SIDE + corner * 2 * HALF_SIDE;
		return [ Math.cos( angle ) * radius, y, Math.sin( angle ) * radius ];
	} );
}

/** Eight flat faces from one octagon to another. */
function band( mesh, [ fromApothem, fromY ], [ toApothem, toY ], paint ) {
	const [ from, to ] = [ octagon( fromApothem, fromY ), octagon( toApothem, toY ) ];
	for ( let side = 0; side < SEATS_PER_TABLE; side++ ) {
		const before = ( side + SEATS_PER_TABLE - 1 ) % SEATS_PER_TABLE;
		polygon( mesh, [ from[ before ], from[ side ], to[ side ], to[ before ] ], paint );
	}
}

/** A round bar from one point to another. */
function tube( mesh, from, to, radius, paint, sides = 8 ) {
	const along = normalize( to.map( ( value, axis ) => value - from[ axis ] ) );
	const across = normalize( cross( along, Math.abs( along[ 1 ] ) < 0.9 ? [ 0, 1, 0 ] : [ 1, 0, 0 ] ) );
	const other = cross( along, across );
	const first = mesh.vertices.length / STRIDE;
	for ( let side = 0; side <= sides; side++ ) {
		const angle = side / sides * Math.PI * 2;
		const normal = across.map( ( value, axis ) => value * Math.cos( angle ) + other[ axis ] * Math.sin( angle ) );
		for ( const end of [ from, to ] ) {
			mesh.vertices.push( ...end.map( ( value, axis ) => value + normal[ axis ] * radius ), ...normal, ...NO_PICTURE, ...paint );
		}
	}
	for ( let side = 0; side < sides; side++ ) {
		const at = first + side * 2;
		mesh.indices.push( at, at + 1, at + 2, at + 2, at + 1, at + 3 );
	}
}

/** A shape of shapes3d.js (a turned profile, a ball) put into a mesh: so much larger, there, and with this paint. */
function shaped( mesh, { vertices, indices }, paint, { scale = 1, at = [ 0, 0, 0 ], picture = null } = {} ) {
	const first = mesh.vertices.length / STRIDE;
	for ( let index = 0; index < vertices.length; index += 8 ) {
		const uv = picture ? [ ( picture[ 0 ] + vertices[ index + 6 ] * picture[ 2 ] ) / ATLAS.size, ( picture[ 1 ] + vertices[ index + 7 ] * picture[ 3 ] ) / ATLAS.size ] : NO_PICTURE;
		mesh.vertices.push( vertices[ index ] * scale + at[ 0 ], vertices[ index + 1 ] * scale + at[ 1 ], vertices[ index + 2 ] * scale + at[ 2 ], vertices[ index + 3 ], vertices[ index + 4 ], vertices[ index + 5 ], ...uv, ...paint );
	}
	indices.forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** Adds a part to a mesh, turned round the axis by an angle. */
function add( mesh, part, angle = 0 ) {
	const first = mesh.vertices.length / STRIDE;
	for ( let index = 0; index < part.vertices.length; index += STRIDE ) {
		const vertex = part.vertices.slice( index, index + STRIDE );
		mesh.vertices.push( ...turned( vertex.slice( 0, 3 ), angle ), ...turned( vertex.slice( 3, 6 ), angle ), ...vertex.slice( 6 ) );
	}
	part.indices.forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** The rectangle of the atlas as the uv of a picture's four corners: top left, top right, bottom right, bottom left. */
function pictureCorners( [ x, y, width, height ] ) {
	const inset = 2; // pixels kept from the neighbouring pictures
	const [ left, right, top, bottom ] = [ x + inset, x + width - inset, y + inset, y + height - inset ].map( ( pixel ) => pixel / ATLAS.size );
	return [ [ left, top ], [ right, top ], [ right, bottom ], [ left, bottom ] ];
}

/** The stool in front of side 0: a brass foot, pole and ring for the feet, a leather seat. */
function stool() {
	const mesh = empty();
	const there = { at: [ STOOL.distance, 0, 0 ] };
	const top = STOOL.seatY;
	shaped( mesh, lathe( [ [ 0.23, 0 ], [ 0.23, 0.015 ], [ 0.2, 0.03 ], [ 0.05, 0.045 ], [ 0.035, 0.06 ] ], null, 16 ), BRASS, there );
	tube( mesh, [ STOOL.distance, 0.05, 0 ], [ STOOL.distance, top - 0.1, 0 ], 0.03, BRASS );
	const ring = Array.from( { length: 7 }, ( _, step ) => [ 0.17 + Math.cos( step / 6 * Math.PI * 2 ) * 0.012, 0.3 + Math.sin( step / 6 * Math.PI * 2 ) * 0.012 ] );
	shaped( mesh, lathe( ring, null, 16 ), BRASS, there );
	for ( let spoke = 0; spoke < 3; spoke++ ) {
		const [ x, , z ] = turned( [ 0.17, 0, 0 ], spoke / 3 * Math.PI * 2 );
		tube( mesh, [ STOOL.distance, 0.3, 0 ], [ STOOL.distance + x, 0.3, z ], 0.008, BRASS, 5 );
	}
	shaped( mesh, lathe( [ [ 0.16, top - 0.1 ], [ 0.215, top - 0.08 ], [ STOOL.radius - 0.005, top - 0.045 ], [ 0.22, top - 0.01 ], [ 0.15, top ], [ 0, top + 0.005 ] ], null, 16 ), LEATHER, there );
	return mesh;
}

/** What every side of the cabinet has: the layout and the screen on its terminal, a panel of wood, the footrest. */
function side() {
	const mesh = empty();
	const flat = ( [ inner, outer ], half, lift ) => [ [ inner, panelY( inner ) + lift, half ], [ inner, panelY( inner ) + lift, -half ], [ outer, panelY( outer ) + lift, -half ], [ outer, panelY( outer ) + lift, half ] ];
	// Seen from the seat, the far edge is the picture's top and +z its left.
	polygon( mesh, flat( [ 1.1, 1.365 ], 0.37, 0.004 ), made( [ 1, 1, 1 ], KIND.picture ), pictureCorners( ATLAS.layout ) );
	polygon( mesh, flat( [ 0.76, 1.055 ], 0.25, 0.004 ), SCREEN );
	const out = TABLE.bodyApothem + 0.006;
	polygon( mesh, [ [ out, 0.16, 0.36 ], [ out, 0.16, -0.36 ], [ out, 0.8, -0.36 ], [ out, 0.8, 0.36 ] ], WOOD_PANEL );
	const { apothem, y, half } = FOOTREST;
	tube( mesh, [ apothem, y, -half ], [ apothem, y, half ], 0.022, BRASS );
	for ( const end of [ -1, 1 ] ) {
		shaped( mesh, ballMesh( 6, 10 ), BRASS, { scale: 0.038, at: [ apothem, y, end * half ] } );
		tube( mesh, [ TABLE.bodyApothem, y, end * 0.3 ], [ apothem, y, end * 0.3 ], 0.014, BLACK, 6 );
	}
	return mesh;
}

/** What every corner has: the rib between two terminals with its brass strips and badge, the post of the cabinet. */
function corner() {
	const mesh = empty();
	const [ from, to, half ] = [ 0.72, 1.6, 0.05 ];
	const height = ( radius ) => panelY( radius * Math.cos( HALF_SIDE ) );
	const bar = ( [ near, far ], lift ) => [ [ from, height( from ) + lift, near ], [ to, height( to ) + lift, near ], [ to, height( to ) + lift, far ], [ from, height( from ) + lift, far ] ];
	solid( mesh, bar( [ -half, half ], -0.02 ), bar( [ -half, half ], 0.028 ), WOOD_RIB );
	for ( const edge of [ -1, 1 ] ) {
		const strip = [ edge * ( half - 0.011 ), edge * ( half + 0.004 ) ].sort( ( a, b ) => a - b );
		solid( mesh, bar( strip, -0.02 ), bar( strip, 0.036 ), BRASS );
	}
	// The round badge on the rib: a brass ring round a dark middle.
	const badge = [ 0.96, height( 0.96 ) + 0.03, 0 ];
	shaped( mesh, lathe( [ [ 0.042, 0 ], [ 0.042, 0.008 ], [ 0.03, 0.008 ] ], null, 12 ), BRASS, { at: badge } );
	shaped( mesh, lathe( [ [ 0.03, 0.006 ], [ 0, 0.006 ] ], null, 12 ), made( [ 0.05, 0.1, 0.3 ], KIND.screen ), { at: badge } );
	const post = TABLE.bodyApothem / Math.cos( HALF_SIDE ) - 0.01;
	box( mesh, [ post, 0.46, 0 ], [ 0.035, 0.41, 0.075 ], WOOD_DARK );
	for ( const edge of [ -1, 1 ] ) {
		box( mesh, [ post + 0.004, 0.46, edge * 0.075 ], [ 0.036, 0.41, 0.007 ], BRASS );
	}
	return mesh;
}

/** The cabinet's own octagon, from the floor up to the terminals, and the turned shapes in its middle. */
function cabinet( mesh ) {
	const { rimApothem: rim, rimY, bodyApothem: body, wheelScale, wheelY } = TABLE;
	band( mesh, [ 1.47, 0 ], [ 1.47, 0.045 ], BLACK );
	band( mesh, [ 1.47, 0.045 ], [ body, 0.045 ], BLACK );
	band( mesh, [ body, 0.045 ], [ body, 0.87 ], WOOD_RED );
	band( mesh, [ body, 0.87 ], [ rim, 0.885 ], WOOD_DARK );
	band( mesh, [ rim + 0.008, 0.874 ], [ rim + 0.008, 0.894 ], BRASS );
	band( mesh, [ rim, 0.885 ], [ rim, rimY - 0.01 ], WOOD_DARK );
	band( mesh, [ rim, rimY - 0.01 ], [ rim - 0.03, rimY + 0.005 ], WOOD_DARK );
	band( mesh, [ rim - 0.03, rimY + 0.005 ], [ 1.4, rimY + 0.004 ], WOOD_DARK );
	band( mesh, [ 1.4, rimY + 0.005 ], PANEL.outer, BRASS );
	band( mesh, PANEL.outer, PANEL.inner, GLASS_BLACK );
	// The orange-wood ring round the wheel, the brass seat of the dome, the wheel's bowl and the dark under the wheel.
	shaped( mesh, lathe( [ [ 0.74, 1.07 ], [ 0.74, 1.105 ], [ 0.715, 1.125 ], [ 0.58, 1.125 ], [ 0.545, 1.11 ], [ 0.545, 1.06 ] ], null, 48 ), WOOD_ORANGE );
	shaped( mesh, lathe( [ [ 0.55, 1.108 ], [ 0.538, 1.12 ], [ 0.515, 1.12 ], [ 0.503, 1.104 ] ], null, 48 ), BRASS );
	shaped( mesh, lathe( SLOPE, null, 48 ), WOOD_BOWL, { scale: wheelScale, at: [ 0, wheelY, 0 ] } );
	shaped( mesh, lathe( [ [ 0.9, -0.06 ], [ 0, -0.06 ] ], null, ROUND ), BLACK, { scale: wheelScale, at: [ 0, wheelY, 0 ] } );
}

/** The sign that hangs over the table: a lit lantern with the table's name on its four faces, lighting the table. */
function sign( mesh ) {
	const [ half, low, high ] = [ 0.85, TABLE.signY, TABLE.signY + 0.42 ];
	const face = empty();
	// Read from outside: at the face that looks along +x, +z is the reader's left.
	polygon( face, [ [ half, high, half ], [ half, high, -half ], [ half, low, -half ], [ half, low, half ] ], made( [ 1, 1, 1 ], KIND.light ), pictureCorners( ATLAS.sign ) );
	tube( face, [ half, low - 0.01, half ], [ half, high + 0.01, half ], 0.02, BRASS, 6 );
	tube( face, [ half, low, half ], [ half, low, -half ], 0.014, BRASS, 6 );
	tube( face, [ half, high, half ], [ half, high, -half ], 0.014, BRASS, 6 );
	tube( face, [ half - 0.1, high, half - 0.1 ], [ half - 0.1, HALL.height, half - 0.1 ], 0.012, BLACK, 5 );
	for ( let turn = 0; turn < 4; turn++ ) {
		add( mesh, face, turn * Math.PI / 2 );
	}
	const level = ( y ) => [ [ -half, y, -half ], [ half, y, -half ], [ half, y, half ], [ -half, y, half ] ];
	polygon( mesh, level( low + 0.02 ), LAMP );
	polygon( mesh, level( high ), BLACK );
}

/** One electronic roulette with its stools and sign, standing at 0, 0, 0 (without its turning wheel and its dome). */
export function tableMesh() {
	const mesh = empty();
	cabinet( mesh );
	const parts = [ side(), stool(), corner() ];
	for ( let seat = 0; seat < SEATS_PER_TABLE; seat++ ) {
		const angle = seat * 2 * HALF_SIDE;
		add( mesh, parts[ 0 ], angle );
		add( mesh, parts[ 1 ], angle );
		add( mesh, parts[ 2 ], angle + HALF_SIDE );
	}
	sign( mesh );
	return mesh;
}

/** What turns: the wheel with the picture of its pockets and numbers, and the brass turret with its four handles. */
export function wheelMesh() {
	const mesh = empty();
	const placed = { scale: TABLE.wheelScale, at: [ 0, TABLE.wheelY, 0 ] };
	shaped( mesh, lathe( BODY, 0.5, 48 ), made( [ 1, 1, 1 ], KIND.picture ), { ...placed, picture: ATLAS.wheel } );
	shaped( mesh, lathe( TURRET, null, 16 ), BRASS, placed );
	const handles = empty();
	for ( let handle = 0; handle < 4; handle++ ) {
		const [ x, , z ] = turned( [ 1, 0, 0 ], handle * Math.PI / 2 );
		tube( handles, [ 0, 0.215, 0 ], [ x * 0.27, 0.2, z * 0.27 ], 0.012, BRASS, 6 );
		shaped( handles, ballMesh( 6, 8 ), BRASS, { scale: 0.028, at: [ x * 0.27, 0.2, z * 0.27 ] } );
	}
	// The handles were measured on the wheel's own scale: brought to metres like the rest.
	for ( let index = 0; index < handles.vertices.length; index += STRIDE ) {
		handles.vertices[ index ] *= placed.scale;
		handles.vertices[ index + 1 ] = handles.vertices[ index + 1 ] * placed.scale + placed.at[ 1 ];
		handles.vertices[ index + 2 ] *= placed.scale;
	}
	add( mesh, handles );
	return mesh;
}

/** The glass dome over the wheel: a cap of a sphere, from its brass seat up to TABLE.domeY. */
export function domeMesh() {
	const [ radius, foot ] = [ 0.525, 1.118 ];
	const rise = TABLE.domeY - foot;
	const sphere = ( radius * radius + rise * rise ) / ( 2 * rise );
	const reach = Math.asin( radius / sphere ); // from the top of the sphere down to the dome's foot
	const profile = Array.from( { length: 11 }, ( _, step ) => {
		const angle = reach * ( 1 - step / 10 );
		return [ Math.sin( angle ) * sphere, TABLE.domeY - sphere + Math.cos( angle ) * sphere ];
	} );
	const mesh = empty();
	shaped( mesh, lathe( profile, null, 48 ), made( [ 1, 1, 1 ], KIND.glass ) );
	return mesh;
}

/** The roulette's ball, round 0, 0, 0: ivory, as large as a wheel of this hall needs it (roomWheel's BALL_SCALE). */
export function ballShape() {
	const mesh = empty();
	shaped( mesh, ballMesh( 8, 12 ), made( [ 0.96, 0.95, 0.9 ], KIND.leather ), { scale: BALL_RADIUS * BALL_SCALE * TABLE.wheelScale } );
	return mesh;
}

/**
 * A mesh's triangles sorted by what they are made of (a triangle is of one material), so that the renderer draws
 * each material with a program of its own: the indices anew, and for every kind in the mesh its run of them.
 *
 * @return {{indices: number[], runs: Object<number, number[]>}} runs: kind => [first index, how many]
 */
export function byMaterial( { vertices, indices } ) {
	const kindOf = ( at ) => vertices[ indices[ at ] * STRIDE + 11 ];
	const order = Array.from( { length: indices.length / 3 }, ( _, triangle ) => triangle * 3 ).sort( ( a, b ) => kindOf( a ) - kindOf( b ) );
	const runs = {};
	order.forEach( ( at, place ) => {
		runs[ kindOf( at ) ] ??= [ place * 3, 0 ];
		runs[ kindOf( at ) ][ 1 ] += 3;
	} );
	return { indices: order.flatMap( ( at ) => [ indices[ at ], indices[ at + 1 ], indices[ at + 2 ] ] ), runs };
}

/** How far apart the lit panels of the ceiling are: one over every crossing of this grid (the brass mirrors them). */
export const CEILING_GRID = 6;

/** The lit panels of the ceiling and the beams between them. */
function ceiling( mesh ) {
	const { minX, maxX, minZ, maxZ, height } = HALL;
	polygon( mesh, [ [ minX, height, minZ ], [ maxX, height, minZ ], [ maxX, height, maxZ ], [ minX, height, maxZ ] ], CEILING );
	for ( let x = Math.ceil( ( minX + 2 ) / CEILING_GRID ) * CEILING_GRID; x <= maxX - 2; x += CEILING_GRID ) {
		for ( let z = Math.ceil( ( minZ + 2 ) / CEILING_GRID ) * CEILING_GRID; z <= maxZ - 2; z += CEILING_GRID ) {
			polygon( mesh, [ [ x - 0.8, height - 0.02, z - 0.8 ], [ x + 0.8, height - 0.02, z - 0.8 ], [ x + 0.8, height - 0.02, z + 0.8 ], [ x - 0.8, height - 0.02, z + 0.8 ] ], LAMP );
		}
	}
	const half = CEILING_GRID / 2;
	for ( let x = Math.ceil( minX / CEILING_GRID ) * CEILING_GRID + half; x < maxX; x += CEILING_GRID ) {
		box( mesh, [ x, height - 0.15, ( minZ + maxZ ) / 2 ], [ 0.16, 0.15, ( maxZ - minZ ) / 2 ], WOOD_DARK );
	}
	for ( let z = Math.ceil( minZ / CEILING_GRID ) * CEILING_GRID + half; z < maxZ; z += CEILING_GRID ) {
		box( mesh, [ ( minX + maxX ) / 2, height - 0.15, z ], [ ( maxX - minX ) / 2, 0.15, 0.16 ], WOOD_DARK );
	}
}

/** One wall, built along x at z = 0 facing +z: panelling below with a brass rail, pilasters with lamps. */
function wall( length ) {
	const mesh = empty();
	const half = length / 2;
	polygon( mesh, [ [ -half, 0, 0 ], [ half, 0, 0 ], [ half, HALL.height, 0 ], [ -half, HALL.height, 0 ] ], WALL );
	box( mesh, [ 0, 0.55, 0.03 ], [ half, 0.55, 0.03 ], WOOD_DARK );
	box( mesh, [ 0, 1.12, 0.04 ], [ half, 0.02, 0.04 ], BRASS );
	box( mesh, [ 0, HALL.height - 0.2, 0.06 ], [ half, 0.2, 0.06 ], WOOD_DARK );
	const pilasters = Math.round( length / 5.5 );
	for ( let index = 1; index < pilasters; index++ ) { // none in the corners of the hall
		const x = -half + index * length / pilasters;
		box( mesh, [ x, HALL.height / 2, 0.06 ], [ 0.28, HALL.height / 2, 0.06 ], WOOD_RED );
		box( mesh, [ x, 3.3, 0.16 ], [ 0.1, 0.24, 0.05 ], LAMP );
		box( mesh, [ x, 3.02, 0.15 ], [ 0.13, 0.04, 0.07 ], BRASS );
	}
	return mesh;
}

/** The hall: carpet, four walls, the ceiling with its lights. */
export function hallMesh() {
	const { minX, maxX, minZ, maxZ } = HALL;
	const mesh = empty();
	polygon( mesh, [ [ minX, 0, maxZ ], [ maxX, 0, maxZ ], [ maxX, 0, minZ ], [ minX, 0, minZ ] ], made( [ 1, 1, 1 ], KIND.carpet ) );
	ceiling( mesh );
	// Each wall is turned to face the room and moved to its side of it.
	const walls = [ [ maxX - minX, 0, [ 0, minZ ] ], [ maxX - minX, Math.PI, [ 0, maxZ ] ], [ maxZ - minZ, -Math.PI / 2, [ minX, 0 ] ], [ maxZ - minZ, Math.PI / 2, [ maxX, 0 ] ] ];
	for ( const [ length, angle, [ x, z ] ] of walls ) {
		const turnedWall = empty();
		add( turnedWall, wall( length ), angle );
		for ( let index = 0; index < turnedWall.vertices.length; index += STRIDE ) {
			turnedWall.vertices[ index ] += x;
			turnedWall.vertices[ index + 2 ] += z;
		}
		add( mesh, turnedWall );
	}
	return mesh;
}
