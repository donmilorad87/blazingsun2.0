// The furniture of the casino floor's rooms (#65): pure builders of meshes in the hall's format (roomGeometry.js:
// STRIDE numbers a vertex, KIND what it is made of). Each stands on the floor at 0, 0, 0 with its front towards -z
// (the side one uses or reads it from), in metres, inside FOOTPRINT (half its size along x and z: its collider).
// Wall pieces (tv, numberBoard) hang at their height, their back at z = +FOOTPRINT.z. Pictures come from the
// hall's atlas (PROP_PICTURES, painted by roomTextures.js): draw the props with no strip shift (strip 0).
// The style is the hall's: red-brown mahogany, brass trim and inlays, leather, lit screens; glass on the drum.
import { ballMesh, lathe, turned } from '../space/shapes3d.js';
import { ATLAS, BLACK, BRASS, GLASS_BLACK, KIND, LEATHER, WOOD_DARK, WOOD_PANEL, WOOD_RED, add, box, empty, made, pictureCorners, polygon, shaped, solid, tube } from './roomGeometry.js';

/** Where the props' pictures lie in the atlas: the column left of the tables' layouts. [x, y, width, height] */
export const PROP_PICTURES = Object.freeze( {
	numbers: [ 0, 0, 512, 320 ],
	scoreboard: [ 0, 320, 512, 288 ],
	blackjack: [ 0, 608, 512, 256 ],
	poker: [ 0, 864, 512, 256 ],
	craps: [ 0, 1120, 512, 256 ],
	reels: [ 0, 1376, 512, 352 ],
	topper: [ 0, 1728, 512, 128 ],
	leaf: [ 0, 1856, 256, 128 ],
	frond: [ 256, 1856, 256, 128 ],
} );

/** The opening a door frame stands round (the rooms' doors) and how wide its posts are. */
export const DOOR = Object.freeze( { width: 3, height: 2.8, jamb: 0.22 } );

const LIT = made( [ 1, 1, 1 ], KIND.light );
const PRINTED = made( [ 1, 1, 1 ], KIND.picture );
const LEAF = made( [ 1, 1, 1 ], KIND.picture );
const FOLIAGE = made( [ 0.1, 0.3, 0.09 ], KIND.leather ); // a trimmed bush: waxy, its grain the leaves
const STEM = made( [ 0.3, 0.2, 0.1 ], KIND.wood );
const SOIL = made( [ 0.08, 0.05, 0.03 ], KIND.paint );
const GLOW = Object.freeze( [ [ 1, 0.15, 0.1 ], [ 1, 0.75, 0.1 ], [ 0.2, 0.9, 0.3 ], [ 0.95, 0.95, 0.9 ] ].map( ( colour ) => made( colour, KIND.light ) ) );
const BALLS = Object.freeze( [ [ 0.95, 0.92, 0.8 ], [ 0.75, 0.08, 0.08 ], [ 0.95, 0.7, 0.15 ] ].map( ( colour ) => made( colour, KIND.paint ) ) );

/** A picture on a quad that faces -z, read from there (its left at +x). */
function facing( mesh, [ x, y, z ], [ halfWide, halfHigh ], paint, picture ) {
	const corners = [ [ x + halfWide, y + halfHigh, z ], [ x - halfWide, y + halfHigh, z ], [ x - halfWide, y - halfHigh, z ], [ x + halfWide, y - halfHigh, z ] ];
	polygon( mesh, corners, paint, pictureCorners( picture ) );
}

/** A frame of four bars round a rectangle that faces -z: its middle, half its size, the bars' width and depth. */
function frame( mesh, [ x, y, z ], [ halfWide, halfHigh ], [ bar, depth ], paint ) {
	box( mesh, [ x, y + halfHigh + bar / 2, z ], [ halfWide + bar, bar / 2, depth ], paint );
	box( mesh, [ x, y - halfHigh - bar / 2, z ], [ halfWide + bar, bar / 2, depth ], paint );
	box( mesh, [ x + halfWide + bar / 2, y, z ], [ bar / 2, halfHigh, depth ], paint );
	box( mesh, [ x - halfWide - bar / 2, y, z ], [ bar / 2, halfHigh, depth ], paint );
}

/** A flat outline (a convex [x, z] loop) at a height, with a picture stretched over it as read from -z (null: dark wood). */
function top( mesh, outline, y, picture ) {
	const corners = outline.map( ( [ px, pz ] ) => [ px, y, pz ] );
	if ( picture === null ) {
		polygon( mesh, corners, WOOD_DARK );
		return;
	}
	const xs = outline.map( ( point ) => point[ 0 ] );
	const zs = outline.map( ( point ) => point[ 1 ] );
	const [ minX, maxX, minZ, maxZ ] = [ Math.min( ...xs ), Math.max( ...xs ), Math.min( ...zs ), Math.max( ...zs ) ];
	const [ x, yAt, width, height ] = picture;
	const inset = 2;
	const uvs = outline.map( ( [ px, pz ] ) => [
		( x + inset + ( maxX - px ) / ( maxX - minX ) * ( width - 2 * inset ) ) / ATLAS.size,
		( yAt + inset + ( maxZ - pz ) / ( maxZ - minZ ) * ( height - 2 * inset ) ) / ATLAS.size,
	] );
	polygon( mesh, corners, PRINTED, uvs );
}

/** The band between two outlines of as many points, one at each height (the side of a rail, an apron). */
function ring( mesh, [ from, fromY ], [ to, toY ], paint ) {
	for ( let index = 0; index < from.length; index++ ) {
		const next = ( index + 1 ) % from.length;
		const lifted = ( [ x, z ], y ) => [ x, y, z ];
		polygon( mesh, [ lifted( from[ index ], fromY ), lifted( from[ next ], fromY ), lifted( to[ next ], toY ), lifted( to[ index ], toY ) ], paint );
	}
}

/** Outlines on the floor plan, [x, z] loops. An ellipse: */
const oval = ( halfX, halfZ, points = 24 ) => Array.from( { length: points }, ( _, step ) => [ Math.cos( step / points * Math.PI * 2 ) * halfX, Math.sin( step / points * Math.PI * 2 ) * halfZ ] );
/** A half-moon, round towards -z, its straight edge at z = 0; `inset` moves both in. */
const halfMoon = ( radius, inset, points = 16 ) => Array.from( { length: points + 1 }, ( _, step ) => {
	const angle = step / points * Math.PI;
	return [ Math.cos( angle ) * ( radius - inset ), -Math.sin( angle ) * ( radius - inset ) - inset * ( 1 - Math.sin( angle ) ) ];
} );
/** Two half circles joined by straight sides along x. */
const stadium = ( halfStraight, radius, points = 10 ) => [ halfStraight, -halfStraight ].flatMap( ( centre, end ) => Array.from( { length: points + 1 }, ( _, step ) => {
	const angle = -Math.PI / 2 + ( end + step / points ) * Math.PI;
	return [ centre + Math.cos( angle ) * radius, Math.sin( angle ) * radius ];
} ) );

/** A turned shape (shapes3d's lathe, round y) laid down along x. */
function lying( { vertices, indices } ) {
	const out = vertices.slice();
	for ( let index = 0; index < out.length; index += 8 ) {
		[ out[ index ], out[ index + 1 ], out[ index + 3 ], out[ index + 4 ] ] = [ vertices[ index + 1 ], vertices[ index ], vertices[ index + 4 ], vertices[ index + 3 ] ];
	}
	return { vertices: out, indices };
}
/** A ring of round section (a hoop): its radius, how thick, at height `y` of the turning axis, in so many segments. */
const hoop = ( radius, thick, y = 0, segments = 14 ) => lathe( Array.from( { length: 7 }, ( _, step ) => [ radius + Math.cos( step / 6 * Math.PI * 2 ) * thick, y + Math.sin( step / 6 * Math.PI * 2 ) * thick ] ), null, segments );

/** How far a seat at `at` [x, z] is turned so that it looks at `towards`. */
const lookingAt = ( [ x, z ], [ tx, tz ] ) => Math.atan2( tx - x, -( tz - z ) );

/** A flat plate facing -z (a row of nails, a tapestry): its middle and half its size. */
function plate( mesh, [ x, y, z ], [ halfWide, halfHigh ], paint ) {
	polygon( mesh, [ [ x + halfWide, y + halfHigh, z ], [ x - halfWide, y + halfHigh, z ], [ x - halfWide, y - halfHigh, z ], [ x + halfWide, y - halfHigh, z ] ], paint );
}

/** The buttons of a tufted back: small diamonds facing -z in rows round x, y, every other row one fewer, between them. */
function tufts( mesh, [ x, y, z ], [ columns, rows ], [ apartX, apartY ], paint ) {
	const size = 0.013;
	for ( let row = 0; row < rows; row++ ) {
		const count = columns - row % 2;
		for ( let column = 0; column < count; column++ ) {
			const [ bx, by ] = [ x + ( column - ( count - 1 ) / 2 ) * apartX, y + ( row - ( rows - 1 ) / 2 ) * apartY ];
			polygon( mesh, [ [ bx, by + size, z ], [ bx - size, by, z ], [ bx, by - size, z ], [ bx + size, by, z ] ], paint );
		}
	}
}

/** Leather (or velvet) of a colour, and the darker shade of its buttons' folds. */
const upholstered = ( colour ) => Object.freeze( { cover: made( colour, KIND.leather ), button: made( colour.map( ( value ) => value * 0.35 ), KIND.leather ) } );
/** Each room's upholstery: its own colour (the tombola emerald, the sports room navy, ...), the bar stools' green. */
const UPHOLSTERY = Object.freeze( {
	tombola: upholstered( [ 0.04, 0.2, 0.09 ] ),
	sports: upholstered( [ 0.05, 0.08, 0.27 ] ),
	cards: upholstered( [ 0.42, 0.03, 0.06 ] ),
	secret: upholstered( [ 0.21, 0.05, 0.3 ] ),
	games: upholstered( [ 0.33, 0.045, 0.04 ] ),
	lobby: upholstered( [ 0.46, 0.2, 0.075 ] ),
	bar: upholstered( [ 0.07, 0.26, 0.08 ] ),
} );
const TAPESTRY = made( [ 0.55, 0.42, 0.3 ], KIND.leather );

/** A swivel chair's foot: five mahogany legs on black casters round a hub, a black column up to `seatY`. */
function swivelBase( mesh, reach, seatY ) {
	for ( let leg = 0; leg < 5; leg++ ) {
		const [ x, , z ] = turned( [ reach, 0, 0 ], leg * 2 * Math.PI / 5 + Math.PI / 2 );
		tube( mesh, [ x * 0.2, 0.15, z * 0.2 ], [ x, 0.07, z ], 0.026, WOOD_DARK, 6 );
		box( mesh, [ x, 0.035, z ], [ 0.02, 0.035, 0.02 ], BLACK );
	}
	tube( mesh, [ 0, 0.1, 0 ], [ 0, 0.2, 0 ], 0.06, WOOD_DARK, 6 );
	tube( mesh, [ 0, 0.2, 0 ], [ 0, seatY, 0 ], 0.03, BLACK, 6 );
}

// The chairs of the rooms (the user's pictures), each sitter looking towards -z, the back at +z.

/** The tombola's: a carved armchair, fluted front legs, sabre back legs, a tufted back under a carved crest. */
function crestChair( { cover, button } ) {
	const mesh = empty();
	for ( const x of [ -0.2, 0.2 ] ) {
		tube( mesh, [ x, 0, -0.2 ], [ x, 0.42, -0.2 ], 0.024, WOOD_RED, 6 );
		box( mesh, [ x, 0.42, -0.2 ], [ 0.03, 0.03, 0.03 ], WOOD_DARK ); // the carved block over a front leg
		tube( mesh, [ x, 0.002, 0.23 ], [ x, 0.42, 0.2 ], 0.022, WOOD_RED, 6 );
		tube( mesh, [ x * 1.05, 0.42, 0.2 ], [ x * 1.1, 1.02, 0.23 ], 0.024, WOOD_RED, 6 );
		box( mesh, [ x * 1.15, 0.66, -0.02 ], [ 0.025, 0.018, 0.2 ], WOOD_RED );
		tube( mesh, [ x * 1.15, 0.45, -0.19 ], [ x * 1.15, 0.65, -0.2 ], 0.02, WOOD_RED, 6 );
	}
	box( mesh, [ 0, 0.41, 0 ], [ 0.235, 0.035, 0.225 ], WOOD_RED );
	box( mesh, [ 0, 0.475, -0.01 ], [ 0.22, 0.035, 0.215 ], cover );
	plate( mesh, [ 0, 0.448, -0.2265 ], [ 0.215, 0.004 ], BRASS );
	box( mesh, [ 0, 0.76, 0.225 ], [ 0.19, 0.2, 0.025 ], cover );
	tufts( mesh, [ 0, 0.76, 0.199 ], [ 4, 4 ], [ 0.085, 0.09 ], button );
	for ( const y of [ 0.565, 0.955 ] ) {
		plate( mesh, [ 0, y, 0.199 ], [ 0.185, 0.004 ], BRASS );
	}
	box( mesh, [ 0, 0.99, 0.23 ], [ 0.235, 0.035, 0.03 ], WOOD_RED );
	const crest = ( half, y ) => [ [ -half, y, 0.21 ], [ half, y, 0.21 ], [ half, y, 0.25 ], [ -half, y, 0.25 ] ];
	solid( mesh, crest( 0.16, 1.025 ), crest( 0.05, 1.11 ), WOOD_DARK );
	plate( mesh, [ 0, 1.04, 0.2085 ], [ 0.1, 0.006 ], BRASS );
	return mesh;
}

/** The card room's: a gilded armchair, its seat and back in velvet with a tapestry, a gilded cartouche on top. */
function gildedChair( { cover } ) {
	const mesh = empty();
	for ( const x of [ -0.2, 0.2 ] ) {
		for ( const z of [ -0.19, 0.2 ] ) {
			tube( mesh, [ x, 0, z ], [ x, 0.4, z ], 0.022, BRASS, 5 );
		}
		tube( mesh, [ x * 1.05, 0.4, 0.2 ], [ x * 1.05, 1.0, 0.23 ], 0.022, BRASS, 5 );
		box( mesh, [ x * 1.12, 0.65, -0.03 ], [ 0.024, 0.02, 0.19 ], BRASS );
		tube( mesh, [ x * 1.12, 0.44, -0.19 ], [ x * 1.12, 0.65, -0.2 ], 0.02, BRASS, 5 );
	}
	box( mesh, [ 0, 0.41, 0 ], [ 0.235, 0.035, 0.225 ], BRASS );
	box( mesh, [ 0, 0.48, -0.01 ], [ 0.225, 0.04, 0.215 ], cover );
	polygon( mesh, [ [ -0.16, 0.521, 0.15 ], [ 0.16, 0.521, 0.15 ], [ 0.16, 0.521, -0.17 ], [ -0.16, 0.521, -0.17 ] ], TAPESTRY );
	box( mesh, [ 0, 0.75, 0.225 ], [ 0.18, 0.2, 0.022 ], cover );
	plate( mesh, [ 0, 0.75, 0.202 ], [ 0.14, 0.16 ], TAPESTRY );
	box( mesh, [ 0, 0.98, 0.23 ], [ 0.23, 0.03, 0.03 ], BRASS );
	const cartouche = ( half, y ) => [ [ -half, y, 0.215 ], [ half, y, 0.215 ], [ half, y, 0.245 ], [ -half, y, 0.245 ] ];
	solid( mesh, cartouche( 0.13, 1.01 ), cartouche( 0.04, 1.1 ), BRASS );
	return mesh;
}

/** The secret room's: a throne, carved wood, lions' heads on its arms, a tall tufted back under a carved crown. */
function throneChair( { cover, button } ) {
	const mesh = empty();
	for ( const x of [ -0.22, 0.22 ] ) {
		tube( mesh, [ x, 0, -0.2 ], [ x, 0.4, -0.2 ], 0.03, WOOD_RED, 4 );
		tube( mesh, [ x, 0.003, 0.22 ], [ x, 0.4, 0.2 ], 0.03, WOOD_RED, 4 );
		tube( mesh, [ x * 1.05, 0.4, 0.22 ], [ x * 1.05, 1.25, 0.25 ], 0.03, WOOD_RED, 4 );
		box( mesh, [ x * 1.12, 0.66, 0.01 ], [ 0.03, 0.025, 0.19 ], WOOD_RED );
		box( mesh, [ x * 1.12, 0.62, -0.2 ], [ 0.045, 0.09, 0.045 ], BRASS ); // the lion's head, gilded
	}
	box( mesh, [ 0, 0.4, 0 ], [ 0.25, 0.05, 0.235 ], WOOD_RED );
	box( mesh, [ 0, 0.49, -0.01 ], [ 0.235, 0.04, 0.225 ], cover );
	plate( mesh, [ 0, 0.46, -0.2365 ], [ 0.23, 0.004 ], BRASS );
	box( mesh, [ 0, 0.83, 0.24 ], [ 0.2, 0.3, 0.025 ], cover );
	tufts( mesh, [ 0, 0.83, 0.214 ], [ 3, 4 ], [ 0.1, 0.13 ], button );
	const crown = ( half, y ) => [ [ -half, y, 0.22 ], [ half, y, 0.22 ], [ half, y, 0.265 ], [ -half, y, 0.265 ] ];
	solid( mesh, crown( 0.28, 1.13 ), crown( 0.08, 1.4 ), WOOD_RED );
	plate( mesh, [ 0, 1.2, 0.219 ], [ 0.2, 0.012 ], BRASS );
	return mesh;
}

/** The game room's: a captain's swivel chair, a tall tufted balloon back, wooden arms on turned spindles. */
function captainChair( { cover, button } ) {
	const mesh = empty();
	swivelBase( mesh, 0.22, 0.4 );
	box( mesh, [ 0, 0.42, 0 ], [ 0.22, 0.03, 0.21 ], WOOD_RED );
	box( mesh, [ 0, 0.48, -0.01 ], [ 0.215, 0.04, 0.205 ], cover );
	plate( mesh, [ 0, 0.452, -0.2165 ], [ 0.21, 0.004 ], BRASS );
	const back = ( half, y ) => [ [ -half, y, 0.2 ], [ half, y, 0.2 ], [ half, y, 0.245 ], [ -half, y, 0.245 ] ];
	solid( mesh, back( 0.17, 0.5 ), back( 0.21, 0.95 ), cover );
	solid( mesh, back( 0.21, 0.95 ), back( 0.1, 1.2 ), cover );
	tufts( mesh, [ 0, 0.85, 0.198 ], [ 4, 5 ], [ 0.08, 0.08 ], button );
	for ( const x of [ -0.235, 0.235 ] ) {
		box( mesh, [ x, 0.66, -0.03 ], [ 0.025, 0.018, 0.17 ], WOOD_RED );
		box( mesh, [ x, 0.685, 0 ], [ 0.02, 0.008, 0.12 ], cover );
		tube( mesh, [ x, 0.45, -0.17 ], [ x, 0.66, -0.18 ], 0.018, WOOD_RED, 6 );
	}
	return mesh;
}

/** The sports room's: a club swivel chair, a skirt nailed in brass, a tufted back with a rolled top, padded arms. */
function clubChair( { cover, button } ) {
	const mesh = empty();
	swivelBase( mesh, 0.22, 0.27 );
	box( mesh, [ 0, 0.33, 0 ], [ 0.23, 0.06, 0.22 ], cover );
	plate( mesh, [ 0, 0.28, -0.2215 ], [ 0.225, 0.004 ], BRASS );
	box( mesh, [ 0, 0.44, -0.01 ], [ 0.21, 0.05, 0.205 ], cover );
	box( mesh, [ 0, 0.78, 0.2 ], [ 0.21, 0.3, 0.035 ], cover );
	tufts( mesh, [ 0, 0.82, 0.164 ], [ 4, 4 ], [ 0.09, 0.1 ], button );
	tube( mesh, [ -0.21, 1.08, 0.2 ], [ 0.21, 1.08, 0.2 ], 0.04, cover, 6 );
	for ( const x of [ -0.235, 0.235 ] ) {
		box( mesh, [ x, 0.64, -0.01 ], [ 0.03, 0.025, 0.2 ], cover );
		plate( mesh, [ x, 0.64, -0.2115 ], [ 0.028, 0.004 ], BRASS );
		tube( mesh, [ x, 0.39, -0.13 ], [ x, 0.62, -0.18 ], 0.022, WOOD_RED, 6 );
	}
	return mesh;
}

/** The five chairs of the rooms, each in its room's upholstery. */
export const CHAIRS = Object.freeze( {
	tombola: () => crestChair( UPHOLSTERY.tombola ),
	cards: () => gildedChair( UPHOLSTERY.cards ),
	secret: () => throneChair( UPHOLSTERY.secret ),
	games: () => captainChair( UPHOLSTERY.games ),
	sports: () => clubChair( UPHOLSTERY.sports ),
} );

/** A whole prop moved along z (so that it stands in the middle of its footprint). */
function centred( mesh, shiftZ ) {
	const out = empty();
	add( out, mesh, 0, [ 0, 0, shiftZ ] );
	return out;
}

/** A slot machine: a mahogany cabinet with gold inlays, the reels lit behind glass, a button deck, a lit topper, a lever. */
export function slotMachine() {
	const mesh = empty();
	box( mesh, [ 0, 0.05, 0.02 ], [ 0.38, 0.05, 0.33 ], BLACK );
	box( mesh, [ 0, 0.105, -0.312 ], [ 0.38, 0.006, 0.006 ], BRASS );
	box( mesh, [ 0, 0.98, 0.05 ], [ 0.35, 0.88, 0.3 ], WOOD_RED );
	for ( const x of [ -0.345, 0.345 ] ) {
		box( mesh, [ x, 0.98, -0.256 ], [ 0.012, 0.88, 0.006 ], BRASS );
	}
	box( mesh, [ 0, 0.5, -0.254 ], [ 0.27, 0.28, 0.004 ], WOOD_PANEL );
	frame( mesh, [ 0, 0.5, -0.258 ], [ 0.27, 0.28 ], [ 0.012, 0.005 ], BRASS );
	// The deck slopes up from its front edge to the cabinet, its buttons glowing.
	const below = [ [ -0.34, 0.86, -0.42 ], [ 0.34, 0.86, -0.42 ], [ 0.34, 0.86, -0.25 ], [ -0.34, 0.86, -0.25 ] ];
	solid( mesh, below, [ [ -0.34, 0.92, -0.42 ], [ 0.34, 0.92, -0.42 ], [ 0.34, 0.99, -0.25 ], [ -0.34, 0.99, -0.25 ] ], BLACK );
	box( mesh, [ 0, 0.92, -0.42 ], [ 0.35, 0.01, 0.008 ], BRASS );
	GLOW.forEach( ( paint, index ) => box( mesh, [ 0.21 - index * 0.14, 0.955, -0.34 ], [ 0.045, 0.012, 0.03 ], paint ) );
	facing( mesh, [ 0, 1.3, -0.258 ], [ 0.28, 0.19 ], LIT, PROP_PICTURES.reels );
	frame( mesh, [ 0, 1.3, -0.262 ], [ 0.28, 0.19 ], [ 0.03, 0.012 ], BRASS );
	// The topper over the cabinet: a lit sign in a gold frame, a gold cap.
	box( mesh, [ 0, 1.97, 0.05 ], [ 0.37, 0.11, 0.28 ], WOOD_DARK );
	facing( mesh, [ 0, 1.97, -0.234 ], [ 0.34, 0.085 ], LIT, PROP_PICTURES.topper );
	frame( mesh, [ 0, 1.97, -0.236 ], [ 0.34, 0.085 ], [ 0.016, 0.008 ], BRASS );
	box( mesh, [ 0, 2.09, 0.05 ], [ 0.38, 0.012, 0.29 ], BRASS );
	// The lever on the player's right (-x as seen from the front).
	tube( mesh, [ -0.35, 1.1, 0 ], [ -0.45, 1.1, 0 ], 0.025, BRASS, 6 );
	tube( mesh, [ -0.45, 1.1, 0 ], [ -0.45, 1.45, -0.05 ], 0.014, BRASS, 6 );
	shaped( mesh, ballMesh( 5, 8 ), GLOW[ 0 ], { scale: 0.04, at: [ -0.45, 1.47, -0.053 ] } );
	return centred( mesh, 0.039 );
}

/** A computer desk: mahogany with a gold edge, a monitor in a gold bezel showing the tombola's numbers, keyboard, chair. */
export function computerDesk() {
	const mesh = empty();
	box( mesh, [ 0, 0.74, 0.3 ], [ 0.6, 0.02, 0.35 ], WOOD_RED );
	box( mesh, [ 0, 0.74, -0.055 ], [ 0.6, 0.014, 0.006 ], BRASS );
	for ( const x of [ -0.57, 0.57 ] ) {
		box( mesh, [ x, 0.36, 0.3 ], [ 0.025, 0.36, 0.33 ], WOOD_DARK );
	}
	box( mesh, [ 0, 0.45, 0.6 ], [ 0.545, 0.25, 0.015 ], WOOD_DARK );
	box( mesh, [ 0, 0.62, 0.583 ], [ 0.5, 0.008, 0.003 ], BRASS );
	box( mesh, [ 0, 0.77, 0.47 ], [ 0.12, 0.01, 0.08 ], BLACK );
	box( mesh, [ 0, 0.9, 0.5 ], [ 0.025, 0.13, 0.015 ], BLACK );
	box( mesh, [ 0, 1.08, 0.47 ], [ 0.3, 0.18, 0.02 ], BLACK );
	facing( mesh, [ 0, 1.08, 0.448 ], [ 0.28, 0.165 ], LIT, PROP_PICTURES.numbers );
	frame( mesh, [ 0, 1.08, 0.446 ], [ 0.28, 0.165 ], [ 0.012, 0.004 ], BRASS );
	box( mesh, [ 0, 0.768, 0.17 ], [ 0.22, 0.008, 0.07 ], BLACK );
	box( mesh, [ 0.32, 0.768, 0.17 ], [ 0.03, 0.008, 0.05 ], BLACK );
	add( mesh, CHAIRS.tombola(), Math.PI, [ 0, 0, -0.4 ] );
	return mesh;
}

/** The tombola: a glass drum in gold hoops on a brass stand over a mahogany plinth, the balls inside, a crank. */
export function tombolaDrum() {
	const mesh = empty();
	const [ axle, radius, half ] = [ 1.05, 0.38, 0.45 ];
	box( mesh, [ 0, 0.07, 0 ], [ 0.75, 0.07, 0.42 ], WOOD_RED );
	for ( const z of [ -0.42, 0.42 ] ) {
		box( mesh, [ 0, 0.142, z ], [ 0.75, 0.008, 0.008 ], BRASS );
	}
	box( mesh, [ 0, 0.07, -0.423 ], [ 0.6, 0.035, 0.003 ], WOOD_PANEL );
	for ( const x of [ -0.58, 0.58 ] ) {
		for ( const z of [ -0.32, 0.32 ] ) {
			tube( mesh, [ x, 0.14, z ], [ x, axle, 0 ], 0.022, BRASS, 6 );
		}
		shaped( mesh, ballMesh( 4, 8 ), BRASS, { scale: 0.045, at: [ x, axle, 0 ] } );
	}
	tube( mesh, [ -0.62, axle, 0 ], [ 0.68, axle, 0 ], 0.018, BRASS, 6 );
	// The drum: a glass cylinder with glass ends, three gold hoops, gold rods and spokes.
	shaped( mesh, lying( lathe( [ [ radius, -half ], [ radius, half ] ], null, 20 ) ), made( [ 1, 1, 1 ], KIND.glass ), { at: [ 0, axle, 0 ] } );
	for ( const end of [ -half, half ] ) {
		shaped( mesh, lying( lathe( [ [ radius, end ], [ 0, end ] ], null, 20 ) ), made( [ 1, 1, 1 ], KIND.glass ), { at: [ 0, axle, 0 ] } );
		for ( let spoke = 0; spoke < 4; spoke++ ) {
			const [ y, , z ] = turned( [ radius, 0, 0 ], spoke * Math.PI / 2 + Math.PI / 4 );
			tube( mesh, [ end, axle, 0 ], [ end, axle + y, z ], 0.007, BRASS, 4 );
		}
	}
	for ( const at of [ -half, 0, half ] ) {
		shaped( mesh, lying( hoop( radius, 0.014, at ) ), BRASS, { at: [ 0, axle, 0 ] } );
	}
	for ( let rod = 0; rod < 6; rod++ ) {
		const [ y, , z ] = turned( [ radius, 0, 0 ], rod * Math.PI / 3 );
		tube( mesh, [ -half, axle + y, z ], [ half, axle + y, z ], 0.006, BRASS, 4 );
	}
	// The crank on the +x side, with a mahogany handle.
	tube( mesh, [ 0.68, axle, 0 ], [ 0.68, axle - 0.24, 0 ], 0.014, BRASS, 5 );
	tube( mesh, [ 0.68, axle - 0.24, 0 ], [ 0.79, axle - 0.24, 0 ], 0.02, WOOD_RED, 6 );
	// The balls lie in the bottom of the drum, in two layers.
	for ( let ball = 0; ball < 12; ball++ ) {
		const layer = ball < 8 ? 0 : 1;
		const at = [ -0.3 + ( ball % 8 ) * 0.085 + layer * 0.12, axle - radius + 0.05 + layer * 0.06, ( ball % 3 - 1 ) * ( 0.06 + layer * 0.04 ) ];
		shaped( mesh, ballMesh( 4, 6 ), BALLS[ ball % BALLS.length ], { scale: 0.034, at } );
	}
	return mesh;
}

/** The tombola's board of the numbers 1 to 90: lit, in a gold frame on mahogany, hanging with its middle 3.5 m up. */
export function numberBoard() {
	const mesh = empty();
	const [ y, halfWide, halfHigh ] = [ 3.5, 1.8, 1.125 ];
	box( mesh, [ 0, y, 0.06 ], [ halfWide + 0.16, halfHigh + 0.16, 0.04 ], WOOD_RED );
	facing( mesh, [ 0, y, 0.018 ], [ halfWide, halfHigh ], LIT, PROP_PICTURES.numbers );
	frame( mesh, [ 0, y, 0.0 ], [ halfWide, halfHigh ], [ 0.07, 0.03 ], BRASS );
	box( mesh, [ 0, y + halfHigh + 0.24, 0.04 ], [ halfWide + 0.24, 0.06, 0.06 ], WOOD_DARK );
	box( mesh, [ 0, y + halfHigh + 0.31, 0.04 ], [ halfWide + 0.26, 0.012, 0.065 ], BRASS );
	box( mesh, [ 0, y - halfHigh - 0.22, 0.05 ], [ halfWide + 0.2, 0.04, 0.05 ], WOOD_DARK );
	return mesh;
}

/** A television on the wall: a thin black set in a gold frame showing a match, its middle 2.7 m up. */
export function tv() {
	const mesh = empty();
	const [ y, halfWide, halfHigh ] = [ 2.7, 0.69, 0.39 ];
	box( mesh, [ 0, y, 0.03 ], [ halfWide + 0.03, halfHigh + 0.025, 0.025 ], BLACK );
	facing( mesh, [ 0, y, 0.003 ], [ halfWide, halfHigh ], LIT, PROP_PICTURES.scoreboard );
	frame( mesh, [ 0, y, 0.01 ], [ halfWide + 0.03, halfHigh + 0.025 ], [ 0.022, 0.012 ], BRASS );
	box( mesh, [ 0, y, 0.08 ], [ 0.15, 0.12, 0.025 ], GLASS_BLACK );
	box( mesh, [ 0, y - halfHigh - 0.06, 0.02 ], [ 0.2, 0.012, 0.012 ], BRASS );
	return mesh;
}

/**
 * A counter `metres` long (along x): mahogany panels framed in brass on the customers' side (-z), a gold-edged top,
 * a brass foot rail; the staff stand behind it (+z).
 */
export function counter( metres ) {
	if ( typeof metres !== 'number' || ! Number.isFinite( metres ) || metres < 1 || metres > 30 ) {
		throw new RangeError( `a counter is 1 to 30 metres long, not ${ metres }` );
	}
	const mesh = empty();
	const half = metres / 2;
	box( mesh, [ 0, 0.05, 0.03 ], [ half - 0.03, 0.05, 0.32 ], BLACK );
	box( mesh, [ 0, 0.55, 0.02 ], [ half, 0.45, 0.33 ], WOOD_RED );
	box( mesh, [ 0, 1.03, 0 ], [ half, 0.03, 0.375 ], WOOD_DARK );
	box( mesh, [ 0, 1.03, -0.379 ], [ half, 0.032, 0.005 ], BRASS );
	box( mesh, [ 0, 0.97, -0.316 ], [ half - 0.01, 0.012, 0.006 ], BRASS );
	const panels = Math.max( 1, Math.round( metres ) );
	const wide = metres / panels;
	for ( let panel = 0; panel < panels; panel++ ) {
		const x = -half + ( panel + 0.5 ) * wide;
		box( mesh, [ x, 0.55, -0.314 ], [ wide / 2 - 0.1, 0.3, 0.005 ], WOOD_PANEL );
		frame( mesh, [ x, 0.55, -0.318 ], [ wide / 2 - 0.1, 0.3 ], [ 0.01, 0.004 ], BRASS );
	}
	for ( let pilaster = 0; pilaster <= panels; pilaster++ ) {
		box( mesh, [ -half + 0.04 + pilaster * ( metres - 0.08 ) / panels, 0.55, -0.322 ], [ 0.04, 0.45, 0.012 ], WOOD_DARK );
	}
	tube( mesh, [ -half + 0.15, 0.18, -0.42 ], [ half - 0.15, 0.18, -0.42 ], 0.025, BRASS, 6 );
	const posts = Math.max( 2, Math.round( metres / 1.5 ) + 1 );
	for ( let post = 0; post < posts; post++ ) {
		const x = -half + 0.15 + post * ( metres - 0.3 ) / ( posts - 1 );
		tube( mesh, [ x, 0.18, -0.31 ], [ x, 0.18, -0.42 ], 0.014, BRASS, 5 );
	}
	return mesh;
}

/** The rail of a card table round its outline `at( inset )`: mahogany apron, gold band, leather pad, gold inner edge. */
function tableRail( mesh, at, [ apronLow, railTop ], padWidth ) {
	ring( mesh, [ at( 0.06 ), apronLow ], [ at( 0.06 ), railTop - 0.1 ], WOOD_RED );
	top( mesh, at( 0.06 ), apronLow, null );
	ring( mesh, [ at( 0 ), railTop - 0.1 ], [ at( 0 ), railTop - 0.08 ], BRASS );
	ring( mesh, [ at( 0 ), railTop - 0.08 ], [ at( 0 ), railTop ], LEATHER );
	ring( mesh, [ at( 0 ), railTop ], [ at( padWidth ), railTop ], LEATHER );
	ring( mesh, [ at( padWidth ), railTop ], [ at( padWidth ), railTop - 0.025 ], LEATHER );
	ring( mesh, [ at( padWidth ), railTop - 0.025 ], [ at( padWidth ), railTop - 0.04 ], BRASS );
}

/** Two mahogany pedestals on brass feet under a table, at these x. */
function pedestals( mesh, xs, z, height ) {
	for ( const x of xs ) {
		box( mesh, [ x, height / 2, z ], [ 0.09, height / 2, 0.09 ], WOOD_DARK );
		box( mesh, [ x, 0.02, z ], [ 0.25, 0.02, 0.25 ], BRASS );
	}
}

/** A blackjack table: a half-moon of felt with its layout, a leather rail, seven chairs on the round side (-z). */
export function blackjackTable() {
	const mesh = empty();
	const radius = 1.15;
	const at = ( inset ) => halfMoon( radius, inset );
	tableRail( mesh, at, [ 0.62, 0.9 ], 0.12 );
	top( mesh, at( 0.12 ), 0.86, PROP_PICTURES.blackjack );
	pedestals( mesh, [ -0.45, 0.45 ], -0.4, 0.62 );
	box( mesh, [ 0, 0.868, -0.24 ], [ 0.32, 0.008, 0.07 ], BLACK );
	box( mesh, [ 0, 0.868, -0.31 ], [ 0.33, 0.01, 0.006 ], BRASS );
	box( mesh, [ 0.6, 0.9, -0.3 ], [ 0.08, 0.04, 0.12 ], WOOD_RED );
	for ( let seat = 0; seat < 7; seat++ ) {
		const angle = Math.PI * ( 0.13 + 0.74 * seat / 6 );
		const place = [ Math.cos( angle ) * 1.55, -Math.sin( angle ) * 1.55 ];
		add( mesh, CHAIRS.cards(), lookingAt( place, [ 0, 0 ] ), [ place[ 0 ], 0, place[ 1 ] ] );
	}
	return centred( mesh, 0.89 );
}

/**
 * A poker table (any poker, not one game's): an oval of felt, a leather rail, nine chairs round it (the card room's
 * gilded ones, or `chair`), the dealer's tray at +z.
 */
export function pokerTable( chair = CHAIRS.cards ) {
	const mesh = empty();
	const at = ( inset ) => oval( 1.35 - inset, 0.75 - inset );
	tableRail( mesh, at, [ 0.62, 0.9 ], 0.13 );
	top( mesh, at( 0.13 ), 0.86, PROP_PICTURES.poker );
	pedestals( mesh, [ -0.6, 0.6 ], 0, 0.62 );
	box( mesh, [ 0, 0.868, 0.5 ], [ 0.3, 0.008, 0.06 ], BLACK ); // the dealer's chip tray
	box( mesh, [ 0, 0.868, 0.44 ], [ 0.31, 0.01, 0.006 ], BRASS );
	for ( let seat = 0; seat < 9; seat++ ) {
		const angle = Math.PI / 2 + ( seat + 1 ) * Math.PI / 5;
		const place = [ Math.cos( angle ) * 1.77, Math.sin( angle ) * 1.17 ];
		add( mesh, chair(), lookingAt( place, [ 0, 0 ] ), [ place[ 0 ], 0, place[ 1 ] ] );
	}
	return mesh;
}

/** A craps table: a long tub, mahogany outside with a gold band, a leather rail, the layout on the felt floor. */
export function crapsTable() {
	const mesh = empty();
	const at = ( inset ) => stadium( 1.25, 0.7 - inset );
	box( mesh, [ 0, 0.1, 0 ], [ 1.5, 0.1, 0.42 ], BLACK );
	box( mesh, [ 0, 0.2, -0.42 ], [ 1.5, 0.006, 0.004 ], BRASS );
	ring( mesh, [ at( 0 ), 0.2 ], [ at( 0 ), 0.88 ], WOOD_RED );
	top( mesh, at( 0 ), 0.2, null );
	ring( mesh, [ at( 0 ), 0.88 ], [ at( 0 ), 0.9 ], BRASS );
	ring( mesh, [ at( 0 ), 0.9 ], [ at( 0 ), 1.0 ], LEATHER );
	ring( mesh, [ at( 0 ), 1.0 ], [ at( 0.14 ), 1.0 ], LEATHER );
	ring( mesh, [ at( 0.14 ), 1.0 ], [ at( 0.14 ), 0.98 ], BRASS );
	ring( mesh, [ at( 0.14 ), 0.98 ], [ at( 0.14 ), 0.76 ], WOOD_DARK );
	top( mesh, at( 0.14 ), 0.76, PROP_PICTURES.craps );
	return mesh;
}

/** A round low table (a mahogany top with a gold edge on a brass pedestal) and four chairs round it, facing it. */
export function loungeTable() {
	const mesh = empty();
	shaped( mesh, lathe( [ [ 0.28, 0 ], [ 0.28, 0.02 ], [ 0.06, 0.06 ], [ 0, 0.06 ] ], null, 16 ), BRASS );
	tube( mesh, [ 0, 0.05, 0 ], [ 0, 0.72, 0 ], 0.045, BRASS, 8 );
	shaped( mesh, lathe( [ [ 0.06, 0.7 ], [ 0.45, 0.72 ], [ 0.45, 0.76 ], [ 0, 0.76 ] ], null, 20 ), WOOD_RED );
	shaped( mesh, hoop( 0.45, 0.012, 0.74 ), BRASS );
	// A chair faces -z as built: turned so that each one faces the table from its side.
	for ( const [ x, z, yaw ] of [ [ 0, -0.72, Math.PI ], [ 0, 0.72, 0 ], [ 0.72, 0, -Math.PI / 2 ], [ -0.72, 0, Math.PI / 2 ] ] ) {
		add( mesh, CHAIRS.sports(), yaw, [ x, 0, z ] );
	}
	return mesh;
}

/** The secret room's private poker table: the same table with thrones round it. */
export const privatePokerTable = () => pokerTable( CHAIRS.secret );

/** A three-seat leather sofa on a mahogany base with brass trim and feet, its seats to the front (-z). */
export function sofa() {
	const mesh = empty();
	for ( const x of [ -0.98, 0.98 ] ) {
		for ( const z of [ -0.34, 0.34 ] ) {
			shaped( mesh, lathe( [ [ 0.035, 0 ], [ 0.045, 0.06 ], [ 0.03, 0.1 ], [ 0, 0.1 ] ], null, 8 ), BRASS, { at: [ x, 0, z ] } );
		}
	}
	box( mesh, [ 0, 0.18, 0 ], [ 1.05, 0.08, 0.42 ], WOOD_RED );
	box( mesh, [ 0, 0.2, -0.425 ], [ 1.04, 0.012, 0.004 ], BRASS );
	for ( const x of [ -0.66, 0, 0.66 ] ) {
		box( mesh, [ x, 0.37, -0.06 ], [ 0.32, 0.08, 0.32 ], LEATHER );
	}
	box( mesh, [ 0, 0.62, 0.3 ], [ 0.96, 0.32, 0.1 ], LEATHER );
	box( mesh, [ 0, 0.95, 0.3 ], [ 0.97, 0.012, 0.11 ], BRASS );
	for ( const x of [ -0.97, 0.97 ] ) {
		box( mesh, [ x, 0.44, 0 ], [ 0.08, 0.2, 0.4 ], LEATHER );
		box( mesh, [ x, 0.65, 0 ], [ 0.085, 0.012, 0.41 ], WOOD_DARK );
	}
	return mesh;
}

/**
 * The lobby's armchair: a wingback in tufted cognac leather, rolled arms, brass nails along its base, square dark
 * legs; its sitter looks towards -z.
 */
export function wingChair() {
	const { cover, button } = UPHOLSTERY.lobby;
	const mesh = empty();
	for ( const x of [ -0.32, 0.32 ] ) {
		for ( const z of [ -0.32, 0.32 ] ) {
			box( mesh, [ x, 0.07, z ], [ 0.03, 0.07, 0.03 ], WOOD_DARK );
		}
	}
	box( mesh, [ 0, 0.27, 0 ], [ 0.37, 0.13, 0.37 ], cover );
	plate( mesh, [ 0, 0.16, -0.3715 ], [ 0.36, 0.005 ], BRASS );
	box( mesh, [ 0, 0.45, -0.03 ], [ 0.29, 0.05, 0.32 ], cover );
	box( mesh, [ 0, 0.78, 0.31 ], [ 0.3, 0.38, 0.06 ], cover );
	tufts( mesh, [ 0, 0.82, 0.2485 ], [ 5, 5 ], [ 0.1, 0.1 ], button );
	for ( const side of [ -1, 1 ] ) {
		box( mesh, [ side * 0.34, 0.5, -0.04 ], [ 0.05, 0.1, 0.33 ], cover );
		tube( mesh, [ side * 0.35, 0.62, -0.37 ], [ side * 0.35, 0.62, 0.26 ], 0.05, cover, 6 );
		plate( mesh, [ side * 0.35, 0.5, -0.3715 ], [ 0.045, 0.09 ], button ); // the scroll of the arm's front
		const wing = ( y, front ) => [ [ side * 0.3, y, front ], [ side * 0.39, y, front ], [ side * 0.39, y, 0.37 ], [ side * 0.3, y, 0.37 ] ];
		solid( mesh, wing( 0.66, -0.05 ), wing( 1.12, 0.12 ), cover );
	}
	return mesh;
}

/**
 * A bar stool before a slot machine: four turned walnut legs with a foot ring, a round seat in green leather with
 * brass nails, a low curved back; its sitter looks towards -z.
 */
export function barStool() {
	const { cover } = UPHOLSTERY.bar;
	const mesh = empty();
	// Kept cheap (25 stand in the roulette room): five-sided turnings, a flat band for the foot ring.
	const leg = lathe( [ [ 0.02, 0 ], [ 0.026, 0.07 ], [ 0.017, 0.22 ], [ 0.03, 0.38 ], [ 0.02, 0.66 ] ], null, 5 );
	for ( const x of [ -0.14, 0.14 ] ) {
		for ( const z of [ -0.14, 0.14 ] ) {
			shaped( mesh, leg, WOOD_RED, { at: [ x, 0, z ] } );
		}
	}
	shaped( mesh, lathe( [ [ 0.2, 0.23 ], [ 0.2, 0.26 ] ], null, 10 ), WOOD_RED );
	shaped( mesh, lathe( [ [ 0.19, 0.64 ], [ 0.21, 0.7 ] ], null, 12 ), WOOD_RED );
	shaped( mesh, lathe( [ [ 0.205, 0.7 ], [ 0.19, 0.76 ], [ 0, 0.775 ] ], null, 12 ), cover );
	shaped( mesh, lathe( [ [ 0.207, 0.703 ], [ 0.207, 0.712 ] ], null, 12 ), BRASS );
	// The back: three pieces round the seat's rear (+z), walnut outside, leather in front of it, on two posts.
	const arc = ( angle, radius, y ) => [ Math.cos( angle ) * radius, y, Math.sin( angle ) * radius ];
	for ( let piece = 0; piece < 3; piece++ ) {
		const [ from, to ] = [ Math.PI * ( 0.2 + piece * 0.2 ), Math.PI * ( 0.4 + piece * 0.2 ) ];
		const ring = ( radius, y ) => [ arc( from, radius, y ), arc( to, radius, y ), arc( to, radius + 0.03, y ), arc( from, radius + 0.03, y ) ];
		solid( mesh, ring( 0.17, 0.86 ), ring( 0.17, 1.06 ), WOOD_RED );
		solid( mesh, ring( 0.145, 0.88 ), ring( 0.145, 1.04 ), cover );
	}
	for ( const angle of [ Math.PI * 0.22, Math.PI * 0.78 ] ) {
		tube( mesh, arc( angle, 0.185, 0.7 ), arc( angle, 0.185, 0.87 ), 0.016, WOOD_RED, 5 );
	}
	return mesh;
}

const IVORY = made( [ 0.9, 0.86, 0.74 ], KIND.paint );
const EBONY = made( [ 0.05, 0.04, 0.035 ], KIND.paint );
export const CHESS_SQUARE_TOP = 0.762; // the top of a chess table's squares, where its pieces stand

/** A square game table at 0.74 m: a mahogany top with a gold edge, four turned legs, as wide as `half` twice. */
function gameTable( mesh, half ) {
	box( mesh, [ 0, 0.74, 0 ], [ half, 0.02, half ], WOOD_RED );
	box( mesh, [ 0, 0.72, 0 ], [ half + 0.005, 0.008, half + 0.005 ], BRASS );
	for ( const x of [ -1, 1 ] ) {
		for ( const z of [ -1, 1 ] ) {
			tube( mesh, [ x * ( half - 0.06 ), 0, z * ( half - 0.06 ) ], [ x * ( half - 0.06 ), 0.72, z * ( half - 0.06 ) ], 0.03, WOOD_DARK, 6 );
		}
	}
}

/** Chairs round a table, `out` from its middle, facing it: on its -z and +z sides (two) or on all four. */
function chairsRound( mesh, out, four ) {
	const places = [ [ 0, -out, Math.PI ], [ 0, out, 0 ], [ out, 0, -Math.PI / 2 ], [ -out, 0, Math.PI / 2 ] ];
	for ( const [ x, z, yaw ] of places.slice( 0, four ? 4 : 2 ) ) {
		add( mesh, CHAIRS.games(), yaw, [ x, 0, z ] );
	}
}

/** A piece of chess: a turned body (`tall`: a king or queen, else a pawn or rook) on the board at x, z. */
function chessPiece( mesh, x, z, paint, tall ) {
	const top = tall ? 0.1 : 0.05;
	shaped( mesh, lathe( [ [ 0.018, 0 ], [ 0.016, 0.008 ], [ 0.008, top * 0.6 ], [ 0.012, top ], [ 0, top + 0.006 ] ], null, 8 ), paint, { at: [ x, CHESS_SQUARE_TOP, z ] } );
}

/** A chess table: the board of 64 squares inlaid in the top, a game under way, two chairs facing over it. */
export function chessTable() {
	const mesh = empty();
	gameTable( mesh, 0.36 );
	const square = 0.06;
	box( mesh, [ 0, 0.7605, 0 ], [ 4 * square + 0.02, 0.0005, 4 * square + 0.02 ], BRASS );
	// Every square 1 mm over the board with a brass gap round it: no two faces in one plane to flicker.
	for ( let row = 0; row < 8; row++ ) {
		for ( let column = 0; column < 8; column++ ) {
			const [ x, z, half ] = [ ( column - 3.5 ) * square, ( row - 3.5 ) * square, square / 2 - 0.001 ];
			polygon( mesh, [ [ x - half, CHESS_SQUARE_TOP, z + half ], [ x + half, CHESS_SQUARE_TOP, z + half ], [ x + half, CHESS_SQUARE_TOP, z - half ], [ x - half, CHESS_SQUARE_TOP, z - half ] ], ( row + column ) % 2 ? IVORY : EBONY );
		}
	}
	// A game under way: [column, row, tall] of the white pieces (-z, the near player's) and of the black.
	const white = [ [ 4, 0, 1 ], [ 3, 1, 1 ], [ 0, 0, 0 ], [ 7, 0, 0 ], [ 1, 1, 0 ], [ 4, 3, 0 ], [ 5, 2, 0 ], [ 6, 1, 0 ] ];
	const black = [ [ 4, 7, 1 ], [ 2, 4, 1 ], [ 0, 7, 0 ], [ 7, 7, 0 ], [ 1, 6, 0 ], [ 3, 4, 0 ], [ 5, 5, 0 ], [ 6, 6, 0 ] ];
	for ( const [ list, paint, sign ] of [ [ white, IVORY, -1 ], [ black, EBONY, 1 ] ] ) {
		for ( const [ column, row, tall ] of list ) {
			chessPiece( mesh, ( column - 3.5 ) * square, sign * ( row - 3.5 ) * -square, paint, tall === 1 );
		}
	}
	chairsRound( mesh, 0.72, false );
	return mesh;
}

/** A domino table: bare, four chairs (two players', two to watch from); its live game is drawn on it (roomGameTables.js). */
export function dominoTable() {
	const mesh = empty();
	gameTable( mesh, 0.45 );
	chairsRound( mesh, 0.8, true );
	return mesh;
}

/** A jamb table: five dice, a leather cup, a score pad with a pencil before each of the four chairs. */
export function jambTable() {
	const mesh = empty();
	gameTable( mesh, 0.45 );
	for ( const [ x, z ] of [ [ -0.06, 0.02 ], [ 0.01, -0.04 ], [ 0.07, 0.03 ], [ -0.02, 0.09 ], [ 0.05, -0.1 ] ] ) {
		box( mesh, [ x, 0.775, z ], [ 0.012, 0.012, 0.012 ], IVORY );
	}
	shaped( mesh, lathe( [ [ 0.04, 0 ], [ 0.045, 0.1 ], [ 0.04, 0.1 ], [ 0.035, 0.01 ], [ 0, 0.01 ] ], null, 12 ), LEATHER, { at: [ -0.15, 0.76, -0.12 ] } );
	shaped( mesh, hoop( 0.045, 0.004, 0.86 ), BRASS, { at: [ -0.15, 0, -0.12 ] } );
	for ( const [ x, z ] of [ [ 0, -0.33 ], [ 0, 0.33 ], [ 0.33, 0 ], [ -0.33, 0 ] ] ) {
		box( mesh, [ x, 0.762, z ], [ 0.06, 0.002, 0.08 ], IVORY );
		box( mesh, [ x + 0.075, 0.766, z ], [ 0.004, 0.004, 0.07 ], made( [ 0.85, 0.65, 0.15 ], KIND.paint ) );
	}
	chairsRound( mesh, 0.8, true );
	return mesh;
}

/** A tall bookcase of mahogany against a wall (its back at +z): five shelves of books in leather colours, gold edges. */
export function bookcase() {
	const mesh = empty();
	const [ half, depth, high ] = [ 0.9, 0.17, 2.2 ];
	box( mesh, [ 0, high / 2, depth - 0.01 ], [ half, high / 2, 0.01 ], WOOD_DARK );
	for ( const x of [ -half + 0.02, half - 0.02 ] ) {
		box( mesh, [ x, high / 2, 0 ], [ 0.02, high / 2, depth ], WOOD_RED );
	}
	const spines = [ [ 0.35, 0.05, 0.05 ], [ 0.08, 0.2, 0.12 ], [ 0.1, 0.08, 0.25 ], [ 0.45, 0.3, 0.1 ], [ 0.2, 0.06, 0.15 ] ].map( ( colour ) => made( colour, KIND.leather ) );
	for ( let shelf = 0; shelf < 5; shelf++ ) {
		const y = 0.08 + shelf * 0.44;
		box( mesh, [ 0, y, 0 ], [ half - 0.04, 0.02, depth - 0.02 ], WOOD_RED );
		box( mesh, [ 0, y + 0.02, -depth + 0.02 ], [ half - 0.04, 0.004, 0.004 ], BRASS );
		if ( shelf < 4 ) {
			for ( let book = 0; book < 6; book++ ) {
				const x = -half + 0.2 + book * 0.27;
				box( mesh, [ x, y + 0.17, 0.02 ], [ 0.11, 0.15 - ( ( book + shelf ) % 3 ) * 0.02, 0.11 ], spines[ ( book + shelf * 2 ) % spines.length ] );
			}
		}
	}
	box( mesh, [ 0, high + 0.03, 0 ], [ half + 0.03, 0.03, depth + 0.02 ], WOOD_RED );
	return mesh;
}

/** A safe: a black steel box on a mahogany plinth, a brass dial, a handle and hinges, a gold edge round its door. */
export function safe() {
	const mesh = empty();
	box( mesh, [ 0, 0.06, 0 ], [ 0.45, 0.06, 0.4 ], WOOD_RED );
	box( mesh, [ 0, 0.125, -0.402 ], [ 0.44, 0.008, 0.004 ], BRASS );
	box( mesh, [ 0, 0.62, 0 ], [ 0.4, 0.5, 0.36 ], BLACK );
	frame( mesh, [ 0, 0.62, -0.365 ], [ 0.33, 0.42 ], [ 0.02, 0.006 ], BRASS );
	tube( mesh, [ 0, 0.72, -0.36 ], [ 0, 0.72, -0.4 ], 0.085, BRASS, 18 ); // the dial
	tube( mesh, [ 0, 0.72, -0.4 ], [ 0, 0.72, -0.43 ], 0.025, BLACK, 8 );
	for ( const y of [ 0.3, 0.95 ] ) {
		box( mesh, [ 0.36, y, -0.375 ], [ 0.012, 0.06, 0.012 ], BRASS );
	}
	tube( mesh, [ -0.2, 0.5, -0.37 ], [ -0.2, 0.5, -0.43 ], 0.012, BRASS, 6 );
	tube( mesh, [ -0.2, 0.5, -0.43 ], [ -0.2, 0.38, -0.43 ], 0.012, BRASS, 6 );
	return mesh;
}

/** A round low coffee table: a mahogany top with a gold edge on a turned dark pedestal and a brass foot. */
export function coffeeTable() {
	const mesh = empty();
	shaped( mesh, lathe( [ [ 0.32, 0 ], [ 0.32, 0.02 ], [ 0.1, 0.05 ], [ 0, 0.05 ] ], null, 16 ), BRASS );
	shaped( mesh, lathe( [ [ 0.1, 0.05 ], [ 0.07, 0.2 ], [ 0.12, 0.38 ] ], null, 16 ), WOOD_DARK );
	shaped( mesh, lathe( [ [ 0.08, 0.38 ], [ 0.55, 0.4 ], [ 0.55, 0.44 ], [ 0, 0.44 ] ], null, 20 ), WOOD_RED );
	shaped( mesh, hoop( 0.55, 0.012, 0.42 ), BRASS );
	return mesh;
}

/** A mahogany door frame round the rooms' doors (DOOR), standing in the wall's plane (z = 0), brass inlaid. */
export function doorFrame() {
	const mesh = empty();
	const { width, height, jamb } = DOOR;
	const side = width / 2;
	for ( const sign of [ -1, 1 ] ) {
		box( mesh, [ sign * ( side + jamb / 2 ), height / 2, 0 ], [ jamb / 2, height / 2, 0.16 ], WOOD_RED );
		box( mesh, [ sign * ( side + 0.12 ), 0.15, 0 ], [ 0.12, 0.15, 0.18 ], WOOD_DARK );
		for ( const z of [ -0.165, 0.165 ] ) {
			box( mesh, [ sign * ( side + 0.01 ), height / 2 + 0.15, z ], [ 0.01, height / 2 - 0.15, 0.005 ], BRASS );
			box( mesh, [ sign * ( side + jamb / 2 ), height / 2 + 0.2, z ], [ 0.05, height / 2 - 0.45, 0.004 ], BRASS );
		}
	}
	box( mesh, [ 0, height + 0.15, 0 ], [ side + jamb, 0.15, 0.16 ], WOOD_RED );
	box( mesh, [ 0, height + 0.01, 0 ], [ side, 0.01, 0.165 ], BRASS );
	box( mesh, [ 0, height + 0.35, 0 ], [ side + jamb + 0.1, 0.05, 0.2 ], WOOD_DARK );
	box( mesh, [ 0, height + 0.41, 0 ], [ side + jamb + 0.12, 0.012, 0.21 ], BRASS );
	for ( const z of [ -0.165, 0.165 ] ) {
		box( mesh, [ 0, height + 0.15, z ], [ 0.12, 0.1, 0.006 ], BRASS );
	}
	return mesh;
}

/**
 * A leaf: a blade from `base` out along the direction `yaw` (round y) rising at `pitch`, bending down by `droop`, as
 * wide as `width` in its middle, folded along its midrib, with a picture (base at the picture's left).
 */
function leaf( mesh, base, { yaw, pitch, length, width, droop = 0, picture = PROP_PICTURES.leaf } ) {
	const sections = 5;
	const [ left, upper, wide, high ] = picture;
	const uv = ( along, across ) => [ ( left + 2 + along * ( wide - 4 ) ) / ATLAS.size, ( upper + 2 + across * ( high - 4 ) ) / ATLAS.size ];
	const rows = Array.from( { length: sections + 1 }, ( _, step ) => {
		const along = step / sections;
		const half = Math.max( 0.004, width / 2 * Math.sin( Math.PI * Math.min( 0.97, Math.max( 0.03, along ) ) ) ** 0.8 );
		const reach = length * along;
		const spine = [ Math.cos( pitch ) * reach, Math.sin( pitch ) * reach - droop * along * along, 0 ];
		return [ [ spine[ 0 ], spine[ 1 ] - half * 0.15, half ], [ spine[ 0 ], spine[ 1 ] + half * 0.12, 0 ], [ spine[ 0 ], spine[ 1 ] - half * 0.15, -half ] ]
			.map( ( point ) => turned( point, yaw ).map( ( value, axis ) => value + base[ axis ] ) );
	} );
	for ( let step = 0; step < sections; step++ ) {
		const [ near, far ] = [ step / sections, ( step + 1 ) / sections ];
		for ( const [ edge, across ] of [ [ 0, 0 ], [ 2, 1 ] ] ) {
			polygon( mesh, [ rows[ step ][ 1 ], rows[ step ][ edge ], rows[ step + 1 ][ edge ], rows[ step + 1 ][ 1 ] ], LEAF, [ uv( near, 0.5 ), uv( near, across ), uv( far, across ), uv( far, 0.5 ) ] );
		}
	}
}

/** A round pot: a glazed black body with a gold rim and foot, soil inside; `radius` at its rim, `height` tall. */
function pot( mesh, radius, height, glaze = GLASS_BLACK ) {
	shaped( mesh, lathe( [ [ radius * 0.7, 0 ], [ radius * 0.78, 0.04 ], [ radius, height * 0.85 ], [ radius, height ] ], null, 14 ), glaze );
	shaped( mesh, hoop( radius, 0.018, height ), BRASS );
	shaped( mesh, hoop( radius * 0.74, 0.015, 0.035 ), BRASS );
	shaped( mesh, lathe( [ [ radius - 0.01, height - 0.04 ], [ 0, height - 0.04 ] ], null, 14 ), SOIL );
}

const potted = ( radius, height ) => {
	const mesh = empty();
	pot( mesh, radius, height );
	return mesh;
};

/** A potted palm, about 2.4 m: a ringed trunk out of a gold-rimmed pot, nine fronds arching out from its crown. */
export function pottedPalm() {
	const mesh = empty();
	pot( mesh, 0.3, 0.55 );
	const crown = [ 0.06, 1.95, 0.02 ];
	for ( let ring_ = 0; ring_ < 5; ring_++ ) {
		const [ from, to ] = [ 0.5 + ring_ * 0.29, 0.5 + ( ring_ + 1 ) * 0.29 ];
		const lean = ( at ) => [ ( at - 0.5 ) / 1.45 * crown[ 0 ], at, ( at - 0.5 ) / 1.45 * crown[ 2 ] ];
		tube( mesh, lean( from ), lean( to ), 0.075 - ring_ * 0.008, STEM, 6 );
	}
	for ( let frond = 0; frond < 9; frond++ ) {
		const upper = frond % 3 === 0;
		leaf( mesh, crown, { yaw: frond * 2 * Math.PI / 9 + ( upper ? 0.3 : 0 ), pitch: upper ? 1.0 : 0.55, length: upper ? 0.9 : 1.15, width: 0.32, droop: upper ? 0.35 : 0.75, picture: PROP_PICTURES.frond } );
	}
	return mesh;
}

/** A monstera: big broad leaves on long stems out of a gold-rimmed pot on a mahogany stand. */
export function monstera() {
	const mesh = empty();
	shaped( mesh, lathe( [ [ 0.3, 0 ], [ 0.3, 0.06 ], [ 0, 0.06 ] ], null, 14 ), WOOD_RED );
	add( mesh, potted( 0.28, 0.45 ), 0, [ 0, 0.06, 0 ] );
	for ( let stem = 0; stem < 7; stem++ ) {
		const yaw = stem * 2 * Math.PI / 7 + 0.4;
		const rise = 0.9 + ( stem % 3 ) * 0.22;
		const [ x, , z ] = turned( [ 0.22 + ( stem % 2 ) * 0.08, 0, 0 ], yaw );
		tube( mesh, [ 0, 0.48, 0 ], [ x, rise, z ], 0.012, made( [ 0.16, 0.32, 0.1 ], KIND.paint ), 4 );
		leaf( mesh, [ x, rise, z ], { yaw, pitch: 0.15, length: 0.5, width: 0.42, droop: 0.18 } );
	}
	return mesh;
}

/** A snake plant: tall upright blades out of a square mahogany planter with gold edges. */
export function snakePlant() {
	const mesh = empty();
	box( mesh, [ 0, 0.22, 0 ], [ 0.2, 0.22, 0.2 ], WOOD_RED );
	box( mesh, [ 0, 0.44, 0 ], [ 0.215, 0.012, 0.215 ], BRASS );
	box( mesh, [ 0, 0.015, 0 ], [ 0.21, 0.015, 0.21 ], BRASS );
	box( mesh, [ 0, 0.43, 0 ], [ 0.19, 0.005, 0.19 ], SOIL );
	for ( let blade = 0; blade < 9; blade++ ) {
		const yaw = blade * 2.4;
		const [ x, , z ] = turned( [ 0.04 + ( blade % 3 ) * 0.04, 0, 0 ], yaw );
		leaf( mesh, [ x, 0.43, z ], { yaw, pitch: 1.35 - ( blade % 3 ) * 0.06, length: 0.75 + ( blade % 4 ) * 0.12, width: 0.09, droop: 0.04 } );
	}
	return mesh;
}

/** A topiary: a round trimmed bush on a brass stem in a gold urn. */
export function topiary() {
	const mesh = empty();
	shaped( mesh, lathe( [ [ 0.14, 0 ], [ 0.16, 0.04 ], [ 0.08, 0.12 ], [ 0.12, 0.2 ], [ 0.24, 0.45 ], [ 0.26, 0.5 ] ], null, 14 ), BRASS );
	shaped( mesh, lathe( [ [ 0.24, 0.48 ], [ 0, 0.48 ] ], null, 14 ), SOIL );
	shaped( mesh, hoop( 0.12, 0.02, 0.2 ), WOOD_RED );
	tube( mesh, [ 0, 0.46, 0 ], [ 0, 1.0, 0 ], 0.025, STEM, 6 );
	shaped( mesh, ballMesh( 8, 12 ), FOLIAGE, { scale: 0.34, at: [ 0, 1.28, 0 ] } );
	return mesh;
}

/** Every builder without a parameter, by name. */
export const PROPS = Object.freeze( { slotMachine, computerDesk, tombolaDrum, numberBoard, tv, blackjackTable, pokerTable, privatePokerTable, crapsTable, loungeTable, sofa, wingChair, barStool, coffeeTable, safe, chessTable, dominoTable, jambTable, bookcase, doorFrame, pottedPalm, monstera, snakePlant, topiary } );

/** Half of each prop's size along x and z (its collider); a counter's depends on its length. */
export const FOOTPRINT = Object.freeze( {
	slotMachine: Object.freeze( { x: 0.5, z: 0.4 } ),
	computerDesk: Object.freeze( { x: 0.62, z: 0.66 } ),
	tombolaDrum: Object.freeze( { x: 0.8, z: 0.43 } ),
	numberBoard: Object.freeze( { x: 2.07, z: 0.11 } ),
	tv: Object.freeze( { x: 0.76, z: 0.11 } ),
	blackjackTable: Object.freeze( { x: 1.76, z: 0.92 } ),
	pokerTable: Object.freeze( { x: 2, z: 1.43 } ),
	privatePokerTable: Object.freeze( { x: 2.01, z: 1.45 } ),
	crapsTable: Object.freeze( { x: 1.96, z: 0.71 } ),
	loungeTable: Object.freeze( { x: 0.97, z: 0.97 } ),
	sofa: Object.freeze( { x: 1.06, z: 0.43 } ),
	wingChair: Object.freeze( { x: 0.4, z: 0.38 } ),
	barStool: Object.freeze( { x: 0.22, z: 0.22 } ),
	coffeeTable: Object.freeze( { x: 0.57, z: 0.57 } ),
	safe: Object.freeze( { x: 0.45, z: 0.45 } ),
	chessTable: Object.freeze( { x: 0.37, z: 0.97 } ),
	dominoTable: Object.freeze( { x: 1.05, z: 1.05 } ),
	jambTable: Object.freeze( { x: 1.05, z: 1.05 } ),
	bookcase: Object.freeze( { x: 0.93, z: 0.19 } ),
	doorFrame: Object.freeze( { x: 1.84, z: 0.21 } ),
	pottedPalm: Object.freeze( { x: 0.9, z: 1 } ),
	monstera: Object.freeze( { x: 0.81, z: 0.8 } ),
	snakePlant: Object.freeze( { x: 0.36, z: 0.46 } ),
	topiary: Object.freeze( { x: 0.35, z: 0.35 } ),
	counter: ( metres ) => Object.freeze( { x: metres / 2, z: 0.46 } ),
} );
