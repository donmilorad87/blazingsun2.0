// Draws the hall of roulettes with plain WebGL (2, or 1 where that is all there is), no library. What a surface is
// made of comes with its vertices (KIND), and every material has a program of its own that works out only what that
// material shows (NEEDS): the walls and the carpet, most of every picture, need no gleam, no mirrored ceiling and no
// grain. A picture is drawn material by material: of each the four tables' cabinets, everybody in the hall (their
// vertices are written anew for every picture: `crowd`) and then the hall behind them, so that what is hidden is not
// shaded (the chips on the seats' terminals with the pictures: roomChips.js); then the tables' wheels, which are the roulettes' own and draw themselves into the picture (`wheels`);
// last the tables' glass domes. Between the draw calls of a material nothing is switched but a table's place and
// its strip of the atlas of pictures.
import { ATLAS, CEILING_GRID, KIND, STRIDE, byMaterial, domeMesh, hallMesh, tableMesh } from './roomGeometry.js';
import { HALL, TABLE, TABLES } from './roomData.js';
import { CHIP, CHIP_INDICES, CHIP_VERTICES, chipIndices } from './roomChips.js';
import { FIGURE_INDICES, FIGURE_MESHES, FIGURE_VERTICES } from './roomFigure.js';
import { MAX_PEOPLE } from './RoomPeople.js';

const CROWD = MAX_PEOPLE + 1; // the others and oneself

const number = ( value ) => value.toFixed( 4 ); // a number as GLSL wants it (never "6" for a float)

// What a material's program works out: the lamps' light on it (LAMPS), their gleam (SHINE; GLEAM: the lamp itself,
// small), the lit ceiling mirrored in it (ABOVE), more of all that at a flat angle (FRESNEL), the floor's shade under
// the tables (SHADE), its picture from the atlas (PICTURE).
const NEEDS = Object.freeze( {
	[ KIND.paint ]: [ 'LAMPS' ],
	[ KIND.wood ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL' ],
	[ KIND.brass ]: [ 'LAMPS', 'SHINE', 'ABOVE' ],
	[ KIND.carpet ]: [ 'LAMPS', 'SHADE' ],
	[ KIND.picture ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL', 'PICTURE' ],
	[ KIND.light ]: [ 'PICTURE' ],
	[ KIND.screen ]: [ 'LAMPS', 'SHINE', 'ABOVE', 'FRESNEL' ],
	[ KIND.leather ]: [ 'LAMPS', 'SHINE' ],
	[ KIND.glass ]: [ 'SHINE', 'GLEAM', 'ABOVE', 'FRESNEL' ],
} );
// The order the materials that hide what is behind them are drawn in: what stands in front first (the tables), the
// hall's large and far surfaces last (its walls and ceiling are paint, its floor the carpet). The glass comes after.
const OPAQUE = Object.freeze( [ KIND.picture, KIND.screen, KIND.leather, KIND.brass, KIND.wood, KIND.paint, KIND.light, KIND.carpet ] );
const ATTRIBUTES = Object.freeze( [ [ 'aPosition', 3, 0 ], [ 'aNormal', 3, 3 ], [ 'aUv', 2, 6 ], [ 'aPaint', 4, 8 ] ] ); // name, size, offset
const UNIFORMS = Object.freeze( [ 'uViewProjection', 'uPlace', 'uTurn', 'uUvShift', 'uEye', 'uTables', 'uAtlas', 'uFeet', 'uFeetCount', 'uHidden' ] );

const VERTEX_SHADER = `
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
uniform vec2 uTables[${ TABLES.length }]; // the tables' axes on the floor (x, z)
#if KIND == ${ KIND.picture }
uniform vec3 uHidden; // a terminal whose picture is not shown (where on the floor, how far round it): one's own seat's
#endif
#ifdef SHADE
uniform vec2 uFeet[${ CROWD }]; // where the people stand on the floor (x, z)
uniform float uFeetCount; // how many of them there are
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
	if (abs(hit.x) > ${ number( HALL.maxX - 2 ) } || abs(hit.y) > ${ number( HALL.maxZ - 2 ) }) {
		return 0.0;
	}
	vec2 off = abs(fract(hit / ${ number( CEILING_GRID ) } + 0.5) - 0.5) * ${ number( CEILING_GRID ) };
	return 1.0 - smoothstep(0.7, 0.9, max(off.x, off.y));
}
// The casino's carpet: a lattice of gold diamonds on two reds, a blue medallion in each.
vec3 carpet(vec2 at, float far) {
	vec2 cell = at / 1.25;
	vec2 inCell = abs(fract(cell) - 0.5);
	float sharp = 0.012 + far * 0.004; // softer far away, where its lines would flicker
	float line = 1.0 - smoothstep(0.0, sharp + 0.012, abs(inCell.x + inCell.y - 0.36));
	float medallion = 1.0 - smoothstep(0.08, 0.1 + sharp, length(inCell));
	float other = mod(floor(cell.x) + floor(cell.y), 2.0);
	vec3 colour = mix(vec3(0.34, 0.035, 0.07), vec3(0.23, 0.02, 0.09), other);
	colour = mix(colour, vec3(0.62, 0.43, 0.16), line * 0.7);
	colour = mix(colour, vec3(0.1, 0.09, 0.27), medallion);
	return colour * (0.82 + 0.36 * noise(at * 90.0) * exp(-far * 0.15));
}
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
	float gleam = 0.0;
	float shade = 1.0;
	for (int table = 0; table < ${ TABLES.length }; table++) {
		vec3 toLamp = vec3(uTables[table].x, ${ number( TABLE.signY ) }, uTables[table].y) - vPosition;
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
#ifdef GLEAM
		gleam += pow(towards, 900.0) * reach; // the lamp itself, small, in clear glass
#endif
#ifdef SHADE
		// The floor is darker under a table and its stools.
		shade *= mix(0.4, 1.0, smoothstep(1.2, 2.9, distance(vPosition.xz, uTables[table])));
#endif
	}
#ifdef SHADE
	// The light comes from the ceiling: everybody has a soft shadow at their feet, and so stands on the carpet.
	for (int person = 0; person < ${ CROWD }; person++) {
		if (float(person) >= uFeetCount) {
			break;
		}
		shade *= mix(0.3, 1.0, smoothstep(0.08, 0.62, distance(vPosition.xz, uFeet[person])));
	}
#endif
	vec3 light = vec3(0.27, 0.23, 0.21) + vec3(1.0, 0.9, 0.74) * lamps * 1.55 + vec3(0.85, 0.8, 0.76) * (0.5 + 0.5 * normal.y) * 0.6;
	colour = vPaint.rgb * light;
#if KIND == ${ KIND.glass }
	// Clear glass: seen through, but for what it mirrors (most at its edge) and the lamps' gleam.
	float glint = fresnel * 0.45 + above * (0.2 + fresnel) + shine * 0.12 + gleam * 1.5;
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
		this.shapes = { hall: this.#shape( hallMesh() ), table: this.#shape( tableMesh() ), dome: this.#shape( domeMesh() ) };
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
		this.second = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
		ATTRIBUTES.forEach( ( _, location ) => gl.enableVertexAttribArray( location ) );
		this.atlas = this.#texture( atlas );
		gl.enable( gl.DEPTH_TEST );
		gl.blendFunc( gl.ONE, gl.ONE_MINUS_SRC_ALPHA ); // the glass, drawn last, comes with its colour already faded
		gl.clearColor( 0.05, 0.03, 0.03, 1 );
	}

	/**
	 * One picture of the hall.
	 *
	 * @param {Float32Array} viewProjection the camera's matrix
	 * @param {number[]} eye where the camera is
	 * @param {number} [people] how many people are written into `crowd`
	 * @param {{draw: function(Float32Array, number[]): void}[]} [wheels] the tables' wheels: each draws itself into the
	 *   picture with this context (its own program, buffers and textures; the hall's are bound again after it)
	 */
	render( viewProjection, eye, people = 0, wheels = [] ) {
		const { gl, canvas } = this;
		this.#own(); // a wheel may have used the context since the last picture (its board, its chips)
		gl.viewport( 0, 0, canvas.width, canvas.height );
		gl.clear( gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT );
		this.draws = 0;
		this.feetCount = Math.min( people, CROWD );
		this.#people( this.feetCount );
		for ( let index = 0; index < OPAQUE.length; index++ ) {
			this.#material( OPAQUE[ index ], viewProjection, eye );
		}
		gl.enable( gl.BLEND ); // a wheel's colours come faded too, where it is seen through
		for ( let index = 0; index < wheels.length; index++ ) {
			wheels[ index ].draw( viewProjection, eye );
		}
		this.#own();
		gl.depthMask( false );
		this.#material( KIND.glass, viewProjection, eye );
		gl.depthMask( true );
		gl.disable( gl.BLEND );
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
			gl.uniform2fv( this.uniforms.uFeet, this.feet );
			gl.uniform1f( this.uniforms.uFeetCount, this.feetCount );
		} else if ( kind === KIND.picture ) {
			gl.uniform3fv( this.uniforms.uHidden, this.hidden );
		}
		// Shape by shape, not table by table: a shape's buffers are bound once for its four places.
		for ( let index = 0; index < TABLES.length; index++ ) {
			this.#draw( shapes.table, kind, TABLES[ index ].x, TABLES[ index ].z, 0, index );
		}
		for ( let index = 0; index < TABLES.length; index++ ) {
			this.#draw( shapes.dome, kind, TABLES[ index ].x, TABLES[ index ].z, 0, index );
		}
		this.#draw( shapes.crowd, kind, 0, 0, 0, 0 );
		this.#draw( shapes.chips, kind, 0, 0, 0, 0 );
		this.#draw( shapes.hall, kind, 0, 0, 0, 0 );
	}

	/** What a shape has of a material (nothing, for most), at its place, with the program in use. */
	#draw( shape, kind, x, z, turn, strip ) {
		const run = shape.runs[ kind ];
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
		gl.drawElements( gl.TRIANGLES, run[ 1 ], gl.UNSIGNED_SHORT, run[ 0 ] * 2 );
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
		if ( vertices.length / STRIDE > 65536 ) {
			throw new Error( 'a shape of the hall has more vertices than 16-bit indices reach' );
		}
		const { indices, runs } = byMaterial( mesh );
		const buffers = { vertices: gl.createBuffer(), indices: gl.createBuffer(), runs };
		gl.bindBuffer( gl.ARRAY_BUFFER, buffers.vertices );
		gl.bufferData( gl.ARRAY_BUFFER, new Float32Array( vertices ), gl.STATIC_DRAW );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, buffers.indices );
		gl.bufferData( gl.ELEMENT_ARRAY_BUFFER, new Uint16Array( indices ), gl.STATIC_DRAW );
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

	/** A program for every material, by KIND: the one vertex shader with that material's fragment shader. */
	#programs() {
		const { gl } = this;
		const vertex = this.#shader( gl.VERTEX_SHADER, VERTEX_SHADER );
		const tables = new Float32Array( TABLES.flatMap( ( { x, z } ) => [ x, z ] ) );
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
			gl.uniform2fv( uniforms.uTables, tables );
			programs[ kind ] = { program, uniforms };
		}
		return programs;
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
