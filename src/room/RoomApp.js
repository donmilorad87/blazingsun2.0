// The hall of roulettes on its page: it finds its parts in the page's markup (the canvas, the row of views, the
// status line), draws the hall on every frame and lets one walk through it with the keyboard, the pointer or the
// buttons of the views (a player also runs, crouches and jumps: RoomPlayer.key()). Each table's wheel is the roulettes' own (RoomRoulette.js, loaded after the first picture):
// expect() tells it the beat of the table's rounds, spinTo() the number of one.
// A logged-in account ([data-user-id]) is in the hall as a figure: RoomPlayer walks it, and the camera follows.
import { FreeCamera } from './FreeCamera.js';
import { RoomPlayer } from './RoomPlayer.js';
import { NoWebGLError, RoomRenderer } from './RoomRenderer.js';
import { RoomTables } from './RoomTables.js';
import { drawAtlas } from './roomTextures.js';
import { ENTRIES, ROOMS, TABLE, TABLES, roomIndexAt, roomsSeen } from './roomData.js';
import { RoomGame } from './RoomGame.js';
import { RoomMenu } from './RoomMenu.js';
import { RoomPace } from './roomPace.js';
import { RoomVisitor } from './RoomVisitor.js';
import { SPIN_MS } from './roomWheel.js';
import { restorePhysics } from '../space/PhysicsSettings.js';

const MAX_PIXEL_RATIO = 1.5; // sharper costs more than it shows
const LOOK = 0.004; // radians a dragged pixel
const WHEEL_REACH = 0.7; // metres round a table's middle its wheel and bowl stay in
const HALL_VIEW = { name: 'hall', label: 'Whole hall', position: [ 0, 3.9, 15.2 ], yaw: 0, pitch: -0.2 };
// What a key does: which way of FreeCamera.move() it pushes, and how.
const KEYS = {
	KeyW: [ 'forward', 1 ], ArrowUp: [ 'forward', 1 ], KeyS: [ 'forward', -1 ], ArrowDown: [ 'forward', -1 ],
	KeyD: [ 'right', 1 ], KeyA: [ 'right', -1 ], ArrowRight: [ 'turn', 1 ], KeyE: [ 'turn', 1 ], ArrowLeft: [ 'turn', -1 ], KeyQ: [ 'turn', -1 ],
	PageUp: [ 'up', 1 ], KeyR: [ 'up', 1 ], PageDown: [ 'up', -1 ], KeyF: [ 'up', -1 ],
};

const ROOM_LABELS = { tombola: 'Tombola', sports: 'Sports', cards: 'Cards', lobby: 'Lobby', games: 'Games' };

/** The views one can fly to: the whole hall, each table from in front of it, and each other room from its door. */
export const VIEWS = Object.freeze( [
	HALL_VIEW,
	...TABLES.map( ( { key, name, x, z } ) => ( { name: key, label: name.replace( ' Roulette', '' ), position: [ x, 2.5, z + 4.3 ], yaw: 0, pitch: -0.42 } ) ),
	...Object.entries( ROOM_LABELS ).map( ( [ key, label ] ) => {
		const { x, z, yaw } = ENTRIES[ key ];
		return { name: key, label, position: [ x - Math.sin( yaw ) * 2, 3.6, z + Math.cos( yaw ) * 2 ], yaw, pitch: -0.12 };
	} ),
] );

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
		this.tableWheels = wheels;
		this.now = now;
		this.onFirstFrame = onFirstFrame;
		this.calm = window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		this.camera = new FreeCamera();
		this.camera.place( HALL_VIEW );
		this.seen = ROOMS.map( () => true ); // which rooms the next picture shows (roomsSeen)
		this.sees = ( door ) => this.camera.seesQuad( door.corners );
		this.keys = { forward: 0, right: 0, up: 0, turn: 0 };
		this.spins = TABLES.map( () => null ); // each table's last known number and its throw
		this.beats = TABLES.map( () => null ); // and the beat of its rounds: [a throw's moment, a round's length]
		this.roulettes = []; // the tables' roulettes, once they are loaded
		this.wheels = []; // those of them that can draw by now, for the renderer
		this.frame = 0;
		this.lastMs = 0;
		this.drawn = false;
		this.pace = new RoomPace(); // how long the frames take, and the canvas' scale that keeps them short
		this.meter = null; // the frame meter: with ?fps in the address
		this.#buildViews();
		this.atlas = drawAtlas( wheels );
		this.player = null; // the account's figure in the hall; visitors fly the camera freely
		this.game = null; // the rounds and, for a seated player, the betting terminal
		this.gameTables = null; // the game room's tables that are played
		this.visitor = null; // without an account: the rounds' balls from the public feed
		if ( this.#startRenderer() ) {
			const id = Number( root.dataset.userId );
			if ( Number.isInteger( id ) && id > 0 ) {
				this.player = new RoomPlayer( this, id );
				this.game = new RoomGame( this, id );
				this.gameTables = new RoomTables( this ); // the game room's domino tables
			} else {
				this.visitor = new RoomVisitor( this );
			}
			const asked = new URLSearchParams( window.location.search );
			if ( asked.has( 'fps' ) ) {
				this.meter = Object.assign( document.createElement( 'p' ), { className: 'roulette-room__meter', textContent: 'Measuring the frames…' } );
				root.append( this.meter );
				// With the meter, ?scale=1 (or 0.85, 0.7, 0.6, 0.5) draws at that size for good: a size is measured as it is.
				if ( asked.has( 'scale' ) && ! this.pace.pin( Number( asked.get( 'scale' ) ) ) ) {
					console.warn( '[Roulette room] ?scale must be one of 1, 0.85, 0.7, 0.6, 0.5' );
				}
				// &off=glass,light,depth… leaves those materials (or the depth pass) out, to find what a picture costs.
				this.off = this.renderer.switchOff( ( asked.get( 'off' ) ?? '' ).split( ',' ) );
				if ( ! this.renderer.timeParts() ) {
					console.warn( '[Roulette room] this browser cannot tell the graphics card\'s time (no EXT_disjoint_timer_query_webgl2)' );
				}
			}
			this.#listen();
			this.#resize();
			this.frame = requestAnimationFrame( this.#tick );
			this.#loadRoulettes();
		}
	}

	/**
	 * The tables' wheels: the roulettes' game is fetched once the hall is on the screen, with the ball's physics as
	 * the roulette's admin saved them (the same on every page, so that every page throws the same ball).
	 */
	async #loadRoulettes() {
		try {
			const [ { RoomRoulette }, physics ] = await Promise.all( [
				import( './RoomRoulette.js' ),
				fetch( '/api/roulette/physics', { headers: { Accept: 'application/json' } } ).then( ( response ) => ( response.ok ? response.json() : null ) ).catch( ( error ) => {
					console.warn( '[Roulette room] the saved physics settings cannot be read:', error );
					return null;
				} ),
			] );
			if ( physics?.settings ) {
				restorePhysics( JSON.stringify( physics.settings ) );
			}
			this.#makeRoulettes( RoomRoulette );
			this.RoomRoulette = RoomRoulette;
		} catch ( error ) {
			console.error( '[Roulette room] the tables\' wheels could not be loaded:', error );
		}
	}

	/** A roulette for every table (anew when the graphics context was), told what the hall knows of its rounds. */
	#makeRoulettes( RoomRoulette ) {
		this.roulettes.forEach( ( roulette ) => roulette.remove() );
		this.roulettes = TABLES.map( ( table ) => RoomRoulette.at( this, table ) );
		this.roulettes.forEach( ( roulette, index ) => {
			if ( this.beats[ index ] ) {
				roulette.expect( ...this.beats[ index ] );
			}
			if ( this.spins[ index ] ) {
				roulette.spinTo( this.spins[ index ].number, this.spins[ index ].atMs );
			}
		} );
		this.root.dispatchEvent( new CustomEvent( 'roulette-room:wheels' ) );
	}

	/**
	 * The beat of a table's rounds: a moment its ball is (or was) thrown at on the clock of options.now, and how long
	 * a round lasts. From then on its wheel is brought up to speed at every throw, whether the number is told yet.
	 *
	 * @param {string} tableKey french, american, triple-zero or mini
	 * @param {number} atMs
	 * @param {number} cycleMs
	 */
	expect( tableKey, atMs, cycleMs ) {
		const table = TABLES.find( ( { key } ) => key === tableKey );
		if ( ! table || ! Number.isFinite( atMs ) || ! ( cycleMs > 0 ) ) {
			return;
		}
		this.beats[ table.index ] = [ atMs, cycleMs ];
		this.roulettes[ table.index ]?.expect( atMs, cycleMs );
	}

	/**
	 * The number of the round whose ball is thrown at a moment of the clock: the table's ball ends in its pocket,
	 * on every page alike (the spin lasts SPIN_MS).
	 *
	 * @param {string} tableKey french, american, triple-zero or mini
	 * @param {string} number the pocket the round ends in
	 * @param {number} atMs when the ball is thrown, on the clock of options.now
	 * @return {{number: string, atMs: number, endMs: number}|null} the spin, or null when there is no such table or pocket
	 */
	spinTo( tableKey, number, atMs ) {
		const table = TABLES.find( ( { key } ) => key === tableKey );
		if ( ! table || ! this.tableWheels[ table.wheel ].includes( String( number ) ) || ! Number.isFinite( atMs ) ) {
			return null;
		}
		this.spins[ table.index ] = { number: String( number ), atMs, endMs: atMs + SPIN_MS };
		this.roulettes[ table.index ]?.spinTo( String( number ), atMs );
		return this.spins[ table.index ];
	}

	/**
	 * The pocket a table's ball lies in, once its spin is over; null while it rolls, or when there is no ball.
	 *
	 * @param {string} tableKey
	 */
	ballPocket( tableKey ) {
		const table = TABLES.find( ( { key } ) => key === tableKey );
		const roulette = table ? this.roulettes[ table.index ] : null;
		return roulette?.ready ? roulette.lyingIn( this.now() ) : null;
	}

	/** Flies to a view by its name (hall, or a table's key); a player's figure is put there instead. */
	view( name ) {
		const view = VIEWS.find( ( candidate ) => candidate.name === name );
		if ( ! view || ( this.player && ! this.player.goTo( name ) ) ) {
			return;
		}
		// A player's camera follows the figure by itself; a flight to another room would pass through its walls: a cut.
		const elsewhere = roomIndexAt( view.position[ 0 ], view.position[ 2 ] ) !== roomIndexAt( this.camera.position[ 0 ], this.camera.position[ 2 ] );
		if ( ! this.player && ( this.calm || elsewhere ) ) {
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
		this.gameTables?.destroy();
		this.roulettes.forEach( ( roulette ) => roulette.remove() );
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
			const menu = this.root.querySelector( '[data-room-menu]' );
			if ( menu && ! menu.open ) {
				menu.show(); // the menu's words are the page, not over a hall
			}
			this.onFirstFrame();
			return false;
		}
	}

	#listen() {
		const { canvas, camera, keys } = this;
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		this.menu = new RoomMenu( this.root, canvas, signal ); // Escape: every option of the page, and the mouse let go
		const press = ( event, down ) => {
			const key = KEYS[ event.code ];
			// The browser's own shortcuts; but a player crouches with Ctrl held (crawls with Ctrl and Alt), and walks on
			// with it (Ctrl+W, closing the tab, is the one the browser never lets a page keep: the up arrow walks then).
			const crawlKeys = this.player && ( event.ctrlKey || event.code.startsWith( 'Alt' ) || event.code.startsWith( 'Control' ) );
			if ( event.metaKey || ( event.altKey && ! crawlKeys ) || ( event.ctrlKey && ! this.player ) ) {
				return;
			}
			if ( this.player?.key( event, down ) ) {
				event.preventDefault();
				return;
			}
			if ( ! key || ( event.ctrlKey && key[ 0 ] === 'up' ) ) {
				return; // a player does not rise: Ctrl+R and Ctrl+F stay the browser's
			}
			event.preventDefault(); // the arrows walk; they do not scroll the page
			keys[ key[ 0 ] ] = down ? key[ 1 ] : 0;
		};
		canvas.addEventListener( 'keydown', ( event ) => press( event, true ), { signal } );
		canvas.addEventListener( 'keyup', ( event ) => press( event, false ), { signal } );
		canvas.addEventListener( 'blur', () => Object.assign( keys, { forward: 0, right: 0, up: 0, turn: 0 } ), { signal } );
		// The mouse looks round as in a first-person game, with no button held: as soon as it moves over the hall, and
		// without an end once a click has taken it (a browser hands the mouse over only on a click), until Escape lets
		// it go and opens the menu (RoomMenu; the hall is inert behind it). Seated, the mouse is for the terminal. A
		// finger looks round by dragging.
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
				const slow = LOOK / camera.zoom.scale; // a magnified view turns as much less
				camera.lookBy( event.movementX * slow, -event.movementY * slow ); // the view follows the mouse
			} else if ( event.pointerId === dragged && ! camera.zoom.holds ) {
				camera.lookBy( -event.movementX * LOOK, event.movementY * LOOK ); // the hall is pulled along (a zoomed one is dragged: RoomGame)
			}
		}, { signal } );
		this.root.addEventListener( 'roulette-room:seated', () => this.menu.release(), { signal } );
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
				this.gameTables?.restore();
				this.frame = requestAnimationFrame( this.#tick );
				if ( this.RoomRoulette ) {
					this.#makeRoulettes( this.RoomRoulette ); // their shapes and pictures went with the old context
				}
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
		// The people's shadows step down with the size: finest at the top two scales, none at the lowest (their blobs).
		this.renderer.setShadows( pace.step < 2 ? 0 : ( pace.step < 4 ? 1 : 2 ) );
		if ( meter ) {
			meter.textContent = `${ pace.averageMs.toFixed( 1 ) } ms a frame (worst ${ pace.worstMs.toFixed( 0 ) }) · ${ Math.round( 1000 / pace.averageMs ) } frames/s · ${ this.renderer.draws } draw calls · ${ canvas.width }×${ canvas.height } (scale ${ pace.scale })${ this.off?.length ? ` · off ${ this.off.join( ',' ) }` : '' }${ this.renderer.gpuLine() ? ` · ${ this.renderer.gpuLine() }` : '' }${ this.player ? ` · ${ this.player.meshLine() }` : '' }`;
		}
	}

	#tick = ( ms ) => {
		const { camera, canvas, roulettes, wheels } = this;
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
		const matrix = camera.viewProjection( canvas.width / canvas.height );
		// A room is drawn only when it can be in the picture; the first picture draws all of them, so that the driver
		// readies every program and buffer at once and no room's first sight is a stuck frame.
		if ( this.drawn ) {
			roomsSeen( this.seen, camera.position, this.sees );
		}
		wheels.length = 0;
		for ( let index = 0; index < roulettes.length; index++ ) {
			if ( roulettes[ index ].ready && this.seen[ 0 ] ) {
				roulettes[ index ].step( now );
				// A wheel is many small shapes: one the camera does not look at is not drawn.
				const { x, z } = roulettes[ index ].hall.table;
				if ( camera.sees( [ x, TABLE.wheelY, z ], WHEEL_REACH ) ) {
					wheels.push( roulettes[ index ] );
				}
			}
		}
		this.player?.names( matrix, this.width, this.height );
		this.renderer.render( matrix, camera.position, this.player ? this.player.count : 0, wheels, this.seen );
		if ( ! this.drawn ) {
			this.drawn = true;
			this.onFirstFrame();
		}
		this.frame = requestAnimationFrame( this.#tick );
	};
}
