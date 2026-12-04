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
const SCENE = { eye: [ 0, 0, 0 ], target: [ 2.42, -0.5, 0.3 ], halfWidthTan: 0.345, halfHeightTan: 0.112, felt: [ 11, 14 ], feltColor: [ 10 / 255, 61 / 255, 10 / 255 ], lamp: [ 6.5, 9, -4 ], fine: 1 }; // the lamp: above the table's far right
// From where the table is looked at, around SCENE.target: turned to the side and tilted up (radians), and how far.
// The player may move it, within LOOK_LIMITS.
const LOOK = { turn: 0, tilt: 0.715, distance: 15.1 };
const LOOK_LIMITS = { turn: [ -1.3, 1.3 ], tilt: [ 0.3, 1.4 ], distance: [ 7, 22 ] };
const DRAG_STARTS_PX = 6; // a press that moves less is a click on the table
// The wooden table inside its raised rim: x, z to x, z.
const FRAME = [ -1.75, -1.9, 6.6, 1.9 ];
// The table is of wood; the felt lies around the betting table only.
const FELT_MARGIN = 0.2;
// Where the betting table lies (the wheel's radius is 1.33, its axis at 0): as deep as its part of the canvas is high.
const BOARD_X = [ 1.75, 6.2 ];
const BOARD_DEPTH = ( BOARD_X[ 1 ] - BOARD_X[ 0 ] ) * ( TABLE.board[ 1 ] - TABLE.board[ 0 ] ) / TABLE.width;
const BOARD = { x: BOARD_X, z: [ -BOARD_DEPTH / 2, BOARD_DEPTH / 2 ], v: TABLE.board.map( ( y ) => y / TABLE.height ) };
SCENE.feltArea = [ BOARD.x[ 0 ] - FELT_MARGIN, BOARD.z[ 0 ] - FELT_MARGIN, BOARD.x[ 1 ] + FELT_MARGIN, BOARD.z[ 1 ] + FELT_MARGIN ];

const STYLE = `
	.controls-panel {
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
		this.scene = { ...SCENE };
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
			element.addEventListener( 'contextmenu', ( event ) => this.#onTable( place( event ), event, ( at ) => this.handleRouletteRightClick( at ) ) );
		}
		this.#lookAround( this.wheelElement );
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

	/** The table is looked at from elsewhere: dragged with the mouse, zoomed with its wheel, or with the keyboard. */
	#lookAround( element ) {
		let from = null;
		element.tabIndex = 0;
		element.setAttribute( 'aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown + - 0' );
		element.addEventListener( 'pointerdown', ( event ) => {
			from = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
			this.dragged = false;
		} );
		element.addEventListener( 'pointermove', ( event ) => {
			if ( ! from || ! ( event.buttons & 1 ) || ! this.wide.matches ) {
				return;
			}
			const [ x, y ] = [ event.clientX - from.x, event.clientY - from.y ];
			if ( ! this.dragged && Math.hypot( x, y ) < DRAG_STARTS_PX ) {
				return;
			}
			this.dragged = true;
			element.setPointerCapture( event.pointerId );
			from = { x: event.clientX, y: event.clientY };
			this.#aim( { turn: -x * 0.003, tilt: y * 0.003 } );
		} );
		element.addEventListener( 'wheel', ( event ) => {
			if ( this.wide.matches ) {
				event.preventDefault();
				this.#aim( { distance: this.look.distance * ( Math.exp( event.deltaY * 0.001 ) - 1 ) } );
			}
		}, { passive: false } );
		const keys = { ArrowLeft: { turn: -0.1 }, ArrowRight: { turn: 0.1 }, ArrowUp: { tilt: 0.08 }, ArrowDown: { tilt: -0.08 }, '+': { distance: -1 }, '-': { distance: 1 } };
		element.addEventListener( 'keydown', ( event ) => {
			if ( ! this.wide.matches || ! ( keys[ event.key ] || event.key === '0' ) ) {
				return;
			}
			event.preventDefault();
			if ( event.key === '0' ) {
				this.look = { ...LOOK }; // back to where the table is first seen from
			}
			this.#aim( keys[ event.key ] );
		} );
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
