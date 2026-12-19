// The hall of roulettes on its page: it finds its parts in the page's markup (the canvas, the row of views, the
// status line), draws the hall on every frame and lets one walk through it with the keyboard, the pointer or the
// buttons of the views. Each table's wheel is addressable: spinTo() starts its spin at a moment of the clock.
import { FreeCamera } from './FreeCamera.js';
import { NoWebGLError, RoomRenderer } from './RoomRenderer.js';
import { TABLES } from './roomData.js';
import { drawAtlas } from './roomTextures.js';
import { SPIN_MS, pocketAngle, wheelTurn } from './roomWheel.js';

const TURN = Math.PI * 2;
const MAX_PIXEL_RATIO = 1.5; // sharper costs more than it shows
const LOOK = 0.004; // radians a dragged pixel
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
		this.frame = 0;
		this.lastMs = 0;
		this.drawn = false;
		this.#buildViews();
		this.atlas = drawAtlas( wheels );
		if ( this.#startRenderer() ) {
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

	/** Flies to a view by its name (hall, or a table's key). */
	view( name ) {
		const view = VIEWS.find( ( candidate ) => candidate.name === name );
		if ( ! view ) {
			return;
		}
		if ( this.calm ) {
			this.camera.place( view );
		} else {
			this.camera.flyTo( view );
		}
		for ( const button of this.views.querySelectorAll( 'button' ) ) {
			button.setAttribute( 'aria-pressed', String( button.dataset.view === name ) );
		}
	}

	/** Stops drawing and listening (the page is left). */
	destroy() {
		cancelAnimationFrame( this.frame );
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
			if ( ! key || event.ctrlKey || event.metaKey || event.altKey ) {
				return;
			}
			event.preventDefault(); // the arrows walk; they do not scroll the page
			keys[ key[ 0 ] ] = down ? key[ 1 ] : 0;
		};
		canvas.addEventListener( 'keydown', ( event ) => press( event, true ), { signal } );
		canvas.addEventListener( 'keyup', ( event ) => press( event, false ), { signal } );
		canvas.addEventListener( 'blur', () => Object.assign( keys, { forward: 0, right: 0, up: 0, turn: 0 } ), { signal } );
		// A drag looks round.
		let dragged = null;
		canvas.addEventListener( 'pointerdown', ( event ) => {
			dragged = event.pointerId;
			canvas.setPointerCapture( dragged );
		}, { signal } );
		canvas.addEventListener( 'pointermove', ( event ) => {
			if ( event.pointerId === dragged ) {
				camera.lookBy( -event.movementX * LOOK, event.movementY * LOOK );
			}
		}, { signal } );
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
		const ratio = Math.min( window.devicePixelRatio || 1, MAX_PIXEL_RATIO );
		const [ width, height ] = [ Math.max( 1, Math.round( canvas.clientWidth * ratio ) ), Math.max( 1, Math.round( canvas.clientHeight * ratio ) ) ];
		if ( canvas.width !== width || canvas.height !== height ) {
			canvas.width = width;
			canvas.height = height;
		}
	}

	#tick = ( ms ) => {
		const { camera, canvas, spins, turns } = this;
		const seconds = Math.min( 0.1, ( ms - ( this.lastMs || ms ) ) / 1000 );
		this.lastMs = ms;
		camera.move( this.keys, seconds );
		camera.step( seconds );
		const now = this.now();
		for ( let index = 0; index < turns.length; index++ ) {
			// Asked for calm, a wheel stands still unless it is being spun.
			const spinning = spins[ index ] !== null && now < spins[ index ].endMs;
			turns[ index ] = this.calm && ! spinning ? 0 : wheelTurn( now, spins[ index ] ) % TURN;
		}
		this.renderer.render( camera.viewProjection( canvas.width / canvas.height ), camera.position, turns );
		if ( ! this.drawn ) {
			this.drawn = true;
			this.onFirstFrame();
		}
		this.frame = requestAnimationFrame( this.#tick );
	};
}
