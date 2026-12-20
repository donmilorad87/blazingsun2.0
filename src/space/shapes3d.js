// The shapes and the arithmetic the 3D scenes share (plain WebGL, no library): the roulette wheel of Wheel3D.js and
// the hall of roulettes (src/room). Meshes are { vertices, indices }, a vertex being x, y, z, normal x, y, z, u, v.
import { ORBIT_RADIUS, POCKET_DEPTH, POCKET_INNER, POCKET_OUTER } from './BallPhysics.js';

export const SEGMENTS = 96; // around the wheel
// The game draws the wheel's outer edge 4px inside its canvas (renderCanvasWheel): radius 1 here is that edge.
export const EDGE_INSET = 4;

// Cross-sections from outside in: [radius, height, radius on the game's drawing (default: the same)]. Radius 1 is
// the edge of the game's drawing; the pockets (0.67–0.50) and the hub (0.30) are where the game draws them. A point
// given twice is a hard edge.
// The game draws a flat gold circle where the pockets meet the cone (0.50): the shapes on both sides of it take
// their colours from beside it, and a ring of rings() stands there instead.
export const CONE_WOOD = 0.46;
export const POCKET_END = 0.53;
// It also draws a thin gold circle near the pockets' outer end (0.652): the pockets' floor starts inside it.
export const POCKET_START = 0.642;
// The band of the numbers: roulette-2.js draws it on this ring of the game's drawing.
export const NUMBERS = [ 0.69, 0.82 ];
// What the game's drawing lies on: the band of the numbers, the pockets' floor, the wall of the cone at their
// inner end (made of the cone's wood) and the cone with its hub.
export const BODY = [
	[ NUMBERS[ 1 ], 0.03 ], [ 0.688, 0, NUMBERS[ 0 ] ], [ 0.688, 0, POCKET_START ],
	[ POCKET_OUTER, -POCKET_DEPTH, POCKET_START ], [ POCKET_INNER, -POCKET_DEPTH, POCKET_END ], [ POCKET_INNER, -POCKET_DEPTH, CONE_WOOD ],
	[ POCKET_INNER, 0.02, CONE_WOOD ], [ POCKET_INNER, 0.02, CONE_WOOD ], [ 0.48, 0.034 ],
	[ 0.3, 0.085 ], [ 0.3, 0.085 ],
	[ 0.29, 0.11 ], [ 0.2, 0.14 ], [ 0.145, 0.15 ], [ 0, 0.15 ],
];
// The wooden bowl around the wheel. Its slope, from the ball's track down to the numbers:
export const SLOPE = [ [ 1.2, 0.3 ], [ ORBIT_RADIUS, 0.275 ], [ 1.1, 0.2 ], [ 1.02, 0.135 ], [ 0.94, 0.085 ], [ 0.84, 0.045 ] ];
// The turret in the middle, from its foot on the hub to its top: shaped like a cup (a foot, a drum the handles
// stand out of, a thin neck, a round body and a flared lip).
export const TURRET = [
	[ 0.155, 0.148 ], [ 0.155, 0.168 ], [ 0.155, 0.168 ], [ 0.135, 0.184 ], [ 0.105, 0.19 ], [ 0.105, 0.19 ],
	[ 0.105, 0.24 ], [ 0.105, 0.24 ], [ 0.09, 0.25 ], [ 0.06, 0.262 ], [ 0.042, 0.285 ], [ 0.038, 0.31 ],
	[ 0.05, 0.335 ], [ 0.075, 0.365 ], [ 0.088, 0.4 ], [ 0.085, 0.435 ], [ 0.066, 0.468 ], [ 0.045, 0.49 ], [ 0.037, 0.512 ],
	[ 0.042, 0.532 ], [ 0.058, 0.55 ], [ 0.074, 0.56 ], [ 0.076, 0.568 ], [ 0.076, 0.568 ], [ 0.06, 0.566 ], [ 0, 0.548 ],
];

/** 4×4 matrices as WebGL wants them (column-major). */
export function perspective( fov, aspect, near, far ) {
	const f = 1 / Math.tan( fov / 2 );
	return [ f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, ( far + near ) / ( near - far ), -1, 0, 0, 2 * far * near / ( near - far ), 0 ];
}

export function normalize( [ x, y, z ] ) {
	const length = Math.hypot( x, y, z ) || 1;
	return [ x / length, y / length, z / length ];
}

export function cross( a, b ) {
	return [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];
}

/** A point (or with origin [0, 0, 0], a direction) turned by angle about the line through origin along axis (Rodrigues). */
export function rotated( point, origin, axis, angle ) {
	const from = point.map( ( value, index ) => value - origin[ index ] );
	const [ cos, sin ] = [ Math.cos( angle ), Math.sin( angle ) ];
	const across = cross( axis, from );
	const along = axis[ 0 ] * from[ 0 ] + axis[ 1 ] * from[ 1 ] + axis[ 2 ] * from[ 2 ];
	return from.map( ( value, index ) => origin[ index ] + value * cos + across[ index ] * sin + axis[ index ] * along * ( 1 - cos ) );
}

/** The camera's own axes: to its right, up, and back from what it looks at. */
export function cameraAxes( eye, target ) {
	const back = normalize( eye.map( ( value, index ) => value - target[ index ] ) );
	const right = normalize( cross( [ 0, 1, 0 ], back ) );
	return { right, up: cross( back, right ), back };
}

export function lookAt( eye, target ) {
	const { right, up, back } = cameraAxes( eye, target );
	const move = ( axis ) => -( axis[ 0 ] * eye[ 0 ] + axis[ 1 ] * eye[ 1 ] + axis[ 2 ] * eye[ 2 ] );
	return [ right[ 0 ], up[ 0 ], back[ 0 ], 0, right[ 1 ], up[ 1 ], back[ 1 ], 0, right[ 2 ], up[ 2 ], back[ 2 ], 0, move( right ), move( up ), move( back ), 1 ];
}

export function multiply( a, b ) {
	const out = new Array( 16 ).fill( 0 );
	for ( let column = 0; column < 4; column++ ) {
		for ( let row = 0; row < 4; row++ ) {
			for ( let k = 0; k < 4; k++ ) {
				out[ column * 4 + row ] += a[ k * 4 + row ] * b[ column * 4 + k ];
			}
		}
	}
	return out;
}

/** The normal of every point of a profile: the mean of its neighbouring stretches (one only, at a hard edge). */
export function profileNormals( profile ) {
	return profile.map( ( point, index ) => {
		let normal = [ 0, 0 ];
		for ( const [ from, to ] of [ [ profile[ index - 1 ], point ], [ point, profile[ index + 1 ] ] ] ) {
			const length = from && to ? Math.hypot( to[ 0 ] - from[ 0 ], to[ 1 ] - from[ 1 ] ) : 0;
			if ( length > 0 ) {
				normal = [ normal[ 0 ] + ( to[ 1 ] - from[ 1 ] ) / length, normal[ 1 ] - ( to[ 0 ] - from[ 0 ] ) / length ];
			}
		}
		const length = Math.hypot( ...normal ) || 1;
		return [ normal[ 0 ] / length, normal[ 1 ] / length ];
	} );
}

/** A grid of rows × (columns + 1) points as triangles. */
export function gridIndices( rows, columns ) {
	const indices = [];
	for ( let row = 0; row < rows - 1; row++ ) {
		for ( let column = 0; column < columns; column++ ) {
			const a = row * ( columns + 1 ) + column;
			const b = a + columns + 1;
			indices.push( a, b, a + 1, a + 1, b, b + 1 );
		}
	}
	return indices;
}

/**
 * A profile turned around the axis. Vertices are x, y, z, normal x, y, z, u, v.
 *
 * @param {number[][]} profile [radius, height, radius on the game's drawing] from outside in
 * @param {number|null} textureScale the wheel's radius on the game's drawing, as a part of the drawing's width;
 *   null: the shape shows nothing of the drawing (its transparent corner, which the shader makes wood)
 */
export function lathe( profile, textureScale = null, segments = SEGMENTS ) {
	const normals = profileNormals( profile );
	const vertices = [];
	profile.forEach( ( [ radius, height, drawn = radius ], index ) => {
		for ( let step = 0; step <= segments; step++ ) {
			const angle = step / segments * Math.PI * 2;
			const [ x, z ] = [ Math.cos( angle ), Math.sin( angle ) ];
			const uv = textureScale === null ? [ 0, 0 ] : [ 0.5 + x * drawn * textureScale, 0.5 + z * drawn * textureScale ];
			vertices.push( x * radius, height, z * radius, x * normals[ index ][ 0 ], normals[ index ][ 1 ], z * normals[ index ][ 0 ], ...uv );
		}
	} );
	return { vertices, indices: gridIndices( profile.length, segments ) };
}

/** Turns a point (or a direction) around the axis; like the game's canvas, a positive angle goes from x to z. */
export function turned( [ x, y, z ], angle ) {
	const [ cos, sin ] = [ Math.cos( angle ), Math.sin( angle ) ];
	return [ x * cos - z * sin, y, x * sin + z * cos ];
}

/** Several meshes as one. */
export function joined( ...meshes ) {
	const all = { vertices: [], indices: [] };
	for ( const { vertices, indices } of meshes ) {
		const first = all.vertices.length / 8;
		// Not spread into push(): a turned shape has more values than a call takes arguments.
		vertices.forEach( ( value ) => all.vertices.push( value ) );
		indices.forEach( ( index ) => all.indices.push( index + first ) );
	}
	return all;
}

/** One facet: a flat polygon with its own corners, so that it has its own normal and mirrors the room alone. */
export function facet( corners ) {
	const edge = ( to ) => corners[ to ].map( ( value, axis ) => value - corners[ 0 ][ axis ] );
	const normal = normalize( cross( edge( 1 ), edge( 2 ) ) );
	return { vertices: corners.flatMap( ( corner ) => [ ...corner, ...normal, 0, 0 ] ), indices: corners.slice( 2 ).flatMap( ( _, index ) => [ 0, index + 1, index + 2 ] ) };
}

/** A sphere of radius 1 around the origin. */
export function ballMesh( rings = 12, sides = 20 ) {
	const vertices = [];
	for ( let ring = 0; ring <= rings; ring++ ) {
		const tilt = ring / rings * Math.PI;
		for ( let side = 0; side <= sides; side++ ) {
			const turn = side / sides * Math.PI * 2;
			const point = [ Math.sin( tilt ) * Math.cos( turn ), Math.cos( tilt ), Math.sin( tilt ) * Math.sin( turn ) ];
			vertices.push( ...point, ...point, 0, 0 );
		}
	}
	return { vertices, indices: gridIndices( rings + 1, sides ) };
}

/**
 * Where a shape stands in a larger scene: its own measures made the scene's. The shape is turned in its own plane
 * (turn, about its y axis), leant about the x axis it had before that (lean: the -z side up), turned about the
 * scene's y axis (yaw, as turned() turns) and made `scale` times larger; its point `of` comes to stand at `at`.
 *
 * @param {{at: number[], of?: number[], scale?: number, yaw?: number, lean?: number, turn?: number}} place
 * @return {{matrix: number[], local: function(number[]): number[]}} matrix: column-major, for multiply(); local: a
 *   point of the scene in the shape's own measures (where the camera and the lamp are, for the shape's shader)
 */
export function placement( { at, of = [ 0, 0, 0 ], scale = 1, yaw = 0, lean = 0, turn = 0 } ) {
	const [ cy, sy, cl, sl ] = [ Math.cos( yaw ), Math.sin( yaw ), Math.cos( lean ), Math.sin( lean ) ];
	// The shape's own x, y and z axes in the scene: leant and turned with the scene, then turned in its own plane.
	const leant = [ [ cy, 0, sy ], [ -sl * sy, cl, sl * cy ], [ -cl * sy, -sl, cl * cy ] ];
	const axes = turn === 0 ? leant : [
		leant[ 0 ].map( ( value, axis ) => Math.cos( turn ) * value + Math.sin( turn ) * leant[ 2 ][ axis ] ),
		leant[ 1 ],
		leant[ 2 ].map( ( value, axis ) => Math.cos( turn ) * value - Math.sin( turn ) * leant[ 0 ][ axis ] ),
	];
	const moved = at.map( ( value, axis ) => value - scale * ( axes[ 0 ][ axis ] * of[ 0 ] + axes[ 1 ][ axis ] * of[ 1 ] + axes[ 2 ][ axis ] * of[ 2 ] ) );
	return {
		matrix: [ ...axes[ 0 ].map( ( value ) => value * scale ), 0, ...axes[ 1 ].map( ( value ) => value * scale ), 0, ...axes[ 2 ].map( ( value ) => value * scale ), 0, ...moved, 1 ],
		local: ( point ) => {
			const from = point.map( ( value, axis ) => ( value - moved[ axis ] ) / scale );
			return axes.map( ( axis ) => axis[ 0 ] * from[ 0 ] + axis[ 1 ] * from[ 1 ] + axis[ 2 ] * from[ 2 ] );
		},
	};
}
