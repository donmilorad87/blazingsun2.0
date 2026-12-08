// The roulette wheel in 3D (Roulette 2): a wooden bowl whose top overhangs the ball's track, and in it the wheel the
// game draws flat, from above, laid as a texture over a turned shape (band of the numbers, sunken pockets, cone).
// Everything of gold is a shape of its own, polished so that it mirrors the room, the turning wheel and the ball:
// the rings beside the numbers and the pockets, the diamonds on the bowl's slope, the frets between the pockets,
// and the turret with its handles (the last two turn with the wheel). Plain WebGL, no library.
import { BALL_RADIUS, DEFLECTORS, ORBIT_RADIUS, POCKET_DEPTH, POCKET_INNER, POCKET_OUTER, RIDGE, SLOTS } from './BallPhysics.js';

const SEGMENTS = 96; // around the wheel
// The game draws the wheel's outer edge 4px inside its canvas (renderCanvasWheel): radius 1 here is that edge.
const EDGE_INSET = 4;

// Cross-sections from outside in: [radius, height, radius on the game's drawing (default: the same)]. Radius 1 is
// the edge of the game's drawing; the pockets (0.67–0.50) and the hub (0.30) are where the game draws them. A point
// given twice is a hard edge.
// The game draws a flat gold circle where the pockets meet the cone (0.50): the shapes on both sides of it take
// their colours from beside it, and a ring of RINGS stands there instead.
const CONE_WOOD = 0.46;
const POCKET_END = 0.53;
// It also draws a thin gold circle near the pockets' outer end (0.652): the pockets' floor starts inside it.
const POCKET_START = 0.642;
// The band of the numbers: roulette-2.js draws it on this ring of the game's drawing.
export const NUMBERS = [ 0.69, 0.82 ];
// What the game's drawing lies on: the band of the numbers, the pockets' floor, the wall of the cone at their
// inner end (made of the cone's wood) and the cone with its hub.
const BODY = [
	[ NUMBERS[ 1 ], 0.03 ], [ 0.688, 0, NUMBERS[ 0 ] ], [ 0.688, 0, POCKET_START ],
	[ POCKET_OUTER, -POCKET_DEPTH, POCKET_START ], [ POCKET_INNER, -POCKET_DEPTH, POCKET_END ], [ POCKET_INNER, -POCKET_DEPTH, CONE_WOOD ],
	[ POCKET_INNER, 0.02, CONE_WOOD ], [ POCKET_INNER, 0.02, CONE_WOOD ], [ 0.48, 0.034 ],
	[ 0.3, 0.085 ], [ 0.3, 0.085 ],
	[ 0.29, 0.11 ], [ 0.2, 0.14 ], [ 0.145, 0.15 ], [ 0, 0.15 ],
];
const TABLE_Y = -0.14;
// The wooden bowl around the wheel. Its slope, from the ball's track down to the numbers:
const SLOPE = [ [ 1.2, 0.3 ], [ ORBIT_RADIUS, 0.275 ], [ 1.1, 0.2 ], [ 1.02, 0.135 ], [ 0.94, 0.085 ], [ 0.84, 0.045 ] ];
// Up its outside, over its round top and in: the top overhangs the track like the roof of a stadium, and the ball
// circles under it.
// The round top itself is a gold ring (BOWL_TOP); the underside of the roof is wood, and so is the wall under the
// top: layers that bulge one above another, with a thin gold ring in every groove between them.
const WALL_TOP = 0.35;
/**
 * The layers of the wall, from the table up; the lowest is set in by the whole taper, the top one not at all.
 *
 * @param {number} taper how much narrower the bowl is at its foot
 * @param {number} layers how many
 */
function wallLayers( taper, layers ) {
	const tall = ( WALL_TOP - TABLE_Y ) / layers;
	return Array.from( { length: layers }, ( _, layer ) => {
		const [ foot, radius ] = [ TABLE_Y + layer * tall, 1.3 - taper * ( 1 - layer / ( layers - 1 ) ) ];
		return [ [ radius, foot ], [ radius + 0.022, foot + tall * 0.22 ], [ radius + 0.03, foot + tall * 0.5 ], [ radius + 0.022, foot + tall * 0.78 ], [ radius, foot + tall ] ];
	} ).flat();
}
/** The gold rings in the grooves above the layers (thin: fine ones); the topmost lies under the bowl's top. */
function wallRings( taper, layers, thin = false ) {
	const [ half, out ] = thin ? [ 0.004, 0.006 ] : [ 0.009, 0.011 ];
	const tall = ( WALL_TOP - TABLE_Y ) / layers;
	return Array.from( { length: layers }, ( _, layer ) => {
		const [ groove, radius ] = [ TABLE_Y + ( layer + 1 ) * tall, 1.3 - taper * ( 1 - Math.min( layer + 1, layers - 1 ) / ( layers - 1 ) ) ];
		return [ [ radius, groove - half ], [ radius + out, groove - half * 0.55 ], [ radius + out, groove + half * 0.55 ], [ radius, groove + half ] ];
	} );
}
// The fine bowl's top: a thick gold ring that hangs over the ball's track as a roof, and the wood under it.
const ROOF_TOP = [ [ 1.3, 0.35 ], [ 1.315, 0.365 ], [ 1.318, 0.395 ], [ 1.295, 0.418 ], [ 1.245, 0.428 ], [ 1.19, 0.42 ], [ 1.158, 0.402 ], [ 1.15, 0.382 ] ];
const ROOF = [ [ 1.15, 0.382 ], [ 1.16, 0.368 ], [ 1.19, 0.36 ], [ 1.212, 0.345 ], [ 1.218, 0.32 ] ];
const BOWL_TOP = [ [ 1.3, 0.35 ], [ 1.288, 0.382 ], [ 1.255, 0.398 ], [ 1.215, 0.395 ], [ 1.19, 0.382 ], [ 1.182, 0.365 ] ];
const BOWL = [ [ 1.182, 0.365 ], [ 1.19, 0.352 ], [ 1.205, 0.34 ], [ 1.212, 0.32 ], ...SLOPE ];
const GROUND = [ ...SLOPE, ...BODY ]; // what the ball rolls on
// Gold rings: outside the numbers, and at both ends of the pockets, where they are gold from the pockets' floor up.
const RINGS = [
	[ [ 0.842, 0.044 ], [ 0.838, 0.055 ], [ 0.824, 0.048 ], [ 0.818, 0.03 ] ],
	[ [ 0.692, -0.002 ], [ 0.688, 0.009 ], [ 0.674, 0.009 ], [ 0.674, 0.009 ], [ 0.668, -POCKET_DEPTH ] ],
	[ [ 0.505, -POCKET_DEPTH ], [ 0.505, 0.024 ], [ 0.505, 0.024 ], [ 0.498, 0.035 ], [ 0.48, 0.032 ] ],
];
// The turret in the middle, from its foot on the hub to its top: shaped like a cup (a foot, a drum the handles
// stand out of, a thin neck, a round body and a flared lip).
const TURRET = [
	[ 0.155, 0.148 ], [ 0.155, 0.168 ], [ 0.155, 0.168 ], [ 0.135, 0.184 ], [ 0.105, 0.19 ], [ 0.105, 0.19 ],
	[ 0.105, 0.24 ], [ 0.105, 0.24 ], [ 0.09, 0.25 ], [ 0.06, 0.262 ], [ 0.042, 0.285 ], [ 0.038, 0.31 ],
	[ 0.05, 0.335 ], [ 0.075, 0.365 ], [ 0.088, 0.4 ], [ 0.085, 0.435 ], [ 0.066, 0.468 ], [ 0.045, 0.49 ], [ 0.037, 0.512 ],
	[ 0.042, 0.532 ], [ 0.058, 0.55 ], [ 0.074, 0.56 ], [ 0.076, 0.568 ], [ 0.076, 0.568 ], [ 0.06, 0.566 ], [ 0, 0.548 ],
];

// The turret's handles, as the game draws them: four long and four short, each a bar with a knob at its end.
// [how far the knob stands from the axis, the knob's half length, the thickness of the knob, of the bar]
const HANDLES = { long: [ 0.27, 0.06, 0.024, 0.01 ], short: [ 0.185, 0.04, 0.018, 0.008 ] };
export const HANDLE_REACH = 0.4; // the game's flat handles lie inside this radius of its drawing
const FRET = { height: 0.038, thickness: 0.0045 };
// The part of a pocket's floor next to the cone that drops away under the ball: how far it reaches from the cone,
// and its part of the pocket's width.
// The trapdoor in a pocket's floor: when the ball has come to rest, the floor under it opens as two doors hinged at
// the frets, over a deep hole, and the ball drops into the wheel. width: of the pocket's; inner, outer: from the
// axis; depth: of the hole under the floor; swing: how far a door turns down when it is open (radians).
export const TRAPDOOR = { width: 0.84, inner: 0.522, outer: 0.658, depth: 0.09, swing: 1.75, thickness: 0.03 }; // depth: to the heap of coins under it

const CHIP_HEIGHT = 0.016; // of one chip on the betting table
const CHIP_STACK = 24; // a stack is shown this many chips high at most
const CHIP_SCALE = 1.5; // the chips stand larger than the game draws them, to be seen from the camera

const EYE = [ 0, 2.1, 2.8 ]; // in front of the wheel, a little above it
const TARGET = [ 0, -0.02, 0.12 ];
// The wheel fills the width of the view; the height follows from the view's shape, as long as the wheel fits it.
const HALF_WIDTH_TAN = 0.5;
const HALF_HEIGHT_TAN = 0.36; // on a very wide view the wheel must still fit its height

/** The turret's radius as GLSL: one step for every stretch of its profile on the way up (see turretRadius()). */
function turretRadiusSteps() {
	const up = TURRET.filter( ( point, index ) => index === 0 || point[ 1 ] > TURRET[ index - 1 ][ 1 ] );
	const number = ( value ) => value.toFixed( 4 );
	return [ `	if (y < ${ number( up[ 0 ][ 1 ] ) }) return 0.0;`, ...up.slice( 1 ).map( ( [ radius, height ], index ) => {
		const [ below, under ] = up[ index ];
		return `	if (y < ${ number( height ) }) return mix(${ number( below ) }, ${ number( radius ) }, (y - ${ number( under ) }) / ${ number( height - under ) });`;
	} ) ].join( '\n' );
}

const VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aUv;
uniform mat4 uViewProjection;
uniform vec4 uPlace; // xyz: where the shape stands, w: its size
uniform vec2 uTurn; // cos, sin of how far the shape has turned with the wheel
varying vec3 vPosition;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
	mat3 turn = mat3(uTurn.x, 0.0, uTurn.y, 0.0, 1.0, 0.0, -uTurn.y, 0.0, uTurn.x);
	vPosition = turn * aPosition * uPlace.w + uPlace.xyz;
	vNormal = turn * aNormal;
	vUv = aUv;
	gl_Position = uViewProjection * vec4(vPosition, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D uWheel;
uniform vec2 uWheelTurn; // cos, sin of how far the wheel has turned
uniform float uDrawnScale; // the wheel's radius on the game's drawing, as a part of the drawing's width
uniform vec3 uEye;
uniform vec4 uBall; // xyz: the ball's centre, w: its radius (0: no ball)
uniform vec3 uFeltColor;
uniform vec4 uFeltArea; // the felt lies from x, z (xy) to x, z (zw) and the table around it is of wood; nothing: all of it is felt
uniform vec2 uFelt; // how far from the wheel's axis the felt starts to fade into the room, and is gone
uniform float uKind; // 0: the wheel, 1: the ball, 2: the table, 3: polished gold, 4: the hole under an open pocket, 5: the wooden bowl, 6: the betting table, 7: the carpet, 8: leather, 9: the lit core of the table's pedestal
uniform vec4 uHole; // an open trapdoor: x: its angle, y: half its width (radians; 0: none), z, w: from and to this far from the axis
varying vec3 vPosition;
varying vec3 vNormal;
varying vec2 vUv;
uniform vec3 uLamp; // where the lamp hangs
uniform vec4 uTableArea; // a framed table: from x, z (xy) to x, z (zw)
uniform float uFine; // 1: the table of Roulette 3 (its wood, the wheel's shadow on the table, clearer mirrors)
const vec3 FILL_LIGHT = vec3(-0.62, 0.55, 0.56); // cool, from the front left
float hash(vec2 point) {
	return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 point) {
	vec2 cell = floor(point);
	vec2 part = fract(point);
	part = part * part * (3.0 - 2.0 * part);
	return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), part.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), part.x), part.y);
}
// On the betting table's picture: 1 where it is bare felt (the game paints it #0a3d0a), 0 on a field, a zone or gold.
float feltOf(vec3 printed) {
	return 1.0 - smoothstep(0.025, 0.06, distance(printed, vec3(0.04, 0.24, 0.04))); // not the green fields
}
// The felt's pile: how light its fibres are here (about 1).
float feltPile(vec3 at) {
	return 0.78 + 0.32 * (noise(at.xz * 260.0) * 0.6 + noise(vec2(at.x * 700.0, at.z * 640.0)) * 0.4);
}
// How high the betting table stands here: its fields and zones a little over the felt, their gold edges higher still.
float raisedAt(vec2 uv) {
	vec3 printed = texture2D(uWheel, uv).rgb;
	return (1.0 - feltOf(printed)) * 0.6 + smoothstep(0.15, 0.4, printed.r - printed.b) * step(0.38, printed.g) * 0.4;
}
// Lacquered walnut: wavy growth rings with a fine grain along them.
vec3 fineWood(vec3 at) {
	// Mahogany: growth bands bent by the tree, long fibres along them and dark pores.
	vec2 point = at.xz + at.y * vec2(0.6, 0.3);
	float bend = noise(point * 0.9) * 1.3 + noise(point * 2.7) * 0.35;
	float band = smoothstep(0.0, 1.0, abs(fract(point.x * 2.6 + bend * 1.4) - 0.5) * 2.0);
	float fibre = noise(vec2(point.x * 110.0 + bend * 9.0, point.y * 3.0)) * 0.6 + noise(vec2(point.x * 240.0, point.y * 9.0)) * 0.4;
	float pores = smoothstep(0.78, 0.96, noise(vec2(point.x * 300.0 + bend * 20.0, point.y * 16.0)));
	vec3 tone = mix(vec3(0.2, 0.06, 0.03), vec3(0.4, 0.14, 0.06), band);
	return mix(tone, vec3(0.6, 0.27, 0.11), fibre * 0.4) * (1.0 - pores * 0.3);
}
// How lit the table is here: the bowl throws its shadow away from the lamp and darkens the table where it stands.
float tableLight(vec3 at) {
	float fromAxis = length(at.xz);
	if (uFine < 0.5) {
		return 0.25 + 0.75 * smoothstep(1.25, 2.1, fromAxis);
	}
	vec3 lamp = normalize(uLamp - at);
	float lit = 1.0;
	for (int level = 1; level <= 3; level++) {
		// The bowl at three heights: wider towards its top.
		float height = float(level) * 0.163;
		lit = min(lit, smoothstep(-0.04, 0.3, length(at.xz + lamp.xz / lamp.y * height) - (1.12 + float(level) * 0.07)));
	}
	return mix(0.28, 1.0, lit) * (0.5 + 0.5 * smoothstep(1.1, 1.45, fromAxis));
}
vec3 wood(vec3 at) {
	if (uFine > 0.5) {
		return fineWood(at);
	}
	vec2 point = at.xz * 2.2 + at.y * vec2(1.7, 0.9);
	float wave = noise(point * 1.1) * 0.7 + noise(point * 4.0) * 0.3;
	float rings = sin((point.x * 1.6 + wave * 1.8) * 6.2832) * 0.5 + 0.5;
	float grain = noise(vec2(point.x * 70.0 + wave * 20.0, point.y * 5.0));
	return mix(vec3(0.3, 0.12, 0.045), vec3(0.54, 0.26, 0.1), rings * 0.5 + grain * 0.5);
}
// What polished metal mirrors: the dark wood under it, a dark room with tall bright windows around it, the light of
// the ceiling and the lamp itself. The strong contrast is what makes the gold look polished.
vec3 room(vec3 direction) {
	vec3 seen = mix(vec3(0.3, 0.1, 0.04), vec3(0.1, 0.07, 0.05), smoothstep(-0.3, 0.02, direction.y));
	float windows = smoothstep(0.35, 0.8, sin(atan(direction.z, direction.x) * 3.0 + 0.6));
	float wall = smoothstep(0.02, 0.14, direction.y) * (1.0 - smoothstep(0.55, 0.75, direction.y));
	seen += vec3(1.3, 1.2, 1.0) * windows * wall;
	seen += vec3(0.95, 0.9, 0.8) * smoothstep(0.78, 0.97, direction.y);
	return seen + vec3(2.0) * pow(max(dot(direction, normalize(uLamp)), 0.0), 60.0);
}
// The gold turret in the middle of the wheel: its radius at this height (0: none), from its own profile (TURRET).
float turretRadius(float y) {
${ turretRadiusSteps() }
	return 0.0;
}
// What the polished lacquer of the pockets and numbers mirrors along this ray: the gold turret, the ball, the
// wooden wall of the bowl round the wheel, the room above it.
vec3 lacquerMirror(vec3 from, vec3 ray) {
	vec3 seen = room(ray) * 0.35;
	vec2 across = ray.xz;
	float flat2 = dot(across, across);
	if (flat2 > 0.0001) {
		// The bowl's slope and wall: where the ray reaches this far from the axis, if it is still under the bowl's top.
		float b = dot(from.xz, across);
		float c = dot(from.xz, from.xz) - 1.2 * 1.2;
		float reach = (-b + sqrt(max(b * b - flat2 * c, 0.0))) / flat2;
		float wallHeight = from.y + ray.y * reach;
		if (reach > 0.0 && wallHeight < 0.4) {
			vec3 onWall = from + ray * reach;
			seen = wood(onWall) * (0.45 + 0.5 * smoothstep(0.0, 0.4, wallHeight));
		}
		// Where the ray passes nearest the axis: there it meets the turret, if the turret is that wide at that height.
		float t = -dot(from.xz, across) / flat2;
		vec2 nearest = from.xz + across * t;
		if (t > 0.0 && length(nearest) < turretRadius(from.y + ray.y * t)) {
			vec3 side = normalize(vec3(nearest.x, 0.0, nearest.y));
			seen = vec3(1.0, 0.76, 0.3) * (room(reflect(ray, side)) * 1.3 + 0.3);
		}
	}
	if (uBall.w > 0.0) {
		vec3 toBall = uBall.xyz - from;
		float along = dot(toBall, ray);
		float beside = length(toBall - ray * along);
		seen = mix(seen, vec3(0.93, 0.94, 0.96), step(0.0, along) * (1.0 - smoothstep(uBall.w * 0.85, uBall.w * 1.25, beside)));
	}
	return seen;
}
// The wheel as the game drew it, at this distance from the axis; outside its drawing it is the bowl's wood.
vec3 wheelAt(vec2 on) {
	if (length(on) > 0.82) {
		return wood(vec3(on.x, 0.05, on.y));
	}
	vec4 drawn = texture2D(uWheel, 0.5 + on * uDrawnScale);
	return mix(wood(vec3(on.x, 0.05, on.y)), drawn.rgb, drawn.a);
}
void main() {
	if (uKind < 0.5 && uHole.y > 0.0 && vPosition.y < ${ -POCKET_DEPTH + 0.01 }) {
		// The floor of the pocket whose trapdoor is open is not there: its doors are shapes of their own.
		float across = mod(atan(vPosition.z, vPosition.x) - uHole.x + 3.14159265, 6.2831853) - 3.14159265;
		float out1 = length(vPosition.xz);
		if (abs(across) < uHole.y && out1 > uHole.z && out1 < uHole.w) {
			discard;
		}
	}
	if (uKind > 8.5) {
		// The core of the pedestal, lit from its foot: warm light that fades up into the dark under the table.
		float up = smoothstep(${ TABLE_Y - 2 + 0.15 }, ${ TABLE_Y - 0.5 }, vPosition.y);
		gl_FragColor = vec4(mix(vec3(1.0, 0.5, 0.16) * 1.25, vec3(0.1, 0.035, 0.015), up), 1.0);
		return;
	}
	bool gold = uKind > 2.5 && uKind < 3.5;
	bool table = uKind > 1.5 && uKind < 2.5;
	bool bowl = uKind > 4.5 && uKind < 5.5;
	bool board = uKind > 5.5 && uKind < 6.5;
	bool carpet = uKind > 6.5 && uKind < 7.5;
	bool leather = uKind > 7.5 && uKind < 8.5;
	bool hole = uKind > 3.5 && uKind < 4.5;
	vec3 view = normalize(uEye - vPosition);
	vec3 normal = normalize(vNormal);
	if ((gold || bowl || hole) && dot(normal, view) < 0.0) {
		normal = -normal; // facets and the underside of the bowl's roof are lit from whichever side is seen
	}
	float fromAxis = length(vPosition.xz);
	vec3 albedo = vec3(0.95);
	float gloss = 90.0;
	float shine = 1.0;
	float alpha = 1.0;
	float metal = 0.0;
	float boardFelt = 0.0; // the betting table's bare felt (not its fields)
	if (gold) {
		albedo = vec3(1.0, 0.76, 0.3);
		gloss = 120.0;
		shine = 2.0;
	} else if (board) {
		// The game's betting table, printed on the felt. Its gold lines are raised metal; the felt between them is a
		// thick, rough pile: fibres that catch the light, and a soft velvet sheen where it turns away.
		vec3 printed = texture2D(uWheel, vUv).rgb;
		metal = smoothstep(0.15, 0.4, printed.r - printed.b) * step(0.38, printed.g);
		float felt = 0.0;
		if (vPosition.y < ${ TABLE_Y + 0.004 }) { // the board, not the chips standing on it
			// The fields and zones are enamelled plates a little over the felt, edged in gold: their edges catch the
			// light and they throw a short shadow onto the felt, away from the lamp. Only the felt has a pile.
			felt = feltOf(printed);
			vec2 apart = vec2(0.0012, 0.0024);
			float right = raisedAt(vUv + vec2(apart.x, 0.0)) - raisedAt(vUv - vec2(apart.x, 0.0));
			float near = raisedAt(vUv + vec2(0.0, apart.y)) - raisedAt(vUv - vec2(0.0, apart.y));
			normal = normalize(vec3(-right * 1.2, 1.0, -near * 1.2));
			if (felt > 0.01) { // the pile and the fields' shadow are worked out on the felt only
				vec3 toLamp = normalize(uLamp - vPosition);
				float shadow = felt * (1.0 - feltOf(texture2D(uWheel, vUv + toLamp.xz / max(length(toLamp.xz), 0.001) * apart * 2.5).rgb));
				float pile = feltPile(vPosition);
				normal = normalize(normal + vec3(pile - 0.94, 0.0, 0.94 - pile) * 0.9 * felt); // its fibres lean this way and that
				printed *= mix(1.0, pile, felt) * (1.0 - 0.55 * shadow);
			}
		}
		albedo = printed * tableLight(vPosition); // shaded by the wheel like the felt
		gloss = mix(mix(60.0, 6.0, felt), 80.0, metal);
		shine = mix(mix(0.7, 0.05, felt), 1.6, metal);
		boardFelt = felt;
	} else if (carpet) {
		// A casino carpet: green, with a lattice of gold threads and a darker medallion in every field of it.
		vec2 weave = vPosition.xz * 0.9;
		vec2 lattice = abs(fract(vec2(weave.x + weave.y, weave.x - weave.y)) - 0.5);
		float thread = 1.0 - smoothstep(0.012, 0.03, min(lattice.x, lattice.y));
		float medallion = 1.0 - smoothstep(0.1, 0.16, length(0.5 - lattice));
		albedo = mix(mix(vec3(0.02, 0.17, 0.07), vec3(0.01, 0.09, 0.04), medallion), vec3(0.62, 0.46, 0.16), thread);
		albedo *= 0.85 + 0.3 * noise(vPosition.xz * 60.0); // the pile
		// The table's shadow, thrown away from the lamp.
		vec3 toLamp = normalize(uLamp - vPosition);
		vec2 under = vPosition.xz + toLamp.xz / toLamp.y * 2.0;
		vec2 out2 = max(max(uTableArea.xy - under, under - uTableArea.zw), 0.0);
		albedo *= mix(0.25, 1.0, smoothstep(0.1, 1.1, length(out2)));
		gloss = 4.0;
		shine = 0.02;
		alpha = 1.0 - smoothstep(7.0, 12.0, length(vPosition.xz - 0.5 * (uTableArea.xy + uTableArea.zw)));
	} else if (bowl) {
		albedo = wood(vPosition);
		gloss = 70.0;
		shine = 0.55;
	} else if (hole) {
		// The hole under an open trapdoor: lacquered wood, its fibres running down the walls, in the shade further down.
		float down = clamp((${ -POCKET_DEPTH } - vPosition.y) / ${ TRAPDOOR.depth }, 0.0, 1.0);
		float round1 = atan(vPosition.z, vPosition.x) * 0.6 + length(vPosition.xz);
		albedo = wood(vec3(round1 * 9.0, 0.0, vPosition.y * 1.2)) * 1.15 * mix(1.0, 0.28, down);
		gloss = 55.0;
		shine = 0.45 * (1.0 - down);
		if (normal.y > 0.9) {
			albedo = vec3(0.3, 0.19, 0.05); // its floor, seen between the coins heaped on it (coinHeap): more gold, deep down
		}
	} else if (leather) {
		// The padded armrest around the table: brown leather with a fine grain and a soft sheen.
		albedo = vec3(0.36, 0.21, 0.11) * (0.82 + 0.3 * noise(vPosition.xz * 140.0 + vPosition.y * 60.0));
		gloss = 24.0;
		shine = 0.4;
	} else if (uKind < 0.5) {
		vec4 drawn = texture2D(uWheel, vUv);
		albedo = mix(wood(vPosition), drawn.rgb, drawn.a);
		if (fromAxis < 0.501) {
			// The cone is of the bowl's wood; the game's drawing only shades it.
			// Its grain turns with the wheel: the wood is looked up where this point was before the wheel turned.
			vec3 onWheel = vec3(vPosition.x * uWheelTurn.x + vPosition.z * uWheelTurn.y, vPosition.y, vPosition.z * uWheelTurn.x - vPosition.x * uWheelTurn.y);
			albedo = wood(onWheel) * (0.55 + 0.9 * dot(albedo, vec3(0.5, 0.3, 0.2)));
		}
		// What the game drew in gold is metal: it glints more than the lacquered wood. The pockets and the numbers
		// have a clear coat: a small, sharp glint of the lamp.
		metal = smoothstep(0.2, 0.5, albedo.r - albedo.b) * step(0.42, albedo.g);
		float coat = step(0.501, fromAxis) * (1.0 - metal);
		gloss = mix(mix(40.0, 70.0, metal), 220.0, coat);
		shine = mix(mix(0.35, 1.3, metal), 1.1, coat);
	} else if (table) {
		// Felt: darker where the wheel stands, fading out into the room.
		float shade = tableLight(vPosition);
		vec2 inside = min(vPosition.xz - uFeltArea.xy, uFeltArea.zw - vPosition.xz);
		float intoFelt = min(inside.x, inside.y);
		albedo = uFeltColor * shade;
		gloss = 4.0;
		shine = 0.03;
		if (uFeltArea.z > uFeltArea.x && intoFelt >= 0.0) {
			albedo *= feltPile(vPosition); // the same pile as under the betting table, and its sheen
			boardFelt = 1.0;
		}
		if (uFeltArea.z > uFeltArea.x && intoFelt < 0.0) {
			// A wooden table, as a billiard table's: lacquered; a gold moulding (feltMoulding) runs round its felt.
			albedo = wood(vPosition * 0.55) * 0.8 * shade;
			gloss = 70.0;
			shine = 0.4;
		}
		alpha = 1.0 - smoothstep(uFelt.x, uFelt.y, fromAxis);
	}
	vec3 lamp = normalize(uLamp - vPosition);
	float key = max(dot(normal, lamp), 0.0);
	float fill = max(dot(normal, FILL_LIGHT), 0.0);
	float glint = pow(max(dot(normal, normalize(lamp + view)), 0.0), gloss) * shine;
	// A sheen where the surface turns away from the camera: the lacquer catching the room.
	float sheen = pow(1.0 - max(dot(normal, view), 0.0), 3.0) * (table || board || carpet ? 0.0 : 0.22);
	vec3 color = albedo * (vec3(0.24, 0.25, 0.3) + vec3(1.0, 0.93, 0.8) * key * 0.95 + vec3(0.45, 0.55, 0.7) * fill * 0.8) + vec3(1.0, 0.95, 0.85) * (glint + sheen * max(albedo.r, 0.45)); // the lacquer shines on black as on red
	if (gold) {
		// Polished gold shows the room more than its own colour.
		vec3 mirrored = reflect(-view, normal);
		vec3 seen = room(mirrored);
		// Looking down, the gold mirrors the wheel itself: its wood, the pockets and the numbers as they turn.
		float down = (vPosition.y - 0.01) / max(-mirrored.y, 0.001);
		vec2 on = vPosition.xz + mirrored.xz * down;
		if (mirrored.y < 0.0 && down > 0.0 && length(on) < 1.18) {
			seen = wheelAt(on) * (1.5 + uFine * 0.7);
		}
		if (uBall.w > 0.0) {
			// The ball is seen in the gold: where the mirrored ray passes it (a little larger than it is, to be seen).
			vec3 toBall = uBall.xyz - vPosition;
			float along = dot(toBall, mirrored);
			float beside = length(toBall - mirrored * along);
			float disc = step(0.0, along) * (1.0 - smoothstep(uBall.w * 1.3, uBall.w * 2.4, beside));
			// A white ball with its highlight in the middle and a darker edge.
			vec3 mirroredBall = uFine > 0.5 ? mix(vec3(0.6, 0.58, 0.55), vec3(1.8), 1.0 - smoothstep(0.0, uBall.w * 1.5, beside)) : vec3(1.25);
			seen = mix(seen, mirroredBall, disc);
		}
		color = albedo * (seen * 1.15 + color * 0.3 + 0.18) + vec3(1.0, 0.95, 0.85) * glint;
	} else if (uKind < 0.5) {
		// The gold the game drew mirrors a little of the room too. The pockets and numbers are polished lacquer,
		// black as red: they mirror the turret, the ball and the room, more the flatter they are seen (Fresnel).
		color += albedo * room(reflect(-view, normal)) * 0.45 * metal;
		if (fromAxis > 0.5) {
			float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
			color = mix(color, lacquerMirror(vPosition, reflect(-view, normal)), min(0.85, fresnel + 0.2) * (1.0 - metal));
		}
	} else if (bowl || hole) {
		color += room(reflect(-view, normal)) * 0.06; // the lacquer
	} else if (board || boardFelt > 0.0) {
		// The raised gold of the board mirrors the room as the gold rails do, its enamelled fields a little of it;
		// the felt has a velvet sheen.
		vec3 mirrored = room(reflect(-view, normal));
		color += albedo * mirrored * 0.8 * metal + mirrored * 0.12 * (1.0 - metal) * (1.0 - boardFelt) + albedo * pow(1.0 - max(dot(normal, view), 0.0), 2.0) * 0.5 * boardFelt;
	}
	if (uBall.w > 0.0 && uKind != 1.0 && !table && !board && fromAxis < 1.2 && vPosition.y > uBall.y - 0.2 && vPosition.y < uBall.y) { // only inside the bowl: not on its outer wall or the table
		// The ball's shadow, thrown away from the lamp onto what lies under the ball.
		float gap = length(vPosition.xz - uBall.xz + lamp.xz * uBall.w);
		color *= mix(0.3, 1.0, smoothstep(uBall.w * 0.4, uBall.w * 2.0, gap));
	}
	gl_FragColor = vec4(color * alpha, alpha);
}`;

/** 4×4 matrices as WebGL wants them (column-major). */
function perspective( fov, aspect, near, far ) {
	const f = 1 / Math.tan( fov / 2 );
	return [ f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, ( far + near ) / ( near - far ), -1, 0, 0, 2 * far * near / ( near - far ), 0 ];
}

function normalize( [ x, y, z ] ) {
	const length = Math.hypot( x, y, z ) || 1;
	return [ x / length, y / length, z / length ];
}

function cross( a, b ) {
	return [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];
}

/** The camera's own axes: to its right, up, and back from what it looks at. */
function cameraAxes( eye, target ) {
	const back = normalize( eye.map( ( value, index ) => value - target[ index ] ) );
	const right = normalize( cross( [ 0, 1, 0 ], back ) );
	return { right, up: cross( back, right ), back };
}

function lookAt( eye, target ) {
	const { right, up, back } = cameraAxes( eye, target );
	const move = ( axis ) => -( axis[ 0 ] * eye[ 0 ] + axis[ 1 ] * eye[ 1 ] + axis[ 2 ] * eye[ 2 ] );
	return [ right[ 0 ], up[ 0 ], back[ 0 ], 0, right[ 1 ], up[ 1 ], back[ 1 ], 0, right[ 2 ], up[ 2 ], back[ 2 ], 0, move( right ), move( up ), move( back ), 1 ];
}

function multiply( a, b ) {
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
function profileNormals( profile ) {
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
function gridIndices( rows, columns ) {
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
function lathe( profile, textureScale = null ) {
	const normals = profileNormals( profile );
	const vertices = [];
	profile.forEach( ( [ radius, height, drawn = radius ], index ) => {
		for ( let step = 0; step <= SEGMENTS; step++ ) {
			const angle = step / SEGMENTS * Math.PI * 2;
			const [ x, z ] = [ Math.cos( angle ), Math.sin( angle ) ];
			const uv = textureScale === null ? [ 0, 0 ] : [ 0.5 + x * drawn * textureScale, 0.5 + z * drawn * textureScale ];
			vertices.push( x * radius, height, z * radius, x * normals[ index ][ 0 ], normals[ index ][ 1 ], z * normals[ index ][ 0 ], ...uv );
		}
	} );
	return { vertices, indices: gridIndices( profile.length, SEGMENTS ) };
}

/** Turns a point (or a direction) around the axis; like the game's canvas, a positive angle goes from x to z. */
function turned( [ x, y, z ], angle ) {
	const [ cos, sin ] = [ Math.cos( angle ), Math.sin( angle ) ];
	return [ x * cos - z * sin, y, x * sin + z * cos ];
}

/** Several meshes as one. */
function joined( ...meshes ) {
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
function facet( corners ) {
	const edge = ( to ) => corners[ to ].map( ( value, axis ) => value - corners[ 0 ][ axis ] );
	const normal = normalize( cross( edge( 1 ), edge( 2 ) ) );
	return { vertices: corners.flatMap( ( corner ) => [ ...corner, ...normal, 0, 0 ] ), indices: corners.slice( 2 ).flatMap( ( _, index ) => [ 0, index + 1, index + 2 ] ) };
}

/**
 * A rounded bar (a stretched sphere) that lies along the radius at this angle of the wheel.
 *
 * @param {number[]} centre [distance from the axis, height]
 * @param {number[]} size half length, half height, half width
 * @param {number} tilt how much the bar drops towards its outer end (radians)
 */
function bar( centre, size, tilt, angle ) {
	const sphere = ballMesh();
	const vertices = [];
	const [ cos, sin ] = [ Math.cos( tilt ), Math.sin( tilt ) ];
	const lean = ( [ x, y, z ] ) => [ x * cos + y * sin, y * cos - x * sin, z ];
	for ( let index = 0; index < sphere.vertices.length; index += 8 ) {
		const point = sphere.vertices.slice( index, index + 3 );
		const [ x, y, z ] = lean( point.map( ( value, axis ) => value * size[ axis ] ) );
		const normal = normalize( lean( point.map( ( value, axis ) => value / size[ axis ] ) ) );
		vertices.push( ...turned( [ x + centre[ 0 ], y + centre[ 1 ], z ], angle ), ...turned( normal, angle ), 0, 0 );
	}
	return { vertices, indices: sphere.indices };
}

/** The eight handles of the turret: gold bars that stand out of its drum above the cone, each with a knob at its end. */
function handles() {
	const [ inner, top, drop ] = [ 0.09, 0.222, 0.3 ]; // where the bars leave the drum, and how they lean
	const bars = [];
	for ( let index = 0; index < 8; index++ ) {
		const [ reach, half, thick, thin ] = index % 2 === 0 ? HANDLES.long : HANDLES.short;
		const angle = index * Math.PI / 4;
		const height = ( distance ) => top - ( distance - inner ) * Math.tan( drop );
		bars.push( bar( [ ( inner + reach ) / 2, height( ( inner + reach ) / 2 ) ], [ ( reach - inner ) / 2 / Math.cos( drop ), thin, thin ], drop, angle ) );
		bars.push( bar( [ reach, height( reach ) ], [ half, thick, thick ], drop, angle ) );
	}
	return joined( ...bars );
}

/** The frets: a thin gold wall between every two pockets (38, or 37 on the European wheel), from the cone to the ring of the numbers. */
function frets( slots ) {
	const [ low, high ] = [ -POCKET_DEPTH, -POCKET_DEPTH + FRET.height ];
	const walls = [];
	for ( let index = 0; index < slots; index++ ) {
		const angle = index * Math.PI * 2 / slots - Math.PI / 2;
		const corner = ( radius, y, side ) => turned( [ radius, y, side * FRET.thickness ], angle );
		const face = ( side ) => [ corner( POCKET_INNER, low, side ), corner( POCKET_OUTER, low, side ), corner( POCKET_OUTER, high, side ), corner( POCKET_INNER, high, side ) ];
		const top = [ corner( POCKET_INNER, high, -1 ), corner( POCKET_OUTER, high, -1 ), corner( POCKET_OUTER, high, 1 ), corner( POCKET_INNER, high, 1 ) ];
		walls.push( facet( face( -1 ) ), facet( face( 1 ) ), facet( top ) );
	}
	return joined( ...walls );
}

/** The ridges between the numbers: low rounded gold bars on the band of the numbers, where BallPhysics has them. */
function ridges( slots ) {
	const { from, to, height, half } = RIDGE;
	const band = ( radius ) => 0.03 * ( radius - 0.688 ) / ( NUMBERS[ 1 ] - 0.688 ); // the band rises outwards (BODY)
	const middle = ( from + to ) / 2;
	const rise = Math.atan2( band( to ) - band( from ), to - from );
	return joined( ...Array.from( { length: slots }, ( _, index ) => bar( [ middle, band( middle ) ], [ ( to - from ) / 2 / Math.cos( rise ), height, half ], -rise, index * Math.PI * 2 / slots - Math.PI / 2 ) ) );
}

/** A number from 0 to 1 for every whole number, always the same: the heap of coins is the same in every frame. */
function fixedRandom( index ) {
	const value = Math.sin( index * 12.9898 + 78.233 ) * 43758.5453;
	return value - Math.floor( value );
}

/**
 * One gold coin: a thin disc with a raised rim round its face, tipped about a level axis.
 *
 * @param {number[]} centre where it lies, before it is turned to its pocket: [out from the axis, up, sideways]
 * @param {number} tip how far it is tipped (radians), about the level axis at this angle (heading)
 */
function coinMesh( centre, tip, heading, angle ) {
	const [ radius, thick, sides ] = [ 0.0115, 0.0028, 14 ];
	const axis = [ Math.cos( heading ), 0, Math.sin( heading ) ];
	// Rodrigues: a vector turned by tip about the axis.
	const tipped = ( vector ) => {
		const [ cos, sin ] = [ Math.cos( tip ), Math.sin( tip ) ];
		const across = cross( axis, vector );
		const along = axis[ 0 ] * vector[ 0 ] + axis[ 1 ] * vector[ 1 ] + axis[ 2 ] * vector[ 2 ];
		return vector.map( ( value, index ) => value * cos + across[ index ] * sin + axis[ index ] * along * ( 1 - cos ) );
	};
	const vertices = [];
	const put = ( point, normal ) => vertices.push( ...turned( tipped( point ).map( ( value, index ) => value + centre[ index ] ), angle ), ...turned( tipped( normal ), angle ), 0, 0 );
	put( [ 0, thick / 2 - 0.0004, 0 ], [ 0, 1, 0 ] ); // the face, a little lower than its rim
	for ( let side = 0; side <= sides; side++ ) {
		const [ x, z ] = [ Math.cos( side / sides * Math.PI * 2 ), Math.sin( side / sides * Math.PI * 2 ) ];
		put( [ x * radius * 0.78, thick / 2 - 0.0004, z * radius * 0.78 ], [ -x * 0.35, 0.94, -z * 0.35 ] ); // inside of the rim
		put( [ x * radius, thick / 2, z * radius ], [ x * 0.6, 0.8, z * 0.6 ] ); // its top, rounding over
		put( [ x * radius, thick / 2, z * radius ], [ x, 0, z ] ); // the edge
		put( [ x * radius, -thick / 2, z * radius ], [ x, 0, z ] );
	}
	const indices = [];
	for ( let side = 0; side < sides; side++ ) {
		const [ at, next ] = [ 1 + side * 4, 1 + ( side + 1 ) * 4 ];
		indices.push( 0, next, at, at, next, next + 1, at, next + 1, at + 1, at + 2, next + 2, next + 3, at + 2, next + 3, at + 3 );
	}
	return { vertices, indices };
}

/**
 * The gold coins that fill the hole under a pocket's trapdoor, nearly up to its doors: three layers, each coin a
 * little off its place and tipped its own way, the upper ones more.
 */
export function coinHeap( angle, half ) {
	const { inner, outer, depth } = TRAPDOOR;
	const bottom = -POCKET_DEPTH - depth;
	const coins = [];
	let index = 0;
	for ( let layer = 0; layer < 3; layer++ ) {
		for ( let out = inner + 0.014 + layer * 0.006; out < outer - 0.012; out += 0.021 ) {
			const room = out * Math.sin( half ) - 0.014; // from the middle of the pocket to its wall
			for ( let side = -room + ( layer % 2 ) * 0.008; side <= room; side += 0.021 ) {
				index++;
				const jitter = [ ( fixedRandom( index ) - 0.5 ) * 0.008, ( fixedRandom( index + 0.5 ) - 0.5 ) * 0.006 ];
				const centre = [ out + jitter[ 0 ], bottom + 0.005 + layer * 0.011 + fixedRandom( index + 0.25 ) * 0.004, Math.max( -room, Math.min( room, side + jitter[ 1 ] ) ) ];
				coins.push( coinMesh( centre, fixedRandom( index + 0.75 ) * ( 0.15 + layer * 0.15 ), fixedRandom( index + 0.125 ) * Math.PI * 2, angle ) );
			}
		}
	}
	return joined( ...coins );
}

/**
 * The deflectors on the slope of the bowl, where the ball's simulation has them: long studs of cut gold with a
 * ridge, every other one lying across the slope.
 */
function deflectors( cut = false ) {
	const { count, radius, long, short, height } = DEFLECTORS;
	const studs = [];
	for ( let index = 0; index < count; index++ ) {
		const angle = index * Math.PI * 2 / count;
		const [ across, along ] = index % 2 === 0 ? [ short, long ] : [ long, short ];
		// x: down the slope, z: along the track; the stud's foot follows the slope.
		const point = ( x, z, up ) => turned( [ radius + x * across, surfaceHeight( radius + x * across ) - 0.004 + up * height, z * along ], angle );
		if ( cut ) {
			// Cut as a gem: a rhombus with four bevelled sides and a flat top, every face mirroring another part of the room.
			const around = [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ] ];
			const foot = around.map( ( [ x, z ] ) => point( x, z, 0 ) );
			const top = around.map( ( [ x, z ] ) => point( x * 0.42, z * 0.42, 1 ) );
			for ( let side = 0; side < 4; side++ ) {
				const next = ( side + 1 ) % 4;
				studs.push( facet( [ foot[ side ], foot[ next ], top[ next ] ] ), facet( [ foot[ side ], top[ next ], top[ side ] ] ) );
			}
			studs.push( facet( [ top[ 0 ], top[ 1 ], top[ 2 ] ] ), facet( [ top[ 0 ], top[ 2 ], top[ 3 ] ] ) );
			continue;
		}
		const ridge = index % 2 === 0 ? [ point( 0, -0.45, 1 ), point( 0, 0.45, 1 ) ] : [ point( -0.45, 0, 1 ), point( 0.45, 0, 1 ) ];
		const ends = index % 2 === 0 ? [ point( 0, -1, 0 ), point( 0, 1, 0 ) ] : [ point( -1, 0, 0 ), point( 1, 0, 0 ) ];
		const sides = index % 2 === 0 ? [ point( 1, 0, 0 ), point( -1, 0, 0 ) ] : [ point( 0, 1, 0 ), point( 0, -1, 0 ) ];
		for ( const side of sides ) {
			studs.push( facet( [ ends[ 0 ], side, ridge[ 0 ] ] ), facet( [ side, ridge[ 1 ], ridge[ 0 ] ] ), facet( [ side, ends[ 1 ], ridge[ 1 ] ] ) );
		}
	}
	return joined( ...studs );
}

/**
 * The trapdoor of a pocket: the hole under its floor (box walls and bottom) and its two doors, hinged at the frets
 * and turned down by open (0: shut, 1: open; a little more while it swings). The doors are boards of the wheel's
 * wood: their tops show the pocket's floor as the game drew it (drawnScale: the wheel's radius on the drawing). The
 * shapes keep their size whatever open is.
 *
 * @param {number} angle the pocket's middle, where it is now
 * @param {number|number[]} open both doors, or each (the door on the side of smaller angles first)
 * @returns {{hole: object, doors: object, doorEdges: object, hinges: object}} meshes
 */
function trapdoorMesh( angle, open, slots, drawnScale ) {
	const { inner, outer, depth, swing } = TRAPDOOR;
	const half = Math.PI / slots * TRAPDOOR.width;
	const [ floor, bottom ] = [ -POCKET_DEPTH, -POCKET_DEPTH - depth ];
	const at = ( radius, across, y ) => turned( [ radius, y, 0 ], angle + across );
	const hole = joined(
		facet( [ at( inner, -half, bottom ), at( outer, -half, bottom ), at( outer, half, bottom ), at( inner, half, bottom ) ] ),
		facet( [ at( inner, -half, floor ), at( outer, -half, floor ), at( outer, -half, bottom ), at( inner, -half, bottom ) ] ),
		facet( [ at( outer, half, floor ), at( inner, half, floor ), at( inner, half, bottom ), at( outer, half, bottom ) ] ),
		facet( [ at( inner, half, floor ), at( inner, -half, floor ), at( inner, -half, bottom ), at( inner, half, bottom ) ] ),
		facet( [ at( outer, -half, floor ), at( outer, half, floor ), at( outer, half, bottom ), at( outer, -half, bottom ) ] ),
	);
	// Where the floor's point at this distance shows on the game's drawing (the floor from POCKET_OUTER in to POCKET_INNER).
	const drawn = ( radius ) => POCKET_END + ( radius - POCKET_INNER ) / ( POCKET_OUTER - POCKET_INNER ) * ( POCKET_START - POCKET_END );
	const opens = Array.isArray( open ) ? open : [ open, open ];
	const columns = 3;
	const doors = { vertices: [], indices: [] };
	const edges = [];
	for ( const side of [ -1, 1 ] ) {
		const turn = Math.min( opens[ side < 0 ? 0 : 1 ], 1.2 ) * swing;
		const first = doors.vertices.length / 8;
		const corners = []; // the door's top, [radius row][column]
		for ( const radius of [ inner, outer ] ) {
			corners.push( [] );
			const hinge = at( radius, side * half, floor );
			for ( let column = 0; column <= columns; column++ ) {
				const across = side * half * ( 1 - column / columns );
				const shut = at( radius, across, floor );
				const away = shut.map( ( value, axis ) => value - hinge[ axis ] ); // from the hinge, along the floor
				const length = Math.hypot( ...away );
				const along = length > 0 ? away.map( ( value ) => value / length ) : [ 0, 0, 0 ];
				const point = hinge.map( ( value, axis ) => value + along[ axis ] * length * Math.cos( turn ) - ( axis === 1 ? length * Math.sin( turn ) : 0 ) );
				// The door's face turns with it: up, tipped towards the middle of the pocket as it opens.
				const normal = along.map( ( value, axis ) => ( axis === 1 ? Math.cos( turn ) : value * Math.sin( turn ) ) );
				const scale = drawn( radius ) * drawnScale;
				doors.vertices.push( ...point, ...normal, 0.5 + Math.cos( angle + across ) * scale, 0.5 + Math.sin( angle + across ) * scale );
				corners.at( -1 ).push( { point, under: point.map( ( value, axis ) => value - normal[ axis ] * TRAPDOOR.thickness ) } );
			}
		}
		gridIndices( 2, columns ).forEach( ( index ) => doors.indices.push( index + first ) );
		// The board's wood: its underside, and the four edges between its top and it.
		const [ near, far ] = corners;
		edges.push( facet( [ ...near.map( ( corner ) => corner.under ), ...far.map( ( corner ) => corner.under ).reverse() ] ) );
		for ( const row of corners ) {
			for ( let column = 0; column < columns; column++ ) {
				edges.push( facet( [ row[ column ].point, row[ column + 1 ].point, row[ column + 1 ].under, row[ column ].under ] ) );
			}
		}
		for ( const column of [ 0, columns ] ) {
			edges.push( facet( [ near[ column ].point, far[ column ].point, far[ column ].under, near[ column ].under ] ) );
		}
	}
	// The hinges: a gold pin along each door's edge at a fret.
	const pin = ( side ) => bar( [ ( inner + outer ) / 2, floor - 0.003 ], [ ( outer - inner ) / 2 * 0.92, 0.0065, 0.0065 ], 0, angle + side * half );
	return { hole, doors, doorEdges: joined( ...edges ), hinges: joined( pin( -1 ), pin( 1 ) ), coins: coinHeap( angle, half ) };
}

/** A sphere of radius 1 around the origin. */
function ballMesh() {
	const [ rings, sides ] = [ 12, 20 ];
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

/** The felt the wheel stands on. */
function tableMesh() {
	const size = 14; // more than is ever seen: the shader fades it out
	const corner = ( x, z ) => [ x * size, TABLE_Y, z * size, 0, 1, 0, 0, 0 ];
	return { vertices: [ ...corner( -1, -1 ), ...corner( 1, -1 ), ...corner( -1, 1 ), ...corner( 1, 1 ) ], indices: [ 0, 2, 1, 1, 2, 3 ] };
}

// The edge of a framed table, outwards from the table's top (how far out, how high): a padded leather armrest, a thin
// gold strip under it and a wooden apron that turns in under the table.
const ARMREST = [ [ 0, 0 ], [ 0.012, 0.06 ], [ 0.045, 0.11 ], [ 0.1, 0.138 ], [ 0.16, 0.138 ], [ 0.21, 0.115 ], [ 0.24, 0.07 ], [ 0.25, 0.03 ] ];
const TRIM = [ [ 0.25, 0.03 ], [ 0.258, 0.022 ], [ 0.258, -0.012 ] ];
const APRON = [ [ 0.258, -0.012 ], [ 0.258, -0.17 ], [ 0.23, -0.21 ], [ 0.1, -0.22 ] ];
const FLOOR_Y = TABLE_Y - 2;
// The pedestal under it, as on a casino's table: a base on the floor, a lit core with mahogany slats standing around
// it, and a gold rail for the feet on posts. Insets from the table's outline, heights above the floor.
const PEDESTAL = { base: { inset: 0.15, height: 0.12 }, core: { inset: 0.75 }, slats: { inset: 0.62, depth: 0.12, width: 0.05, apart: 0.24 }, rail: { inset: 0.25, height: 0.5, radius: 0.028, posts: 1.1 } };
const POST = [ [ 0.018, 0 ], [ 0.03, 0.01 ], [ 0.03, 0.03 ], [ 0.014, 0.05 ], [ 0.014, 1 ] ];
/** A mesh somewhere else. */
function moved( mesh, [ x, y, z ] ) {
	return { vertices: mesh.vertices.map( ( value, index ) => value + ( [ x, y, z ][ index % 8 ] ?? 0 ) ), indices: mesh.indices };
}

/**
 * The outline of the table's top, out (or in, negative) by this much: round as a half circle at the wheel's end
 * (x0), its two corners at the other end rounded. Points go round with their outward normals.
 *
 * @returns {{at: number[], normal: number[]}[]}
 */
function tableOutline( [ x0, z0, x1, z1 ], out ) {
	const half = ( z1 - z0 ) / 2;
	const corner = 0.45;
	const arcs = [ [ x0 + half, ( z0 + z1 ) / 2, half, Math.PI / 2, Math.PI * 1.5, 32 ], [ x1 - corner, z0 + corner, corner, Math.PI * 1.5, Math.PI * 2, 8 ], [ x1 - corner, z1 - corner, corner, 0, Math.PI / 2, 8 ] ];
	return arcs.flatMap( ( [ x, z, radius, from, to, steps ] ) => Array.from( { length: steps + 1 }, ( _, step ) => {
		const angle = from + ( to - from ) * step / steps;
		const normal = [ Math.cos( angle ), Math.sin( angle ) ];
		const reach = radius + out;
		// Further in than a corner's radius, the corner is sharp (its arc would turn inside out): where the two sides meet.
		const middle = ( from + to ) / 2;
		const at = reach >= 0 ? [ x + normal[ 0 ] * reach, z + normal[ 1 ] * reach ] : [ x + Math.cos( middle ) * reach * Math.SQRT2, z + Math.sin( middle ) * reach * Math.SQRT2 ];
		return { at, normal };
	} ) );
}

/** A profile ([out, height] from the outline) swept round the outline, at this height. */
function swept( area, profile, y ) {
	const normals = profileNormals( profile.map( ( [ out, height ] ) => [ out, height ] ) );
	const vertices = [];
	for ( const [ index, [ out, height ] ] of profile.entries() ) {
		const loop = tableOutline( area, out );
		for ( const { at, normal } of [ ...loop, loop[ 0 ] ] ) {
			vertices.push( at[ 0 ], y + height, at[ 1 ], normal[ 0 ] * normals[ index ][ 0 ], normals[ index ][ 1 ], normal[ 1 ] * normals[ index ][ 0 ], 0, 0 );
		}
	}
	return { vertices, indices: gridIndices( profile.length, tableOutline( area, 0 ).length ) };
}

/** The flat inside of the outline (out by this much) at this height: a fan from its middle (the outline is convex). */
function capped( area, out, y ) {
	const loop = tableOutline( area, out );
	const middle = loop.reduce( ( sum, { at } ) => [ sum[ 0 ] + at[ 0 ] / loop.length, sum[ 1 ] + at[ 1 ] / loop.length ], [ 0, 0 ] );
	const vertices = [ middle[ 0 ], y, middle[ 1 ], 0, 1, 0, 0, 0, ...loop.flatMap( ( { at } ) => [ at[ 0 ], y, at[ 1 ], 0, 1, 0, 0, 0 ] ) ];
	return { vertices, indices: loop.flatMap( ( _, index ) => [ 0, index + 1, ( index + 1 ) % loop.length + 1 ] ) };
}

/** Points along the outline (out by this much), about this far apart and evenly, with the outward normal there. */
export function along( area, out, apart ) {
	const loop = tableOutline( area, out );
	const sides = loop.map( ( from, index ) => {
		const to = loop[ ( index + 1 ) % loop.length ];
		return Math.hypot( to.at[ 0 ] - from.at[ 0 ], to.at[ 1 ] - from.at[ 1 ] );
	} );
	// As many as fit the whole way round, so that the last is not crowded against the first where the outline closes.
	const count = Math.max( 1, Math.round( sides.reduce( ( sum, length ) => sum + length, 0 ) / apart ) );
	const step = sides.reduce( ( sum, length ) => sum + length, 0 ) / count;
	const points = [];
	let left = 0;
	for ( let index = 0; index < loop.length; index++ ) {
		const [ from, to ] = [ loop[ index ], loop[ ( index + 1 ) % loop.length ] ];
		const length = sides[ index ];
		for ( ; left < length && points.length < count; left += step ) {
			const part = left / length;
			points.push( { at: [ from.at[ 0 ] + ( to.at[ 0 ] - from.at[ 0 ] ) * part, from.at[ 1 ] + ( to.at[ 1 ] - from.at[ 1 ] ) * part ], normal: normalize( [ from.normal[ 0 ] + ( to.normal[ 0 ] - from.normal[ 0 ] ) * part, 0, from.normal[ 1 ] + ( to.normal[ 1 ] - from.normal[ 1 ] ) * part ] ) } );
		}
		left -= length;
	}
	return points;
}

/** A rectangle x, z to x, z with rounded corners, as an outline: points going round with their outward normals. */
function roundedRectangle( [ x0, z0, x1, z1 ], corner ) {
	const arcs = [ [ x1 - corner, z0 + corner, Math.PI * 1.5 ], [ x1 - corner, z1 - corner, 0 ], [ x0 + corner, z1 - corner, Math.PI / 2 ], [ x0 + corner, z0 + corner, Math.PI ] ];
	return arcs.flatMap( ( [ x, z, from ] ) => Array.from( { length: 7 }, ( _, step ) => {
		const normal = [ Math.cos( from + step / 6 * Math.PI / 2 ), Math.sin( from + step / 6 * Math.PI / 2 ) ];
		return { at: [ x + normal[ 0 ] * corner, z + normal[ 1 ] * corner ], normal };
	} ) );
}

/** The gold moulding round the felt, half sunk into the table and over the felt's edge. @param {number[]} area the felt's */
export function feltMoulding( [ x0, z0, x1, z1 ] ) {
	const radius = 0.035;
	return railTube( roundedRectangle( [ x0 - radius / 2, z0 - radius / 2, x1 + radius / 2, z1 + radius / 2 ], 0.08 ), TABLE_Y, radius );
}

/** A tube of gold along an outline (see tableOutline) at this height. */
function railTube( loop, y, radius ) {
	const sides = 10;
	const vertices = [];
	for ( const { at, normal } of [ ...loop, loop[ 0 ] ] ) {
		for ( let side = 0; side <= sides; side++ ) {
			const turn = side / sides * Math.PI * 2;
			const direction = [ normal[ 0 ] * Math.cos( turn ), Math.sin( turn ), normal[ 1 ] * Math.cos( turn ) ];
			vertices.push( at[ 0 ] + direction[ 0 ] * radius, y + direction[ 1 ] * radius, at[ 1 ] + direction[ 2 ] * radius, ...direction, 0, 0 );
		}
	}
	return { vertices, indices: gridIndices( loop.length + 1, sides ) };
}

/** One slat: a thin upright board, its face turned out along the normal. */
function slat( { at, normal }, depth, width, bottom, top ) {
	const across = [ -normal[ 2 ], 0, normal[ 0 ] ];
	const corner = ( out, side, y ) => [ at[ 0 ] + normal[ 0 ] * out + across[ 0 ] * side, y, at[ 1 ] + normal[ 2 ] * out + across[ 2 ] * side ];
	const box = ( out, side ) => [ corner( out, side, bottom ), corner( out, side, top ) ];
	const faces = [ [ [ depth, -width ], [ depth, width ] ], [ [ 0, width ], [ depth, width ] ], [ [ 0, -width ], [ depth, -width ] ] ];
	return joined( ...faces.map( ( [ a, b ] ) => facet( [ ...box( ...a ), ...box( ...b ).reverse() ] ) ) );
}

/** A table from x, z to x, z (round at its x0 end), with its armrest and its pedestal. @param {number[]} area [x, z, x, z] */
function framedTable( area ) {
	const [ x0, z0, x1, z1 ] = area;
	const { base, core, slats, rail } = PEDESTAL;
	const floor = FLOOR_Y;
	const under = TABLE_Y - 0.21;
	const corner = ( x, z, y ) => [ x, y, z, 0, 1, 0, 0, 0 ];
	const far = 16; // the carpet: more than is seen, the shader fades it out
	const posts = along( area, -rail.inset, rail.posts ).map( ( { at } ) => moved( lathe( POST.map( ( [ radius, height ] ) => [ radius, height * ( height === 1 ? rail.height : 1 ) ] ) ), [ at[ 0 ], floor + base.height, at[ 1 ] ] ) );
	return {
		table: capped( area, 0, TABLE_Y ),
		armrest: swept( area, ARMREST, TABLE_Y ),
		trim: joined( swept( area, TRIM, TABLE_Y ), railTube( tableOutline( area, -rail.inset ), floor + base.height + rail.height, rail.radius ), ...posts ),
		apron: joined( swept( area, APRON, TABLE_Y ), swept( area, [ [ -base.inset, base.height ], [ -base.inset, 0 ] ], floor ), capped( area, -base.inset, floor + base.height ) ),
		slats: joined( ...along( area, -slats.inset, slats.apart ).map( ( point ) => slat( { at: point.at, normal: point.normal }, slats.depth, slats.width, floor + base.height, under ) ) ),
		core: swept( area, [ [ -core.inset, under - floor ], [ -core.inset, base.height ] ], floor ),
		floor: { vertices: [ ...corner( x0 - far, z0 - far, floor ), ...corner( x1 + far, z0 - far, floor ), ...corner( x0 - far, z1 + far, floor ), ...corner( x1 + far, z1 + far, floor ) ], indices: [ 0, 2, 1, 1, 2, 3 ] },
	};
}

/** How high the ball's ground is at this distance from the centre. */
function surfaceHeight( radius ) {
	for ( let index = GROUND.length - 1; index > 0; index-- ) {
		const [ inner, outer ] = [ GROUND[ index ], GROUND[ index - 1 ] ];
		if ( radius <= outer[ 0 ] && outer[ 0 ] > inner[ 0 ] ) {
			return inner[ 1 ] + ( outer[ 1 ] - inner[ 1 ] ) * ( radius - inner[ 0 ] ) / ( outer[ 0 ] - inner[ 0 ] );
		}
	}
	return GROUND[ 0 ][ 1 ];
}

export class Wheel3D {
	/**
	 * @param {HTMLCanvasElement} canvas a canvas without a context yet; throws when the browser has no WebGL
	 * @param {number} flatSize the width (CSS pixels) of the square canvas the game draws its flat wheel on
	 * @param {{taper?: number, fine?: boolean, slots?: number}} [options] taper: how much narrower the bowl is at its foot than
	 *   under its top; fine: the bowl of Roulette 3 (deflectors cut as gems, thin rings on its wall, a thicker roof);
	 *   slots: the wheel's pockets, 38 (American) or 37 (European)
	 */
	constructor( canvas, flatSize, { taper = 0, fine = false, slots = SLOTS } = {} ) {
		this.canvas = canvas;
		this.slots = slots;
		this.drawnScale = ( flatSize / 2 - EDGE_INSET ) / flatSize;
		// The camera, and where the felt under the wheel fades out. A page may set another view (Roulette 3).
		this.view = { eye: EYE, target: TARGET, halfWidthTan: HALF_WIDTH_TAN, halfHeightTan: HALF_HEIGHT_TAN, felt: [ 2.6, 4.1 ], feltColor: [ 0.03, 0.2, 0.1 ], feltArea: [ 0, 0, 0, 0 ] };
		this.board = null; // the betting table on the felt, see setBoard()
		this.frame = null; // the table's rim, see setFrame()
		this.moulding = null; // the gold round the felt, made again when the felt moves (see feltMoulding)
		const gl = canvas.getContext( 'webgl2', { antialias: true } ) || canvas.getContext( 'webgl', { antialias: true } );
		if ( ! gl ) {
			throw new Error( 'WebGL is not available' );
		}
		this.gl = gl;
		// WebGL 2 can smooth a texture of any size seen at a flat angle (mipmaps); WebGL 1 cannot.
		this.mipmaps = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
		this.program = this.#program();
		this.uniforms = Object.fromEntries( [ 'uViewProjection', 'uPlace', 'uTurn', 'uWheel', 'uEye', 'uBall', 'uKind', 'uDrawnScale', 'uWheelTurn', 'uFelt', 'uFeltColor', 'uFeltArea', 'uLamp', 'uFine', 'uTableArea', 'uHole' ].map( ( name ) => [ name, gl.getUniformLocation( this.program, name ) ] ) );
		this.shapes = {
			wheel: this.#shape( lathe( BODY, ( flatSize / 2 - EDGE_INSET ) / flatSize ) ),
			bowl: this.#shape( joined( lathe( wallLayers( taper, 4 ) ), lathe( fine ? [ ...ROOF, ...SLOPE ] : BOWL ) ) ),
			bowlGold: this.#shape( joined( lathe( fine ? ROOF_TOP : BOWL_TOP ), ...[ ...wallRings( taper, 4, fine ), ...RINGS ].map( ( ring ) => lathe( ring ) ), deflectors( fine ) ) ),
			wheelGold: this.#shape( joined( lathe( TURRET ), handles(), frets( slots ), ridges( slots ) ) ),
			ball: this.#shape( ballMesh() ),
			table: this.#shape( tableMesh() ),
			...Object.fromEntries( Object.entries( trapdoorMesh( 0, 0, slots, 0 ) ).map( ( [ name, mesh ] ) => [ name, this.#shape( mesh ) ] ) ),
		};
		this.texture = this.#texture();
		gl.useProgram( this.program );
		gl.enable( gl.DEPTH_TEST );
		gl.enable( gl.BLEND );
		gl.blendFunc( gl.ONE, gl.ONE_MINUS_SRC_ALPHA ); // colours are multiplied by their alpha in the shader
		gl.clearColor( 0, 0, 0, 0 );
		gl.uniform1i( this.uniforms.uWheel, 0 );
		gl.uniform1f( this.uniforms.uDrawnScale, ( flatSize / 2 - EDGE_INSET ) / flatSize );
	}

	/**
	 * Draws one frame.
	 *
	 * @param {HTMLCanvasElement} flat the wheel as the game drew it from above, without what is a shape here
	 * @param {number} turn how far the wheel has turned (radians, as the game's canvas turns)
	 * @param {{angle: number, radius: number, height: number, scale: number}|null} ball where the ball is: its
	 *   angle, its distance from the centre (of the wheel's radius), its height above the ground, its size (of a ball's)
	 * @param {{angle: number, open: number|number[]}|null} gate the pocket whose trapdoor is open, and how far (0: shut,
	 *   1: open; both doors or each)
	 */
	render( flat, turn, ball, gate ) {
		const { gl, canvas, uniforms, shapes } = this;
		const ratio = window.devicePixelRatio || 1;
		const [ width, height ] = [ Math.round( ( canvas.clientWidth || 600 ) * ratio ), Math.round( ( canvas.clientHeight || 338 ) * ratio ) ];
		if ( canvas.width !== width || canvas.height !== height ) {
			Object.assign( canvas, { width, height } );
		}
		gl.viewport( 0, 0, width, height );
		gl.clear( gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT );
		const { eye, target, felt, feltColor, feltArea = [ 0, 0, 0, 0 ], lamp = [ 1.5, 2, -1 ], fine = 0 } = this.view;
		gl.uniformMatrix4fv( uniforms.uViewProjection, false, multiply( perspective( 2 * Math.atan( this.#halfHeightTan( width, height ) ), width / height, 0.1, 40 ), lookAt( eye, target ) ) );
		gl.uniform3fv( uniforms.uEye, eye );
		gl.uniform2fv( uniforms.uFelt, felt );
		gl.uniform3fv( uniforms.uFeltColor, feltColor );
		gl.uniform4fv( uniforms.uFeltArea, feltArea );
		gl.uniform3fv( uniforms.uLamp, lamp );
		gl.uniform1f( uniforms.uFine, fine );
		gl.bindTexture( gl.TEXTURE_2D, this.texture );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat );
		if ( this.mipmaps ) {
			gl.generateMipmap( gl.TEXTURE_2D );
		}
		const place = ball ? Wheel3D.#ballPlace( ball ) : [ 0, 0, 0, 0 ];
		const here = [ 0, 0, 0, 1 ];
		gl.uniform4fv( uniforms.uBall, place );
		gl.uniform2f( uniforms.uWheelTurn, Math.cos( turn ), Math.sin( turn ) );
		// The drawing on the wheel is already turned; the gold that stands on the wheel turns here.
		gl.uniform2f( uniforms.uTurn, 1, 0 );
		gl.uniform4fv( uniforms.uTableArea, this.frame?.area ?? [ 0, 0, 0, 0 ] );
		const opened = gate !== null && gate !== undefined && Math.max( ...[ gate.open ].flat() ) > 0.001;
		gl.uniform4f( uniforms.uHole, opened ? gate.angle : 0, opened ? Math.PI / this.slots * TRAPDOOR.width : 0, TRAPDOOR.inner, TRAPDOOR.outer );
		this.#draw( shapes.wheel, 0, here );
		gl.uniform4f( uniforms.uHole, 0, 0, 0, 0 );
		this.#draw( shapes.bowl, 5, here );
		this.#draw( shapes.bowlGold, 3, here );
		if ( opened ) {
			const meshes = trapdoorMesh( gate.angle, gate.open, this.slots, this.drawnScale );
			for ( const [ name, kind ] of [ [ 'hole', 4 ], [ 'coins', 3 ], [ 'doors', 0 ], [ 'doorEdges', 5 ], [ 'hinges', 3 ] ] ) {
				gl.bindBuffer( gl.ARRAY_BUFFER, shapes[ name ].vertices );
				gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( meshes[ name ].vertices ), gl.DYNAMIC_DRAW );
				this.#draw( shapes[ name ], kind, here );
			}
		}
		if ( ball ) {
			this.#draw( shapes.ball, 1, place );
		}
		gl.uniform2f( uniforms.uTurn, Math.cos( turn ), Math.sin( turn ) );
		this.#draw( shapes.wheelGold, 3, here );
		gl.uniform2f( uniforms.uTurn, 1, 0 );
		// What lies under the wheel comes last, the carpet last of all: what is hidden is then not worked out.
		if ( feltArea[ 2 ] > feltArea[ 0 ] ) {
			if ( this.moulding?.key !== feltArea.join() ) {
				this.moulding = { key: feltArea.join(), shape: this.#shape( feltMoulding( feltArea ) ) };
			}
			this.#draw( this.moulding.shape, 3, here );
		}
		if ( this.frame ) {
			this.#draw( this.frame.armrest, 8, here );
			this.#draw( this.frame.trim, 3, here );
			this.#draw( this.frame.apron, 5, here );
			this.#draw( this.frame.slats, 5, here );
			this.#draw( this.frame.core, 9, here );
		}
		this.#drawBoard( here );
		this.#draw( this.frame?.table ?? shapes.table, 2, here );
		if ( this.frame ) {
			this.#draw( this.frame.floor, 7, here );
		}
	}

	/** The half height of the view at distance 1: the wheel fills the width, as long as it fits the height. */
	#halfHeightTan( width, height ) {
		return Math.max( this.view.halfWidthTan * height / width, this.view.halfHeightTan );
	}

	/**
	 * Ends the table at this area (x, z to x, z; round at the wheel's end, x0): a leather armrest round it, a
	 * pedestal with a gold foot rail under it and a carpet under that; or (null) lets it run on.
	 */
	setFrame( area ) {
		const meshes = area ? framedTable( area ) : null;
		this.frame = meshes && { area, ...Object.fromEntries( Object.entries( meshes ).map( ( [ name, mesh ] ) => [ name, this.#shape( mesh ) ] ) ) };
	}

	/**
	 * Lays a canvas (the game's betting table) flat on the felt, or takes it off (null).
	 *
	 * @param {HTMLCanvasElement|null} canvas
	 * @param {{x: number[], z: number[], v: number[]}} [area] from where to where it lies (x: left to right, z: far
	 *   to near) and which part of the canvas's height is shown (0 to 1, top to bottom)
	 */
	setBoard( canvas, area ) {
		if ( ! canvas ) {
			this.board = null;
			return;
		}
		const y = TABLE_Y + 0.003;
		const corner = ( x, z, u, v ) => [ x, y, z, 0, 1, 0, u, v ];
		const vertices = [ corner( area.x[ 0 ], area.z[ 0 ], 0, area.v[ 0 ] ), corner( area.x[ 1 ], area.z[ 0 ], 1, area.v[ 0 ] ), corner( area.x[ 0 ], area.z[ 1 ], 0, area.v[ 1 ] ), corner( area.x[ 1 ], area.z[ 1 ], 1, area.v[ 1 ] ) ].flat();
		this.board = { canvas, area, y, chips: null, shape: this.#shape( { vertices, indices: [ 0, 2, 1, 1, 2, 3 ] } ), texture: this.board?.texture ?? this.#texture(), dirty: true };
	}

	/**
	 * Stands the chips of the betting table up: each is a stack of thin cylinders over the chip the game drew flat.
	 * Every chip of a stack shows a picture of a chip from somewhere on the canvas: on its top, and that picture's
	 * edge down its side.
	 *
	 * @param {{u: number, v: number, radius: number, layers: {u: number, v: number, radius: number}[]}[]} chips
	 *   where a stack stands and how wide it is, and the picture of each of its chips from the bottom up; in parts of
	 *   the canvas's width and height (a radius: of its width)
	 */
	setChips( chips ) {
		const { gl, board } = this;
		if ( ! board ) {
			return;
		}
		const { area, y } = board;
		const [ wide, deep ] = [ area.x[ 1 ] - area.x[ 0 ], area.z[ 1 ] - area.z[ 0 ] ];
		const [ sides, tall ] = [ 20, board.canvas.width / board.canvas.height ];
		const [ vertices, indices ] = [ [], [] ];
		let room = 1000; // chips: what 16-bit indices hold
		for ( const chip of chips ) {
			const centre = [ area.x[ 0 ] + chip.u * wide, area.z[ 0 ] + ( chip.v - area.v[ 0 ] ) / ( area.v[ 1 ] - area.v[ 0 ] ) * deep ];
			chip.layers.slice( 0, Math.min( CHIP_STACK, room ) ).forEach( ( picture, layer ) => {
				room--;
				const first = vertices.length / 8;
				const [ foot, top ] = [ y + layer * CHIP_HEIGHT, y + ( layer + 1 ) * CHIP_HEIGHT ];
				// Every other chip lies a little off the middle, as in a stack made by hand.
				const reach = chip.radius * CHIP_SCALE * wide * ( layer % 2 === 0 ? 1 : 0.96 );
				for ( let part = 0; part <= sides; part++ ) {
					const [ cos, sin ] = [ Math.cos( part / sides * Math.PI * 2 ), Math.sin( part / sides * Math.PI * 2 ) ];
					// The picture is taken a little inside its edge.
					const [ u, v ] = [ picture.u + cos * picture.radius * 0.86, picture.v + sin * picture.radius * 0.86 * tall ];
					const [ x, z ] = [ centre[ 0 ] + cos * reach, centre[ 1 ] + sin * reach ];
					vertices.push( x, top, z, 0, 1, 0, u, v, x, top, z, cos, 0, sin, u, v, x, foot, z, cos, 0, sin, u, v );
					if ( part > 0 ) {
						const at = first + part * 3;
						indices.push( first, at, at - 3, at - 2, at + 1, at - 1, at - 1, at + 1, at + 2 );
					}
				}
			} );
		}
		board.chips ??= { vertices: gl.createBuffer(), indices: gl.createBuffer(), count: 0 };
		gl.bindBuffer( gl.ARRAY_BUFFER, board.chips.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( vertices ), gl.DYNAMIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, board.chips.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, new Uint16Array( indices ), gl.DYNAMIC_DRAW );
		board.chips.count = indices.length;
	}

	/** The betting table was drawn again: its picture is taken anew at the next frame. */
	boardChanged() {
		if ( this.board ) {
			this.board.dirty = true;
		}
	}

	#drawBoard( here ) {
		const { gl, board } = this;
		if ( ! board ) {
			return;
		}
		gl.bindTexture( gl.TEXTURE_2D, board.texture );
		if ( board.dirty ) {
			gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, board.canvas );
			if ( this.mipmaps ) {
				gl.generateMipmap( gl.TEXTURE_2D );
			}
			board.dirty = false;
		}
		this.#draw( board.shape, 6, here );
		if ( board.chips?.count ) {
			this.#draw( board.chips, 6, here );
		}
		gl.bindTexture( gl.TEXTURE_2D, this.texture );
	}

	/**
	 * The place on the betting table's canvas under a point of the screen.
	 *
	 * @returns {{u: number, v: number}|null} parts of the canvas's width and height; null beside the betting table
	 */
	pick( clientX, clientY ) {
		const { board, canvas, view } = this;
		const box = canvas.getBoundingClientRect();
		if ( ! board || ! box.width || ! box.height ) {
			return null;
		}
		// The ray from the camera through that point, and where it meets the table.
		const tan = this.#halfHeightTan( box.width, box.height );
		const across = ( ( clientX - box.left ) / box.width * 2 - 1 ) * tan * box.width / box.height;
		const upwards = ( 1 - ( clientY - box.top ) / box.height * 2 ) * tan;
		const { right, up, back } = cameraAxes( view.eye, view.target );
		const ray = right.map( ( value, axis ) => value * across + up[ axis ] * upwards - back[ axis ] );
		if ( ray[ 1 ] >= 0 ) {
			return null;
		}
		const reach = ( board.y - view.eye[ 1 ] ) / ray[ 1 ];
		const [ x, z ] = [ view.eye[ 0 ] + ray[ 0 ] * reach, view.eye[ 2 ] + ray[ 2 ] * reach ];
		const { area } = board;
		const [ u, down ] = [ ( x - area.x[ 0 ] ) / ( area.x[ 1 ] - area.x[ 0 ] ), ( z - area.z[ 0 ] ) / ( area.z[ 1 ] - area.z[ 0 ] ) ];
		return u < 0 || u > 1 || down < 0 || down > 1 ? null : { u, v: area.v[ 0 ] + down * ( area.v[ 1 ] - area.v[ 0 ] ) };
	}

	/** The ball's centre and radius: it lies on the ground under it. On the drawing, down is towards the camera. */
	static #ballPlace( { angle, radius, height, scale } ) {
		const size = BALL_RADIUS * scale;
		const ground = radius < POCKET_INNER + BALL_RADIUS ? -POCKET_DEPTH : surfaceHeight( Math.min( radius, ORBIT_RADIUS ) );
		return [ Math.cos( angle ) * radius, ground + size + height, Math.sin( angle ) * radius, size ];
	}

	#draw( shape, kind, place ) {
		const { gl, program, uniforms } = this;
		gl.uniform1f( uniforms.uKind, kind );
		gl.uniform4fv( uniforms.uPlace, place );
		gl.bindBuffer( gl.ARRAY_BUFFER, shape.vertices );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, shape.indices );
		[ [ 'aPosition', 3, 0 ], [ 'aNormal', 3, 12 ], [ 'aUv', 2, 24 ] ].forEach( ( [ name, size, offset ] ) => {
			const location = gl.getAttribLocation( program, name );
			gl.enableVertexAttribArray( location );
			gl.vertexAttribPointer( location, size, gl.FLOAT, false, 32, offset );
		} );
		gl.drawElements( gl.TRIANGLES, shape.count, gl.UNSIGNED_SHORT, 0 );
	}

	#shape( { vertices, indices } ) {
		const { gl } = this;
		const buffers = { vertices: gl.createBuffer(), indices: gl.createBuffer(), count: indices.length };
		gl.bindBuffer( gl.ARRAY_BUFFER, buffers.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( vertices ), gl.STATIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, buffers.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, new Uint16Array( indices ), gl.STATIC_DRAW );
		return buffers;
	}

	#texture() {
		const { gl } = this;
		const texture = gl.createTexture();
		gl.bindTexture( gl.TEXTURE_2D, texture );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this.mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR );
		return texture;
	}

	#program() {
		const { gl } = this;
		const program = gl.createProgram();
		for ( const [ type, source ] of [ [ gl.VERTEX_SHADER, VERTEX_SHADER ], [ gl.FRAGMENT_SHADER, FRAGMENT_SHADER ] ] ) {
			const shader = gl.createShader( type );
			gl.shaderSource( shader, source );
			gl.compileShader( shader );
			if ( ! gl.getShaderParameter( shader, gl.COMPILE_STATUS ) ) {
				throw new Error( `Wheel shader: ${ gl.getShaderInfoLog( shader ) }` );
			}
			gl.attachShader( program, shader );
		}
		gl.linkProgram( program );
		if ( ! gl.getProgramParameter( program, gl.LINK_STATUS ) ) {
			throw new Error( `Wheel program: ${ gl.getProgramInfoLog( program ) }` );
		}
		return program;
	}
}
