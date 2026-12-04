const VERTEX_SHADER = `
attribute vec2 a_position; // px, from the top left of the canvas
attribute vec2 a_uv;       // texture coordinates; for a disc: px from its centre
attribute vec4 a_color;    // premultiplied tint
attribute float a_radius;  // > 0: a disc of this radius in px instead of the texture
uniform vec2 u_size;
varying vec2 v_uv;
varying vec4 v_color;
varying float v_radius;
void main() {
	gl_Position = vec4( a_position.x / u_size.x * 2.0 - 1.0, 1.0 - a_position.y / u_size.y * 2.0, 0.0, 1.0 );
	v_uv = a_uv;
	v_color = a_color;
	v_radius = a_radius;
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_texture;
varying vec2 v_uv;
varying vec4 v_color;
varying float v_radius;
void main() {
	vec4 texel = texture2D( u_texture, v_uv );
	// A disc is a filled circle with a one pixel soft edge, as the canvas draws an arc.
	float disc = clamp( v_radius - length( v_uv ) + 0.5, 0.0, 1.0 );
	gl_FragColor = ( v_radius > 0.0 ? vec4( disc ) : texel ) * v_color;
}`;

const FLOATS_PER_VERTEX = 9; // x, y, u, v, r, g, b, a, radius
const VERTICES_PER_QUAD = 6;
const MAX_QUADS = 4096; // per draw call: a frame with more stars and snowflakes takes several calls
const ATLAS_GAP = 2; // px between sprites, so neighbours do not bleed into each other

/**
 * The WebGL renderer of the snow scene (/snow/). Per frame it draws the sky (a texture, painted by the
 * scene's own canvas code only when it changes), then, while it drops in at the start, the sun or the moon (a
 * texture of its own), then the stars (discs) and the snowflakes (sprites from one atlas
 * texture) in a single draw call, then, where the scene has one, a small picture on top (the gear button).
 *
 * Everything is in canvas pixels from the top left and in premultiplied alpha, like the canvas the scenes drew on.
 */
export class SnowGL {
	/**
	 * @param {HTMLCanvasElement} canvas the visible canvas
	 * @param {() => void} onRestored called after the browser gave back a lost context: textures must be set again
	 * @return {SnowGL|null} null where WebGL is not available (the scene then draws with the 2D canvas, as it did)
	 */
	static create( canvas, onRestored ) {
		const gl = canvas.getContext( 'webgl', { alpha: true, premultipliedAlpha: true, antialias: false } );
		if ( ! gl ) {
			console.warn( '[SnowGL] WebGL is not available: drawing with the 2D canvas' );
			return null;
		}
		return new SnowGL( canvas, gl, onRestored );
	}

	constructor( canvas, gl, onRestored ) {
		this.canvas = canvas;
		this.gl = gl;
		this.vertices = new Float32Array( MAX_QUADS * VERTICES_PER_QUAD * FLOATS_PER_VERTEX );
		this.quads = 0;
		this.sprites = []; // [design][size] => { u0, v0, u1, v1, width, height }
		this.lost = false;
		this.onLost = ( event ) => {
			event.preventDefault(); // allows the context to be restored
			this.lost = true;
		};
		this.onRestoredContext = () => {
			this.lost = false;
			this.#setUp();
			onRestored();
		};
		canvas.addEventListener( 'webglcontextlost', this.onLost );
		canvas.addEventListener( 'webglcontextrestored', this.onRestoredContext );
		this.#setUp();
	}

	#setUp() {
		const gl = this.gl;
		const program = gl.createProgram();
		for ( const [ type, source ] of [ [ gl.VERTEX_SHADER, VERTEX_SHADER ], [ gl.FRAGMENT_SHADER, FRAGMENT_SHADER ] ] ) {
			const shader = gl.createShader( type );
			gl.shaderSource( shader, source );
			gl.compileShader( shader );
			if ( ! gl.getShaderParameter( shader, gl.COMPILE_STATUS ) && ! gl.isContextLost() ) {
				throw new Error( `[SnowGL] shader: ${ gl.getShaderInfoLog( shader ) }` );
			}
			gl.attachShader( program, shader );
		}
		gl.linkProgram( program );
		if ( ! gl.getProgramParameter( program, gl.LINK_STATUS ) && ! gl.isContextLost() ) {
			throw new Error( `[SnowGL] program: ${ gl.getProgramInfoLog( program ) }` );
		}
		gl.useProgram( program );
		this.sizeUniform = gl.getUniformLocation( program, 'u_size' );

		gl.bindBuffer( gl.ARRAY_BUFFER, gl.createBuffer() );
		gl.bufferData( gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW );
		const stride = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;
		let offset = 0;
		for ( const [ name, length ] of [ [ 'a_position', 2 ], [ 'a_uv', 2 ], [ 'a_color', 4 ], [ 'a_radius', 1 ] ] ) {
			const location = gl.getAttribLocation( program, name );
			gl.enableVertexAttribArray( location );
			gl.vertexAttribPointer( location, length, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT );
			offset += length;
		}

		gl.enable( gl.BLEND );
		gl.blendFunc( gl.ONE, gl.ONE_MINUS_SRC_ALPHA ); // premultiplied alpha
		gl.pixelStorei( gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true );
		gl.clearColor( 0, 0, 0, 0 );
		this.background = this.#texture();
		this.atlas = this.#texture();
		this.overlay = this.#texture();
		this.body = this.#texture();
		this.resize( this.canvas.width, this.canvas.height );
	}

	#texture() {
		const gl = this.gl;
		const texture = gl.createTexture();
		gl.bindTexture( gl.TEXTURE_2D, texture );
		// Any size is allowed with these settings (no mipmaps, no repeat).
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
		gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array( 4 ) );
		return texture;
	}

	#upload( texture, source ) {
		const gl = this.gl;
		gl.bindTexture( gl.TEXTURE_2D, texture );
		gl.texImage2D( gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source );
	}

	/** The drawing size in px; the canvas element itself is sized by the scene. */
	resize( width, height ) {
		this.width = width;
		this.height = height;
		this.gl.viewport( 0, 0, width, height );
		this.gl.uniform2f( this.sizeUniform, width, height );
	}

	/** @param {HTMLCanvasElement} source the painted sky, as large as the canvas */
	setBackground( source ) {
		if ( source.width > 0 && source.height > 0 ) {
			this.#upload( this.background, source );
		}
	}

	/**
	 * Packs the scene's pre-drawn snowflakes into one texture.
	 *
	 * @param {HTMLCanvasElement[][]} cache [design][size] => the snowflake's picture
	 */
	setSprites( cache ) {
		const pictures = cache.flat();
		const cell = Math.max( 1, ...pictures.map( ( picture ) => Math.max( picture.width, picture.height ) ) ) + ATLAS_GAP;
		const columns = Math.max( 1, Math.ceil( Math.sqrt( pictures.length ) ) );
		const atlas = Object.assign( document.createElement( 'canvas' ), { width: columns * cell, height: Math.ceil( pictures.length / columns ) * cell || cell } );
		const context = atlas.getContext( '2d' );
		let index = 0;
		this.sprites = cache.map( ( sizes ) => sizes.map( ( picture ) => {
			const x = ( index % columns ) * cell;
			const y = Math.floor( index / columns ) * cell;
			index++;
			context.drawImage( picture, x, y );
			return { u0: x / atlas.width, v0: y / atlas.height, u1: ( x + picture.width ) / atlas.width, v1: ( y + picture.height ) / atlas.height, width: picture.width, height: picture.height };
		} ) );
		this.#upload( this.atlas, atlas );
	}

	/** Starts a frame: clears the canvas and draws the sky. */
	begin() {
		this.gl.clear( this.gl.COLOR_BUFFER_BIT );
		this.#picture( this.background, 0, 0, this.width, this.height );
	}

	/** One snowflake: its sprite centred on (x, y), scaled, then turned by `rotation` (radians), as the canvas did. */
	flake( design, size, x, y, rotation, scaleX, scaleY, alpha ) {
		const sprite = this.sprites[ design ]?.[ size ];
		if ( ! sprite ) {
			return;
		}
		const cos = Math.cos( rotation );
		const sin = Math.sin( rotation );
		const halfWidth = sprite.width / 2 * scaleX;
		const halfHeight = sprite.height / 2 * scaleY;
		// The four corners (top left, top right, bottom left, bottom right), turned around (x, y).
		const ax = halfWidth * cos;
		const ay = halfWidth * sin;
		const bx = halfHeight * sin;
		const by = halfHeight * cos;
		this.#quad(
			x - ax + bx, y - ay - by, x + ax + bx, y + ay - by, x - ax - bx, y - ay + by, x + ax - bx, y + ay + by,
			sprite.u0, sprite.v0, sprite.u1, sprite.v1,
			alpha, alpha, alpha, alpha, 0,
		);
	}

	/** A filled circle (a star or its glow); red, green and blue are 0 to 1. */
	disc( x, y, radius, red, green, blue, alpha ) {
		const reach = radius + 1; // room for the soft edge
		this.#quad(
			x - reach, y - reach, x + reach, y - reach, x - reach, y + reach, x + reach, y + reach,
			-reach, -reach, reach, reach,
			red * alpha, green * alpha, blue * alpha, alpha, radius,
		);
	}

	/**
	 * A star as the scenes drew it on the canvas: a faint glow around the larger ones, then the star itself. The
	 * opacity counts twice there (once for the canvas, once in the colour), so it does here.
	 *
	 * @param {{ x: number, y: number, size: number, color: string, currentOpacity: number }} star
	 * @param {number} fade 0 (not there yet) to 1 (fully there), for a star that is appearing
	 */
	star( { x, y, size, color, currentOpacity }, fade = 1 ) {
		const alpha = currentOpacity * currentOpacity * fade;
		if ( size > 1 ) {
			this.disc( x, y, size * 1.8, 1, 1, 1, alpha * 0.25 );
		}
		this.disc( x, y, size, 1, color === 'red' ? 140 / 255 : 1, color === 'red' ? 0 : 1, alpha );
	}

	/** Draws the stars and snowflakes added since begin(). */
	flush() {
		const gl = this.gl;
		gl.bindTexture( gl.TEXTURE_2D, this.atlas );
		gl.bufferSubData( gl.ARRAY_BUFFER, 0, this.vertices.subarray( 0, this.quads * VERTICES_PER_QUAD * FLOATS_PER_VERTEX ) );
		gl.drawArrays( gl.TRIANGLES, 0, this.quads * VERTICES_PER_QUAD );
		this.quads = 0;
	}

	/** @param {HTMLCanvasElement} source the sun or the moon alone, on a canvas as large as the scene */
	setBody( source ) {
		if ( source.width > 0 && source.height > 0 ) {
			this.#upload( this.body, source );
		}
	}

	/** Draws the sun or the moon over what is drawn so far, moved down by `offsetY` px (negative: still above its place). */
	drawBody( offsetY ) {
		this.flush(); // the stars waiting in the batch go under it
		this.#picture( this.body, 0, offsetY, this.width, this.height );
	}

	/** Draws a canvas over what is drawn so far, with its top left corner at (x, y), at its own size or the one given. */
	drawOverlay( source, x, y, width = source.width, height = source.height ) {
		this.flush(); // what waits in the batch goes under it
		this.#upload( this.overlay, source );
		this.#picture( this.overlay, x, y, width, height );
	}

	#picture( texture, x, y, width, height ) {
		// Called with an empty batch only: at the start of a frame and after flush().
		this.#quad( x, y, x + width, y, x, y + height, x + width, y + height, 0, 0, 1, 1, 1, 1, 1, 1, 0 );
		const gl = this.gl;
		gl.bindTexture( gl.TEXTURE_2D, texture );
		gl.bufferSubData( gl.ARRAY_BUFFER, 0, this.vertices.subarray( 0, VERTICES_PER_QUAD * FLOATS_PER_VERTEX ) );
		gl.drawArrays( gl.TRIANGLES, 0, VERTICES_PER_QUAD );
		this.quads = 0;
	}

	/**
	 * Two triangles from four corners (top left, top right, bottom left, bottom right) with texture coordinates
	 * from (u0, v0) at the top left to (u1, v1) at the bottom right. Written straight into the vertex array: a frame
	 * can hold tens of thousands of these.
	 */
	#quad( x0, y0, x1, y1, x2, y2, x3, y3, u0, v0, u1, v1, red, green, blue, alpha, radius ) {
		if ( this.quads >= MAX_QUADS ) {
			this.flush(); // the batch is full: draw it and go on with an empty one
		}
		const vertices = this.vertices;
		let at = this.quads * VERTICES_PER_QUAD * FLOATS_PER_VERTEX;
		const vertex = ( x, y, u, v ) => {
			vertices[ at++ ] = x;
			vertices[ at++ ] = y;
			vertices[ at++ ] = u;
			vertices[ at++ ] = v;
			vertices[ at++ ] = red;
			vertices[ at++ ] = green;
			vertices[ at++ ] = blue;
			vertices[ at++ ] = alpha;
			vertices[ at++ ] = radius;
		};
		vertex( x0, y0, u0, v0 );
		vertex( x1, y1, u1, v0 );
		vertex( x2, y2, u0, v1 );
		vertex( x2, y2, u0, v1 );
		vertex( x1, y1, u1, v0 );
		vertex( x3, y3, u1, v1 );
		this.quads++;
	}

	destroy() {
		this.canvas.removeEventListener( 'webglcontextlost', this.onLost );
		this.canvas.removeEventListener( 'webglcontextrestored', this.onRestoredContext );
	}
}
