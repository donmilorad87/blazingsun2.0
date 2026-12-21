// The rooms of the casino floor as shapes, built once, each room one mesh (roomGeometry.js's format), so that the
// renderer draws a room with one call for every material in it: its carpet, its walls of dark mahogany with their
// doors, its ceiling in tiers and its counter with the people who work behind it.
//
// The ceilings follow the user's reference (a casino with stepped oval coffers): every room has coffers of mahogany
// that rise in tiers into a dark recess full of small stars (the atlas, ATLAS.stars), a gold trim on the lip of every
// step and a strip of light along it in the room's own colour. Their shapes differ: ovals over the roulettes, one
// large dome-like coffer over the tombola's drum, long bands along the sports room's screens, rings over the card tables.
import { ATLAS, KIND, STRIDE, add, box, empty, made, polygon, shaped, tube } from './roomGeometry.js';
import { CARD_TABLES, CEILING_DROP, COUNTER, COUNTERS, DOOR, DOORS, ROOMS, WALL, workersOf } from './roomData.js';
import { FIGURE_MESHES, poseFigure } from './roomFigure.js';
import { ballMesh, lathe } from '../space/shapes3d.js';

const MAHOGANY = made( [ 0.23, 0.065, 0.04 ], KIND.wood );
const MAHOGANY_DARK = made( [ 0.12, 0.032, 0.022 ], KIND.wood );
const MAHOGANY_RED = made( [ 0.34, 0.09, 0.048 ], KIND.wood );
// The ceiling is seen from below, lit by lamps far under it: a lighter, warmer mahogany there.
const CEILING_WOOD = made( [ 0.5, 0.16, 0.075 ], KIND.wood );
const GOLD = made( [ 0.95, 0.72, 0.3 ], KIND.brass );
const LAMP = made( [ 1, 0.93, 0.78 ], KIND.light );
const STARS = made( [ 1, 1, 1 ], KIND.light );
const CARPET = made( [ 1, 1, 1 ], KIND.carpet ); // the carpet's pattern is the room's own (RoomRenderer, uStyle)
// The people behind the counters wear the house's clothes: black suits, red dresses (the hair keeps its darker shade).
const UNIFORMS = Object.freeze( { male: [ 0.07, 0.07, 0.09 ], female: [ 0.5, 0.06, 0.09 ] } );

/** The light along the steps of a room's ceiling: gold, emerald, sapphire, ruby (by ROOMS' order). */
export const COVES = Object.freeze( [ [ 1, 0.78, 0.36 ], [ 0.25, 1, 0.55 ], [ 0.3, 0.55, 1 ], [ 1, 0.22, 0.3 ] ] );

const ROUND = 40; // corners of an oval

/**
 * The coffers of every room's ceiling (by ROOMS' order). A coffer fills a cell (a rectangle of the room: the cells
 * of a room fill it): its oval round `centre` with half sizes `radii` (`power` 2 an ellipse, higher squarer), and
 * `steps` tiers rising inwards into the recess.
 */
export const CEILINGS = Object.freeze( [
	// Roulette: an oval over each table.
	[
		[ [ -22, 0, -16, 0 ], [ -8, -6 ], [ 6.6, 4.8 ], 2, 3 ], [ [ 0, 22, -16, 0 ], [ 8, -6 ], [ 6.6, 4.8 ], 2, 3 ],
		[ [ -22, 0, 0, 16 ], [ -8, 6 ], [ 6.6, 4.8 ], 2, 3 ], [ [ 0, 22, 0, 16 ], [ 8, 6 ], [ 6.6, 4.8 ], 2, 3 ],
	],
	// Tombola: a large coffer in four tiers over the drum, three ovals over the computers.
	[
		[ [ -22, 22, -56, -36 ], [ 0, -46.5 ], [ 15, 8 ], 2, 4 ],
		[ [ -22, -7.4, -36, -16 ], [ -14.7, -26 ], [ 5.6, 8 ], 2.4, 2 ], [ [ -7.4, 7.4, -36, -16 ], [ 0, -26 ], [ 5.6, 8 ], 2.4, 2 ], [ [ 7.4, 22, -36, -16 ], [ 14.7, -26 ], [ 5.6, 8 ], 2.4, 2 ],
	],
	// Sports: long bands stepping along the screens of the north wall.
	[
		[ [ 22, 46, -56, -46 ], [ 34, -51 ], [ 10.6, 3.6 ], 6, 3 ], [ [ 22, 46, -46, -37 ], [ 34, -41.5 ], [ 10.6, 3.2 ], 6, 3 ], [ [ 22, 46, -37, -28 ], [ 34, -32.5 ], [ 10.6, 3.2 ], 6, 3 ],
	],
	// Cards: a ring over every table (CARD_TABLES lie in the middles of these cells).
	[ [ -22, -11 ], [ -11, 0 ], [ 0, 11 ], [ 11, 22 ] ].flatMap( ( [ minX, maxX ] ) => [ [ 16, 31 ], [ 31, 46 ] ].map( ( [ minZ, maxZ ] ) => [ [ minX, maxX, minZ, maxZ ], [ ( minX + maxX ) / 2, ( minZ + maxZ ) / 2 ], [ 4.6, 4.6 ], 2, 3 ] ) ),
].map( ( coffers ) => Object.freeze( coffers.map( ( [ cell, centre, radii, power, steps ] ) => Object.freeze( { cell, centre, radii, power, steps } ) ) ) ) );

/**
 * The four lamps that light each room (by ROOMS' order), on the floor's plan (x, z), hanging at TABLE.signY: in the
 * roulette room the lit signs over the tables, elsewhere the lights of its ceiling.
 */
export const ROOM_LAMPS = Object.freeze( [
	[ -8, -6, 8, -6, -8, 6, 8, 6 ],
	[ -11, -26, 11, -26, -8, -46, 8, -46 ],
	[ 28, -36, 40, -36, 28, -49, 40, -49 ],
	[ -11, 23.5, 11, 23.5, -11, 38.5, 11, 38.5 ],
] );

/** A point of an oval: its corner `at` of ROUND, so far out (1 its rim). */
function ovalPoint( { centre, radii, power }, at, scale ) {
	const angle = at / ROUND * Math.PI * 2;
	const bend = ( value ) => Math.sign( value ) * Math.abs( value ) ** ( 2 / power );
	return [ centre[ 0 ] + radii[ 0 ] * scale * bend( Math.cos( angle ) ), centre[ 1 ] + radii[ 1 ] * scale * bend( Math.sin( angle ) ) ];
}

/** Where the way out from a coffer's centre through a point meets its cell's edge. */
function toCell( { cell: [ minX, maxX, minZ, maxZ ], centre: [ cx, cz ] }, [ x, z ] ) {
	const [ dx, dz ] = [ x - cx, z - cz ];
	const reach = Math.min( dx > 0 ? ( maxX - cx ) / dx : ( dx < 0 ? ( minX - cx ) / dx : Infinity ), dz > 0 ? ( maxZ - cz ) / dz : ( dz < 0 ? ( minZ - cz ) / dz : Infinity ) );
	return [ cx + dx * reach, cz + dz * reach ];
}

/** The lowest tier of a coffer: from its cell's edge to its oval, with the cell's corners filled. */
function lowestTier( mesh, coffer, y ) {
	const { cell: [ minX, maxX, minZ, maxZ ], centre: [ cx, cz ] } = coffer;
	const corners = [ [ minX, minZ ], [ maxX, minZ ], [ maxX, maxZ ], [ minX, maxZ ] ];
	const turnsFrom = ( [ ax, az ], [ bx, bz ] ) => ( ax - cx ) * ( bz - cz ) - ( az - cz ) * ( bx - cx ); // > 0: b is further round
	for ( let at = 0; at < ROUND; at++ ) {
		const [ inner, next ] = [ ovalPoint( coffer, at, 1 ), ovalPoint( coffer, at + 1, 1 ) ];
		const [ outer, outerNext ] = [ toCell( coffer, inner ), toCell( coffer, next ) ];
		polygon( mesh, [ [ ...outer ], [ ...outerNext ], [ ...next ], [ ...inner ] ].map( ( [ x, z ] ) => [ x, y, z ] ), CEILING_WOOD );
		for ( const corner of corners ) {
			if ( turnsFrom( inner, corner ) > 0 && turnsFrom( corner, next ) > 0 ) {
				polygon( mesh, [ outer, corner, outerNext ].map( ( [ x, z ] ) => [ x, y, z ] ), CEILING_WOOD );
			}
		}
	}
}

/** A band of a coffer's step all round its oval at `scale`, from one height to another. */
function stepBand( mesh, coffer, scale, [ low, high ], paint ) {
	for ( let at = 0; at < ROUND; at++ ) {
		const [ [ ax, az ], [ bx, bz ] ] = [ ovalPoint( coffer, at, scale ), ovalPoint( coffer, at + 1, scale ) ];
		polygon( mesh, [ [ ax, low, az ], [ bx, low, bz ], [ bx, high, bz ], [ ax, high, az ] ], paint );
	}
}

/** A coffer: the lowest tier, then step by step up and in (a gold lip, mahogany, a strip of light), and the stars. */
function coffer( mesh, spec, height, cove ) {
	const rise = CEILING_DROP / spec.steps;
	const shrink = 0.5 / spec.steps; // the recess is half as wide as the oval
	const low = height - CEILING_DROP;
	lowestTier( mesh, spec, low );
	for ( let step = 0; step < spec.steps; step++ ) {
		const [ scale, y ] = [ 1 - step * shrink, low + step * rise ];
		stepBand( mesh, spec, scale, [ y, y + 0.05 ], GOLD );
		stepBand( mesh, spec, scale, [ y + 0.05, y + rise - 0.09 ], MAHOGANY_RED );
		stepBand( mesh, spec, scale, [ y + rise - 0.09, y + rise ], cove );
		const inner = 1 - ( step + 1 ) * shrink;
		if ( step + 1 < spec.steps ) {
			for ( let at = 0; at < ROUND; at++ ) {
				const corners = [ ovalPoint( spec, at, scale ), ovalPoint( spec, at + 1, scale ), ovalPoint( spec, at + 1, inner ), ovalPoint( spec, at, inner ) ];
				polygon( mesh, corners.map( ( [ x, z ] ) => [ x, y + rise, z ] ), CEILING_WOOD );
			}
		}
	}
	// The recess: dark, with stars (the atlas' picture of them, spread over the oval's width).
	const top = 1 - ( spec.steps - 1 ) * shrink;
	const [ sx, sy, sw, sh ] = ATLAS.stars;
	const points = Array.from( { length: ROUND }, ( _, at ) => ovalPoint( spec, ROUND - at, top ) );
	const span = Math.max( spec.radii[ 0 ], spec.radii[ 1 ] ) * top;
	// Kept a little inside the picture: its neighbours in the atlas do not bleed in.
	const uv = ( [ x, z ] ) => [ ( sx + sw * ( 0.5 + ( x - spec.centre[ 0 ] ) / span * 0.47 ) ) / ATLAS.size, ( sy + sh * ( 0.5 + ( z - spec.centre[ 1 ] ) / span * 0.47 ) ) / ATLAS.size ];
	polygon( mesh, points.map( ( [ x, z ] ) => [ x, height, z ] ), STARS, points.map( uv ) );
}

/** A chandelier hanging from a recess: a gold rod, a gold ring with lights round it, a cluster of light in its middle. */
function chandelier( mesh, [ x, z ], height ) {
	const hang = height - 1.9;
	tube( mesh, [ x, height, z ], [ x, hang, z ], 0.025, GOLD, 6 );
	const ring = Array.from( { length: 9 }, ( _, step ) => [ 0.7 + Math.cos( step / 8 * Math.PI * 2 ) * 0.03, hang + Math.sin( step / 8 * Math.PI * 2 ) * 0.03 ] );
	shaped( mesh, lathe( ring, null, 24 ), GOLD, { at: [ x, 0, z ] } );
	for ( let arm = 0; arm < 8; arm++ ) {
		const angle = arm / 8 * Math.PI * 2;
		const [ ax, az ] = [ x + Math.cos( angle ) * 0.7, z + Math.sin( angle ) * 0.7 ];
		tube( mesh, [ x, hang, z ], [ ax, hang, az ], 0.012, GOLD, 5 );
		shaped( mesh, ballMesh( 4, 6 ), LAMP, { scale: 0.07, at: [ ax, hang + 0.09, az ] } );
	}
	shaped( mesh, ballMesh( 6, 10 ), LAMP, { scale: 0.22, at: [ x, hang - 0.12, z ] } );
}

/** A part moved into its place: turned by `yaw` (as the figures turn: 0 looks along -z), then moved to x, z. */
function placed( mesh, part, yaw, x, z ) {
	const first = mesh.vertices.length;
	add( mesh, part, yaw );
	for ( let index = first; index < mesh.vertices.length; index += STRIDE ) {
		mesh.vertices[ index ] += x;
		mesh.vertices[ index + 2 ] += z;
	}
}

/**
 * One wall, built along x at z = 0 facing +z, `length` long and `high` up to the ceiling's lowest tier, with its
 * doors' openings ([from, to] along x) left out: mahogany, a dado under a gold rail, pilasters with lamps, gold-framed
 * panels between them, a cornice with a gold edge.
 */
function wall( length, high, openings ) {
	const mesh = empty();
	const half = length / 2;
	const near = ( x, reach ) => openings.some( ( [ from, to ] ) => x > from - reach && x < to + reach );
	const stops = [ -half, ...openings.flat(), half ];
	for ( let index = 0; index < stops.length; index += 2 ) {
		const [ from, to ] = [ stops[ index ], stops[ index + 1 ] ];
		const [ middle, width ] = [ ( from + to ) / 2, ( to - from ) / 2 ];
		polygon( mesh, [ [ from, 0, 0 ], [ to, 0, 0 ], [ to, high, 0 ], [ from, high, 0 ] ], MAHOGANY );
		box( mesh, [ middle, 0.55, 0.03 ], [ width, 0.55, 0.03 ], MAHOGANY_DARK );
		box( mesh, [ middle, 1.12, 0.04 ], [ width, 0.02, 0.04 ], GOLD );
	}
	for ( const [ from, to ] of openings ) {
		polygon( mesh, [ [ from, DOOR.height, 0 ], [ to, DOOR.height, 0 ], [ to, high, 0 ], [ from, high, 0 ] ], MAHOGANY );
	}
	box( mesh, [ 0, high - 0.2, 0.06 ], [ half, 0.2, 0.06 ], MAHOGANY_DARK );
	box( mesh, [ 0, high - 0.42, 0.07 ], [ half, 0.02, 0.03 ], GOLD );
	const pilasters = Math.round( length / 5.5 );
	const bay = length / pilasters;
	for ( let index = 0; index < pilasters; index++ ) {
		const x = -half + index * bay;
		if ( index > 0 && ! near( x, 0.6 ) ) { // none in the corners, none at a door
			box( mesh, [ x, high / 2, 0.06 ], [ 0.28, high / 2, 0.06 ], MAHOGANY_RED );
			box( mesh, [ x, 3.3, 0.16 ], [ 0.1, 0.24, 0.05 ], LAMP );
			box( mesh, [ x, 3.02, 0.15 ], [ 0.13, 0.04, 0.07 ], GOLD );
		}
		// A gold frame on the panel of the bay, where no door is.
		const [ left, right, bottom, top ] = [ x + 0.6, x + bay - 0.6, 1.5, high - 0.8 ];
		if ( ! near( ( left + right ) / 2, ( right - left ) / 2 + 0.2 ) ) {
			box( mesh, [ ( left + right ) / 2, bottom, 0.02 ], [ ( right - left ) / 2, 0.02, 0.015 ], GOLD );
			box( mesh, [ ( left + right ) / 2, top, 0.02 ], [ ( right - left ) / 2, 0.02, 0.015 ], GOLD );
			box( mesh, [ left, ( bottom + top ) / 2, 0.02 ], [ 0.02, ( top - bottom ) / 2, 0.015 ], GOLD );
			box( mesh, [ right, ( bottom + top ) / 2, 0.02 ], [ 0.02, ( top - bottom ) / 2, 0.015 ], GOLD );
		}
	}
	return mesh;
}

/** A door's frame in a wall's own place (as wall() builds it: the wall's line at z = -WALL.half): jambs, lintel, gold. */
function doorFrame( middle ) {
	const mesh = empty();
	const { width, height, frame } = DOOR;
	const deep = WALL.half + 0.05;
	for ( const side of [ -1, 1 ] ) {
		const x = middle + side * ( width / 2 - frame / 2 );
		box( mesh, [ x, height / 2, -WALL.half ], [ frame / 2, height / 2, deep ], MAHOGANY_RED );
		for ( const face of [ -1, 1 ] ) {
			box( mesh, [ x - side * frame / 2, height / 2, -WALL.half + face * deep ], [ 0.015, height / 2, 0.012 ], GOLD );
		}
	}
	box( mesh, [ middle, height + 0.12, -WALL.half ], [ width / 2 + 0.06, 0.12, deep ], MAHOGANY_RED );
	for ( const face of [ -1, 1 ] ) {
		box( mesh, [ middle, height + 0.27, -WALL.half + face * ( deep - 0.02 ) ], [ width / 2 + 0.1, 0.03, 0.04 ], GOLD );
	}
	return mesh;
}

/** A counter at the origin, its front looking along -z: a mahogany body, red panels framed in gold, a dark top. */
function counter( length ) {
	const mesh = empty();
	const { depth, height } = COUNTER;
	const half = length / 2;
	box( mesh, [ 0, ( height - 0.06 ) / 2, 0 ], [ half, ( height - 0.06 ) / 2, depth / 2 ], MAHOGANY );
	box( mesh, [ 0, height - 0.03, -0.04 ], [ half + 0.04, 0.03, depth / 2 + 0.06 ], MAHOGANY_DARK );
	box( mesh, [ 0, height - 0.065, -depth / 2 - 0.1 ], [ half + 0.04, 0.008, 0.008 ], GOLD );
	box( mesh, [ 0, 0.05, -depth / 2 - 0.005 ], [ half, 0.05, 0.01 ], GOLD );
	const panels = Math.max( 1, Math.round( length / 1.2 ) );
	for ( let index = 0; index < panels; index++ ) {
		const x = -half + ( index + 0.5 ) * length / panels;
		const width = length / panels / 2 - 0.1;
		box( mesh, [ x, height / 2, -depth / 2 - 0.01 ], [ width, height / 2 - 0.2, 0.01 ], MAHOGANY_RED );
		box( mesh, [ x, height - 0.2, -depth / 2 - 0.02 ], [ width, 0.012, 0.008 ], GOLD );
		box( mesh, [ x, 0.2, -depth / 2 - 0.02 ], [ width, 0.012, 0.008 ], GOLD );
	}
	return mesh;
}

/** A worker standing behind a counter, in the house's clothes. */
function worker( mesh, { figure, x, z, yaw } ) {
	const shape = FIGURE_MESHES[ figure ];
	const posed = new Float32Array( shape.count * STRIDE );
	poseFigure( posed, 0, shape, { x, z, dir: yaw, phase: 0, pace: 0, seat: null } );
	const [ tone, uniform ] = [ figure === 'male' ? [ 0.16, 0.42, 0.72 ] : [ 0.82, 0.24, 0.5 ], UNIFORMS[ figure ] ];
	const first = mesh.vertices.length / STRIDE;
	for ( let index = 0; index < posed.length; index += STRIDE ) {
		const shade = posed[ index + 8 ] / tone[ 0 ]; // 1 for the clothes, less for the hair
		posed.set( uniform.map( ( value ) => value * shade ), index + 8 );
		mesh.vertices.push( ...posed.subarray( index, index + STRIDE ) );
	}
	shape.indices.forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** The walls of a room: each side turned to face the room and moved there, with its doors' openings. */
function walls( mesh, room, high ) {
	const { minX, maxX, minZ, maxZ } = room;
	const [ midX, midZ ] = [ ( minX + maxX ) / 2, ( minZ + maxZ ) / 2 ];
	// [along, at, length, yaw, where its face is, which way along the wall local x runs]
	const sides = [
		[ 'x', minZ, maxX - minX, 0, [ midX, minZ + WALL.half ], 1, midX ],
		[ 'x', maxZ, maxX - minX, Math.PI, [ midX, maxZ - WALL.half ], -1, midX ],
		[ 'z', minX, maxZ - minZ, -Math.PI / 2, [ minX + WALL.half, midZ ], -1, midZ ],
		[ 'z', maxX, maxZ - minZ, Math.PI / 2, [ maxX - WALL.half, midZ ], 1, midZ ],
	];
	for ( const [ along, at, length, yaw, [ x, z ], sense, middle ] of sides ) {
		const doors = DOORS.filter( ( door ) => door.along === along && door.at === at && door.between.includes( room.key ) );
		const openings = doors.map( ( door ) => sense * ( door.centre - middle ) ).sort( ( a, b ) => a - b ).map( ( centre ) => [ centre - DOOR.width / 2, centre + DOOR.width / 2 ] );
		placed( mesh, wall( length - 2 * WALL.half, high, openings ), yaw, x, z );
		for ( const door of doors.filter( ( { between } ) => between[ 0 ] === room.key ) ) {
			placed( mesh, doorFrame( sense * ( door.centre - middle ) ), yaw, x, z ); // drawn by the first of its rooms
		}
	}
}

/**
 * A room: its carpet, walls with doors, the tiered ceiling, the chandeliers of the card room, its counter and workers.
 *
 * @param {Object} room one of ROOMS
 */
export function roomMesh( room ) {
	const { minX, maxX, minZ, maxZ, height } = room;
	const mesh = empty();
	polygon( mesh, [ [ minX, 0, maxZ ], [ maxX, 0, maxZ ], [ maxX, 0, minZ ], [ minX, 0, minZ ] ], CARPET );
	const cove = made( COVES[ room.index ], KIND.light );
	for ( const spec of CEILINGS[ room.index ] ) {
		coffer( mesh, spec, height, cove );
	}
	walls( mesh, room, height - CEILING_DROP );
	if ( room.key === 'cards' ) {
		CARD_TABLES.forEach( ( { x, z } ) => chandelier( mesh, [ x, z ], height ) );
	}
	for ( const spec of COUNTERS.filter( ( { room: key } ) => key === room.key ) ) {
		placed( mesh, counter( spec.length ), spec.yaw, spec.x, spec.z );
		workersOf( spec ).forEach( ( person ) => worker( mesh, person ) );
	}
	return mesh;
}

/** Every room's mesh, by ROOMS' order. */
export const roomMeshes = () => ROOMS.map( roomMesh );
