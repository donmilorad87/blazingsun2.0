// Draws the hall of roulettes with plain WebGL (2, or 1 where that is all there is), no library. What a surface is
// made of comes with its vertices (KIND), and every material has a program of its own that works out only what that
// material shows (NEEDS): the walls and the carpet, most of every picture, need no gleam, no mirrored ceiling and no
// grain. A picture is drawn material by material: of each the four tables' cabinets, everybody in the hall (their
// vertices are written anew for every picture: `crowd`) and then the hall behind them, so that what is hidden is not
// shaded (the chips on the seats' terminals with the pictures: roomChips.js); then the tables' wheels, which are the roulettes' own and draw themselves into the picture (`wheels`);
// last the tables' glass domes. Between the draw calls of a material nothing is switched but a table's place and
// its strip of the atlas of pictures.
import { ATLAS, KIND, STRIDE, byMaterial, domeMesh, tableMesh } from './roomGeometry.js';
import { HALL, ROOMS, TABLE, TABLES, roomIndexAt } from './roomData.js';
import { ROOM_LAMPS, ROOM_LIGHTS, roomFloor, roomMeshes } from './roomRooms.js';
import { castingLights, lightMatrix } from './roomShadows.js';
import { GpuTimer } from './roomGpuTimer.js';
import { CHIP, CHIP_INDICES, CHIP_VERTICES, chipIndices } from './roomChips.js';
import { FIGURE_INDICES, FIGURE_MESHES, FIGURE_VERTICES } from './roomFigure.js';
import { MAX_PEOPLE } from './RoomPeople.js';

const CROWD = MAX_PEOPLE + 1; // the others and oneself

const number = ( value ) => value.toFixed( 4 ); // a number as GLSL wants it (never "6" for a float)

// What a material's program works out: the lamps' light on it (LAMPS), their gleam (SHINE),
// the lit ceiling mirrored in it (ABOVE), more of all that at a flat angle (FRESNEL), the floor's shadows: baked
// from the room's lights and thrown by the people (SHADE), its picture from the atlas (PICTURE).
const NEEDS = Object.freeze( {
	[ KIND.paint ]: [ 'LAMPS' ],
	[ KIND.wood ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL' ],
	[ KIND.brass ]: [ 'LAMPS', 'SHINE', 'ABOVE' ],
	[ KIND.carpet ]: [ 'LAMPS', 'SHADE' ],
	[ KIND.picture ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL', 'PICTURE' ],
	[ KIND.light ]: [ 'PICTURE' ],
	[ KIND.screen ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL' ],
	[ KIND.leather ]: [ 'LAMPS', 'SHINE' ],
	[ KIND.glass ]: [ 'ABOVE', 'FRESNEL' ], // no lamps: a dome seen close fills the picture, twice over (seen through)
} );
// The order the materials that hide what is behind them are drawn in: what stands in front first (the tables), the
// hall's large and far surfaces last (its walls and ceiling are paint, its floor the carpet). The glass comes after.
const OPAQUE = Object.freeze( [ KIND.picture, KIND.screen, KIND.leather, KIND.brass, KIND.wood, KIND.paint, KIND.light, KIND.carpet ] );
const ATTRIBUTES = Object.freeze( [ [ 'aPosition', 3, 0 ], [ 'aNormal', 3, 3 ], [ 'aUv', 2, 6 ], [ 'aPaint', 4, 8 ] ] ); // name, size, offset
const UNIFORMS = Object.freeze( [ 'uViewProjection', 'uPlace', 'uTurn', 'uUvShift', 'uEye', 'uAtlas', 'uFeet', 'uFeetCount', 'uHidden', 'uLamps', 'uStyle', 'uRoomBox', 'uFloor', 'uShadow', 'uCasters', 'uShadowRoom', 'uShadowTexel', 'uTaps', 'uBlob' ] );
const LAMPS = ROOM_LAMPS[ 0 ].length / 2; // lamps lighting a room
const KIND_NAMES = Object.fromEntries( Object.entries( KIND ).map( ( [ name, kind ] ) => [ kind, name ] ) ); // for the meter
const CEILING_GRID = 6; // the brass and the lacquer mirror a lit ceiling of this grid (a hint of its lights, not a picture)
// The people's shadows on the floor, from the strongest lights near the eye (roomShadows.js castingLights): each light
// draws them into a channel of one map (red the first, green the second) looking down, over this far round it.
// QUALITY by step (setShadows: the pace's step down takes the map's size, the second light and the soft edge first):
// [map size, lights, taps of the soft edge]; the last step has no map: the soft blob at everybody's feet alone.
const SHADOW_REACH = 10; // metres
const QUALITY = Object.freeze( [ [ 1024, 2, 4 ], [ 512, 1, 1 ], [ 0, 0, 0 ] ] );

const VERTEX_SHADER = `
invariant gl_Position; // the depth pass and the materials' passes put every corner on the same depth
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec4 aPaint; // red, green, blue, kind
uniform mat4 uViewProjection;
uniform vec3 uPlace; // where the shape stands
uniform vec2 uTurn; // cos, sin of how far it has turned round its axis
uniform float uUvShift; // down the atlas to the table's own pictures
varying vec3 vPosition;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPaint;
void main() {
	mat3 turn = mat3(uTurn.x, 0.0, uTurn.y, 0.0, 1.0, 0.0, -uTurn.y, 0.0, uTurn.x);
	vPosition = turn * aPosition + uPlace;
	vNormal = turn * aNormal;
	vUv = aUv.x < 0.0 ? aUv : aUv + vec2(0.0, uUvShift);
	vPaint = aPaint;
	gl_Position = uViewProjection * vec4(vPosition, 1.0);
}`;

/** The fragment shader of one material: the same lines for all, with what this one does not need left out. */
const fragmentShader = ( kind ) => `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define KIND ${ kind }
${ NEEDS[ kind ].map( ( need ) => `#define ${ need }` ).join( '\n' ) }
uniform sampler2D uAtlas;
uniform vec3 uEye;
uniform vec2 uLamps[${ LAMPS }]; // the lamps of the room being drawn, on the floor's plan (x, z)
uniform vec4 uRoomBox; // its floor: min x, min z, max x, max z
uniform float uStyle; // its carpet: the room's index
#if KIND == ${ KIND.picture }
uniform vec3 uHidden; // a terminal whose picture is not shown (where on the floor, how far round it): one's own seat's
#endif
#ifdef SHADE
uniform vec2 uFeet[${ CROWD }]; // where the people stand on the floor (x, z)
uniform float uFeetCount; // how many of them there are
uniform float uBlob; // how dark the soft shadow at their feet is (darker where no map throws theirs)
uniform sampler2D uFloor; // the room's floor baked in the shadows of what stands on it (roomShadows.js bakeFloor)
uniform sampler2D uShadow; // the people seen from the casting lights (red: the first, green: the second)
uniform vec4 uCasters[2]; // each light's x, z on the floor, 1 / how far its map reaches, how much its shadow shows
uniform vec4 uShadowRoom; // the floor they fall on (the eye's room): min x, min z, max x, max z
uniform float uShadowTexel; // a texel of the map in its uv; 0: no map
uniform float uTaps; // 4: a soft edge, 1: the map's own
// How much a light's map (caster: uCasters' of it, green: its channel) is covered at a point of the floor: the
// people between it and the light.
float covered(vec4 caster, float green, vec2 at) {
	vec2 uv = 0.5 + 0.5 * (at - caster.xy) * caster.z;
	vec2 off = abs(uv - 0.5) * 2.0;
	float shows = caster.w * (1.0 - smoothstep(0.85, 1.0, max(off.x, off.y)));
	if (shows <= 0.0) {
		return 0.0;
	}
	vec4 seen = texture2D(uShadow, uv);
	if (uTaps > 1.5) {
		float spread = uShadowTexel * 1.5;
		seen = 0.25 * (texture2D(uShadow, uv + vec2(-spread, -spread)) + texture2D(uShadow, uv + vec2(spread, -spread)) + texture2D(uShadow, uv + vec2(-spread, spread)) + texture2D(uShadow, uv + vec2(spread, spread)));
	}
	return shows * mix(seen.r, seen.g, green);
}
#endif
varying vec3 vPosition;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPaint;
float hash(vec2 point) {
	return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 point) {
	vec2 cell = floor(point);
	vec2 part = fract(point);
	part = part * part * (3.0 - 2.0 * part);
	return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), part.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), part.x), part.y);
}
// How bright the ceiling is where a ray from here meets it: its lit panels, one over every crossing of their grid.
float ceilingLight(vec3 from, vec3 ray) {
	if (ray.y < 0.03) {
		return 0.0;
	}
	vec2 hit = from.xz + ray.xz * (${ number( HALL.height ) } - from.y) / ray.y;
	if (any(lessThan(hit, uRoomBox.xy + 2.0)) || any(greaterThan(hit, uRoomBox.zw - 2.0))) {
		return 0.0;
	}
	vec2 off = abs(fract(hit / ${ number( CEILING_GRID ) } + 0.5) - 0.5) * ${ number( CEILING_GRID ) };
	return 1.0 - smoothstep(0.7, 0.9, max(off.x, off.y));
}
#if KIND == ${ KIND.carpet }
const vec3 GOLD = vec3(0.62, 0.43, 0.16);
// How much of a mark a point is in, from how far inside its edge it is (an edge softer far away, where it would flicker).
float mark(float inside, float sharp) {
	return smoothstep(-sharp, sharp, inside);
}
// The roulette room's carpet: a lattice of gold diamonds on two reds, a blue medallion in each.
vec3 rouletteCarpet(vec2 at, float sharp) {
	vec2 cell = at / 1.25;
	vec2 inCell = abs(fract(cell) - 0.5);
	float line = 1.0 - smoothstep(0.0, sharp + 0.012, abs(inCell.x + inCell.y - 0.36));
	float medallion = 1.0 - smoothstep(0.08, 0.1 + sharp, length(inCell));
	float other = mod(floor(cell.x) + floor(cell.y), 2.0);
	vec3 colour = mix(vec3(0.34, 0.035, 0.07), vec3(0.23, 0.02, 0.09), other);
	colour = mix(colour, GOLD, line * 0.7);
	colour = mix(colour, vec3(0.1, 0.09, 0.27), medallion);
	// A gold ring round each medallion and a gold star of four points round it.
	float star = mark(0.035 - min(abs(inCell.x), abs(inCell.y)) - length(inCell) * 0.18, sharp) * (1.0 - medallion) * step(length(inCell), 0.2);
	return mix(colour, GOLD, max(mark(0.012 - abs(length(inCell) - 0.1), sharp), star * 0.8));
}
// The tombola room's: deep green, a gold ring in every square and a gold diamond where four squares meet.
vec3 tombolaCarpet(vec2 at, float sharp) {
	vec2 cell = at / 1.5;
	vec2 inCell = fract(cell) - 0.5;
	vec2 corner = abs(fract(cell + 0.5) - 0.5);
	float ring = mark(0.025 - abs(length(inCell) - 0.3), sharp);
	float diamond = mark(0.13 - corner.x - corner.y, sharp);
	float other = mod(floor(cell.x) + floor(cell.y), 2.0);
	vec3 colour = mix(vec3(0.02, 0.15, 0.07), vec3(0.015, 0.11, 0.06), other);
	// Inside each ring a rosette of four ivory petals round a gold heart.
	vec2 petal = abs(inCell);
	float rosette = mark(0.04 - min(length(petal - vec2(0.1, 0.0)), length(petal - vec2(0.0, 0.1))), sharp);
	colour = mix(colour, vec3(0.55, 0.5, 0.36), rosette);
	return mix(colour, GOLD, max(max(ring * 0.85, diamond), mark(0.03 - length(inCell), sharp)));
}
// The sports room's: dark blue in mown stripes, with the white lines of a pitch: halfway lines and centre circles.
vec3 sportsCarpet(vec2 at, float sharp) {
	vec3 colour = mix(vec3(0.025, 0.05, 0.17), vec3(0.035, 0.075, 0.24), step(0.5, fract(at.x / 2.0)));
	vec2 pitch = (fract(at / vec2(12.0, 9.0)) - 0.5) * vec2(12.0, 9.0);
	float lines = max(mark(0.05 - abs(pitch.x), sharp * 4.0), mark(0.05 - abs(length(pitch) - 1.8), sharp * 4.0));
	return mix(colour, vec3(0.7, 0.76, 0.88), lines * 0.6);
}
// The card room's: aubergine and black squares, each with a gold suit: diamond, heart, spade, club. Every suit is
// measured as a distance from its edge (circles, lines), so its edge is as sharp as the others' marks.
float heartShape(vec2 point) {
	float lobes = max(0.48 - length(point - vec2(-0.4, 0.3)), 0.48 - length(point - vec2(0.4, 0.3)));
	float tip = min(0.2 - point.y, ((point.y + 1.0) * 0.85 - abs(point.x) * 1.2) / 1.47);
	return max(lobes, tip);
}
vec3 cardsCarpet(vec2 at, float sharp) {
	vec2 cell = at / 1.2;
	vec2 point = (fract(cell) - 0.5) * 4.2;
	float suit = mod(floor(cell.x) + 2.0 * floor(cell.y), 4.0);
	float stem = min(0.14 - abs(point.x) + max(0.0, -point.y - 0.9) * 0.6, min(point.y + 1.25, -point.y));
	float shape;
	if (suit < 0.5) {
		shape = (1.0 - abs(point.x) * 1.35 - abs(point.y)) / 1.68;
	} else if (suit < 1.5) {
		shape = heartShape(point);
	} else if (suit < 2.5) {
		shape = max(heartShape(point * vec2(1.0, -1.0) + vec2(0.0, 0.15)), stem);
	} else {
		float leaves = min(min(length(point - vec2(0.0, 0.45)), length(point - vec2(-0.48, -0.22))), length(point - vec2(0.48, -0.22)));
		shape = max(0.4 - leaves, stem);
	}
	float other = mod(floor(cell.x) + floor(cell.y), 2.0);
	vec3 colour = mix(vec3(0.15, 0.035, 0.19), vec3(0.03, 0.02, 0.035), other);
	// A fine gold line round every square, a gold dot at each corner.
	vec2 edge = abs(fract(cell) - 0.5);
	float frame = max(mark(0.008 - abs(max(edge.x, edge.y) - 0.5), sharp * 0.3), mark(0.05 - length(0.5 - edge), sharp * 0.3));
	return mix(colour, GOLD, max(mark(shape, sharp * 3.5), frame));
}
// The lobby's: art deco fans in rows, each shifted by half, in deep teal on black, ringed in gold.
vec3 lobbyCarpet(vec2 at, float sharp) {
	vec2 cell = at / vec2(1.4, 0.7);
	cell.x += 0.5 * mod(floor(cell.y), 2.0);
	vec2 point = (fract(cell) - vec2(0.5, 0.0)) * vec2(1.4, 0.7);
	float reach = length(point);
	float fan = mark(0.7 - reach, sharp);
	float rings = max(max(mark(0.03 - abs(reach - 0.66), sharp), mark(0.02 - abs(reach - 0.45), sharp)), mark(0.02 - abs(reach - 0.24), sharp));
	vec3 colour = mix(vec3(0.03, 0.025, 0.03), mix(vec3(0.02, 0.11, 0.12), vec3(0.04, 0.17, 0.17), reach / 0.7), fan);
	return mix(colour, GOLD, rings * fan);
}
// The secret room's: black with a gold lattice of fine diagonals and a violet diamond where they cross.
vec3 secretCarpet(vec2 at, float sharp) {
	vec2 cell = abs(fract(at / 0.9) - 0.5);
	float lattice = mark(0.025 - abs(cell.x + cell.y - 0.5), sharp);
	float diamond = mark(0.09 - cell.x - cell.y, sharp);
	vec3 colour = mix(vec3(0.025, 0.02, 0.03), vec3(0.2, 0.06, 0.3), diamond);
	// A gold fleur in each black lozenge: a small diamond in its middle, on its own lines.
	vec2 middle = abs(fract(at / 0.9 + 0.5) - 0.5);
	float fleur = max(mark(0.05 - middle.x * 1.6 - middle.y, sharp), mark(0.05 - middle.x - middle.y * 1.6, sharp));
	return mix(colour, GOLD, max(lattice, fleur));
}
// The game room's: large squares of cream and charcoal, as on a chessboard, each bordered by a thin gold line.
vec3 gamesCarpet(vec2 at, float sharp) {
	vec2 cell = at / 1.6;
	vec2 edge = abs(fract(cell) - 0.5);
	float line = mark(0.012 - abs(max(edge.x, edge.y) - 0.47), sharp);
	float other = mod(floor(cell.x) + floor(cell.y), 2.0);
	vec3 colour = mix(vec3(0.42, 0.36, 0.26), vec3(0.06, 0.055, 0.05), other);
	// An oxblood lozenge with a gold edge in the middle of every square.
	float lozenge = 0.16 - edge.x - edge.y;
	colour = mix(colour, vec3(0.3, 0.05, 0.04), mark(lozenge, sharp));
	return mix(colour, GOLD, max(line, mark(0.012 - abs(lozenge), sharp)));
}
// The border round every room, inside its walls: a band of the room's dark ground between two gold lines,
// a chain of lozenges in its accent colour along it, each with a gold edge and a gold heart; its weight how
// much of the border a point is.
vec3 border(vec2 at, float sharp, vec3 ground, vec3 accent, out float weight) {
	vec2 fromWall = min(at - uRoomBox.xy, uRoomBox.zw - at);
	float across = min(fromWall.x, fromWall.y) - 0.85; // from the band's middle: 0.35 to 1.35 m from the room's edge
	float along = fromWall.x < fromWall.y ? at.y : at.x;
	weight = mark(0.5 - abs(across), sharp);
	float step_ = abs(fract(along / 0.9) - 0.5) * 0.9;
	float lozenge = 0.3 - step_ - abs(across) * 0.9;
	vec3 colour = mix(ground, accent, mark(lozenge, sharp));
	float gold = max(max(mark(0.02 - abs(abs(across) - 0.44), sharp), mark(0.012 - abs(lozenge), sharp)), mark(0.04 - length(vec2(step_, across)), sharp));
	return mix(colour, GOLD, gold);
}
// The room's own carpet, with its border and a weave seen close by.
vec3 carpet(vec2 at, float far) {
	float sharp = 0.012 + far * 0.004;
	vec3 colour;
	float weight;
	vec3 edge;
	if (uStyle < 0.5) {
		colour = rouletteCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.06, 0.012, 0.03), vec3(0.1, 0.09, 0.27), weight);
	} else if (uStyle < 1.5) {
		colour = tombolaCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.012, 0.05, 0.025), vec3(0.35, 0.03, 0.05), weight);
	} else if (uStyle < 2.5) {
		colour = sportsCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.01, 0.015, 0.06), vec3(0.45, 0.48, 0.55), weight);
	} else if (uStyle < 3.5) {
		colour = cardsCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.02, 0.01, 0.02), vec3(0.32, 0.03, 0.06), weight);
	} else if (uStyle < 4.5) {
		colour = lobbyCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.015, 0.06, 0.065), vec3(0.03, 0.025, 0.03), weight);
	} else if (uStyle < 6.5) {
		colour = secretCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.1, 0.025, 0.14), vec3(0.02, 0.015, 0.02), weight);
	} else {
		colour = gamesCarpet(at, sharp);
		edge = border(at, sharp, vec3(0.04, 0.035, 0.03), vec3(0.3, 0.05, 0.04), weight);
	}
	colour = mix(colour, edge, weight);
	return colour * (0.82 + 0.36 * noise(at * 90.0) * exp(-far * 0.15));
}
#endif
void main() {
	vec3 toEye = uEye - vPosition;
	float far = length(toEye);
	float alpha = 1.0;
	vec3 colour;
#ifdef PICTURE
	vec3 picture = mix(vec3(1.0), texture2D(uAtlas, max(vUv, 0.0)).rgb, step(0.0, vUv.x));
#endif
#if KIND == ${ KIND.light }
	colour = vPaint.rgb * picture * 1.12;
#else
	vec3 normal = normalize(vNormal);
	toEye /= far;
	if (dot(normal, toEye) < 0.0) {
		normal = -normal; // every surface is lit on the side it is seen from
	}
#ifdef ABOVE
	vec3 mirrored = reflect(-toEye, normal);
	float above = ceilingLight(vPosition, mirrored);
#endif
#ifdef FRESNEL
	float fresnel = pow(1.0 - max(dot(normal, toEye), 0.0), 4.0);
#endif
	// A lamp hangs over every table (the lit underside of its sign); the lit ceiling fills the hall.
	float lamps = 0.0;
	float shine = 0.0;
	float shade = 1.0;
#if defined(LAMPS) || defined(SHINE)
	for (int lamp = 0; lamp < ${ LAMPS }; lamp++) {
		vec3 toLamp = vec3(uLamps[lamp].x, ${ number( TABLE.signY ) }, uLamps[lamp].y) - vPosition;
		float apart = dot(toLamp, toLamp);
		toLamp *= inversesqrt(apart);
		float reach = 1.0 / (1.0 + apart * 0.08);
#ifdef LAMPS
		lamps += max(dot(normal, toLamp), 0.0) * reach;
#endif
#ifdef SHINE
		float towards = max(dot(normal, normalize(toLamp + toEye)), 0.0);
		shine += pow(towards, 70.0) * reach;
#endif
	}
#endif
#ifdef SHADE
	// The shadows of what stands still, from every light of the room, baked into the floor's map.
	shade = texture2D(uFloor, (vPosition.xz - uRoomBox.xy) / (uRoomBox.zw - uRoomBox.xy)).r;
	// The people's shadows from the casting lights, on the floor of the eye's room.
	if (uShadowTexel > 0.0 && all(greaterThanEqual(vPosition.xz, uShadowRoom.xy)) && all(lessThanEqual(vPosition.xz, uShadowRoom.zw))) {
		shade *= (1.0 - 0.55 * covered(uCasters[0], 0.0, vPosition.xz)) * (1.0 - 0.55 * covered(uCasters[1], 1.0, vPosition.xz));
	}
	// And a soft one at everybody's feet: where they stand on the carpet.
	for (int person = 0; person < ${ CROWD }; person++) {
		if (float(person) >= uFeetCount) {
			break;
		}
		shade *= mix(uBlob, 1.0, smoothstep(0.08, 0.62, distance(vPosition.xz, uFeet[person])));
	}
#endif
	vec3 light = vec3(0.27, 0.23, 0.21) + vec3(1.0, 0.9, 0.74) * lamps * 1.55 + vec3(0.85, 0.8, 0.76) * (0.5 + 0.5 * normal.y) * 0.6;
	colour = vPaint.rgb * light;
#if KIND == ${ KIND.glass }
	// Clear glass: seen through, but for what it mirrors (most at its edge) (no lamps: it is cheap where a dome fills the picture).
	float glint = fresnel * 0.45 + above * (0.2 + fresnel);
	alpha = clamp(0.08 + glint, 0.0, 0.95);
	colour = vec3(0.92, 0.96, 1.0) * (0.3 + glint);
#elif KIND == ${ KIND.leather }
	colour *= 0.85 + 0.3 * noise(vPosition.xz * 140.0 + vPosition.y * 90.0);
	colour += vec3(0.9, 0.85, 0.8) * shine * 0.35;
#elif KIND == ${ KIND.screen }
	// Black glass: its own faint glow, and the ceiling in it.
	colour = vPaint.rgb * (0.6 + 0.4 * light) + vec3(0.95, 0.9, 0.85) * (above * (0.1 + fresnel) + shine * 0.7) + fresnel * 0.05;
#elif KIND == ${ KIND.picture }
	picture = mix(picture, vec3(0.02), step(distance(vPosition.xz, uHidden.xy), uHidden.z)); // the roulette's own table lies there
	colour = picture * (0.25 + 0.75 * light) + vec3(1.0, 0.95, 0.85) * (shine * 0.3 + above * fresnel * 0.5);
#elif KIND == ${ KIND.carpet }
	colour = carpet(vPosition.xz, far) * light * shade;
#elif KIND == ${ KIND.brass }
	// Polished brass mirrors the hall: the dark of it, the glow towards the ceiling and the ceiling's lit panels.
	vec3 hall = vec3(0.2, 0.16, 0.12) + vec3(0.3) * smoothstep(-0.4, 0.7, mirrored.y) + vec3(1.5) * above;
	colour = vPaint.rgb * hall * (0.55 + 0.45 * light) + vec3(1.0, 0.9, 0.7) * shine * 1.4;
#elif KIND == ${ KIND.wood }
	// Lacquered wood: a grain along the piece, a gleam, and a little of the ceiling in the lacquer.
	float grain = noise(vec2(dot(vPosition, vec3(37.0, 53.0, 41.0)), dot(vPosition, vec3(2.3, -1.7, 2.9))));
	float bands = noise(vec2(dot(vPosition, vec3(5.0, 7.0, 6.0)), dot(vPosition, vec3(0.7, 0.4, -0.6))));
	colour *= 0.7 + 0.3 * grain + 0.25 * bands;
	colour += vec3(1.0, 0.92, 0.8) * (shine * 0.5 + above * (0.03 + fresnel * 0.3));
#endif
#endif
	// The far end of the hall sinks into its dusk.
	colour = mix(colour, vec3(0.05, 0.03, 0.03), 1.0 - exp(-far * 0.007));
	gl_FragColor = vec4(colour * alpha, alpha);
}`;

const SOLID = [ 0, 0 ]; // a shape's opaque indices: written anew by solid(), nothing allocated while drawing

/**
 * All of a shape's indices but its glass: its runs are sorted by KIND and the glass is the last, so they are the
 * indices from the first up to where the glass begins.
 */
function solid( { runs } ) {
	SOLID[ 1 ] = 0;
	for ( const kind in runs ) {
		if ( Number( kind ) !== KIND.glass ) {
			SOLID[ 1 ] += runs[ kind ][ 1 ];
		}
	}
	return SOLID;
}

/** No WebGL in this browser (or it is switched off): the page says so instead of drawing. */
export class NoWebGLError extends Error {}

export class RoomRenderer {
	/**
	 * @param {HTMLCanvasElement} canvas
	 * @param {HTMLCanvasElement} atlas the pictures (roomTextures.js)
	 */
	constructor( canvas, atlas ) {
		const options = { antialias: true, alpha: false };
		const gl = canvas.getContext( 'webgl2', options ) || canvas.getContext( 'webgl', options );
		if ( ! gl ) {
			throw new NoWebGLError( 'WebGL is not available' );
		}
		this.gl = gl;
		this.canvas = canvas;
		this.programs = this.#programs(); // by KIND
		this.uniforms = null; // of the program in use
		this.bound = null; // the shape whose buffers are bound
		this.draws = 0; // how many draw calls the last picture took (the frame meter shows it)
		this.wide = gl instanceof ( globalThis.WebGL2RenderingContext ?? class {} ) || Boolean( gl.getExtension( 'OES_element_index_uint' ) );
		this.shapes = { table: this.#shape( tableMesh() ), dome: this.#shape( domeMesh() ) };
		this.rooms = roomMeshes().map( ( mesh ) => this.#shape( mesh ) ); // each room's static shapes, merged: by ROOMS' order
		this.seen = ROOMS.map( () => true ); // the rooms this picture shows (render)
		this.order = new Int8Array( ROOMS.length ); // in the order they are drawn: the eye's room first
		// Everybody's vertices: whoever places the people writes them here (roomFigure's poseFigure) before a picture.
		this.crowd = new Float32Array( CROWD * FIGURE_VERTICES * STRIDE );
		this.feet = new Float32Array( CROWD * 2 ); // and where each of them stands (x, z), for the shadow on the carpet
		this.feetCount = 0;
		this.hidden = new Float32Array( 3 ); // the terminal whose picture is not shown (hide)
		this.shapes.crowd = this.#crowd();
		// The stacks of chips on the seats' terminals: whoever knows the chips writes them here (roomChips's writeChip), then setChips.
		this.chips = new Float32Array( CHIP.capacity * CHIP_VERTICES * STRIDE );
		this.shapes.chips = this.#chips();
		this.chipsPainted = false; // whether the atlas has the chips' pictures (paintChips)
		this.shapes.games = null; // the live games on the game room's tables (setGames), drawn with that room
		this.gamesRoom = ROOMS.findIndex( ( { key } ) => key === 'games' );
		this.second = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
		// Drawn in software (no graphics card, as in the tests), the corners cost more than the pixels: no depth pass.
		this.software = /swiftshader|llvmpipe|software/i.test( gl.getParameter( gl.getExtension( 'WEBGL_debug_renderer_info' )?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER ) );
		// How many rooms a picture may draw, the eye's first: drawn in software only the eye's own (through a door the
		// next room stays dark), so that the weakest machines, and the tests' browsers, keep their pace.
		this.roomsDrawn = this.software ? 1 : ROOMS.length;
		this.off = new Set(); // what is left out of every picture (switchOff): the meter's ?off=, to find what costs
		ATTRIBUTES.forEach( ( _, location ) => gl.enableVertexAttribArray( location ) );
		this.atlas = this.#texture( atlas );
		// Each room's floor in the shadows of what stands in it, baked once (roomShadows.js); the people's shadow map.
		this.floors = ROOMS.map( ( room ) => this.#floorTexture( roomFloor( room ) ) );
		this.shadow = { texture: gl.createTexture(), buffer: gl.createFramebuffer(), size: 0, quality: 0, matrix: new Float32Array( 16 ), casters: new Float32Array( 8 ), lights: [ -1, 0, -1, 0 ], room: new Float32Array( 4 ), drawn: false };
		this.setShadows( 0 );
		gl.enable( gl.DEPTH_TEST );
		gl.blendFunc( gl.ONE, gl.ONE_MINUS_SRC_ALPHA ); // the glass, drawn last, comes with its colour already faded
		gl.clearColor( 0.05, 0.03, 0.03, 1 );
	}

	/**
	 * Leaves parts out of every picture, to measure what they cost: materials by their name in KIND (glass, light,
	 * wood…), `depth` (the depth pass) and `shadows` (the people's shadow map). Unknown names are passed over.
	 *
	 * @param {string[]} names
	 * @return {string[]} the names it took
	 */
	switchOff( names ) {
		const taken = names.filter( ( name ) => name === 'depth' || name === 'shadows' || Object.hasOwn( KIND, name ) );
		taken.forEach( ( name ) => this.off.add( Object.hasOwn( KIND, name ) ? KIND[ name ] : name ) );
		return taken;
	}

	/**
	 * One picture of the hall.
	 *
	 * @param {Float32Array} viewProjection the camera's matrix
	 * @param {number[]} eye where the camera is
	 * @param {number} [people] how many people are written into `crowd`
	 * @param {{draw: function(Float32Array, number[]): void}[]} [wheels] the tables' wheels: each draws itself into the
	 *   picture with this context (its own program, buffers and textures; the hall's are bound again after it)
	 * @param {boolean[]} [seen] which rooms (by ROOMS' order) the picture shows (roomData's roomsSeen); all by default
	 */
	render( viewProjection, eye, people = 0, wheels = [], seen = null ) {
		const { gl, canvas, order } = this;
		this.seen = seen ?? this.seen;
		// The eye's room first: what is near hides what is far, and the far is not shaded then.
		const here = Math.max( 0, roomIndexAt( eye[ 0 ], eye[ 2 ] ) );
		for ( let index = 0; index < ROOMS.length; index++ ) {
			order[ index ] = index === 0 ? here : ( index <= here ? index - 1 : index );
		}
		this.#own(); // a wheel may have used the context since the last picture (its board, its chips)
		gl.viewport( 0, 0, canvas.width, canvas.height );
		gl.clear( gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT );
		this.draws = 0;
		this.feetCount = Math.min( people, CROWD );
		this.#people( this.feetCount );
		const { timer } = this; // the card's time of each part, for the meter (?fps), where it can be read
		timer?.begin( 'shadows' );
		this.#shadows( here, eye );
		timer?.end();
		// The depth of everything opaque first, with no colour: then each pixel is shaded once, by what is seen there
		// (the rooms are filled with large surfaces that hide each other: ceilings in tiers, walls, the room behind a door).
		if ( ! this.software && ! this.off.has( 'depth' ) ) {
			timer?.begin( 'depth' );
			gl.colorMask( false, false, false, false );
			this.#depths( viewProjection );
			gl.colorMask( true, true, true, true );
			gl.depthFunc( gl.LEQUAL );
			timer?.end();
		}
		for ( let index = 0; index < OPAQUE.length; index++ ) {
			if ( ! this.off.has( OPAQUE[ index ] ) ) {
				timer?.begin( KIND_NAMES[ OPAQUE[ index ] ] );
				this.#material( OPAQUE[ index ], viewProjection, eye );
				timer?.end();
			}
		}
		gl.depthFunc( gl.LESS );
		gl.enable( gl.BLEND ); // a wheel's colours come faded too, where it is seen through
		timer?.begin( 'wheels' );
		for ( let index = 0; index < wheels.length; index++ ) {
			wheels[ index ].draw( viewProjection, eye );
		}
		timer?.end();
		this.#own();
		gl.depthMask( false );
		if ( ! this.off.has( KIND.glass ) ) {
			timer?.begin( 'glass' );
			this.#material( KIND.glass, viewProjection, eye );
			timer?.end();
		}
		gl.depthMask( true );
		gl.disable( gl.BLEND );
		timer?.finish();
	}

	/**
	 * How the people's shadows are drawn (QUALITY): 0 the finest, the last step none (the blob at their feet alone).
	 * The pace's step down sets it (RoomApp), the map's size and the second light going first.
	 *
	 * @param {number} step
	 */
	setShadows( step ) {
		const { gl, shadow } = this;
		shadow.quality = Math.max( 0, Math.min( QUALITY.length - 1, Math.round( step ) || 0 ) );
		const [ size ] = QUALITY[ shadow.quality ];
		if ( size === 0 || size === shadow.size ) {
			return;
		}
		shadow.size = size;
		gl.bindTexture( gl.TEXTURE_2D, shadow.texture );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
		gl.bindFramebuffer( gl.FRAMEBUFFER, shadow.buffer );
		gl.framebufferTexture2D( gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadow.texture, 0 );
		if ( gl.checkFramebufferStatus( gl.FRAMEBUFFER ) !== gl.FRAMEBUFFER_COMPLETE ) {
			console.warn( '[Roulette room] no map for the people\'s shadows here: their blobs alone' );
			shadow.quality = QUALITY.length - 1;
		}
		gl.bindFramebuffer( gl.FRAMEBUFFER, null );
		gl.bindTexture( gl.TEXTURE_2D, this.atlas );
	}

	/**
	 * Times every part of the pictures on the graphics card from now on (the meter's line: gpuLine()).
	 *
	 * @return {boolean} whether this card's time can be read
	 */
	timeParts() {
		this.timer = GpuTimer.create( this.gl );
		return this.timer !== null;
	}

	/** The card's time of the last window of pictures, by part ('' before one is measured or without timeParts()). */
	gpuLine() {
		return this.timer?.reading ?? '';
	}

	/**
	 * The picture of a table's terminals is the roulette's own betting table (its game's canvas, once it has drawn
	 * it): that part of the canvas is drawn into the table's strip of the atlas.
	 *
	 * @param {number} strip the table's index
	 * @param {HTMLCanvasElement} image
	 * @param {number[]} from [x, y, width, height] of the image
	 */
	paintLayout( strip, image, from ) {
		const { gl } = this;
		const [ x, y, width, height ] = ATLAS.layout;
		const canvas = Object.assign( document.createElement( 'canvas' ), { width, height } );
		const context = canvas.getContext( '2d' );
		if ( ! context || ! ( strip >= 0 && strip < TABLES.length ) ) {
			console.warn( '[Roulette room] the terminals keep their painted layout: no 2D canvas or no such table', strip );
			return;
		}
		context.fillStyle = '#062a10'; // the felt, where the canvas is see-through
		context.fillRect( 0, 0, width, height );
		context.drawImage( image, ...from, 0, 0, width, height );
		gl.bindTexture( gl.TEXTURE_2D, this.atlas );
		gl.texSubImage2D( gl.TEXTURE_2D, 0, x, y + strip * ATLAS.strip, gl.RGBA, gl.UNSIGNED_BYTE, canvas );
		gl.generateMipmap( gl.TEXTURE_2D );
	}

	/**
	 * The pictures of the chips, painted by the roulette's game as it paints them, into the first strip of the atlas
	 * (ATLAS.chips), once.
	 *
	 * @param {number[]} values the chips' worths, in the order of their pictures
	 * @param {function(CanvasRenderingContext2D, number, number, number, number): void} paint (context, x, y, radius, worth)
	 */
	paintChips( values, paint ) {
		const { gl } = this;
		if ( this.chipsPainted ) {
			return;
		}
		const [ x, y, cell, columns ] = ATLAS.chips;
		const canvas = Object.assign( document.createElement( 'canvas' ), { width: cell * columns, height: cell * Math.ceil( values.length / columns ) } );
		const context = canvas.getContext( '2d' );
		if ( ! context ) {
			console.warn( '[Roulette room] the chips on the terminals have no pictures: no 2D canvas' );
			return;
		}
		context.fillStyle = '#062a10'; // the felt, which the chip's rim blends into from afar
		context.fillRect( 0, 0, canvas.width, canvas.height );
		values.forEach( ( value, index ) => paint( context, ( index % columns + 0.5 ) * cell, ( Math.floor( index / columns ) + 0.5 ) * cell, cell * CHIP.painted, value ) );
		gl.bindTexture( gl.TEXTURE_2D, this.atlas );
		gl.texSubImage2D( gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, canvas );
		gl.generateMipmap( gl.TEXTURE_2D );
		this.chipsPainted = true;
	}

	/**
	 * The live games on the game room's tables (roomGameTables.js: a mesh of roomGeometry's format), in place of
	 * the ones before; an empty mesh leaves the tables bare. Made anew only when a game changes.
	 */
	setGames( mesh ) {
		const { gl, shapes } = this;
		if ( shapes.games ) {
			gl.deleteBuffer( shapes.games.vertices );
			gl.deleteBuffer( shapes.games.indices );
			this.bound = null;
		}
		shapes.games = mesh.indices.length > 0 ? this.#shape( mesh ) : null;
	}

	/**
	 * The first `count` stacks written into `chips` are the ones on the terminals now (0: none, and no draw call).
	 *
	 * @param {number} count
	 */
	setChips( count ) {
		const { gl, shapes, chips } = this;
		const stacks = Math.max( 0, Math.min( count, CHIP.capacity ) );
		shapes.chips.runs[ KIND.picture ][ 1 ] = stacks * CHIP_INDICES;
		if ( stacks === 0 ) {
			return;
		}
		this.bound = null; // the chips' buffer is bound now
		gl.bindBuffer( gl.ARRAY_BUFFER, shapes.chips.vertices );
		if ( this.second ) {
			gl.bufferSubData( gl.ARRAY_BUFFER, 0, chips, 0, stacks * CHIP_VERTICES * STRIDE );
		} else {
			gl.bufferSubData( gl.ARRAY_BUFFER, 0, chips.subarray( 0, stacks * CHIP_VERTICES * STRIDE ) );
		}
	}

	/**
	 * The picture of the terminal round this point of the floor is not shown (one's own: the roulette's own table lies
	 * over it, also turned); null shows every one.
	 *
	 * @param {number[]|null} at [x, z, how far round it]
	 */
	hide( at ) {
		this.hidden.set( at ?? [ 0, 0, 0 ] );
	}

	/**
	 * The people seen from the casting lights of the eye's room, each light into its channel of the shadow map: what
	 * the carpet's program darkens the floor by (shadow.drawn). Nothing is drawn without people or a map.
	 * shortcut: seen from one's own eyes one's figure is written headless (RoomPlayer), and so is its shadow; pose a
	 * second, whole copy for the map if that is ever noticed.
	 */
	#shadows( here, eye ) {
		const { gl, shadow, shapes } = this;
		const [ size, lights ] = QUALITY[ shadow.quality ];
		shadow.drawn = size > 0 && this.feetCount > 0 && ! this.off.has( 'shadows' );
		if ( ! shadow.drawn ) {
			return;
		}
		const room = ROOMS[ here ];
		shadow.room.set( [ room.minX, room.minZ, room.maxX, room.maxZ ] );
		castingLights( shadow.lights, ROOM_LIGHTS[ here ], eye[ 0 ], eye[ 2 ] );
		gl.bindFramebuffer( gl.FRAMEBUFFER, shadow.buffer );
		gl.viewport( 0, 0, size, size );
		gl.clearColor( 0, 0, 0, 0 );
		gl.clear( gl.COLOR_BUFFER_BIT );
		gl.disable( gl.DEPTH_TEST );
		gl.useProgram( this.programs.shadow.program );
		this.uniforms = this.programs.shadow.uniforms;
		for ( let caster = 0; caster < 2; caster++ ) {
			const [ index, weight ] = [ shadow.lights[ caster * 2 ], caster < lights ? shadow.lights[ caster * 2 + 1 ] : 0 ];
			shadow.casters.fill( 0, caster * 4, caster * 4 + 4 );
			if ( index < 0 || weight <= 0 ) {
				continue;
			}
			const light = ROOM_LIGHTS[ here ][ index ];
			shadow.casters.set( [ light.x, light.z, 1 / SHADOW_REACH, weight ], caster * 4 );
			gl.colorMask( caster === 0, caster === 1, false, false );
			gl.uniformMatrix4fv( this.uniforms.uViewProjection, false, lightMatrix( shadow.matrix, light, SHADOW_REACH ) );
			this.#draw( shapes.crowd, shapes.crowd.runs[ KIND.paint ], 0, 0, 0, 0 );
		}
		gl.colorMask( true, true, true, true );
		gl.enable( gl.DEPTH_TEST );
		gl.clearColor( 0.05, 0.03, 0.03, 1 );
		gl.bindFramebuffer( gl.FRAMEBUFFER, null );
		gl.viewport( 0, 0, this.canvas.width, this.canvas.height );
	}

	/** The hall's own picture and buffers are the context's again (after a wheel used it). */
	#own() {
		const { gl } = this;
		this.bound = null;
		gl.bindTexture( gl.TEXTURE_2D, this.atlas );
		ATTRIBUTES.forEach( ( _, location ) => gl.enableVertexAttribArray( location ) );
	}

	/** Everything of one material, with its program: the tables' parts, the people, and the hall behind them last. */
	#material( kind, viewProjection, eye ) {
		const { gl, shapes } = this;
		gl.useProgram( this.programs[ kind ].program );
		this.uniforms = this.programs[ kind ].uniforms;
		gl.uniformMatrix4fv( this.uniforms.uViewProjection, false, viewProjection );
		gl.uniform3f( this.uniforms.uEye, eye[ 0 ], eye[ 1 ], eye[ 2 ] );
		if ( kind === KIND.carpet ) {
			const { shadow } = this;
			gl.uniform2fv( this.uniforms.uFeet, this.feet );
			gl.uniform1f( this.uniforms.uFeetCount, this.feetCount );
			gl.uniform1f( this.uniforms.uBlob, shadow.drawn ? 0.6 : 0.3 );
			gl.uniform1f( this.uniforms.uShadowTexel, shadow.drawn ? 1 / shadow.size : 0 );
			gl.uniform1f( this.uniforms.uTaps, QUALITY[ shadow.quality ][ 2 ] );
			gl.uniform4fv( this.uniforms.uCasters, shadow.casters );
			gl.uniform4fv( this.uniforms.uShadowRoom, shadow.room );
			gl.activeTexture( gl.TEXTURE2 );
			gl.bindTexture( gl.TEXTURE_2D, shadow.texture );
			gl.activeTexture( gl.TEXTURE0 );
		} else if ( kind === KIND.picture ) {
			gl.uniform3fv( this.uniforms.uHidden, this.hidden );
		}
		// Room by room, the eye's first; everybody (wherever they are) after the eye's room, lit as it is.
		for ( let place = 0; place < this.roomsDrawn; place++ ) {
			const room = this.order[ place ];
			if ( ! this.seen[ room ] ) {
				continue;
			}
			this.#light( room );
			if ( room === 0 ) {
				// Shape by shape, not table by table: a shape's buffers are bound once for its four places.
				for ( let index = 0; index < TABLES.length; index++ ) {
					this.#draw( shapes.table, shapes.table.runs[ kind ], TABLES[ index ].x, TABLES[ index ].z, 0, index );
				}
				// A dome's glass only from outside (its inside faces away): a dome seen close is shaded once, not twice.
				gl.enable( gl.CULL_FACE );
				for ( let index = 0; index < TABLES.length; index++ ) {
					this.#draw( shapes.dome, shapes.dome.runs[ kind ], TABLES[ index ].x, TABLES[ index ].z, 0, index );
				}
				gl.disable( gl.CULL_FACE );
				this.#draw( shapes.chips, shapes.chips.runs[ kind ], 0, 0, 0, 0 );
			}
			if ( room === this.gamesRoom && shapes.games ) {
				this.#draw( shapes.games, shapes.games.runs[ kind ], 0, 0, 0, 0 );
			}
			if ( place === 0 ) {
				this.#draw( shapes.crowd, shapes.crowd.runs[ kind ], 0, 0, 0, 0 );
			}
			this.#draw( this.rooms[ room ], this.rooms[ room ].runs[ kind ], 0, 0, 0, 0 );
		}
	}

	/** The depth pass: every room shape the picture shows, each in one call (all its materials but the glass). */
	#depths( viewProjection ) {
		const { gl } = this;
		gl.useProgram( this.programs.depth.program );
		this.uniforms = this.programs.depth.uniforms;
		gl.uniformMatrix4fv( this.uniforms.uViewProjection, false, viewProjection );
		// Only the rooms' own shapes, whose large surfaces hide each other; a table seen close fills the picture with
		// little hidden behind it, and its depth would cost more than it saves.
		for ( let place = 0; place < this.roomsDrawn; place++ ) {
			const room = this.order[ place ];
			if ( this.seen[ room ] ) {
				this.#draw( this.rooms[ room ], solid( this.rooms[ room ] ), 0, 0, 0, 0 );
			}
		}
	}

	/** The lamps, floor and carpet of a room, for the program in use. */
	#light( room ) {
		const { gl, uniforms } = this;
		const { minX, minZ, maxX, maxZ } = ROOMS[ room ];
		gl.uniform2fv( uniforms.uLamps, ROOM_LAMPS[ room ] );
		gl.uniform4f( uniforms.uRoomBox, minX, minZ, maxX, maxZ );
		gl.uniform1f( uniforms.uStyle, room );
		if ( uniforms.uFloor ) {
			gl.activeTexture( gl.TEXTURE1 );
			gl.bindTexture( gl.TEXTURE_2D, this.floors[ room ] );
			gl.activeTexture( gl.TEXTURE0 );
		}
	}

	/** A run of a shape's indices ([first, how many]: a material's, or none), at its place, with the program in use. */
	#draw( shape, run, x, z, turn, strip ) {
		if ( ! run || run[ 1 ] === 0 ) {
			return;
		}
		const { gl, uniforms } = this;
		gl.uniform3f( uniforms.uPlace, x, 0, z );
		gl.uniform2f( uniforms.uTurn, Math.cos( turn ), Math.sin( turn ) );
		gl.uniform1f( uniforms.uUvShift, strip * ATLAS.strip / ATLAS.size );
		if ( this.bound !== shape ) {
			this.bound = shape;
			gl.bindBuffer( gl.ARRAY_BUFFER, shape.vertices );
			gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, shape.indices );
			for ( let location = 0; location < ATTRIBUTES.length; location++ ) {
				gl.vertexAttribPointer( location, ATTRIBUTES[ location ][ 1 ], gl.FLOAT, false, STRIDE * 4, ATTRIBUTES[ location ][ 2 ] * 4 );
			}
		}
		gl.drawElements( gl.TRIANGLES, run[ 1 ], shape.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, run[ 0 ] * ( shape.wide ? 4 : 2 ) );
		this.draws++;
	}

	/** Sends the people's vertices of this picture; they are drawn with the paint, which is all they are made of. */
	#people( count ) {
		const { gl, shapes, crowd } = this;
		shapes.crowd.runs[ KIND.paint ][ 1 ] = count * FIGURE_INDICES;
		if ( count === 0 ) {
			return;
		}
		gl.bindBuffer( gl.ARRAY_BUFFER, shapes.crowd.vertices );
		if ( this.second ) {
			gl.bufferSubData( gl.ARRAY_BUFFER, 0, crowd, 0, count * FIGURE_VERTICES * STRIDE );
		} else {
			gl.bufferSubData( gl.ARRAY_BUFFER, 0, crowd ); // WebGL 1 sends an array whole
		}
	}

	/** Room for everybody's vertices, and the figure's indices once for each of them. */
	#crowd() {
		const { gl } = this;
		const indices = new Uint16Array( CROWD * FIGURE_INDICES );
		for ( let person = 0; person < CROWD; person++ ) {
			for ( let index = 0; index < FIGURE_INDICES; index++ ) {
				indices[ person * FIGURE_INDICES + index ] = person * FIGURE_VERTICES + FIGURE_MESHES.male.indices[ index ];
			}
		}
		const buffers = { vertices: gl.createBuffer(), indices: gl.createBuffer(), runs: { [ KIND.paint ]: [ 0, 0 ] } };
		gl.bindBuffer( gl.ARRAY_BUFFER, buffers.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, this.crowd, gl.DYNAMIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, buffers.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW );
		return buffers;
	}

	/** Room for the stacks' vertices, and their indices once. */
	#chips() {
		const { gl } = this;
		const buffers = { vertices: gl.createBuffer(), indices: gl.createBuffer(), runs: { [ KIND.picture ]: [ 0, 0 ] } };
		gl.bindBuffer( gl.ARRAY_BUFFER, buffers.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, this.chips, gl.DYNAMIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, buffers.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, chipIndices( CHIP.capacity ), gl.STATIC_DRAW );
		return buffers;
	}

	#shape( mesh ) {
		const { gl } = this;
		const { vertices } = mesh;
		// A room with all its furniture may need more than 16-bit indices reach: 32-bit ones, where there are.
		const wide = vertices.length / STRIDE > 65536;
		if ( wide && ! this.wide ) {
			throw new Error( 'a shape of the hall has more vertices than 16-bit indices reach' );
		}
		const { indices, runs } = byMaterial( mesh );
		const buffers = { vertices: gl.createBuffer(), indices: gl.createBuffer(), runs, wide };
		gl.bindBuffer( gl.ARRAY_BUFFER, buffers.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( vertices ), gl.STATIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, buffers.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, wide ? new Uint32Array( indices ) : new Uint16Array( indices ), gl.STATIC_DRAW );
		return buffers;
	}

	#texture( atlas ) {
		const { gl } = this;
		const texture = gl.createTexture();
		gl.bindTexture( gl.TEXTURE_2D, texture );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR );
		gl.generateMipmap( gl.TEXTURE_2D ); // the atlas is a power of two wide, so WebGL 1 has mipmaps too
		// The terminals are seen at a flat angle: sharper with anisotropic filtering, where there is any.
		const sharper = gl.getExtension( 'EXT_texture_filter_anisotropic' );
		if ( sharper ) {
			gl.texParameterf( gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min( 8, gl.getParameter( sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT ) ) );
		}
		return texture;
	}

	/** A floor's baked brightness as a texture of one channel, smoothed between its texels. */
	#floorTexture( { columns, rows, data } ) {
		const { gl } = this;
		const texture = gl.createTexture();
		gl.bindTexture( gl.TEXTURE_2D, texture );
		gl.pixelStorei( gl.UNPACK_ALIGNMENT, 1 );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.LUMINANCE, columns, rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data );
		gl.pixelStorei( gl.UNPACK_ALIGNMENT, 4 );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR ); // no mipmaps: WebGL 1 has none of other sizes than powers of two
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
		return texture;
	}

	/** A program for every material, by KIND: the one vertex shader with that material's fragment shader. */
	#programs() {
		const { gl } = this;
		const vertex = this.#shader( gl.VERTEX_SHADER, VERTEX_SHADER );
		const programs = [];
		for ( const kind of Object.values( KIND ) ) {
			const program = gl.createProgram();
			gl.attachShader( program, vertex );
			gl.attachShader( program, this.#shader( gl.FRAGMENT_SHADER, fragmentShader( kind ) ) );
			// The attributes at the same places in every program: a shape's buffers are bound for all of them alike.
			ATTRIBUTES.forEach( ( [ name ], location ) => gl.bindAttribLocation( program, location, name ) );
			gl.linkProgram( program );
			if ( ! gl.getProgramParameter( program, gl.LINK_STATUS ) ) {
				throw new Error( `Room program ${ kind }: ${ gl.getProgramInfoLog( program ) }` );
			}
			const uniforms = Object.fromEntries( UNIFORMS.map( ( name ) => [ name, gl.getUniformLocation( program, name ) ] ) );
			gl.useProgram( program );
			// A material that uses no picture or no lamp has no such uniform: null, which WebGL passes over.
			gl.uniform1i( uniforms.uAtlas, 0 );
			gl.uniform1i( uniforms.uFloor, 1 );
			gl.uniform1i( uniforms.uShadow, 2 );
			programs[ kind ] = { program, uniforms };
		}
		programs.depth = this.#plainProgram( vertex, '0.0' );
		programs.shadow = this.#plainProgram( vertex, '1.0' ); // the people in the shadow map: covered
		return programs;
	}

	/** A program of the same corners in one colour: the depth pass's (none is written), the shadow map's. */
	#plainProgram( vertex, colour ) {
		const { gl } = this;
		const program = gl.createProgram();
		gl.attachShader( program, vertex );
		gl.attachShader( program, this.#shader( gl.FRAGMENT_SHADER, `precision mediump float;\nvoid main() {\n\tgl_FragColor = vec4(${ colour });\n}` ) );
		ATTRIBUTES.forEach( ( [ name ], location ) => gl.bindAttribLocation( program, location, name ) );
		gl.linkProgram( program );
		if ( ! gl.getProgramParameter( program, gl.LINK_STATUS ) ) {
			throw new Error( `Room program of one colour: ${ gl.getProgramInfoLog( program ) }` );
		}
		return { program, uniforms: Object.fromEntries( UNIFORMS.map( ( name ) => [ name, gl.getUniformLocation( program, name ) ] ) ) };
	}

	#shader( type, source ) {
		const { gl } = this;
		const shader = gl.createShader( type );
		gl.shaderSource( shader, source );
		gl.compileShader( shader );
		if ( ! gl.getShaderParameter( shader, gl.COMPILE_STATUS ) ) {
			throw new Error( `Room shader: ${ gl.getShaderInfoLog( shader ) }` );
		}
		return shader;
	}
}
