// The disco ball of the snow page, drawn with WebGL by one fragment shader: when the music starts it comes down from
// the top on its chain; once it hangs it turns and throws rays of light for as long as the music plays, and when the
// music stops it goes back up. It leans a little with the wind that moves the snow.
import { snowParam, snowParamBool, snowParamColour } from './params.js';
import { drawFlatBall, hexColour } from './DiscoBallFlat.js';

// The ball's colours: the shader's uniform, the panel's setting, and the colour when nothing is set (as in SnowScene.js).
const COLOURS = [
	[ 'u_lamps[0]', 'discoLightColor1', '#ff40a6' ],
	[ 'u_lamps[1]', 'discoLightColor2', '#40e6ff' ],
	[ 'u_lamps[2]', 'discoLightColor3', '#ffd94d' ],
	[ 'u_mirror', 'discoMirrorColor', '#333847' ],
	[ 'u_gap', 'discoGapColor', '#0d0f14' ],
	[ 'u_glowTint', 'discoGlowColor', '#cce0ff' ],
	[ 'u_chainTint', 'discoChainColor', '#bdc4d9' ],
	[ 'u_anchorTint', 'discoAnchorColor', '#ccd4e8' ],
];

// The picture is a square: the chain hangs from the middle of its top edge, the ball is a sixth of its width, and the rest is room for
// the rays of light.
const WIDTH = 1600;
const HEIGHT = 1600;
const ZOOM = 1.6; // the picture is this many times wider than the part of it the ball and chain are measured in
const SEGMENTS = 10; // the chain is drawn through this many pieces
const SEGMENT = 0.0257; // one piece, in the widths the ball is measured in (the ball is 0.31 wide)
const CHAIN_CURVE = 1.8; // 1: the chain stays straight as it leans; more: it bends towards the ball
const BELLY_LAG = 0.25; // px the chain's middle stays behind per px/s of the ball's speed
const BELLY_SPRING = 45; // the chain's own, quicker spring: it wobbles a moment before it hangs still again
const BELLY_DAMPING = 3.5;

/**
 * The ball's settings, from the control panel ("Disco Ball"); the defaults are repeated there (SnowScene.js).
 * How it moves: it hangs still in the middle and leans a few px the way the snow's wind blows, however strong the
 * wind is set; a soft spring carries it a little past that and back (its inertia), and the light chain bellies out.
 */
const settings = () => ( {
	visible: snowParamBool( 'discoVisible', true ),
	size: snowParam( 'discoSize', 1 ), // 1: as designed
	rows: snowParam( 'discoMirrorRows', 42 ),
	turn: snowParam( 'discoTurnSpeed', 0.7 ), // radians per second
	dropMs: Math.max( 100, snowParam( 'discoDropSeconds', 2.6 ) * 1000 ), // the way down, and back up
	chain: Math.max( 0.2, snowParam( 'discoChainLength', 1 ) ), // 1: as designed
	party: snowParamBool( 'discoPartyLights', true ), // spots of coloured light; off: the first lighting, beams only
	glow: snowParam( 'discoGlow', 1 ),
	beams: snowParam( 'discoBeams', 1 ),
	spots: snowParam( 'discoSpots', 1 ),
	lean: snowParam( 'discoLean', 10 ), // px the strongest wind takes the ball's anchor (the end of the chain)
	leanLimit: snowParam( 'discoLeanLimit', 13 ), // never further than this, swing included
	spring: snowParam( 'discoSpring', 9 ), // pull towards where the wind wants it, per second squared
	damping: snowParam( 'discoDamping', 2.4 ), // per second: one small swing past, then rest
	belly: snowParam( 'discoChainBelly', 6 ), // px the strongest wind pushes the chain's middle
} );

const VERTEX = 'attribute vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }';

const FRAGMENT = `
precision highp float;
uniform vec2 u_size;   // px
uniform float u_turn;  // the ball's rotation, radians
uniform float u_chain[11];  // how far sideways each point of the chain is, from the top one (0) to the ball's top,
uniform float u_chainY[11]; // and how far down
uniform float u_tilt;  // how far the ball is tipped around its anchor, the end of the chain; radians
uniform float u_shine; // 0: no rays (music paused), 1: rays
uniform float u_rows;    // rows of mirrors from pole to pole
uniform float u_segment; // the length of one of the chain's ten pieces
uniform vec3 u_light;    // how strong the glow, the beams and the spots of light are (1: as designed)
uniform vec3 u_lamps[3];  // the colours of the lamps that shine on the ball
uniform vec3 u_mirror;    // the mirrors' own colour
uniform vec3 u_gap;       // between the mirrors
uniform vec3 u_glowTint;  // the glow around the ball
uniform vec3 u_chainTint; // the chain
uniform vec3 u_anchorTint; // the anchor on top of the ball
uniform float u_look;  // which lighting: 0 "classic" (beams only), 1 "party" (beams and spots of coloured light)

const float PI = 3.14159265;
const float ZOOM = 1.6;
const float R = 0.155;                // the ball's radius
const float LINK = 0.0119;

// The coloured lamps the mirrors reflect, and the white one that lights the ball.
vec3 lampGlint(vec3 mirror, vec3 lamp, float tightness) {
	return vec3(pow(max(dot(reflect(vec3(0.0, 0.0, -1.0), mirror), normalize(lamp)), 0.0), tightness));
}

vec4 ball(vec2 d, float r) {
	vec3 n = vec3(d.x, -d.y, sqrt(max(R * R - r * r, 0.0))) / R;
	float lat = asin(clamp(n.y, -1.0, 1.0));
	float lon = mod(atan(n.x, n.z) + u_turn, 2.0 * PI);
	float latStep = PI / u_rows;
	float row = floor(lat / latStep);
	float latMid = (row + 0.5) * latStep;
	float columns = max(4.0, floor(2.0 * u_rows * cos(latMid)));
	float lonStep = 2.0 * PI / columns;
	float column = floor(lon / lonStep);
	float lonMid = (column + 0.5) * lonStep - u_turn;
	// Each mirror is flat: it has one direction for all its points.
	vec3 mirror = vec3(cos(latMid) * sin(lonMid), sin(latMid), cos(latMid) * cos(lonMid));
	vec2 inTile = abs(vec2(fract(lon / lonStep), fract(lat / latStep)) - 0.5);
	float glass = step(inTile.x, 0.42) * step(inTile.y, 0.42); // 0 in the gaps between the mirrors
	float noise = fract(sin(row * 57.0 + column * 13.1) * 437.585);
	float lit = max(dot(mirror, normalize(vec3(-0.45, 0.6, 0.66))), 0.0);
	vec3 colour = u_mirror + lit * 0.6 + noise * 0.14;
	colour += lampGlint(mirror, vec3(0.0, 0.866, 0.5), 50.0) * u_lamps[0] * 2.0;
	colour += lampGlint(mirror, vec3(-0.75, -0.433, 0.5), 50.0) * u_lamps[1] * 2.0;
	colour += lampGlint(mirror, vec3(0.75, -0.433, 0.5), 50.0) * u_lamps[2] * 2.0;
	colour = mix(u_gap, colour, glass) * mix(0.5, 1.0, n.z); // darker towards the edge: it is round
	return vec4(colour, smoothstep(R, R - 0.0016, r));
}

// One chain link: seen from the front (an oval ring with a clear hole) or from the side (a short bar that passes
// through the rings above and below it), in turn. Returns (how much metal, how bright).
// A round steel wire: "across" is where on the wire's width this is (-1 one edge, 0 its middle, 1 the other edge),
// "side" which way that edge faces in the picture. Lit from the upper left, with a cool light from the right behind
// it that picks out its other edge. Returns its brightness.
float wire(float across, vec2 side) {
	vec3 normal = vec3(side * across, sqrt(max(1.0 - across * across, 0.0)));
	float lit = max(dot(normal, normalize(vec3(-0.5, -0.6, 0.62))), 0.0);
	float rim = max(dot(normal, normalize(vec3(0.8, 0.45, 0.2))), 0.0);
	return 0.07 + 0.6 * lit + 1.5 * pow(lit, 22.0) + 0.3 * pow(rim, 3.0); // deep shade, a bright body, a sharp gleam
}

vec2 link(vec2 q, float index) {
	vec2 p = vec2(q.x - 0.5, q.y - (index + 0.5) * LINK);
	if (mod(index, 2.0) < 0.5) {
		// From the front: a ring of thick wire.
		vec2 around = p / vec2(0.0038, 0.0091);
		float across = (length(around) - 0.76) / 0.24;
		return vec2(smoothstep(1.0, 0.82, abs(across)), wire(across, normalize(around + 0.0001)));
	}
	// From the side: the same ring seen edge on, a short bar; it goes through the rings above and below, in whose
	// shade its ends lie.
	float across = p.x / 0.0012;
	float shade = 0.45 + 0.55 * smoothstep(0.0062, 0.002, abs(p.y));
	return vec2(smoothstep(1.0, 0.6, abs(across)) * smoothstep(0.0072, 0.0062, abs(p.y)), wire(across, vec2(1.0, 0.0)) * shade);
}

// q: across the chain from its middle (x, around 0.5) and along it from its top (y).
vec4 chain(vec2 q) {
	float index = floor(q.y / LINK);
	// The rings lie over the bars, so each link stands apart from the next.
	vec2 metal = vec2(0.0);
	for (float near = -1.0; near <= 1.0; near += 1.0) {
		vec2 one = link(q, index + near);
		if (one.x > metal.x || (one.x > 0.5 && one.y > metal.y)) {
			metal = one;
		}
	}
	return vec4(u_chainTint * metal.y, metal.x);
}

// The lamps that shine on the ball, as (direction, colour): three of them, pink, light blue and yellow.
vec3 lampDirection(float lamp) {
	// Placed so that their spots on the ball stand in a triangle: top, lower left, lower right, half way out.
	if (lamp < 0.5) return vec3(0.0, 0.866, 0.5);
	if (lamp < 1.5) return vec3(-0.75, -0.433, 0.5);
	return vec3(0.75, -0.433, 0.5);
}

vec3 lampTint(float lamp) {
	if (lamp < 0.5) return u_lamps[0];
	if (lamp < 1.5) return u_lamps[1];
	return u_lamps[2];
}

vec3 lampColour(float lamp) {
	// A little lighter than on the mirrors: light in the air.
	return mix(lampTint(lamp), vec3(1.0), 0.3);
}

// The "party" lighting, second part: from each place on the ball where a lamp is mirrored towards us, a fan of thin
// rays in that lamp's colour, turning slowly, and a small star of light on the place itself.
vec3 fans(vec2 d) {
	vec3 thrown = vec3(0.0);
	for (float lamp = 0.0; lamp < 2.5; lamp += 1.0) {
		// The mirror that shows the lamp faces halfway between the lamp and us.
		vec3 facing = normalize(normalize(lampDirection(lamp)) + vec3(0.0, 0.0, 1.0));
		vec2 spot = vec2(facing.x, -facing.y);
		vec2 from = d - spot * R;
		float far = length(from);
		// Each spot shines outwards, away from the ball's middle: the three fans hardly cross.
		float outwards = smoothstep(0.0, 0.6, dot(from / max(far, 0.0001), normalize(spot)));
		float rays = pow(abs(sin(atan(from.y, from.x) * (3.0 + lamp) + u_turn * (0.5 + 0.13 * lamp) + lamp)), 420.0);
		float reach = pow(clamp(1.0 - far / 0.62, 0.0, 1.0), 1.5);
		thrown += lampTint(lamp) * (rays * reach * outwards * 0.3 + exp(-far * 55.0) * 0.35); // the spot's own colour, nothing mixed in
	}
	return thrown;
}

// The "party" lighting: the spots of coloured light the mirrors throw around the room, drawn as if the picture were a
// wall behind the ball. Each mirror's spot is where that mirror points; they wander sideways as the ball turns, and
// grow and stretch the further out they land.
vec3 spots(vec2 d, float r) {
	vec3 seen = normalize(vec3(d.x, -d.y, 0.2));
	float lat = asin(clamp(seen.y, -1.0, 1.0));
	float lon = mod(atan(seen.x, seen.z) + u_turn * 0.6 + u_tilt * 1.5, 2.0 * PI);
	float latStep = PI / 15.0;
	float row = floor(lat / latStep);
	float columns = max(3.0, floor(30.0 * cos((row + 0.5) * latStep)));
	float lonStep = 2.0 * PI / columns;
	float column = floor(lon / lonStep);
	float spot = smoothstep(0.33, 0.1, length(vec2(fract(lon / lonStep), fract(lat / latStep)) - 0.5));
	float noise = fract(sin(row * 57.0 + column * 13.1) * 437.585);
	vec3 tint = lampColour(floor(fract(noise * 7.0) * 3.0)); // one of the colours that shine on the ball
	float away = max(r - R, 0.0);
	float reach = smoothstep(0.0, 0.04, away) * pow(clamp(1.0 - away / 0.64, 0.0, 1.0), 1.2);
	return tint * spot * step(0.3, noise) * reach * 0.15; // very faint; and not every mirror throws one
}

// Light around the ball: a glow, and beams in the lamps' colours that turn with it.
// d: from the ball's middle, in the ball's own upright (so the beams tip and swing with the ball).
vec3 light(vec2 d, float r) {
	float away = max(r - R, 0.0);
	// The glow: a thin rim of light on the ball, a soft halo around it, and a faint haze.
	vec3 glow = u_glowTint * (exp(-away * 80.0) * 0.4 + exp(-away * 20.0) * 0.14 + exp(-away * 6.0) * 0.05);
	// The beams swing with the ball, a little more than it tips.
	float angle = atan(d.y, d.x) + u_tilt * 1.5;
	float reach = pow(clamp(1.0 - away / 0.62, 0.0, 1.0), 1.3); // very long, and faded out before the picture's edge
	vec3 beams = vec3(0.0);
	beams += pow(abs(sin(angle * 3.0 + u_turn * 0.9)), 500.0) * u_lamps[0];
	beams += pow(abs(sin(angle * 3.0 - u_turn * 0.6 + 0.9)), 500.0) * u_lamps[1];
	beams += pow(abs(sin(angle * 2.0 + u_turn * 0.5 + 2.1)), 700.0) * u_lamps[2];
	beams += pow(abs(sin(angle * 4.0 - u_turn * 1.1 + 4.0)), 700.0) * u_lamps[0];
	beams += pow(abs(sin(angle * 5.0 + u_turn * 0.4 + 1.3)), 900.0) * u_lamps[1];
	vec3 thrown = beams * reach * 0.2 * u_light.y; // hair-thin and see-through: the "classic" lighting
	if (u_look > 0.5) {
		thrown = spots(d, r) * u_light.z; // no beams from the middle here: every ray starts on a lit spot, in its colour; // the "party" lighting: fainter beams, and the mirrors' spots of light
	}
	return glow * u_light.x + thrown * u_shine;
}

void main() {
	vec2 picture = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.x;
	// The chain and the ball are drawn ZOOM times smaller than the picture, around its top middle: the room around
	// them is for the beams.
	vec2 q = (picture - vec2(0.5, 0.0)) * ZOOM + vec2(0.5, 0.0);
	// The chain's curve at this height, between its points: how far sideways it is, how far along the chain this
	// is, and how upright this piece of it stands (1: straight down).
	float lean = 0.0;
	float along = 0.0;
	float upright = 1.0;
	for (int i = 0; i < 10; i++) {
		float piece = max(u_chainY[i + 1] - u_chainY[i], 0.0001);
		float part = clamp((q.y - u_chainY[i]) / piece, 0.0, 1.0);
		lean += (u_chain[i + 1] - u_chain[i]) * part;
		along += u_segment * part;
		if (part > 0.0 && part < 1.0) {
			upright = piece / u_segment;
		}
	}
	// The ball hangs from the chain's end, tipped around it as it swings.
	vec2 hang = vec2(sin(u_tilt), cos(u_tilt));
	vec2 d = q - (vec2(0.5 + u_chain[10], u_chainY[10]) + hang * R);
	float r = length(d);

	vec2 own = vec2(d.x * hang.y - d.y * hang.x, d.x * hang.x + d.y * hang.y); // d in the ball's own upright
	vec3 colour = light(own, r) * smoothstep(0.0, 0.06, min(picture.x, 1.0 - picture.x)); // faded out at the picture's sides
	float alpha = clamp(max(colour.r, max(colour.g, colour.b)), 0.0, 1.0);
	vec4 metal = chain(vec2(0.5 + (q.x - 0.5 - lean) * upright, along));
	metal.a *= step(q.y, u_chainY[10]);
	// The anchor on top of the ball, a small steel cylinder in two halves with a black ring between them: the lower
	// half is fixed to the ball and turns with it (its grooves show it), the upper half hangs on the chain and does not.
	vec2 anchor = vec2(own.x / 0.0136, (own.y + R + 0.007) / 0.013); // -1 to 1 across; -1 (top) to 1 (in the ball)
	float anchorMetal = smoothstep(0.0015, 0.0, max(abs(own.x) - 0.0136, abs(own.y + R + 0.007) - 0.013));
	float round = sqrt(max(1.0 - anchor.x * anchor.x, 0.0)); // a cylinder: brightest in the middle
	float steel = 0.28 + 0.6 * round + 0.5 * pow(max(1.0 - abs(anchor.x + 0.35), 0.0), 8.0);
	float grooves = 0.72 + 0.28 * step(0.5, fract((asin(clamp(anchor.x, -1.0, 1.0)) + u_turn) * 7.0 / PI));
	steel *= anchor.y > 0.0 ? grooves : 1.0;
	steel *= smoothstep(0.1, 0.16, abs(anchor.y)); // the black ring
	metal = mix(metal, vec4(u_anchorTint * steel, 1.0), anchorMetal);
	colour = mix(colour, metal.rgb, metal.a);
	alpha = max(alpha, metal.a);
	if (r < R) {
		// Its mirrors tip with it: seen in the ball's own upright.
		vec4 mirrors = ball(own, r);
		colour = mix(colour, mirrors.rgb, mirrors.a);
		alpha = max(alpha, mirrors.a);
	}
	if (u_look > 0.5) {
		// Over everything, the ball too: the rays start on it.
		colour += fans(own) * u_light.y * u_shine;
		alpha = max(alpha, clamp(max(colour.r, max(colour.g, colour.b)), 0.0, 1.0));
	}
	gl_FragColor = vec4(min(colour, 1.0) * alpha, alpha); // premultiplied, over a see-through canvas
}`;

/** @return {WebGLProgram|null} the shader program, in use, or null (with a warning) when it cannot be built */
function buildProgram( gl ) {
	const program = gl.createProgram();
	for ( const [ type, source ] of [ [ gl.VERTEX_SHADER, VERTEX ], [ gl.FRAGMENT_SHADER, FRAGMENT ] ] ) {
		const shader = gl.createShader( type );
		gl.shaderSource( shader, source );
		gl.compileShader( shader );
		if ( ! gl.getShaderParameter( shader, gl.COMPILE_STATUS ) ) {
			console.warn( 'The snow page has no disco ball: shader error.', gl.getShaderInfoLog( shader ) );
			return null;
		}
		gl.attachShader( program, shader );
	}
	gl.linkProgram( program );
	if ( ! gl.getProgramParameter( program, gl.LINK_STATUS ) ) {
		console.warn( 'The snow page has no disco ball: program error.', gl.getProgramInfoLog( program ) );
		return null;
	}
	gl.useProgram( program );
	// One rectangle over the whole canvas; the shader does the rest.
	gl.bindBuffer( gl.ARRAY_BUFFER, gl.createBuffer() );
	gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( [ -1, -1, 1, -1, -1, 1, 1, 1 ] ), gl.STATIC_DRAW );
	const position = gl.getAttribLocation( program, 'a_position' );
	gl.enableVertexAttribArray( position );
	gl.vertexAttribPointer( position, 2, gl.FLOAT, false, 0, 0 );
	gl.uniform2f( gl.getUniformLocation( program, 'u_size' ), WIDTH, HEIGHT );
	return program;
}

/**
 * The ball is not an element of the page: it is drawn on a canvas of its own, which the snow scene (window.snowEngine)
 * draws in the middle of its snowfall, so that some snowflakes fall behind the ball and some in front of it.
 *
 * @return {{ setPlaying: (isPlaying: boolean) => void, stop: () => void }} tell it when the music plays or pauses;
 *         `stop` removes it
 */
export function startDiscoBall() {
	const newCanvas = () => Object.assign( document.createElement( 'canvas' ), { width: WIDTH, height: HEIGHT } );
	let canvas = newCanvas();
	// The picture is kept after it is drawn: the snow scene copies it later in the frame.
	const gl = canvas.getContext( 'webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true } );
	const program = gl === null ? null : buildProgram( gl );
	const engine = window.snowEngine;
	if ( engine === undefined ) {
		console.warn( 'The snow page has no disco ball: no snow scene.' );
		return { setPlaying() {}, stop() {} };
	}
	// Without WebGL (or its shader) the ball is drawn with the 2D canvas (DiscoBallFlat.js), on a canvas of its own:
	// one that has a WebGL context cannot also have a 2D one.
	let flat = null;
	if ( program === null ) {
		canvas = gl === null ? canvas : newCanvas();
		flat = canvas.getContext( '2d' );
		if ( flat === null ) {
			console.warn( 'The snow page has no disco ball: neither WebGL nor a 2D canvas.' );
			return { setPlaying() {}, stop() {} };
		}
		console.warn( '[DiscoBall] WebGL is not available: drawing with the 2D canvas' );
	}
	const uniforms = program === null ? {} : { rows: gl.getUniformLocation( program, 'u_rows' ), segment: gl.getUniformLocation( program, 'u_segment' ), light: gl.getUniformLocation( program, 'u_light' ), look: gl.getUniformLocation( program, 'u_look' ), turn: gl.getUniformLocation( program, 'u_turn' ), chain: gl.getUniformLocation( program, 'u_chain' ), chainY: gl.getUniformLocation( program, 'u_chainY' ), tilt: gl.getUniformLocation( program, 'u_tilt' ), shine: gl.getUniformLocation( program, 'u_shine' ) };
	const still = window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
	const state = { turn: 0, shine: 0, playing: false, down: 0, frame: 0, last: 0, breeze: 0, lean: 0, leanSpeed: 0, belly: 0, bellySpeed: 0, unit: 1 }; // down: 0 (up, out of sight) to 1; lean: px
	const layer = { source: canvas, x: 0, y: 0, width: 0, height: 0 };
	let set = settings(); // read again every frame: the panel changes them while the ball hangs
	const shown = () => ( engine.isDarkTheme && set.visible ? layer : null ); // a thing of the night: not in the light theme

	// Where it hangs in the scene: in the middle, from the top edge; `down` 0 (above the window) to 1 (in its place).
	const place = ( down ) => {
		state.unit = Math.min( 1260, Math.max( 730, engine.W * 0.92 ) ) * set.size; // the ball itself is three tenths of this
		layer.width = state.unit * ZOOM;
		layer.height = layer.width * HEIGHT / WIDTH;
		layer.x = ( engine.W - layer.width ) / 2;
		// Fast at first, slowing into its place; never past it, so the chain always reaches up out of the window.
		const settle = 1 - ( 1 - down ) ** 3;
		layer.y = -layer.height / ZOOM * 1.05 * ( 1 - settle ); // up by the height of the chain and the ball
	};
	// The chain's points: how far sideways (x) and how far down (y) each is. It hangs from the top one; the ball is
	// at the last one, and the chain curves a little towards it.
	const chain = { x: new Float32Array( SEGMENTS + 1 ), y: new Float32Array( SEGMENTS + 1 ) };
	for ( let i = 0; i <= SEGMENTS; i++ ) {
		chain.y[ i ] = i * SEGMENT;
	}
	const colourUniforms = program === null ? [] : COLOURS.map( ( [ uniform ] ) => gl.getUniformLocation( program, uniform ) );
	const leanChain = () => {
		for ( let i = 1; i <= SEGMENTS; i++ ) {
			chain.x[ i ] = ( state.lean * ( i / SEGMENTS ) ** CHAIN_CURVE + state.belly * Math.sin( Math.PI * i / SEGMENTS ) ) / state.unit;
			chain.y[ i ] = i * SEGMENT * set.chain;
		}
	};
	const colour = ( index ) => hexColour( snowParamColour( COLOURS[ index ][ 1 ], COLOURS[ index ][ 2 ] ) );
	const drawFlat = () => drawFlatBall( flat, {
		width: WIDTH, height: HEIGHT, zoom: ZOOM, chainX: chain.x, chainY: chain.y, turn: state.turn, shine: state.shine,
		tilt: Math.atan( ( CHAIN_CURVE * state.lean - Math.PI * state.belly ) / ( SEGMENTS * SEGMENT * set.chain * state.unit ) ),
		rows: set.rows, party: set.party, light: { glow: set.glow, beams: set.beams, spots: set.spots },
		colours: { lamps: [ 0, 1, 2 ].map( colour ), mirror: colour( 3 ), gap: colour( 4 ), glow: colour( 5 ), chain: colour( 6 ), anchor: colour( 7 ) },
	} );
	const draw = () => {
		if ( flat !== null ) {
			drawFlat();
			return;
		}
		gl.uniform1f( uniforms.rows, Math.max( 4, Math.round( set.rows ) ) );
		gl.uniform1f( uniforms.segment, SEGMENT * set.chain );
		gl.uniform3f( uniforms.light, set.glow, set.beams, set.spots );
		gl.uniform1f( uniforms.look, set.party ? 1 : 0 );
		for ( const [ index, [ , name, fallback ] ] of COLOURS.entries() ) {
			const hex = parseInt( snowParamColour( name, fallback ).slice( 1 ), 16 );
			gl.uniform3f( colourUniforms[ index ], ( hex >> 16 ) / 255, ( hex >> 8 & 255 ) / 255, ( hex & 255 ) / 255 );
		}
		gl.uniform1f( uniforms.turn, state.turn );
		gl.uniform1fv( uniforms.chain, chain.x );
		gl.uniform1fv( uniforms.chainY, chain.y );
		// The ball and its cap stand square on the end of the chain: tipped as far as the chain's end leans.
		gl.uniform1f( uniforms.tilt, Math.atan( ( CHAIN_CURVE * state.lean - Math.PI * state.belly ) / ( SEGMENTS * SEGMENT * set.chain * state.unit ) ) );
		gl.uniform1f( uniforms.shine, state.shine );
		gl.drawArrays( gl.TRIANGLE_STRIP, 0, 4 );
	};
	const tick = ( now ) => {
		const passed = ( now - state.last ) / 1000;
		const seconds = Math.min( 0.05, passed ); // for the springs, which must not take a large step
		state.last = now;
		set = settings();
		// Down while the music plays, back up when it stops: by the clock, however slowly the frames come.
		state.down = Math.min( 1, Math.max( 0, state.down + ( state.playing ? 1 : -1 ) * Math.min( 0.5, passed ) * 1000 / set.dropMs ) );
		if ( state.down === 0 && ! state.playing ) {
			// Up and out of sight: nothing to draw until the music plays again.
			engine.middleLayer = null;
			state.frame = 0;
			return;
		}
		place( state.down );
		const turning = state.playing && state.down === 1;
		if ( turning ) {
			state.turn += seconds * set.turn;
		}
		state.shine += ( ( turning ? 1 : 0 ) - state.shine ) * Math.min( 1, seconds * 3 );
		// The wind that carries the snowflakes (with their breeze, slowed down) says where the ball should be;
		// tanh keeps that within the lean set, whatever the wind's strength.
		state.breeze += ( ( engine.breeze ?? 0 ) - state.breeze ) * Math.min( 1, seconds * 0.8 );
		const wanted = Math.tanh( ( engine.globalWind + state.breeze * 0.6 ) * 1.5 ) * set.lean;
		state.leanSpeed += ( ( wanted - state.lean ) * set.spring - state.leanSpeed * set.damping ) * seconds;
		state.lean = Math.min( set.leanLimit, Math.max( -set.leanLimit, state.lean + state.leanSpeed * seconds ) );
		const bellyWanted = Math.tanh( engine.globalWind * 1.5 ) * set.belly - state.leanSpeed * BELLY_LAG;
		state.bellySpeed += ( ( bellyWanted - state.belly ) * BELLY_SPRING - state.bellySpeed * BELLY_DAMPING ) * seconds;
		const bellyLimit = Math.abs( set.belly ) * 1.7;
		state.belly = Math.min( bellyLimit, Math.max( -bellyLimit, state.belly + state.bellySpeed * seconds ) );
		leanChain();
		draw();
		state.frame = requestAnimationFrame( tick );
	};

	return {
		setPlaying( isPlaying ) {
			state.playing = isPlaying;
			if ( still ) {
				// Less motion asked for: there at once, lit, and gone at once.
				set = settings();
				state.shine = 1;
				place( 1 );
				draw();
				engine.middleLayer = isPlaying ? shown : null;
				return;
			}
			if ( isPlaying && state.frame === 0 ) {
				// Down it comes, with the first note.
				place( state.down );
				engine.middleLayer = shown;
				state.last = performance.now();
				state.frame = requestAnimationFrame( tick );
			}
		},
		stop() {
			cancelAnimationFrame( state.frame );
			engine.middleLayer = null;
			gl?.getExtension( 'WEBGL_lose_context' )?.loseContext();
		},
	};
}
