// The rooms of the casino floor as shapes, built once, each room one mesh (roomGeometry.js's format), so that the
// renderer draws a room with one call for every material in it: its carpet, its walls of dark mahogany with their
// doors, its ceiling in tiers and its counter with the people who work behind it.
//
// The ceilings follow the user's reference (a casino with stepped oval coffers): every room has coffers of mahogany
// that rise in tiers into a dark recess full of small stars (the atlas, ATLAS.stars), a gold trim on the lip of every
// step and a strip of light along it in the room's own colour. Their shapes differ: ovals over the roulettes, one
// large dome-like coffer over the tombola's drum, long bands along the sports room's screens, rings over the card tables.
import { ATLAS, KIND, STRIDE, add, box, empty, made, polygon, shaped, tube } from './roomGeometry.js';
import { CARD_TABLES, CEILING_DROP, COUNTERS, DOORS, ROOMS, SEATS, STOOL, TABLE, TABLES, WALL, workersOf } from './roomData.js';
import { FIGURE_MESHES, poseFigure } from './roomFigure.js';
import { FURNITURE, OVERHEAD } from './roomFurniture.js';
import { PROPS, counter } from './roomProps.js';
import { bakeFloor, bakeVertices } from './roomShadows.js';
import { ballMesh, gridIndices, lathe, turned } from '../space/shapes3d.js';

/**
 * Every room's own tone (by ROOMS' order): its walls' dark wood (`wall`, painted: the large faces are the cheapest
 * material to shade, lamps only), the lacquered wood of its dado and cornice (`dark`) and pilasters (`red`), and the
 * paint of its ceiling, seen from below and lit from far under it, so lighter (`ceiling`). Roulette: mahogany under
 * warm mahogany; tombola: walnut under deep green; sports: wenge under navy; cards: rosewood under aubergine; lobby:
 * teak under ivory; the duct: steel; the secret room: ebony under gold; the game room: oak under oxblood.
 */
export const ROOM_TONES = Object.freeze( [
	[ [ 0.23, 0.065, 0.04 ], [ 0.12, 0.032, 0.022 ], [ 0.34, 0.09, 0.048 ], [ 0.5, 0.16, 0.075 ] ],
	[ [ 0.17, 0.085, 0.045 ], [ 0.09, 0.045, 0.024 ], [ 0.27, 0.13, 0.065 ], [ 0.17, 0.3, 0.19 ] ],
	[ [ 0.12, 0.075, 0.065 ], [ 0.06, 0.038, 0.034 ], [ 0.2, 0.12, 0.1 ], [ 0.15, 0.21, 0.38 ] ],
	[ [ 0.21, 0.045, 0.065 ], [ 0.11, 0.022, 0.035 ], [ 0.32, 0.07, 0.09 ], [ 0.33, 0.12, 0.3 ] ],
	[ [ 0.24, 0.11, 0.045 ], [ 0.13, 0.06, 0.024 ], [ 0.38, 0.18, 0.075 ], [ 0.62, 0.5, 0.34 ] ],
	[ [ 0.3, 0.31, 0.33 ], [ 0.2, 0.21, 0.22 ], [ 0.4, 0.41, 0.43 ], [ 0.3, 0.31, 0.32 ] ],
	[ [ 0.1, 0.045, 0.035 ], [ 0.05, 0.022, 0.018 ], [ 0.17, 0.07, 0.05 ], [ 0.55, 0.38, 0.14 ] ],
	[ [ 0.16, 0.11, 0.05 ], [ 0.08, 0.055, 0.025 ], [ 0.26, 0.17, 0.08 ], [ 0.38, 0.09, 0.08 ] ],
].map( ( [ wall, dark, red, ceiling ] ) => Object.freeze( { wall: made( wall, KIND.paint ), dark: made( dark, KIND.wood ), red: made( red, KIND.wood ), ceiling: made( ceiling, KIND.paint ) } ) ) );
const GOLD = made( [ 0.95, 0.72, 0.3 ], KIND.brass );
const LAMP = made( [ 1, 0.93, 0.78 ], KIND.light );
const STARS = made( [ 1, 1, 1 ], KIND.light );
const STEP = made( [ 1, 1, 1 ], KIND.light ); // its picture: ATLAS.steps
const CARPET = made( [ 1, 1, 1 ], KIND.carpet ); // the carpet's pattern is the room's own (RoomRenderer, uStyle)
// The people behind the counters wear the house's clothes: black suits, red dresses (the hair keeps its darker shade).
const UNIFORMS = Object.freeze( { male: [ 0.07, 0.07, 0.09 ], female: [ 0.5, 0.06, 0.09 ] } );


const ROUND = 32; // corners of an oval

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
	// Sports: long bands stepping across the room, towards the screens of the south wall.
	[ [ 16, 26 ], [ 26, 36 ], [ 36, 46 ] ].map( ( [ minZ, maxZ ] ) => [ [ 22, 46, minZ, maxZ ], [ 34, ( minZ + maxZ ) / 2 ], [ 10.6, 3.6 ], 6, 3 ] ),
	// Cards: a ring over every table (CARD_TABLES lie in the middles of these cells).
	[ [ -22, -11 ], [ -11, 0 ], [ 0, 11 ], [ 11, 22 ] ].flatMap( ( [ minX, maxX ] ) => [ [ 16, 31 ], [ 31, 46 ] ].map( ( [ minZ, maxZ ] ) => [ [ minX, maxX, minZ, maxZ ], [ ( minX + maxX ) / 2, ( minZ + maxZ ) / 2 ], [ 4.6, 4.6 ], 2, 3 ] ) ),
	// Lobby: a row of grand squared coffers in four tiers down its length, a chandelier in each.
	[ -56, -46, -36, -26 ].map( ( minZ ) => [ [ 22, 46, minZ, minZ + 10 ], [ 34, minZ + 5 ], [ 9.6, 4 ], 4, 4 ] ),
	// The duct: none, a sheet of steel.
	[],
	// The secret room: one deep oval dome in five tiers over the private table.
	[ [ [ -54, -44, 25, 37 ], [ -49, 31 ], [ 4, 4.9 ], 2, 5 ] ],
	// The game room: six rounded squares in three tiers, a chandelier in each.
	[ [ 22, 34 ], [ 34, 46 ] ].flatMap( ( [ minX, maxX ] ) => [ [ -16, -16 / 3 ], [ -16 / 3, 16 / 3 ], [ 16 / 3, 16 ] ].map( ( [ minZ, maxZ ] ) => [ [ minX, maxX, minZ, maxZ ], [ ( minX + maxX ) / 2, ( minZ + maxZ ) / 2 ], [ 4.6, 4.2 ], 3, 3 ] ) ),
].map( ( coffers ) => Object.freeze( coffers.map( ( [ cell, centre, radii, power, steps ] ) => Object.freeze( { cell, centre, radii, power, steps } ) ) ) ) );

/**
 * The four lamps that light each room (by ROOMS' order), on the floor's plan (x, z), hanging at TABLE.signY: in the
 * roulette room the lit signs over the tables, elsewhere the lights of its ceiling.
 */
export const ROOM_LAMPS = Object.freeze( [
	[ -8, -6, 8, -6, -8, 6, 8, 6 ],
	[ -11, -26, 11, -26, -8, -46, 8, -46 ],
	[ 28, 21, 40, 21, 28, 41, 40, 41 ],
	[ -11, 23.5, 11, 23.5, -11, 38.5, 11, 38.5 ],
	[ 34, -51, 34, -41, 34, -31, 34, -21 ],
	[ -40, 31, -34, 31, -28, 31, -24, 31 ],
	[ -51, 28, -47, 28, -51, 34, -47, 34 ],
	[ 28, -8, 40, -8, 28, 8, 40, 8 ],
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
function lowestTier( mesh, coffer, y, paint ) {
	const { cell: [ minX, maxX, minZ, maxZ ], centre: [ cx, cz ] } = coffer;
	const corners = [ [ minX, minZ ], [ maxX, minZ ], [ maxX, maxZ ], [ minX, maxZ ] ];
	const turnsFrom = ( [ ax, az ], [ bx, bz ] ) => ( ax - cx ) * ( bz - cz ) - ( az - cz ) * ( bx - cx ); // > 0: b is further round
	for ( let at = 0; at < ROUND; at++ ) {
		const [ inner, next ] = [ ovalPoint( coffer, at, 1 ), ovalPoint( coffer, at + 1, 1 ) ];
		const [ outer, outerNext ] = [ toCell( coffer, inner ), toCell( coffer, next ) ];
		polygon( mesh, [ [ ...outer ], [ ...outerNext ], [ ...next ], [ ...inner ] ].map( ( [ x, z ] ) => [ x, y, z ] ), paint );
		for ( const corner of corners ) {
			if ( turnsFrom( inner, corner ) > 0 && turnsFrom( corner, next ) > 0 ) {
				polygon( mesh, [ outer, corner, outerNext ].map( ( [ x, z ] ) => [ x, y, z ] ), paint );
			}
		}
	}
}

/** The uv of a room's step face in the atlas (ATLAS.steps): [u, v at its foot, v at its top]. */
function stepPicture( room ) {
	const [ x, y, width, height ] = ATLAS.steps;
	const column = width / ROOMS.length;
	return [ ( x + ( room + 0.5 ) * column ) / ATLAS.size, ( y + height - 2 ) / ATLAS.size, ( y + 2 ) / ATLAS.size ];
}

/**
 * The face of a coffer's step all round its oval at `scale`, from one height to another: one quad a corner of the
 * oval, its gold lip, mahogany and light all in its picture (an unlit material: thin bands of three would be three
 * times the slivers to rasterise).
 */
function stepBand( mesh, coffer, scale, [ low, high ], [ u, foot, top ] ) {
	const uvs = [ [ u, foot ], [ u, foot ], [ u, top ], [ u, top ] ];
	for ( let at = 0; at < ROUND; at++ ) {
		const [ [ ax, az ], [ bx, bz ] ] = [ ovalPoint( coffer, at, scale ), ovalPoint( coffer, at + 1, scale ) ];
		polygon( mesh, [ [ ax, low, az ], [ bx, low, bz ], [ bx, high, bz ], [ ax, high, az ] ], STEP, uvs );
	}
}

/** A coffer: the lowest tier, then step by step up and in (a gold lip, mahogany, a strip of light), and the stars. */
function coffer( mesh, spec, height, steps, paint ) {
	const rise = CEILING_DROP / spec.steps;
	const shrink = 0.5 / spec.steps; // the recess is half as wide as the oval
	const low = height - CEILING_DROP;
	lowestTier( mesh, spec, low, paint );
	for ( let step = 0; step < spec.steps; step++ ) {
		const [ scale, y ] = [ 1 - step * shrink, low + step * rise ];
		stepBand( mesh, spec, scale, [ y, y + rise ], steps );
		const inner = 1 - ( step + 1 ) * shrink;
		if ( step + 1 < spec.steps ) {
			for ( let at = 0; at < ROUND; at++ ) {
				const corners = [ ovalPoint( spec, at, scale ), ovalPoint( spec, at + 1, scale ), ovalPoint( spec, at + 1, inner ), ovalPoint( spec, at, inner ) ];
				polygon( mesh, corners.map( ( [ x, z ] ) => [ x, y + rise, z ] ), paint );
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

/** Where a room's chandeliers hang: over the card tables, and in the middle of every coffer of the lobby, the secret room and the game room. */
const chandeliersOf = ( room ) => {
	if ( room.key === 'cards' ) {
		return CARD_TABLES.map( ( { x, z } ) => [ x, z ] );
	}
	return [ 'lobby', 'secret', 'games' ].includes( room.key ) ? CEILINGS[ room.index ].map( ( { centre } ) => centre ) : [];
};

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
/** A gold frame of four thin bars on a wall (facing +z, standing out `out`): left, right, bottom, top. */
function goldFrame( mesh, [ left, right, bottom, top ], out ) {
	// Only the bars' fronts: seen from the room their sides are a few millimetres, and every face is a thin sliver to draw.
	const bar = ( [ fromX, toX ], [ fromY, toY ] ) => polygon( mesh, [ [ fromX, fromY, out ], [ toX, fromY, out ], [ toX, toY, out ], [ fromX, toY, out ] ], GOLD );
	const half = 0.018;
	bar( [ left - half, right + half ], [ bottom - half, bottom + half ] );
	bar( [ left - half, right + half ], [ top - half, top + half ] );
	bar( [ left - half, left + half ], [ bottom + half, top - half ] );
	bar( [ right - half, right + half ], [ bottom + half, top - half ] );
}

/** How bright the wall is at x, y from its sconces' light (1 far from them): baked into the face's corners. */
const glowAt = ( sconces, x, y ) => 1 + Math.min( 2.4, sconces.reduce( ( sum, at ) => sum + 2.2 * Math.exp( -( ( x - at ) ** 2 + ( ( y - SCONCE_Y ) * 1.5 ) ** 2 ) / 1.1 ), 0 ) );
const SCONCE_Y = 3.3;
const CORNICE = 0.15; // how far the beam under the ceiling stands out from its wall
const DADO = 1.1; // the wainscot's height, under its gold rail
const FACE_ROWS = [ 1.1, 1.8, 2.5, 2.8, 3.05, 3.3, 3.55, 3.9, 4.4 ]; // the dado covers the face under the first

/** The face of a wall from x `from` to `to`, `low` to `high`: a grid whose corners carry the sconces' warm light. */
function glowingFace( mesh, [ from, to ], [ low, high ], sconces, paint ) {
	const rows = [ low, ...FACE_ROWS.filter( ( y ) => y > low + 0.05 && y < high - 0.05 ), high ];
	const columns = Math.max( 1, Math.ceil( ( to - from ) / 0.5 ) );
	const first = mesh.vertices.length / STRIDE;
	for ( const y of rows ) {
		for ( let column = 0; column <= columns; column++ ) {
			const x = from + ( to - from ) * column / columns;
			const glow = glowAt( sconces, x, y );
			mesh.vertices.push( x, y, 0, 0, 0, 1, -1, -1, paint[ 0 ] * glow, paint[ 1 ] * glow, paint[ 2 ] * glow, paint[ 3 ] );
		}
	}
	gridIndices( rows.length, columns ).forEach( ( index ) => mesh.indices.push( first + index ) );
}

/** A sconce on a pilaster: a gold back plate and arms, two lit shades. */
function sconce( mesh, x ) {
	box( mesh, [ x, SCONCE_Y - 0.05, 0.135 ], [ 0.08, 0.2, 0.015 ], GOLD );
	for ( const side of [ -1, 1 ] ) {
		tube( mesh, [ x, SCONCE_Y - 0.12, 0.15 ], [ x + side * 0.17, SCONCE_Y + 0.02, 0.24 ], 0.012, GOLD, 5 );
		shaped( mesh, lathe( [ [ 0.035, -0.08 ], [ 0.07, 0.07 ], [ 0.05, 0.1 ], [ 0, 0.1 ] ], null, 10 ), LAMP, { at: [ x + side * 0.17, SCONCE_Y + 0.08, 0.24 ] } );
	}
}

/** Whether x along a wall is within `reach` of one of its doors' openings ([from, to] along it). */
const nearOpening = ( openings, x, reach ) => openings.some( ( [ from, to ] ) => x > from - reach && x < to + reach );
const pilastersOf = ( length ) => Math.round( length / 5.5 );

/** Where along a wall (its middle 0) its sconces are: a pilaster with its sconce in every bay's edge but the corners and the doors. */
function sconcesAlong( length, openings ) {
	const bay = length / pilastersOf( length );
	return Array.from( { length: pilastersOf( length ) - 1 }, ( _, index ) => -length / 2 + ( index + 1 ) * bay ).filter( ( x ) => ! nearOpening( openings, x, 0.6 ) );
}

/** The dado of a wall from x `from` to `to`, `low` to `high`: its face, the dark wainscot, its panels framed in gold. */
function dado( mesh, [ from, to ], [ low, high ], tone ) {
	polygon( mesh, [ [ from, low, 0 ], [ to, low, 0 ], [ to, high, 0 ], [ from, high, 0 ] ], tone.wall );
	box( mesh, [ ( from + to ) / 2, ( low + high ) / 2, 0.03 ], [ ( to - from ) / 2, ( high - low ) / 2, 0.03 ], tone.dark );
	if ( low > 0 ) {
		return; // over a grille: no panels
	}
	const panels = Math.max( 1, Math.round( ( to - from ) / 2.2 ) );
	for ( let panel = 0; panel < panels; panel++ ) {
		const left = from + ( to - from ) * panel / panels;
		const right = left + ( to - from ) / panels;
		goldFrame( mesh, [ left + 0.12, right - 0.12, 0.2, 0.9 ], 0.065 );
		raisedPanel( mesh, [ left + 0.2, right - 0.2, 0.28, 0.82 ], 0.06, tone.red );
	}
}

/** A raised panel on a wall (facing +z, its back at `out`): a slab of lacquered wood, gilded round its face. */
function raisedPanel( mesh, [ left, right, bottom, top ], out, paint ) {
	box( mesh, [ ( left + right ) / 2, ( bottom + top ) / 2, out + 0.012 ], [ ( right - left ) / 2, ( top - bottom ) / 2, 0.012 ], paint );
	goldFrame( mesh, [ left + 0.04, right - 0.04, bottom + 0.04, top - 0.04 ], out + 0.025 );
}

/**
 * The crown under the ceiling, `length` long with its top at `high`: a cornice beam stepping out in two tiers, a row
 * of carved dentils on its face and gilded mouldings along both tiers' feet.
 */
function crown( mesh, length, high, tone ) {
	const half = length / 2;
	box( mesh, [ 0, high - 0.2, CORNICE / 2 ], [ half, 0.2, CORNICE / 2 ], tone.dark );
	box( mesh, [ 0, high - 0.06, CORNICE + 0.04 ], [ half, 0.06, 0.04 ], tone.red );
	box( mesh, [ 0, high - 0.13, CORNICE + 0.06 ], [ half, 0.012, 0.02 ], GOLD );
	box( mesh, [ 0, high - 0.42, CORNICE - 0.03 ], [ half, 0.02, 0.03 ], GOLD );
	// The dentils: small blocks' faces on the beam's front, as one draws them from below (fronts only: cheap).
	const dentils = Math.floor( length / 0.24 );
	for ( let dentil = 0; dentil < dentils; dentil++ ) {
		const x = -half + ( dentil + 0.5 ) * length / dentils;
		polygon( mesh, [ [ x - 0.06, high - 0.33, CORNICE + 0.002 ], [ x + 0.06, high - 0.33, CORNICE + 0.002 ], [ x + 0.06, high - 0.2, CORNICE + 0.002 ], [ x - 0.06, high - 0.2, CORNICE + 0.002 ] ], tone.red );
	}
}

function wall( length, high, openings, tone ) {
	const mesh = empty();
	const half = length / 2;
	const near = ( x, reach ) => nearOpening( openings, x, reach );
	// A door's opening cuts the wall up to its lintel; a grille's (lower than the dado) only the dado.
	const [ tall, low ] = [ openings.filter( ( [ , , up ] ) => up > DADO ), openings.filter( ( [ , , up ] ) => up <= DADO ) ];
	const stops = [ -half, ...tall.flatMap( ( [ from, to ] ) => [ from, to ] ), half ];
	const pilasters = pilastersOf( length );
	const bay = length / pilasters;
	const sconces = sconcesAlong( length, openings );
	for ( let index = 0; index < stops.length; index += 2 ) {
		const [ from, to ] = [ stops[ index ], stops[ index + 1 ] ];
		const [ middle, width ] = [ ( from + to ) / 2, ( to - from ) / 2 ];
		const inside = low.filter( ( [ left, right ] ) => left > from && right < to );
		const pieces = [ from, ...inside.flatMap( ( [ left, right ] ) => [ left, right ] ), to ];
		for ( let piece = 0; piece < pieces.length; piece += 2 ) {
			dado( mesh, [ pieces[ piece ], pieces[ piece + 1 ] ], [ 0, DADO ], tone );
		}
		inside.forEach( ( [ left, right, up ] ) => dado( mesh, [ left, right ], [ up, DADO ], tone ) );
		glowingFace( mesh, [ from, to ], [ DADO, high ], sconces, tone.wall );
		box( mesh, [ middle, DADO + 0.02, 0.04 ], [ width, 0.02, 0.04 ], GOLD );
	}
	for ( const [ from, to, up ] of tall ) {
		glowingFace( mesh, [ from, to ], [ up, high ], sconces, tone.wall );
	}
	crown( mesh, length, high, tone );
	for ( const x of sconces ) {
		// A pilaster: a plinth, a fluted shaft (gilded lines on it), a gilded capital under the cornice.
		box( mesh, [ x, high / 2, 0.06 ], [ 0.28, high / 2, 0.06 ], tone.red );
		box( mesh, [ x, 0.25, 0.065 ], [ 0.32, 0.25, 0.065 ], tone.dark ); // no deeper than the slot machines stand off the wall
		box( mesh, [ x, high - 0.5, 0.09 ], [ 0.33, 0.06, 0.09 ], GOLD );
		for ( const flute of [ -0.14, 0.14 ] ) {
			polygon( mesh, [ [ x + flute - 0.012, 0.6, 0.121 ], [ x + flute + 0.012, 0.6, 0.121 ], [ x + flute + 0.012, high - 0.6, 0.121 ], [ x + flute - 0.012, high - 0.6, 0.121 ] ], GOLD );
		}
		sconce( mesh, x );
	}
	for ( let index = 0; index < pilasters; index++ ) {
		const x = -half + index * bay;
		// A gold frame on the panel of the bay, a raised panel inside it, where no door is.
		const [ left, right, bottom, top ] = [ x + 0.6, x + bay - 0.6, 1.5, high - 0.8 ];
		if ( ! near( ( left + right ) / 2, ( right - left ) / 2 + 0.2 ) ) {
			goldFrame( mesh, [ left, right, bottom, top ], 0.02 );
			raisedPanel( mesh, [ left + 0.18, right - 0.18, bottom + 0.18, top - 0.18 ], 0, tone.red );
		}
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

/** The walls of a room: each side's length, its turn to face the room, where it stands, its doors' openings. */
function wallSides( room ) {
	const { minX, maxX, minZ, maxZ } = room;
	const [ midX, midZ ] = [ ( minX + maxX ) / 2, ( minZ + maxZ ) / 2 ];
	// [along, at, length, yaw, where its face is, which way along the wall local x runs]
	const sides = [
		[ 'x', minZ, maxX - minX, 0, [ midX, minZ + WALL.half ], 1, midX ],
		[ 'x', maxZ, maxX - minX, Math.PI, [ midX, maxZ - WALL.half ], -1, midX ],
		[ 'z', minX, maxZ - minZ, -Math.PI / 2, [ minX + WALL.half, midZ ], -1, midZ ],
		[ 'z', maxX, maxZ - minZ, Math.PI / 2, [ maxX - WALL.half, midZ ], 1, midZ ],
	];
	return sides.map( ( [ along, at, length, yaw, [ x, z ], sense, middle ] ) => {
		const doors = DOORS.filter( ( door ) => door.along === along && door.at === at && door.between.includes( room.key ) );
		// The opening in the wall holds the door's frame too (its posts stand in it).
		const openings = doors.map( ( door ) => [ sense * ( door.centre - middle ), door.width / 2 + door.jamb, door.height ] ).sort( ( a, b ) => a[ 0 ] - b[ 0 ] ).map( ( [ centre, reach, up ] ) => [ centre - reach, centre + reach, up ] );
		return { length: length - 2 * WALL.half, yaw, x, z, openings };
	} );
}

/** The walls of a room: each side turned to face the room and moved there, with its doors' openings. */
function walls( mesh, room, high ) {
	for ( const { length, yaw, x, z, openings } of wallSides( room ) ) {
		placed( mesh, wall( length, high, openings, ROOM_TONES[ room.index ] ), yaw, x, z );
	}
	frames( mesh, room );
}

/** The frames of the doors (and the grilles) a room draws, the first of their rooms: each in its wall's plane. */
function frames( mesh, room ) {
	for ( const door of DOORS.filter( ( { between } ) => between[ 0 ] === room.key ) ) {
		add( mesh, door.kind === 'vent' ? ventFrame( door ) : built( 'doorFrame' ), door.along === 'x' ? 0 : Math.PI / 2, door.along === 'x' ? [ door.centre, 0, door.at ] : [ door.at, 0, door.centre ] );
	}
}

const STEEL = made( [ 0.55, 0.57, 0.6 ], KIND.brass ); // brushed metal: shaded as a metal, grey
const DUCT_SHEET = made( [ 0.3, 0.31, 0.33 ], KIND.paint );
const DUCT_GLOW = made( [ 0.75, 0.85, 1 ], KIND.light );

/** A grille's frame round its opening (in the wall's plane, z = 0), its grille swung open against the wall beside it. */
function ventFrame( { width, height, jamb } ) {
	const mesh = empty();
	for ( const side of [ -1, 1 ] ) {
		box( mesh, [ side * ( width / 2 + jamb / 2 ), ( height + jamb ) / 2, 0 ], [ jamb / 2, ( height + jamb ) / 2, WALL.half + 0.02 ], STEEL );
	}
	box( mesh, [ 0, height + jamb / 2, 0 ], [ width / 2 + jamb, jamb / 2, WALL.half + 0.02 ], STEEL );
	// The grille, open: its slats standing out from the wall on the first room's side, right of the opening.
	for ( let slat = 0; slat < 6; slat++ ) {
		box( mesh, [ width / 2 + jamb + 0.03, 0.08 + slat * 0.11, -WALL.half - 0.02 - width / 2 ], [ 0.01, 0.025, width / 2 ], STEEL );
	}
	return mesh;
}

/** Where a duct's dim lamps are on its ceiling: every 3 m. */
const ductLamps = ( { minX, maxX, minZ, maxZ } ) => Array.from( { length: Math.floor( ( maxX - minX - 1 ) / 3 ) }, ( _, index ) => [ minX + 2 + index * 3, ( minZ + maxZ ) / 2 ] );

/**
 * The duct: a low tunnel of steel sheets (floor, sides, ceiling) with seams, dim lights along its ceiling, open at its
 * ends where the grilles are.
 */
function ductMesh( room ) {
	const { minX, maxX, minZ, maxZ, height } = room;
	const mesh = empty();
	const [ near, far ] = [ minZ + WALL.half, maxZ - WALL.half ];
	polygon( mesh, [ [ minX, 0, far ], [ maxX, 0, far ], [ maxX, 0, near ], [ minX, 0, near ] ], DUCT_SHEET );
	polygon( mesh, [ [ minX, height, near ], [ maxX, height, near ], [ maxX, height, far ], [ minX, height, far ] ], DUCT_SHEET );
	polygon( mesh, [ [ minX, 0, near ], [ maxX, 0, near ], [ maxX, height, near ], [ minX, height, near ] ], DUCT_SHEET );
	polygon( mesh, [ [ maxX, 0, far ], [ minX, 0, far ], [ minX, height, far ], [ maxX, height, far ] ], DUCT_SHEET );
	for ( let x = minX + 1; x < maxX; x += 2 ) {
		box( mesh, [ x, height - 0.01, ( near + far ) / 2 ], [ 0.02, 0.01, ( far - near ) / 2 ], STEEL ); // a seam over the head
		box( mesh, [ x, height / 2, near + 0.01 ], [ 0.02, height / 2, 0.01 ], STEEL );
		box( mesh, [ x, height / 2, far - 0.01 ], [ 0.02, height / 2, 0.01 ], STEEL );
	}
	for ( const [ x, z ] of ductLamps( room ) ) {
		box( mesh, [ x + 1, height - 0.015, z ], [ 0.12, 0.01, 0.05 ], DUCT_GLOW );
	}
	frames( mesh, room );
	return mesh;
}

const BUILT = new Map(); // each kind of prop is built once and placed as often as it stands

/** A prop of roomProps.js, built once. */
function built( kind ) {
	if ( ! BUILT.has( kind ) ) {
		BUILT.set( kind, kind === 'tv' ? bigScreen( PROPS.tv() ) : PROPS[ kind ]() );
	}
	return BUILT.get( kind );
}

/**
 * The sports room's screens fill its walls: the television made TV_SCALE larger round the middle of its screen
 * (about 2.2 × 1.25 m of picture), and its picture brighter.
 */
export const TV_SCALE = 1.6;
const TV_MIDDLE = 2.7; // the height of the television's middle (roomProps.js tv())
function bigScreen( mesh ) {
	for ( let index = 0; index < mesh.vertices.length; index += STRIDE ) {
		mesh.vertices[ index ] *= TV_SCALE;
		mesh.vertices[ index + 1 ] = TV_MIDDLE + ( mesh.vertices[ index + 1 ] - TV_MIDDLE ) * TV_SCALE;
		if ( mesh.vertices[ index + 11 ] === KIND.light ) {
			for ( let channel = 8; channel < 11; channel++ ) {
				mesh.vertices[ index + channel ] *= 1.4;
			}
		}
	}
	return mesh;
}

/**
 * A room: its carpet, walls with doors, the tiered ceiling, the chandeliers of the card room and the lobby, its counter and workers.
 *
 * @param {Object} room one of ROOMS
 */
export function roomMesh( room ) {
	const { minX, maxX, minZ, maxZ, height } = room;
	if ( room.crawl ) {
		const duct = ductMesh( room );
		bakeVertices( duct.vertices, ROOM_LIGHTS[ room.index ], [] );
		return duct;
	}
	const mesh = empty();
	polygon( mesh, [ [ minX, 0, maxZ ], [ maxX, 0, maxZ ], [ maxX, 0, minZ ], [ minX, 0, minZ ] ], CARPET );
	const steps = stepPicture( room.index );
	for ( const spec of CEILINGS[ room.index ] ) {
		coffer( mesh, spec, height, steps, ROOM_TONES[ room.index ].ceiling );
	}
	walls( mesh, room, height - CEILING_DROP );
	chandeliersOf( room ).forEach( ( at ) => chandelier( mesh, at, height ) );
	for ( const spec of COUNTERS.filter( ( { room: key } ) => key === room.key ) ) {
		add( mesh, counter( spec.length ), spec.yaw, [ spec.x, 0, spec.z ] );
		workersOf( spec ).forEach( ( person ) => worker( mesh, person ) );
	}
	for ( const [ kind, x, z, yaw ] of FURNITURE[ room.key ] ) {
		add( mesh, built( kind ), yaw, [ x, 0, z ] );
	}
	bakeVertices( mesh.vertices, ROOM_LIGHTS[ room.index ], roomOccluders( room ) );
	return mesh;
}

/** Every room's mesh, by ROOMS' order. */
export const roomMeshes = () => ROOMS.map( roomMesh );

/** The sconces of a room's walls as lights: in front of their shades, weak, throwing no figure's shadow. */
function sconceLights( room ) {
	if ( room.crawl ) {
		return ductLamps( room ).map( ( [ x, z ] ) => Object.freeze( { x: x + 1, y: room.height - 0.05, z, power: 0.25, casts: false } ) );
	}
	return wallSides( room ).flatMap( ( { length, openings, yaw, x, z } ) => sconcesAlong( length, openings ).map( ( along ) => {
		const [ lx, ly, lz ] = turned( [ along, SCONCE_Y + 0.08, 0.24 ], yaw );
		return Object.freeze( { x: lx + x, y: ly, z: lz + z, power: 0.3, casts: false } );
	} ) );
}

/**
 * The lights of every room (by ROOMS' order), where they are drawn: the signs over the roulettes, the chandeliers of
 * the card room, the coves of every coffer (the strips of light along its steps, as one light in its middle) and the
 * sconces. The people's shadows are thrown by the signs and the chandeliers, or by the coves where a room has neither.
 * The shader's four lamps (ROOM_LAMPS) stay what lights the surfaces; these are what throws the shadows.
 */
export const ROOM_LIGHTS = Object.freeze( ROOMS.map( ( room ) => {
	const lamp = ( x, y, z ) => Object.freeze( { x, y, z, power: 1, casts: true } );
	const lamps = [
		...( room.index === 0 ? TABLES.map( ( { x, z } ) => lamp( x, TABLE.signY, z ) ) : [] ),
		...chandeliersOf( room ).map( ( [ x, z ] ) => lamp( x, room.height - 1.9, z ) ),
	];
	const coves = CEILINGS[ room.index ].map( ( { centre: [ x, z ] } ) => Object.freeze( { x, y: room.height - CEILING_DROP, z, power: 0.7, casts: lamps.length === 0 } ) );
	return Object.freeze( [ ...lamps, ...coves, ...sconceLights( room ) ] );
} ) );

// How much light passes through a plant's leaves (its pot stops all of it); everything else is solid.
const LEAVES = Object.freeze( { pottedPalm: 0.35, monstera: 0.45, snakePlant: 0.6, topiary: 0.75 } );
const POT_TOP = 0.45; // a plant's pot ends about here

/** The box round a mesh's vertices that `keep` (by its height) keeps, turned by `yaw` and moved to x, z. */
function boundsOf( { vertices }, yaw, x, z, keep = () => true ) {
	const [ min, max ] = [ [ Infinity, Infinity, Infinity ], [ -Infinity, -Infinity, -Infinity ] ];
	for ( let index = 0; index < vertices.length; index += STRIDE ) {
		if ( keep( vertices[ index + 1 ] ) ) {
			const point = turned( [ vertices[ index ], vertices[ index + 1 ], vertices[ index + 2 ] ], yaw );
			for ( let axis = 0; axis < 3; axis++ ) {
				min[ axis ] = Math.min( min[ axis ], point[ axis ] );
				max[ axis ] = Math.max( max[ axis ], point[ axis ] );
			}
		}
	}
	return { min: [ min[ 0 ] + x, min[ 1 ], min[ 2 ] + z ], max: [ max[ 0 ] + x, max[ 1 ], max[ 2 ] + z ] };
}

/** A piece of furniture as boxes: one round it, or a plant's pot and its leaves. */
function furnitureOccluders( [ kind, x, z, yaw ] ) {
	const mesh = built( kind );
	if ( LEAVES[ kind ] === undefined ) {
		return [ { ...boundsOf( mesh, yaw, x, z ), opacity: 1 } ];
	}
	return [ { ...boundsOf( mesh, yaw, x, z, ( y ) => y <= POT_TOP ), opacity: 0.9 }, { ...boundsOf( mesh, yaw, x, z, ( y ) => y > POT_TOP ), opacity: LEAVES[ kind ] } ];
}

/**
 * What casts a static shadow in a room (roomShadows.js): the roulettes and their stools as cylinders, the counters,
 * their workers and the furniture on the floor as boxes. The walls cast none: a room is a rectangle lit from inside.
 *
 * @param {Object} room one of ROOMS
 * @return {Object[]}
 */
export function roomOccluders( room ) {
	const tables = room.index === 0 ? [
		...TABLES.map( ( { x, z } ) => ( { x, z, radius: TABLE.rimApothem, low: 0, high: TABLE.rimY + 0.1, opacity: 1 } ) ),
		...SEATS.map( ( { x, z } ) => ( { x, z, radius: STOOL.radius, low: 0.05, high: STOOL.seatY, opacity: 0.6 } ) ),
	] : [];
	const counters = COUNTERS.filter( ( spec ) => spec.room === room.key ).flatMap( ( spec ) => [
		{ ...boundsOf( counter( spec.length ), spec.yaw, spec.x, spec.z ), opacity: 1 },
		...workersOf( spec ).map( ( { x, z } ) => ( { x, z, radius: 0.22, low: 0, high: 1.75, opacity: 1 } ) ),
	] );
	const furniture = FURNITURE[ room.key ].filter( ( [ kind ] ) => ! OVERHEAD.has( kind ) ).flatMap( furnitureOccluders );
	return [ ...tables, ...counters, ...furniture ];
}

/**
 * A room's floor baked: how bright each texel of it is in the shadows of its occluders from its lights (roomShadows.js).
 *
 * @param {Object} room one of ROOMS
 */
export const roomFloor = ( room ) => bakeFloor( room, ROOM_LIGHTS[ room.index ], roomOccluders( room ) );
