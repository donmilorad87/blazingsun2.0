// The hall of roulettes on its page: it finds its parts in the page's markup (the canvas, the row of views, the
// status line), draws the hall on every frame and lets one walk through it with the keyboard, the pointer or the
// buttons of the views. Each table's wheel is addressable: spinTo() starts its spin at a moment of the clock.
// A logged-in account ([data-user-id]) is in the hall as a figure: RoomPlayer walks it, and the camera follows.
import { FreeCamera } from './FreeCamera.js';
import { RoomPlayer } from './RoomPlayer.js';
import { NoWebGLError, RoomRenderer } from './RoomRenderer.js';
import { drawAtlas } from './roomTextures.js';
import { TABLE, TABLES } from './roomData.js';
import { RoomGame } from './RoomGame.js';
import { RoomPace } from './roomPace.js';
import { RoomVisitor } from './RoomVisitor.js';
import { SPIN_MS, ballAt, pocketAngle, pocketUnder, wheelTurn } from './roomWheel.js';

const TURN = Math.PI * 2;
const MAX_PIXEL_RATIO = 1.5; // sharper costs more than it shows
const LOOK = 0.004; // radians a dragged pixel
const BALL = [ 0, 0, 0 ]; // ballAt() writes here: angle, radius, height
const HALL_VIEW = { name: 'hall', label: 'Whole hall', position: [ 0, 4.6, 15.2 ], yaw: 0, pitch: -0.3 };
// What a key does: which way of FreeCamera.move() it pushes, and how.
const KEYS = {
	KeyW: [ 'forward', 1 ], ArrowUp: [ 'forward', 1 ], KeyS: [ 'forward', -1 ], ArrowDown: [ 'forward', -1 ],
	KeyD: [ 'right', 1 ], KeyA: [ 'right', -1 ], ArrowRight: [ 'turn', 1 ], KeyE: [ 'turn', 1 ], ArrowLeft: [ 'turn', -1 ], KeyQ: [ 'turn', -1 ],
	PageUp: [ 'up', 1 ], KeyR: [ 'up', 1 ], PageDown: [ 'up', -1 ], KeyF: [ 'up', -1 ],
};

/** The views one can fly to: the whole hall, and each table from in front of it. */
export const VIEWS = Object.freeze( [ HALL_VIEW, ...TABLES.map( ( { key, name, x, z } ) => ( { name: key, label: name.replace( ' Roulette', '' ), position: [ x, 2.5, z + 4.3 ], yaw: 0, pitch: -0.42 } ) ) ] );

export class RoomApp {
	/**
	 * @param {HTMLElement} root the page's [data-roulette-room], with the canvas, the views and the status line in it
	 * @param {Object} options
	 * @param {Object<string, string[]>} options.wheels wheel name => its pockets in order (RouletteGame.php)
	 * @param {function(): number} [options.now] the clock in milliseconds (the server's, once the hall is live)
	 * @param {function(): void} [options.onFirstFrame] called when the first picture is drawn
	 */
	constructor( root, { wheels, now = Date.now, onFirstFrame = () => {} } ) {
		this.root = root;
		this.canvas = root.querySelector( '[data-room-canvas]' );
		this.status = root.querySelector( '[data-room-status]' );
		this.views = root.querySelector( '[data-room-views]' );
		if ( ! this.canvas || ! this.status || ! this.views ) {
			throw new Error( 'the hall\'s page is missing its canvas, status line or views' );
		}
		this.wheels = wheels;
		this.now = now;
		this.onFirstFrame = onFirstFrame;
		this.calm = window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		this.camera = new FreeCamera();
		this.camera.place( HALL_VIEW );
		this.keys = { forward: 0, right: 0, up: 0, turn: 0 };
		this.spins = TABLES.map( () => null );
		this.turns = new Float32Array( TABLES.length );
		this.balls = new Float32Array( TABLES.length * 4 ); // each table's ball for the renderer: x, y, z, whether there is one
		this.frame = 0;
		this.lastMs = 0;
		this.drawn = false;
		this.pace = new RoomPace(); // how long the frames take, and the canvas' scale that keeps them short
		this.meter = null; // the frame meter: with ?fps in the address
		this.#buildViews();
		this.atlas = drawAtlas( wheels );
		this.player = null; // the account's figure in the hall; visitors fly the camera freely
		this.game = null; // the rounds and, for a seated player, the betting terminal
		this.visitor = null; // without an account: the rounds' balls from the public feed
		if ( this.#startRenderer() ) {
			const id = Number( root.dataset.userId );
			if ( Number.isInteger( id ) && id > 0 ) {
				this.player = new RoomPlayer( this, id );
				this.game = new RoomGame( this, id );
			} else {
				this.visitor = new RoomVisitor( this );
			}
			if ( new URLSearchParams( window.location.search ).has( 'fps' ) ) {
				this.meter = Object.assign( document.createElement( 'p' ), { className: 'roulette-room__meter', textContent: 'Measuring the frames…' } );
				root.append( this.meter );
			}
			this.#listen();
			this.#resize();
			this.frame = requestAnimationFrame( this.#tick );
		}
	}

	/**
	 * Starts the spin of a table's wheel at a moment of the clock; it runs for SPIN_MS.
	 *
	 * @param {string} tableKey french, american, triple-zero or mini
	 * @param {string} number the pocket the round ends in
	 * @param {number} atMs when the ball is thrown, on the clock of options.now
	 * @return {{number: string, atMs: number, endMs: number, angle: number}|null} the spin (angle: where that pocket
	 *   is on the wheel's own drawing), or null when there is no such table or pocket
	 */
	spinTo( tableKey, number, atMs ) {
		const table = TABLES.find( ( { key } ) => key === tableKey );
		const angle = table ? pocketAngle( this.wheels[ table.wheel ], String( number ) ) : null;
		if ( angle === null || ! Number.isFinite( atMs ) ) {
			return null;
		}
		this.spins[ table.index ] = { number: String( number ), atMs, endMs: atMs + SPIN_MS, angle };
		return this.spins[ table.index ];
	}

	/**
	 * The pocket a table's ball lies in, once its spin is over; null while it rolls, or when there is no ball.
	 *
	 * @param {string} tableKey
	 */
	ballPocket( tableKey ) {
		const table = TABLES.find( ( { key } ) => key === tableKey );
		const spin = table ? this.spins[ table.index ] : null;
		const now = this.now();
		if ( ! spin || now < spin.endMs || ! ballAt( BALL, now, spin ) ) {
			return null;
		}
		return pocketUnder( this.wheels[ table.wheel ], BALL[ 0 ] - wheelTurn( now, spin ) );
	}

	/** Flies to a view by its name (hall, or a table's key); a player's figure is put there instead. */
	view( name ) {
		const view = VIEWS.find( ( candidate ) => candidate.name === name );
		if ( ! view || ( this.player && ! this.player.goTo( name ) ) ) {
			return;
		}
		// A player's camera follows the figure by itself.
		if ( ! this.player && this.calm ) {
			this.camera.place( view );
		} else if ( ! this.player ) {
			this.camera.flyTo( view );
		}
		for ( const button of this.views.querySelectorAll( 'button' ) ) {
			button.setAttribute( 'aria-pressed', String( button.dataset.view === name ) );
		}
	}

	/** Stops drawing and listening (the page is left). */
	destroy() {
		cancelAnimationFrame( this.frame );
		this.game?.destroy();
		this.visitor?.destroy();
		this.player?.destroy();
		this.observer?.disconnect();
		this.listeners?.abort();
	}

	#buildViews() {
		for ( const { name, label } of VIEWS ) {
			const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'roulette-room__view', textContent: label } );
			button.dataset.view = name;
			button.setAttribute( 'aria-pressed', String( name === HALL_VIEW.name ) );
			this.views.append( button );
		}
	}

	/** Makes the renderer; without WebGL the page says so in words and shows no canvas. */
	#startRenderer() {
		try {
			this.renderer = new RoomRenderer( this.canvas, this.atlas );
			return true;
		} catch ( error ) {
			if ( ! ( error instanceof NoWebGLError ) ) {
				console.error( '[Roulette room] the hall could not be drawn:', error );
			}
			this.canvas.hidden = true;
			this.views.hidden = true;
			this.status.textContent = 'This hall is drawn in 3D with WebGL, which this browser does not have or has switched off. Its four roulette tables are described below.';
			this.status.hidden = false;
			// The page becomes a plain one to read, with the description of the hall open.
			this.root.classList.add( 'roulette-room--flat' );
			this.root.querySelector( 'details' )?.setAttribute( 'open', '' );
			this.onFirstFrame();
			return false;
		}
	}

	#listen() {
		const { canvas, camera, keys } = this;
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		const press = ( event, down ) => {
			const key = KEYS[ event.code ];
			if ( event.ctrlKey || event.metaKey || event.altKey ) {
				return; // the browser's own shortcuts
			}
			if ( this.player?.key( event, down ) ) {
				event.preventDefault();
				return;
			}
			if ( ! key ) {
				return;
			}
			event.preventDefault(); // the arrows walk; they do not scroll the page
			keys[ key[ 0 ] ] = down ? key[ 1 ] : 0;
		};
		canvas.addEventListener( 'keydown', ( event ) => press( event, true ), { signal } );
		canvas.addEventListener( 'keyup', ( event ) => press( event, false ), { signal } );
		canvas.addEventListener( 'blur', () => Object.assign( keys, { forward: 0, right: 0, up: 0, turn: 0 } ), { signal } );
		// The mouse looks round as in a first-person game, with no button held: as soon as it moves over the hall, and
		// without an end once a click has taken it (a browser hands the mouse over only on a click), until Escape lets
		// it go. Seated, the mouse is for the terminal. A finger looks round by dragging.
		const taken = () => document.pointerLockElement === canvas;
		let dragged = null;
		canvas.addEventListener( 'pointerdown', ( event ) => {
			if ( taken() ) {
				return; // a taken mouse cannot be captured, and needs no drag
			}
			dragged = event.pointerId;
			canvas.setPointerCapture( dragged );
			if ( event.pointerType === 'mouse' && ! this.root.hasAttribute( 'data-seated' ) ) {
				// Refused (no gesture, an embedded page): dragging still works.
				Promise.resolve( canvas.requestPointerLock?.() ).catch( ( error ) => console.warn( '[Roulette room] the mouse stays free:', error ) );
			}
		}, { signal } );
		canvas.addEventListener( 'pointermove', ( event ) => {
			if ( taken() || ( event.pointerType === 'mouse' && ! this.root.hasAttribute( 'data-seated' ) ) ) {
				camera.lookBy( event.movementX * LOOK, -event.movementY * LOOK ); // the view follows the mouse
			} else if ( event.pointerId === dragged ) {
				camera.lookBy( -event.movementX * LOOK, event.movementY * LOOK ); // the hall is pulled along
			}
		}, { signal } );
		this.root.addEventListener( 'roulette-room:seated', () => taken() && document.exitPointerLock(), { signal } );
		document.addEventListener( 'pointerlockchange', () => this.root.toggleAttribute( 'data-mouse-look', taken() ), { signal } );
		for ( const end of [ 'pointerup', 'pointercancel' ] ) {
			canvas.addEventListener( end, () => {
				dragged = null;
			}, { signal } );
		}
		this.views.addEventListener( 'click', ( event ) => {
			const button = event.target.closest( 'button[data-view]' );
			if ( button ) {
				this.view( button.dataset.view );
			}
		}, { signal } );
		// A lost graphics context (the driver, a sleeping tab) is made anew.
		canvas.addEventListener( 'webglcontextlost', ( event ) => {
			event.preventDefault();
			cancelAnimationFrame( this.frame );
		}, { signal } );
		canvas.addEventListener( 'webglcontextrestored', () => {
			if ( this.#startRenderer() ) {
				this.frame = requestAnimationFrame( this.#tick );
			}
		}, { signal } );
		this.observer = new ResizeObserver( () => this.#resize() );
		this.observer.observe( canvas );
	}

	#resize() {
		const { canvas } = this;
		// Fewer pixels where the frames were too slow at full size (roomPace.js); the picture is stretched to its place.
		const ratio = Math.min( window.devicePixelRatio || 1, MAX_PIXEL_RATIO ) * this.pace.scale;
		// In CSS pixels, for what is laid over the picture (the names).
		this.width = canvas.clientWidth;
		this.height = canvas.clientHeight;
		const [ width, height ] = [ Math.max( 1, Math.round( canvas.clientWidth * ratio ) ), Math.max( 1, Math.round( canvas.clientHeight * ratio ) ) ];
		if ( canvas.width !== width || canvas.height !== height ) {
			canvas.width = width;
			canvas.height = height;
		}
	}

	/** A couple of seconds of frames were measured: the canvas takes the scale they ask for, the meter shows them. */
	#paced() {
		const { pace, canvas, meter } = this;
		this.#resize();
		if ( meter ) {
			meter.textContent = `${ pace.averageMs.toFixed( 1 ) } ms a frame (worst ${ pace.worstMs.toFixed( 0 ) }) · ${ Math.round( 1000 / pace.averageMs ) } frames/s · ${ this.renderer.draws } draw calls · ${ canvas.width }×${ canvas.height } (scale ${ pace.scale })`;
		}
	}

	/** Where a table's ball is in the hall now, for the renderer; the wheel is drawn turned by `turn`. */
	#placeBall( index, now, turn ) {
		const { balls, spins } = this;
		const spin = spins[ index ];
		balls[ index * 4 + 3 ] = ballAt( BALL, now, spin ) ? 1 : 0;
		if ( balls[ index * 4 + 3 ] === 0 ) {
			return;
		}
		// On the wheel as it is drawn: a wheel that stands still (asked for calm, after its spin) holds its ball still.
		const angle = BALL[ 0 ] - wheelTurn( now, spin ) + turn;
		balls[ index * 4 ] = TABLES[ index ].x + Math.cos( angle ) * BALL[ 1 ] * TABLE.wheelScale;
		balls[ index * 4 + 1 ] = TABLE.wheelY + BALL[ 2 ] * TABLE.wheelScale;
		balls[ index * 4 + 2 ] = TABLES[ index ].z + Math.sin( angle ) * BALL[ 1 ] * TABLE.wheelScale;
	}

	#tick = ( ms ) => {
		const { camera, canvas, spins, turns } = this;
		const frameMs = ms - ( this.lastMs || ms );
		const seconds = Math.min( 0.1, frameMs / 1000 );
		this.lastMs = ms;
		if ( this.pace.frame( frameMs ) ) {
			this.#paced();
		}
		if ( this.player ) {
			this.player.step( seconds, this.keys );
		} else {
			camera.move( this.keys, seconds );
		}
		camera.step( seconds );
		const now = this.now();
		for ( let index = 0; index < turns.length; index++ ) {
			// Asked for calm, a wheel stands still unless it is being spun.
			const spinning = spins[ index ] !== null && now < spins[ index ].endMs;
			turns[ index ] = this.calm && ! spinning ? 0 : wheelTurn( now, spins[ index ] ) % TURN;
			this.#placeBall( index, now, turns[ index ] );
		}
		const matrix = camera.viewProjection( canvas.width / canvas.height );
		this.player?.names( matrix, this.width, this.height );
		this.renderer.render( matrix, camera.position, turns, this.player ? this.player.count : 0, this.balls );
		if ( ! this.drawn ) {
			this.drawn = true;
			this.onFirstFrame();
		}
		this.frame = requestAnimationFrame( this.#tick );
	};
}
