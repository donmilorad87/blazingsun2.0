// Roulette 3 (/games/roulette-3/): Roulette 2 (roulette-2.js) at its table. On a wide screen there is one table,
// seen by one camera: the wheel stands on its left and the game's betting table lies on the same felt to its right
// (Wheel3D.setBoard), with the chips that are bet standing on it (Wheel3D.setChips). It is bet on as before: a click
// is followed from the camera down to the table (Wheel3D.pick) and handed to the game as a click on that place of
// its table. The game's info panel is above the table and its chips and buttons below it, flat. On a narrow screen
// the page is Roulette 2's.
import { MiniRoulette3D } from './roulette-2.js';

// The game's table canvas, in its own units (2000 wide): the info panel, the betting table, the chips and buttons.
const TABLE = { width: 2000, height: 1640, board: [ 148, 1372 ], controls: 1380 };
// The camera above the middle of the table, and the felt as far as it sees: of the colour the game's betting table
// has (#0a3d0a), so that the betting table is printed on one felt that also lies under the wheel.
// The chips to choose from, as the game draws them in a row on its canvas: a chip on the 3D table shows the
// picture of the chip of its value.
const PICKER = { values: [ 1, 2, 5, 10, 20, 30, 50, 100, 200, 500 ], first: 100, last: 1900, y: 1445, radius: 40 }; // where it draws them (its own hit test is a little off)
const pickerChip = ( value ) => {
	const index = Math.max( 0, PICKER.values.indexOf( value ) );
	return { u: ( PICKER.first + index * ( PICKER.last - PICKER.first ) / ( PICKER.values.length - 1 ) ) / TABLE.width, v: PICKER.y / TABLE.height, radius: PICKER.radius / TABLE.width };
};
// The camera is far away with a long lens: seen from near, the wheel at the side of the view leans away from the
// betting table and the two do not look like they lie on one plane.
const SCENE = { eye: [ 0, 0, 0 ], target: [ 2.42, -0.5, 0.3 ], halfWidthTan: 0.345, halfHeightTan: 0.112, felt: [ 11, 14 ], feltColor: [ 10 / 255, 61 / 255, 10 / 255 ], lamp: [ 0, 0, 0 ], fine: 1 };
// The lamp over the table: round its middle (x, z) at this reach, in this direction (degrees; first above the table's
// far right) and this high. The player may move it (#lightControls).
const LAMP = { middle: [ 2.42, 0.3 ], reach: 5.93, direction: -46.5, height: 9, heights: [ 2, 14 ] };
// From where the table is looked at, around SCENE.target: turned to the side and tilted up (radians), and how far.
// The player may move it, within LOOK_LIMITS, and move what it looks at (scene.target), within TARGET_AREA.
const LOOK = { turn: 0, tilt: 0.715, distance: 15.1 };
const LOOK_LIMITS = { turn: [ -Infinity, Infinity ], tilt: [ 0.3, 1.4 ], distance: [ 4, 22 ] }; // all the way round
// How far the point looked at may be moved (x, z to x, z): the table and a little round it.
const TARGET_AREA = [ -4, -5, 9, 5 ];
const DRAG_STARTS_PX = 6; // a press that moves less is a click on the table
// The wooden table inside its armrest: x, z to x, z.
const FRAME = [ -1.9, -1.9, 6.6, 1.9 ]; // its x0 end is a half circle about the wheel's axis
// The table is of wood; the felt lies around the betting table only.
const FELT_MARGIN = 0.2;
// Where the betting table lies (the wheel's radius is 1.33, its axis at 0): as deep as its part of the canvas is high.
const BOARD_X = [ 1.75, 6.2 ];
const BOARD_DEPTH = ( BOARD_X[ 1 ] - BOARD_X[ 0 ] ) * ( TABLE.board[ 1 ] - TABLE.board[ 0 ] ) / TABLE.width;
const BOARD = { x: BOARD_X, z: [ -BOARD_DEPTH / 2, BOARD_DEPTH / 2 ], v: TABLE.board.map( ( y ) => y / TABLE.height ) };
SCENE.feltArea = [ BOARD.x[ 0 ] - FELT_MARGIN, BOARD.z[ 0 ] - FELT_MARGIN, BOARD.x[ 1 ] + FELT_MARGIN, BOARD.z[ 1 ] + FELT_MARGIN ];

const STYLE = `
	.controls-panel,
	.view-controls {
		display: none;
	}
	@media (min-width: 980px) {
		.board-section {
			--controls-width: min(100vw, 1150px);
			--controls-height: calc(var(--controls-width) * ${ ( TABLE.height - TABLE.controls ) / TABLE.width });
			display: block;
			position: relative;
			height: calc(100vh - var(--site-top, 0px) - var(--site-bottom, 0px));
			overflow: hidden;
			background: #06250a;
		}
		.wheel-wrapper {
			position: absolute;
			inset: 7vw 0 var(--controls-height) 0;
			width: auto;
			height: auto;
			border: 0;
			box-shadow: none;
		}
		.canvas-container {
			height: 100%;
		}
		#wheelCanvas {
			height: 100%;
			touch-action: none; /* the fingers move the camera, not the page */
		}
		.view-controls {
			display: flex;
			align-items: flex-end;
			gap: 8px;
			position: absolute;
			right: 12px;
			bottom: calc(var(--controls-height) + 12px);
		}
		.view-reset,
		.light-panel {
			padding: 6px 12px;
			border: 1px solid #d4af37;
			border-radius: 10px;
			background: rgb(10 20 40 / 0.85);
			color: #fdf8e8;
			font: bold 0.85rem Arial, sans-serif;
		}
		.view-reset {
			cursor: pointer;
		}
		.view-reset:hover,
		.view-reset:focus-visible {
			background: #d4af37;
			color: #0a1428;
		}
		.light-panel summary {
			cursor: pointer;
		}
		.light-panel label {
			display: grid;
			gap: 4px;
			margin-top: 8px;
			font-weight: normal;
		}
		.light-panel input {
			width: 180px;
			accent-color: #d4af37;
		}
		/* The game still draws its table here; it is seen on the felt of the 3D table instead. */
		#rouletteBoard {
			position: absolute;
			left: 0;
			top: 0;
			width: 200px;
			visibility: hidden;
			pointer-events: none;
		}
		.info-panel {
			position: absolute;
			left: 0;
			top: 0;
			bottom: auto;
		}
		.controls-panel {
			display: block;
			position: absolute;
			left: calc(50% - var(--controls-width) / 2);
			bottom: 0;
			width: var(--controls-width);
			cursor: pointer;
		}
	}
`;

class MiniRouletteTable extends MiniRoulette3D {
	/** The croupier's hand: now a weaker throw, now a harder one. */
	throwStrength() {
		return 0.7 + Math.random() * 0.7;
	}

	/** The bowl is narrower at its foot than under its gold top. */
	wheelOptions() {
		return { taper: 0.2, fine: true };
	}

	cacheElements() {
		super.cacheElements();
		if ( ! this.wheel3d || ! this.rouletteCanvas ) {
			return;
		}
		this.shadowRoot.append( Object.assign( document.createElement( 'style' ), { textContent: STYLE } ) );
		this.controlsCanvas = Object.assign( document.createElement( 'canvas' ), { className: 'controls-panel' } );
		this.controlsCanvas.setAttribute( 'role', 'img' );
		this.controlsCanvas.setAttribute( 'aria-label', 'Chips and the buttons of the game' );
		this.shadowRoot.querySelector( '.board-section' )?.append( this.controlsCanvas );
		const own = this.wheel3d.view;
		this.scene = { ...SCENE, target: [ ...SCENE.target ] };
		this.#placeLamp( LAMP.direction, LAMP.height );
		this.look = { ...LOOK };
		this.#aim();
		this.wide = window.matchMedia( '(min-width: 980px)' );
		const arrange = () => {
			this.wheel3d.view = this.wide.matches ? this.scene : own;
			this.wheel3d.setBoard( this.wide.matches ? this.rouletteCanvas : null, BOARD );
			this.wheel3d.setFrame( this.wide.matches ? FRAME : null );
			this.drawRouletteCanvas();
			this.renderCanvasWheel();
		};
		this.wide.addEventListener( 'change', arrange );
		arrange();
		// On the 3D table the place under the mouse is found by the camera; on the flat controls it is where it is.
		const onScene = ( event ) => this.wheel3d.pick( event.clientX, event.clientY );
		const onControls = ( event ) => ( {
			u: event.offsetX / this.controlsCanvas.clientWidth,
			v: ( TABLE.controls + event.offsetY / this.controlsCanvas.clientHeight * ( TABLE.height - TABLE.controls ) ) / TABLE.height,
		} );
		for ( const [ element, place ] of [ [ this.wheelElement, onScene ], [ this.controlsCanvas, onControls ] ] ) {
			element.addEventListener( 'mousemove', ( event ) => this.#overTable( element, place( event ), event ) );
			element.addEventListener( 'mouseleave', () => this.#overTable( element, null, null ) );
			element.addEventListener( 'click', ( event ) => ! this.dragged && this.#onTable( place( event ), event, ( at ) => this.handleRouletteClick( at ) ) );
			element.addEventListener( 'contextmenu', ( event ) => {
				// Both buttons held move the camera: that right button takes no chip off the table.
				if ( this.dragged || event.buttons & 1 ) {
					event.preventDefault();
					return;
				}
				this.#onTable( place( event ), event, ( at ) => this.handleRouletteRightClick( at ) );
			} );
		}
		this.#lookAround( this.wheelElement );
		this.#lightControls();
	}

	/** The game tells where it draws a chip on its table (roulette-script.html): those of the betting table stand up. */
	onSmallChip( x, y, size, color ) {
		if ( ! this.tableChips || y < TABLE.board[ 0 ] || y > TABLE.board[ 1 ] ) {
			return;
		}
		const values = this.#stackAt( x, y );
		// A place the game's own geometry does not name: one chip of the colour the game drew.
		const stack = values.length ? values : [ PICKER.values.find( ( value ) => this.getChipColor( value ) === color ) ?? PICKER.values[ 0 ] ];
		this.tableChips.push( { u: x / TABLE.width, v: y / TABLE.height, radius: size / 2 / TABLE.width, layers: stack.map( pickerChip ) } );
	}

	/** The chips that were put on the place of the betting table at this point, in the order they were put: their values. */
	#stackAt( x, y ) {
		const cell = this.getBoardCell( x, y );
		if ( ! cell ) {
			return [];
		}
		// On a number lie the chips put on it and those of the race track's sectors that cover it.
		const number = cell.type === 'straight' ? String( cell.targets?.[ 0 ] ) : null;
		const here = ( bet ) => bet.key === cell.key || ( number !== null && bet.type === 'sector' && ( bet.targets ?? [] ).map( String ).includes( number ) );
		return this.state.placements.filter( here ).flatMap( ( bet ) => new Array( Math.max( 1, Number( bet.tokens ) || 1 ) ).fill( Number( bet.multiplier ) ) );
	}

	/** Whatever the game draws on its table is seen on the 3D table, and its chips and buttons under it. */
	drawRouletteCanvas() {
		this.tableChips = [];
		super.drawRouletteCanvas();
		const table = this.rouletteCanvas;
		if ( ! this.wheel3d?.board || ! this.controlsCanvas || ! table?.width ) {
			return;
		}
		const [ from, height ] = [ TABLE.controls, TABLE.height - TABLE.controls ].map( ( y ) => Math.round( y / TABLE.height * table.height ) );
		if ( this.controlsCanvas.width !== table.width || this.controlsCanvas.height !== height ) {
			Object.assign( this.controlsCanvas, { width: table.width, height } );
		}
		this.controlsCanvas.getContext( '2d' ).drawImage( table, 0, from, table.width, height, 0, 0, table.width, height );
		// While chips lie on the table the game draws it again on every frame, for the pulse of its Spin button. The
		// 3D table takes a new picture only when something on the betting table can have changed: its chips, what
		// the mouse is over, the last number; and every second and a half anyway (less often where drawing it is slow), for what this list does not know.
		const state = JSON.stringify( [ this.tableChips, this.hoveredBoardCell, this.rouletteHoveredZone, this.lastWinningNumber, this.winningDisplayState, this.removeMode ] );
		const now = performance.now();
		if ( state === this.tableState && now - this.tableShown < Math.max( 1500, ( this.tableCost ?? 0 ) * 20 ) ) {
			return;
		}
		[ this.tableState, this.tableShown ] = [ state, now ];
		this.wheel3d.setChips( this.tableChips );
		this.wheel3d.boardChanged();
		if ( ! this.wheelAnimating ) {
			this.renderCanvasWheel(); // a spin draws every frame itself
		}
		this.tableCost = performance.now() - now;
	}

	/**
	 * Hands a mouse event to the game, as an event at a place of the game's own (hidden) table canvas. The game
	 * finds that place from clientX and clientY.
	 *
	 * @param {{u: number, v: number}|null} hit the place, in parts of the canvas's width and height
	 */
	#onTable( hit, event, handle ) {
		if ( ! hit || ! this.wide.matches ) {
			return false;
		}
		const box = this.rouletteCanvas.getBoundingClientRect();
		handle( { clientX: box.left + hit.u * box.width, clientY: box.top + hit.v * box.height, preventDefault: () => event.preventDefault() } );
		return true;
	}

	/** Puts the camera where this.look says, and draws the table from there. */
	#aim( change = {} ) {
		for ( const [ name, [ least, most ] ] of Object.entries( LOOK_LIMITS ) ) {
			this.look[ name ] = Math.min( most, Math.max( least, this.look[ name ] + ( change[ name ] ?? 0 ) ) );
		}
		const { turn, tilt, distance } = this.look;
		const away = [ Math.sin( turn ) * Math.cos( tilt ), Math.sin( tilt ), Math.cos( turn ) * Math.cos( tilt ) ];
		this.scene.eye = this.scene.target.map( ( value, axis ) => value + away[ axis ] * distance );
		if ( this.wide?.matches && ! this.wheelAnimating ) {
			this.renderCanvasWheel(); // a spin draws every frame itself
		}
	}

	/** Moves what the camera looks at along the floor: right by x, forward by z (from the camera). */
	#pan( x, z ) {
		const { turn } = this.look;
		const [ right, forward ] = [ [ Math.cos( turn ), -Math.sin( turn ) ], [ -Math.sin( turn ), -Math.cos( turn ) ] ];
		const [ x0, z0, x1, z1 ] = TARGET_AREA;
		const target = this.scene.target;
		target[ 0 ] = Math.min( x1, Math.max( x0, target[ 0 ] + right[ 0 ] * x + forward[ 0 ] * z ) );
		target[ 2 ] = Math.min( z1, Math.max( z0, target[ 2 ] + right[ 1 ] * x + forward[ 1 ] * z ) );
		this.#aim();
	}

	/**
	 * The table is looked at from elsewhere. Mouse: dragged with the left button it turns round the table (all the
	 * way round) and tilts; with both buttons it moves along the table; its wheel zooms. Touch: one finger turns and
	 * tilts, two fingers move and pinch to zoom. Keyboard: arrows turn and tilt, Shift with arrows moves, + and -
	 * zoom, 0 is the first view.
	 */
	#lookAround( element ) {
		const pointers = new Map(); // where each finger (or the mouse) was
		let travelled = 0;
		element.tabIndex = 0;
		element.setAttribute( 'aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown + - 0' );
		element.addEventListener( 'pointerdown', ( event ) => {
			pointers.set( event.pointerId, { x: event.clientX, y: event.clientY } );
			if ( pointers.size === 1 ) {
				[ travelled, this.dragged ] = [ 0, false ];
			}
		} );
		const lift = ( event ) => pointers.delete( event.pointerId );
		element.addEventListener( 'pointerup', lift );
		element.addEventListener( 'pointercancel', lift );
		element.addEventListener( 'pointermove', ( event ) => {
			const before = pointers.get( event.pointerId );
			if ( ! before || ! this.wide.matches || ( event.pointerType === 'mouse' && ! event.buttons ) ) {
				return;
			}
			const others = [ ...pointers.entries() ].filter( ( [ id ] ) => id !== event.pointerId ).map( ( [ , at ] ) => at );
			const now = { x: event.clientX, y: event.clientY };
			pointers.set( event.pointerId, now );
			const [ x, y ] = [ now.x - before.x, now.y - before.y ];
			travelled += Math.hypot( x, y );
			if ( ! this.dragged && travelled < DRAG_STARTS_PX ) {
				return;
			}
			this.dragged = true;
			element.setPointerCapture( event.pointerId );
			const step = this.look.distance * 0.0011;
			if ( others.length > 0 ) {
				// Two fingers: each moves the table by its share; pinched together or apart, it zooms.
				const [ apart, nowApart ] = [ Math.hypot( before.x - others[ 0 ].x, before.y - others[ 0 ].y ), Math.hypot( now.x - others[ 0 ].x, now.y - others[ 0 ].y ) ];
				this.#pan( -x * step / 2, y * step / 2 );
				if ( apart > 0 && nowApart > 0 ) {
					this.#aim( { distance: this.look.distance * ( apart / nowApart - 1 ) } );
				}
			} else if ( event.pointerType === 'mouse' && ( event.buttons & 3 ) === 3 ) {
				this.#pan( -x * step, y * step );
			} else if ( event.buttons & 1 || event.pointerType !== 'mouse' ) {
				this.#aim( { turn: -x * 0.004, tilt: y * 0.003 } );
			}
		} );
		element.addEventListener( 'wheel', ( event ) => {
			if ( this.wide.matches ) {
				event.preventDefault();
				this.#aim( { distance: this.look.distance * ( Math.exp( event.deltaY * 0.001 ) - 1 ) } );
			}
		}, { passive: false } );
		const keys = { ArrowLeft: { turn: -0.1 }, ArrowRight: { turn: 0.1 }, ArrowUp: { tilt: 0.08 }, ArrowDown: { tilt: -0.08 }, '+': { distance: -1 }, '-': { distance: 1 } };
		const moves = { ArrowLeft: [ -0.3, 0 ], ArrowRight: [ 0.3, 0 ], ArrowUp: [ 0, 0.3 ], ArrowDown: [ 0, -0.3 ] };
		element.addEventListener( 'keydown', ( event ) => {
			if ( ! this.wide.matches || ! ( keys[ event.key ] || event.key === '0' ) ) {
				return;
			}
			event.preventDefault();
			if ( event.shiftKey && moves[ event.key ] ) {
				this.#pan( ...moves[ event.key ] );
				return;
			}
			if ( event.key === '0' ) {
				this.#resetView();
				return;
			}
			this.#aim( keys[ event.key ] );
		} );
	}

	/** Back to where the table is first seen from, with the lamp where it first hangs. */
	#resetView() {
		this.look = { ...LOOK };
		this.scene.target = [ ...SCENE.target ];
		this.lightInputs?.forEach( ( input ) => {
			input.value = input.defaultValue;
		} );
		this.#placeLamp( LAMP.direction, LAMP.height );
		this.#aim();
	}

	/** Puts the lamp in this direction round the table (degrees) and this high. */
	#placeLamp( direction, height ) {
		const angle = direction * Math.PI / 180;
		this.scene.lamp = [ LAMP.middle[ 0 ] + Math.cos( angle ) * LAMP.reach, height, LAMP.middle[ 1 ] + Math.sin( angle ) * LAMP.reach ];
		if ( this.wide?.matches && ! this.wheelAnimating ) {
			this.renderCanvasWheel();
		}
	}

	/** Beside the table: a panel where the lamp is moved (round the table, how high), and a button back to the first view. */
	#lightControls() {
		const controls = Object.assign( document.createElement( 'div' ), { className: 'view-controls' } );
		const reset = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'view-reset', textContent: 'Reset view' } );
		reset.setAttribute( 'aria-label', 'Reset the camera and the light to where they start' );
		reset.addEventListener( 'click', () => this.#resetView() );
		const panel = Object.assign( document.createElement( 'details' ), { className: 'light-panel' } );
		const summary = Object.assign( document.createElement( 'summary' ), { textContent: 'Light' } );
		const slider = ( label, min, max, step, value ) => {
			const input = Object.assign( document.createElement( 'input' ), { type: 'range', min, max, step, value, defaultValue: value } );
			const wrapper = Object.assign( document.createElement( 'label' ), { textContent: label } );
			wrapper.append( input );
			panel.append( wrapper );
			return input;
		};
		panel.append( summary );
		const direction = slider( 'Direction', -180, 180, 1, LAMP.direction );
		const height = slider( 'Height', ...LAMP.heights, 0.5, LAMP.height );
		const place = () => this.#placeLamp( Number( direction.value ), Number( height.value ) );
		direction.addEventListener( 'input', place );
		height.addEventListener( 'input', place );
		this.lightInputs = [ direction, height ];
		controls.append( reset, panel );
		this.shadowRoot.querySelector( '.board-section' )?.append( controls );
	}

	#overTable( element, hit, event ) {
		const over = this.#onTable( hit, event, ( at ) => this.handleRouletteMouseMove( at ) );
		if ( ! over && this.overTable === element ) {
			this.handleRouletteMouseLeave();
		}
		this.overTable = over ? element : null;
		if ( element === this.wheelElement ) {
			element.style.cursor = over ? 'pointer' : '';
		}
	}
}

customElements.define( 'mini-roulette-table', MiniRouletteTable );
