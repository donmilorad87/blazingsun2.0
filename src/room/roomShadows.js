// The shadows of the casino floor, worked out from its lights (roomRooms.js ROOM_LIGHTS). What stands still is baked
// once when the rooms are built: a ray from a surface to every light is stopped (or, through leaves, thinned) by the
// props on its way, which are boxes and cylinders here (roomRooms.js roomOccluders). The floor gets a small map of its
// brightness (bakeFloor), every other surface its paint darkened at its corners (bakeVertices); the floor is also
// darker close round what stands on it (ambient occlusion). What moves (the people) casts its shadow on the floor in
// every picture from the strongest lights near the eye (castingLights), drawn from the light (lightMatrix) by the renderer.
// A light is { x, y, z, power, casts }; an occluder a box { min, max, opacity } or an upright cylinder
// { x, z, radius, low, high, opacity }. Nothing here touches WebGL.
import { KIND, STRIDE } from './roomGeometry.js';

export const FLOOR_CELL = 0.1; // metres a texel of a floor's map
const FALLOFF = 0.08; // a light's reach, as the shader has it: 1 / (1 + FALLOFF × distance²)
const AMBIENT = 0.4; // what is left of the floor's light in the full shadow of every light
const AMBIENT_VERTEX = 0.45; // and of a prop's
const AO_REACH = 0.6; // how far round a thing on the floor the floor is darker
const AO_DARK = 0.45; // how much darker right at its foot
const BLUR = 2; // texels: the soft edge of a shadow on the floor (a light is not a point)
const RAYS_PER_VERTEX = 4; // a corner is tested against its strongest lights only; the weak rest count as lit
const LIFT = 0.02; // a ray leaves a surface this far off it
const EDGE = 1e-9;

/** How much a light gives a point with this normal (both sides lit, as the shader lights them). */
function weightOf( light, x, y, z, normal ) {
	const [ dx, dy, dz ] = [ light.x - x, light.y - y, light.z - z ];
	const apart = dx * dx + dy * dy + dz * dz;
	const facing = Math.abs( normal[ 0 ] * dx + normal[ 1 ] * dy + normal[ 2 ] * dz ) / Math.sqrt( apart || 1 );
	return light.power * facing / ( 1 + apart * FALLOFF );
}

/** Whether a point is inside an occluder. */
function inside( occluder, [ x, y, z ] ) {
	if ( occluder.radius !== undefined ) {
		return y > occluder.low && y < occluder.high && ( x - occluder.x ) ** 2 + ( z - occluder.z ) ** 2 < occluder.radius ** 2;
	}
	const { min, max } = occluder;
	return x > min[ 0 ] && x < max[ 0 ] && y > min[ 1 ] && y < max[ 1 ] && z > min[ 2 ] && z < max[ 2 ];
}

/** The part [from, to] of a segment's 0..1 inside a slab low..high along one axis (start, change along it). */
function slab( range, start, change, low, high ) {
	if ( Math.abs( change ) < EDGE ) {
		return start >= low && start <= high;
	}
	const [ a, b ] = [ ( low - start ) / change, ( high - start ) / change ];
	range[ 0 ] = Math.max( range[ 0 ], Math.min( a, b ) );
	range[ 1 ] = Math.min( range[ 1 ], Math.max( a, b ) );
	return range[ 0 ] <= range[ 1 ];
}

const RANGE = [ 0, 1 ]; // reused: the rays are many

/** Whether the segment from → to passes through an occluder. */
function hits( occluder, from, to ) {
	const [ dx, dy, dz ] = [ to[ 0 ] - from[ 0 ], to[ 1 ] - from[ 1 ], to[ 2 ] - from[ 2 ] ];
	RANGE[ 0 ] = 0;
	RANGE[ 1 ] = 1;
	if ( occluder.radius === undefined ) {
		const { min, max } = occluder;
		return slab( RANGE, from[ 0 ], dx, min[ 0 ], max[ 0 ] ) && slab( RANGE, from[ 1 ], dy, min[ 1 ], max[ 1 ] ) && slab( RANGE, from[ 2 ], dz, min[ 2 ], max[ 2 ] );
	}
	// Upright cylinder: where the line is within the radius on the floor's plan, and within the height there.
	const [ ox, oz ] = [ from[ 0 ] - occluder.x, from[ 2 ] - occluder.z ];
	const a = dx * dx + dz * dz;
	const b = 2 * ( ox * dx + oz * dz );
	const c = ox * ox + oz * oz - occluder.radius ** 2;
	if ( a < EDGE ) {
		return c < 0 && slab( RANGE, from[ 1 ], dy, occluder.low, occluder.high );
	}
	const root = b * b - 4 * a * c;
	if ( root < 0 ) {
		return false;
	}
	RANGE[ 0 ] = Math.max( 0, ( -b - Math.sqrt( root ) ) / ( 2 * a ) );
	RANGE[ 1 ] = Math.min( 1, ( -b + Math.sqrt( root ) ) / ( 2 * a ) );
	return RANGE[ 0 ] <= RANGE[ 1 ] && slab( RANGE, from[ 1 ], dy, occluder.low, occluder.high );
}

/**
 * How much of the light from `from` reaches `to` past the occluders: 1 clear, 0 stopped. An occluder the ray starts
 * in is passed over (a surface of a prop lies inside the prop's box).
 *
 * @param {Object[]} occluders
 * @param {number[]} from [x, y, z]
 * @param {number[]} to [x, y, z]
 * @return {number}
 */
export function transmitted( occluders, from, to ) {
	let through = 1;
	for ( let index = 0; index < occluders.length && through > 0; index++ ) {
		const occluder = occluders[ index ];
		if ( ! inside( occluder, from ) && hits( occluder, from, to ) ) {
			through *= 1 - occluder.opacity;
		}
	}
	return through;
}

/** An occluder's corners (a cylinder's as its box's), for the floor its shadow can reach. */
function cornersOf( occluder ) {
	const [ min, max ] = occluder.radius === undefined
		? [ occluder.min, occluder.max ]
		: [ [ occluder.x - occluder.radius, occluder.low, occluder.z - occluder.radius ], [ occluder.x + occluder.radius, occluder.high, occluder.z + occluder.radius ] ];
	return [ min, max ];
}

/**
 * The texels [first column, last column, first row, last row] of a floor that the shadow of an occluder from a light
 * can fall on: its corners thrown from the light onto the floor (all of the floor if it reaches over the light).
 */
function shadowSpan( grid, light, occluder ) {
	const [ min, max ] = cornersOf( occluder );
	let [ lowX, highX, lowZ, highZ ] = [ min[ 0 ], max[ 0 ], min[ 2 ], max[ 2 ] ];
	if ( max[ 1 ] >= light.y - EDGE ) {
		[ lowX, highX, lowZ, highZ ] = [ -Infinity, Infinity, -Infinity, Infinity ];
	} else {
		for ( const x of [ min[ 0 ], max[ 0 ] ] ) {
			for ( const z of [ min[ 2 ], max[ 2 ] ] ) {
				const stretch = light.y / ( light.y - max[ 1 ] ); // the top corners throw furthest
				const [ fx, fz ] = [ light.x + ( x - light.x ) * stretch, light.z + ( z - light.z ) * stretch ];
				[ lowX, highX, lowZ, highZ ] = [ Math.min( lowX, fx ), Math.max( highX, fx ), Math.min( lowZ, fz ), Math.max( highZ, fz ) ];
			}
		}
	}
	return spanOf( grid, lowX, highX, lowZ, highZ, 1 );
}

/** The texels of a rectangle of the floor, `more` texels wider all round, kept on the floor. */
function spanOf( { room, columns, rows }, lowX, highX, lowZ, highZ, more ) {
	const column = ( x ) => Math.floor( ( x - room.minX ) / FLOOR_CELL );
	const row = ( z ) => Math.floor( ( z - room.minZ ) / FLOOR_CELL );
	const keep = ( value, most ) => Math.max( 0, Math.min( most, value ) );
	return [ keep( column( lowX ) - more, columns - 1 ), keep( column( highX ) + more, columns - 1 ), keep( row( lowZ ) - more, rows - 1 ), keep( row( highZ ) + more, rows - 1 ) ];
}

/** Multiplies `seen` (one light's, by texel) by what each occluder lets through on the way to that light. */
function castFloor( grid, seen, light, occluders ) {
	const from = [ 0, 0.01, 0 ];
	const to = [ light.x, light.y, light.z ];
	const single = [ null ];
	for ( const occluder of occluders ) {
		const [ firstColumn, lastColumn, firstRow, lastRow ] = shadowSpan( grid, light, occluder );
		single[ 0 ] = occluder;
		for ( let row = firstRow; row <= lastRow; row++ ) {
			for ( let column = firstColumn; column <= lastColumn; column++ ) {
				from[ 0 ] = grid.room.minX + ( column + 0.5 ) * FLOOR_CELL;
				from[ 2 ] = grid.room.minZ + ( row + 0.5 ) * FLOOR_CELL;
				// The floor under a thing standing on it is in its shadow (the ray would start inside it).
				const under = inside( occluder, from );
				seen[ row * grid.columns + column ] *= under ? 1 - occluder.opacity : transmitted( single, from, to );
			}
		}
	}
}

/** How far a point of the floor is from an occluder's foot (0 under it). */
function footDistance( occluder, x, z ) {
	if ( occluder.radius !== undefined ) {
		return Math.max( 0, Math.hypot( x - occluder.x, z - occluder.z ) - occluder.radius );
	}
	const dx = Math.max( occluder.min[ 0 ] - x, 0, x - occluder.max[ 0 ] );
	const dz = Math.max( occluder.min[ 2 ] - z, 0, z - occluder.max[ 2 ] );
	return Math.hypot( dx, dz );
}

/** Darkens the floor close round the foot of everything that stands on it. */
function occludeFloor( grid, value, occluders ) {
	for ( const occluder of occluders ) {
		const [ min, max ] = cornersOf( occluder );
		if ( min[ 1 ] > AO_REACH ) {
			continue; // hangs over the floor
		}
		const [ firstColumn, lastColumn, firstRow, lastRow ] = spanOf( grid, min[ 0 ] - AO_REACH, max[ 0 ] + AO_REACH, min[ 2 ] - AO_REACH, max[ 2 ] + AO_REACH, 0 );
		for ( let row = firstRow; row <= lastRow; row++ ) {
			for ( let column = firstColumn; column <= lastColumn; column++ ) {
				const near = 1 - Math.min( 1, footDistance( occluder, grid.room.minX + ( column + 0.5 ) * FLOOR_CELL, grid.room.minZ + ( row + 0.5 ) * FLOOR_CELL ) / AO_REACH );
				value[ row * grid.columns + column ] *= 1 - occluder.opacity * AO_DARK * near * near * ( 3 - 2 * near );
			}
		}
	}
}

/** A box blur of BLUR texels, along the rows then the columns: a shadow's edge is soft. */
function blur( { columns, rows }, value ) {
	const copy = new Float32Array( value.length );
	for ( const [ along, across, step, line ] of [ [ columns, rows, 1, columns ], [ rows, columns, columns, 1 ] ] ) {
		copy.set( value );
		for ( let lane = 0; lane < across; lane++ ) {
			for ( let at = 0; at < along; at++ ) {
				let [ sum, count ] = [ 0, 0 ];
				for ( let near = Math.max( 0, at - BLUR ); near <= Math.min( along - 1, at + BLUR ); near++ ) {
					sum += copy[ lane * line + near * step ];
					count++;
				}
				value[ lane * line + at * step ] = sum / count;
			}
		}
	}
}

/**
 * The brightness of a room's floor, baked from its lights past its occluders: a texel every FLOOR_CELL metres, row by
 * row from minZ, each from minX; 255 as lit as the open floor, less in shadow.
 *
 * @param {{minX: number, maxX: number, minZ: number, maxZ: number}} room
 * @param {Object[]} lights
 * @param {Object[]} occluders
 * @return {{columns: number, rows: number, data: Uint8Array}}
 */
export function bakeFloor( room, lights, occluders ) {
	if ( ! ( room.maxX > room.minX && room.maxZ > room.minZ ) ) {
		throw new RangeError( 'a floor to bake has no area' );
	}
	const grid = { room, columns: Math.ceil( ( room.maxX - room.minX ) / FLOOR_CELL - EDGE ), rows: Math.ceil( ( room.maxZ - room.minZ ) / FLOOR_CELL - EDGE ) };
	const size = grid.columns * grid.rows;
	const [ full, direct, seen ] = [ new Float32Array( size ), new Float32Array( size ), new Float32Array( size ) ];
	const up = [ 0, 1, 0 ];
	for ( const light of lights ) {
		seen.fill( 1 );
		castFloor( grid, seen, light, occluders );
		for ( let texel = 0; texel < size; texel++ ) {
			const weight = weightOf( light, room.minX + ( texel % grid.columns + 0.5 ) * FLOOR_CELL, 0, room.minZ + ( Math.floor( texel / grid.columns ) + 0.5 ) * FLOOR_CELL, up );
			full[ texel ] += weight;
			direct[ texel ] += weight * seen[ texel ];
		}
	}
	const value = new Float32Array( size );
	for ( let texel = 0; texel < size; texel++ ) {
		value[ texel ] = full[ texel ] > 0 ? 1 - ( 1 - AMBIENT ) * ( 1 - direct[ texel ] / full[ texel ] ) : 1;
	}
	occludeFloor( grid, value, occluders );
	blur( grid, value );
	return { columns: grid.columns, rows: grid.rows, data: Uint8Array.from( value, ( texel ) => Math.round( Math.max( 0, Math.min( 1, texel ) ) * 255 ) ) };
}

const STRONGEST = new Float32Array( RAYS_PER_VERTEX * 2 ); // a vertex's strongest lights: index, weight

/** Keeps a light among a vertex's RAYS_PER_VERTEX strongest (STRONGEST, weakest last). */
function rank( index, weight ) {
	for ( let place = 0; place < RAYS_PER_VERTEX; place++ ) {
		if ( weight > STRONGEST[ place * 2 + 1 ] ) {
			STRONGEST.copyWithin( place * 2 + 2, place * 2, RAYS_PER_VERTEX * 2 - 2 );
			STRONGEST[ place * 2 ] = index;
			STRONGEST[ place * 2 + 1 ] = weight;
			return;
		}
	}
}

/** The part of its lights' light that reaches one vertex (1: all of it). */
function litPart( vertices, at, lights, occluders ) {
	const [ x, y, z ] = [ vertices[ at ], vertices[ at + 1 ], vertices[ at + 2 ] ];
	const normal = [ vertices[ at + 3 ], vertices[ at + 4 ], vertices[ at + 5 ] ];
	STRONGEST.fill( 0 );
	let full = 0;
	for ( let index = 0; index < lights.length; index++ ) {
		const weight = weightOf( lights[ index ], x, y, z, normal );
		full += weight;
		rank( index, weight );
	}
	let lost = 0;
	for ( let place = 0; place < RAYS_PER_VERTEX && STRONGEST[ place * 2 + 1 ] > 0; place++ ) {
		const light = lights[ STRONGEST[ place * 2 ] ];
		// Off the surface on the light's side (its normal may face either way).
		const side = Math.sign( normal[ 0 ] * ( light.x - x ) + normal[ 1 ] * ( light.y - y ) + normal[ 2 ] * ( light.z - z ) ) || 1;
		const from = [ x + normal[ 0 ] * LIFT * side, y + normal[ 1 ] * LIFT * side, z + normal[ 2 ] * LIFT * side ];
		lost += STRONGEST[ place * 2 + 1 ] * ( 1 - transmitted( occluders, from, [ light.x, light.y, light.z ] ) );
	}
	return full > 0 ? 1 - lost / full : 1;
}

/**
 * Darkens the paint of every vertex of a room's static mesh by the shadows on it (in place): those under the top of
 * the highest occluder, but for lights, glass and the carpet (whose shadows are its map).
 *
 * @param {number[]|Float32Array} vertices STRIDE numbers a vertex (roomGeometry.js)
 * @param {Object[]} lights
 * @param {Object[]} occluders
 * @return {number} how many vertices were darkened
 */
export function bakeVertices( vertices, lights, occluders ) {
	if ( vertices.length % STRIDE !== 0 ) {
		throw new RangeError( 'the vertices to bake are not whole' );
	}
	const top = occluders.reduce( ( highest, occluder ) => Math.max( highest, cornersOf( occluder )[ 1 ][ 1 ] ), 0 );
	let darkened = 0;
	for ( let at = 0; at < vertices.length; at += STRIDE ) {
		const kind = vertices[ at + 11 ];
		if ( kind === KIND.light || kind === KIND.glass || kind === KIND.carpet || vertices[ at + 1 ] > top ) {
			continue;
		}
		const lit = litPart( vertices, at, lights, occluders );
		if ( lit < 1 ) {
			const shade = 1 - ( 1 - AMBIENT_VERTEX ) * ( 1 - lit );
			vertices[ at + 8 ] *= shade;
			vertices[ at + 9 ] *= shade;
			vertices[ at + 10 ] *= shade;
			darkened++;
		}
	}
	return darkened;
}

/**
 * The two lights the people's shadows are thrown from: of the casting ones, the strongest at a point of the floor (the
 * eye's). out = [first's index, its weight, second's index, its weight] (-1, 0 for none). The second fades out as the
 * third comes as close to it, so that its shadows do not jump from one light to another as the eye moves. Allocates nothing.
 *
 * @param {number[]} out
 * @param {Object[]} lights
 * @param {number} x
 * @param {number} z
 * @return {number[]} out
 */
export function castingLights( out, lights, x, z ) {
	let [ first, second, firstScore, secondScore, thirdScore ] = [ -1, -1, 0, 0, 0 ];
	for ( let index = 0; index < lights.length; index++ ) {
		const light = lights[ index ];
		if ( ! light.casts ) {
			continue;
		}
		const score = light.power / ( 1 + ( ( light.x - x ) ** 2 + ( light.z - z ) ** 2 ) * FALLOFF );
		if ( score > firstScore ) {
			[ second, secondScore, thirdScore ] = [ first, firstScore, secondScore ];
			[ first, firstScore ] = [ index, score ];
		} else if ( score > secondScore ) {
			[ second, secondScore, thirdScore ] = [ index, score, secondScore ];
		} else {
			thirdScore = Math.max( thirdScore, score );
		}
	}
	out[ 0 ] = first;
	out[ 1 ] = first < 0 ? 0 : 1;
	out[ 2 ] = second;
	out[ 3 ] = second < 0 ? 0 : Math.min( 1, ( secondScore - thirdScore ) / ( 0.25 * secondScore ) );
	return out;
}

/**
 * The matrix (column by column, as WebGL takes it) that draws the hall as a light hanging at `light` sees it, looking
 * straight down: a point of the floor `reach` metres from under the light is at the edge of its picture, and every
 * point on the way from the light to a spot of the floor lands where that spot does. Depth from 5 cm under the light
 * to just under the floor.
 *
 * @param {Float32Array} out 16 numbers
 * @param {{x: number, y: number, z: number}} light
 * @param {number} reach metres
 * @return {Float32Array} out
 */
export function lightMatrix( out, light, reach ) {
	if ( ! ( light.y > 0 && reach > 0 ) ) {
		throw new RangeError( 'a light casting shadows hangs over the floor and reaches somewhere' );
	}
	const [ near, far ] = [ 0.05, light.y + 0.1 ];
	const scale = light.y / reach;
	const [ depth, shift ] = [ ( far + near ) / ( far - near ), 2 * far * near / ( far - near ) ];
	// clip = (scale (x - lx), scale (z - lz), depth h - shift, h), with h = ly - y how far under the light.
	out.set( [
		scale, 0, 0, 0,
		0, 0, -depth, -1,
		0, scale, 0, 0,
		-scale * light.x, -scale * light.z, depth * light.y - shift, light.y,
	] );
	return out;
}
