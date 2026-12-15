// Roulette 3 (/games/roulette-3/): Roulette 2 (roulette-2.js) at its table. On a wide screen there is one table,
// seen by one camera: the wheel stands on its left and the game's betting table lies on the same felt to its right
// (Wheel3D.setBoard), with the chips that are bet standing on it (Wheel3D.setChips). It is bet on as before: a click
// is followed from the camera down to the table (Wheel3D.pick) and handed to the game as a click on that place of
// its table. Above the table is a bar with the coins, the bet, the history and the winning number, and under it the
// chips and the game's buttons, as real buttons (RouletteHud.js). On a narrow screen the page is Roulette 2's.
import { MiniRoulette3D, PICKER, canDraw3D, chooseView, pickerChip, restoreTable } from './roulette-2.js';
import { RouletteHud } from './RouletteHud.js';
import { PHYSICS, PHYSICS_DEFAULTS } from './BallPhysics.js';
import { PHYSICS_CONTROLS, PHYSICS_KEY, restorePhysics } from './PhysicsSettings.js';

// The game's table canvas, in its own units (2000 wide): the info panel, the betting table, the chips and buttons.
const TABLE = { width: 2000, height: 1640, board: [ 148, 1372 ] };
// The camera above the middle of the table, and the felt as far as it sees: of the colour the game's betting table
// has (#0a3d0a), so that the betting table is printed on one felt that also lies under the wheel.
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
	/* The game's own credits button, side panel, info panel and toasts give way to the bars (RouletteHud.js). */
	#addCreditsBtn,
	.summary-card,
	.controls,
	.toast-container,
	.info-panel {
		display: none !important;
	}
	/* The table fills the window, edge to edge: no frame round the game. */
	.layout {
		border: 0;
		border-radius: 0;
		box-shadow: none;
	}
	.board-section {
		--info-height: 64px;
		--controls-height: 60px;
		--gold: #d4af37;
		--wood: linear-gradient(180deg, #3b2210, #22130a);
		font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
	}
	@media (min-width: 980px) {
		.board-section {
			display: block;
			position: relative;
			height: calc(100vh - var(--site-top, 0px) - var(--site-bottom, 0px));
			overflow: hidden;
			background: #06250a;
		}
		.wheel-wrapper {
			position: absolute;
			inset: var(--info-height) 0 var(--controls-height) 0;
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
		/* The game still draws its table here; it is seen on the felt of the 3D table instead. */
		#rouletteBoard {
			position: absolute;
			left: 0;
			top: 0;
			width: 200px;
			visibility: hidden;
			pointer-events: none;
		}

	}
	/* Options, at the start of the controls: it opens upwards. */
	.hud-options {
		position: relative;
	}
	a.hud-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		text-decoration: none;
	}
	.hud-options-toggle {
		display: flex;
		align-items: center;
		list-style: none;
	}
	.hud-options-toggle::-webkit-details-marker {
		display: none;
	}
	.hud-options-panel {
		display: grid;
		gap: 8px;
		position: absolute;
		left: 0;
		bottom: calc(100% + 10px);
		width: 220px;
		padding: 12px;
		border: 1px solid var(--gold);
		border-radius: 10px;
		background: #22130a;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
	}
	.hud-options-panel label {
		display: grid;
		gap: 4px;
		color: #fdf8e8;
		font-size: 12px;
	}
	.hud-options-panel input {
		accent-color: var(--gold);
	}
	.hud-options-panel .hud-check {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.hud-options-panel {
		max-height: calc(100vh - var(--site-top, 0px) - var(--controls-height) - 40px);
		overflow-y: auto;
	}
	.hud-physics {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 8px;
		border: 1px solid rgb(212 175 55 / 0.5);
		border-radius: 8px;
	}
	.hud-physics legend {
		padding: 0 4px;
		color: var(--gold);
		font-size: 12px;
		font-weight: 700;
	}
	.hud-physics output {
		color: var(--gold);
		font-variant-numeric: tabular-nums;
	}
	.hud-message {
		align-self: center;
		margin: 0 8px;
		color: #ffd27a;
		font-size: 13px;
		font-weight: 600;
	}
	/* The bar above the table: coins and bet, the history, and the winning number as tall as the bar. */
	.hud-info {
		display: flex;
		align-items: stretch;
		gap: 24px;
		position: absolute;
		inset: 0 0 auto;
		height: var(--info-height);
		padding-left: 20px;
		border-bottom: 2px solid var(--gold);
		background: var(--wood);
		color: #fdf8e8;
	}
	.hud-stats {
		display: flex;
		align-items: center;
		gap: 24px;
		margin: 0;
	}
	.hud-stat {
		display: grid;
		gap: 2px;
	}
	.hud-label,
	.hud-stat-label {
		color: var(--gold);
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.hud-stat-value {
		margin: 0;
		font-size: 20px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.hud-history {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 12px;
		min-width: 0;
		overflow: hidden;
	}
	.hud-history-list {
		display: flex;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.hud-history-number {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid rgb(212 175 55 / 0.7);
		border-radius: 50%;
		font-size: 13px;
		font-weight: 700;
	}
	.hud-win {
		display: flex;
		align-items: stretch;
		border-left: 2px solid var(--gold);
	}
	.hud-win-text {
		display: grid;
		align-content: center;
		justify-items: end;
		gap: 4px;
		padding: 0 14px;
	}
	.hud-win-note {
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.hud-win-number {
		display: grid;
		place-items: center;
		min-width: var(--info-height);
		padding: 0 10px;
		box-sizing: border-box;
		font-size: 36px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		background: #14240f;
	}
	[data-colour="red"] {
		background: #b3121f;
		color: #fff;
	}
	[data-colour="black"] {
		background: #111;
		color: #fff;
	}
	[data-colour="green"] {
		background: #0b7a2e;
		color: #fff;
	}

	/* The controls under the table, in one row: the chips, the multipliers, the game's buttons. */
	.hud-controls {
		display: flex;
		align-items: center;
		justify-content: safe center; /* never cut off its first item */
		flex-wrap: wrap;
		gap: 20px;
		position: absolute;
		inset: auto 0 0;
		min-height: 60px; /* more when it wraps: RouletteHud sets --controls-height to its height */
		box-sizing: border-box;
		padding: 6px 16px;
		border-top: 2px solid var(--gold);
		background: var(--wood);
	}
	.hud-group {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.hud-group + .hud-group {
		padding-left: 20px;
		border-left: 1px solid rgb(212 175 55 / 0.45);
	}
	.hud-chip {
		display: grid;
		place-items: center;
		width: 38px;
		height: 38px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--chip);
		box-shadow: 0 2px 4px rgb(0 0 0 / 0.5);
		cursor: pointer;
		transition: transform 0.12s;
	}
	.hud-chip canvas {
		width: 100%;
		height: 100%;
		border-radius: 50%;
	}
	.hud-chip[aria-pressed="true"] {
		outline: 2px solid #ffd700;
		outline-offset: 2px;
		transform: translateY(-3px);
	}
	.hud-button {
		height: 34px;
		padding: 0 12px;
		border: 1px solid var(--gold);
		border-radius: 8px;
		background: linear-gradient(180deg, #4a2d15, #2a170a);
		color: #fdf8e8;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		white-space: nowrap;
		cursor: pointer;
	}
	.hud-multiplier {
		min-width: 38px;
		padding: 0 8px;
	}
	.hud-button[aria-pressed="true"] {
		background: var(--gold);
		color: #1a0d06;
	}
	.hud-spin {
		padding: 0 22px;
		border-color: #ffd700;
		background: linear-gradient(180deg, #f0cd64, #b8892a);
		color: #1a0d06;
		font-size: 14px;
	}
	.hud-chip:hover,
	.hud-button:hover:not(:disabled) {
		filter: brightness(1.15);
	}
	.hud-chip:focus-visible,
	.hud-button:focus-visible {
		outline: 2px solid #ffd700;
		outline-offset: 2px;
	}
	.hud-button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	/* A narrow screen: the game's own layout (the wheel over the betting table), its board cut to the betting table
	   alone, the bar over it and the controls under it held at the top and bottom of the window as it scrolls. */
	@media (max-width: 979px) {
		.hud-info,
		.hud-controls {
			position: sticky;
			inset: auto;
			z-index: 5;
			grid-column: 1 / -1;
			flex-wrap: wrap;
			height: auto;
		}
		.hud-info {
			order: -1;
			top: 0;
			min-height: var(--info-height);
			padding: 6px 0 6px 12px;
			gap: 12px;
		}
		.hud-controls {
			order: 99;
			bottom: 0;
			gap: 10px;
			padding: 8px;
		}
		.hud-group + .hud-group {
			padding-left: 10px;
		}
		.hud-options {
			position: relative;
		}
		.hud-chip {
			width: 32px;
			height: 32px;
		}
		#rouletteBoard {
			overflow: hidden;
			aspect-ratio: 2000 / ${ TABLE.board[ 1 ] - TABLE.board[ 0 ] };
		}
		#roulette {
			display: block;
			width: 100%;
			height: auto;
			margin-top: -${ TABLE.board[ 0 ] / TABLE.width * 100 }%;
		}
	}
	/* A window narrower than the full bar: everything a little smaller, so that it stays one row. */
	@media (min-width: 980px) and (max-width: 1439px) {
		.hud-controls {
			gap: 10px;
			padding-inline: 12px;
		}
		.hud-group + .hud-group {
			padding-left: 10px;
		}
		.hud-chips {
			gap: 4px;
		}
		.hud-chip {
			width: 30px;
			height: 30px;
		}
		.hud-button {
			padding: 0 8px;
			font-size: 11px;
		}
		.hud-multiplier {
			min-width: 32px;
		}
		.hud-spin {
			padding: 0 14px;
		}
	}
	/* Options at the far left of the controls (a wide screen); the bar keeps as much room on either side, so that the
	   chips and buttons stay in the middle and never run under it. */
	@media (min-width: 980px) {
		.hud-controls {
			padding-inline: 116px;
		}
		.hud-options {
			position: absolute;
			left: 12px;
			top: 50%;
			transform: translateY(-50%);
		}
	}
`;

// The flat table (2D, chosen or without WebGL) on a wide screen: the same bars as the 3D table (STYLE), and between
// them the game's flat wheel beside its betting table, cut to the betting table alone (148 to 1372 of its 1640, 2000
// wide: the bars show its info panel and its chips and buttons).
const FLAT_STYLE = `
	@media (min-width: 980px) {
		.board-section {
			display: grid;
			grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.6fr);
			align-items: center;
			gap: 24px;
			padding: calc(var(--info-height) + 16px) 24px calc(var(--controls-height) + 16px);
			box-sizing: border-box;
			background: radial-gradient(ellipse at center, #14601a 0%, #0a3d0a 70%, #052405 100%);
		}
		.wheel-wrapper {
			position: static;
			width: 100%;
			max-height: 100%;
			aspect-ratio: 1;
			justify-self: center;
		}
		#wheelCanvas {
			width: 100%;
			height: 100%;
		}
		#rouletteBoard {
			position: static;
			width: 100%;
			aspect-ratio: 2000 / ${ TABLE.board[ 1 ] - TABLE.board[ 0 ] };
			overflow: hidden;
			visibility: visible;
			pointer-events: auto;
		}
		#roulette {
			display: block;
			width: 100%;
			height: auto;
			margin-top: -${ TABLE.board[ 0 ] / TABLE.width * 100 }%;
		}
	}
`;

class MiniRouletteTable extends MiniRoulette3D {
	/** On the 3D table the racetrack's zones are bare felt with raised letters (roulette-script.html); flat, they are tinted. */
	get printedOnFelt() {
		return Boolean( this.wheel3d ) && this.wide?.matches === true;
	}

	/** The bowl is narrower at its foot than under its gold top. */
	wheelOptions() {
		return { taper: 0.2, fine: true };
	}

	cacheElements() {
		super.cacheElements();
		// After the game has set itself up (the rest of its start runs right after this): the chips that were on the
		// table before it was shown the other way.
		setTimeout( () => restoreTable( this ), 0 );
		if ( ! this.wheel3d || ! this.rouletteCanvas ) {
			this.#flatTable();
			return;
		}
		this.shadowRoot.append( Object.assign( document.createElement( 'style' ), { textContent: STYLE } ) );
		const section = this.shadowRoot.querySelector( '.board-section' );
		this.hud = section ? new RouletteHud( this, section, PICKER.values, pickerChip ) : null;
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
		// On the 3D table the place under the mouse is found by the camera. (A drag that moved the camera is no click:
		// this.dragged is set again by the next press on the table.)
		const element = this.wheelElement;
		const place = ( event ) => this.wheel3d.pick( event.clientX, event.clientY );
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
		this.#lookAround( this.wheelElement );
		this.#lightControls();
		this.#waysOut();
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

	/** Whatever the game draws on its table is seen on the 3D table; the bar and the controls show the game as it is. */
	drawRouletteCanvas() {
		this.tableChips = [];
		super.drawRouletteCanvas();
		this.hud?.update();
		const table = this.rouletteCanvas;
		if ( ! this.wheel3d?.board || ! table?.width ) {
			return;
		}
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
		if ( ! this.spinDraws ) {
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
		if ( this.wide?.matches && ! this.spinDraws ) {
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
		if ( this.wide?.matches && ! this.spinDraws ) {
			this.renderCanvasWheel();
		}
	}

	/**
	 * The flat roulette (chosen, or without WebGL): the game as it draws itself, without its credits button; where the
	 * browser can draw it, a button in the game's own controls brings the 3D table back.
	 */
	#flatTable() {
		const can3D = canDraw3D();
		const toThreeD = ( className ) => {
			const button = Object.assign( document.createElement( 'button' ), { type: 'button', className, textContent: '3D table' } );
			button.addEventListener( 'click', () => chooseView( '3d', this ) );
			return button;
		};
		const section = this.shadowRoot.querySelector( '.board-section' );
		this.shadowRoot.append( Object.assign( document.createElement( 'style' ), { textContent: STYLE + FLAT_STYLE } ) );
		if ( ! section ) {
			return;
		}
		// The same bars as the 3D table; its Options bring the 3D table back.
		this.wide = window.matchMedia( '(min-width: 980px)' );
		this.hud = new RouletteHud( this, section, PICKER.values, pickerChip );
		if ( can3D ) {
			this.hud.optionsPanel.append( toThreeD( 'hud-button' ) );
		}
		this.#waysOut();
		this.hud.update();
	}

	/**
	 * The ways out of the table, first in Options: back to the menu of tables (the page's own link, which otherwise
	 * lies over the controls) and back to the list of games.
	 */
	#waysOut() {
		const back = document.querySelector( '.roulette-menu__back' );
		const panel = this.hud?.optionsPanel;
		if ( ! panel ) {
			return;
		}
		const link = ( text, href ) => Object.assign( document.createElement( 'a' ), { className: 'hud-button', textContent: text, href } );
		// Relative to /games/roulette/{table}/, so the language in the address is kept.
		const ways = [ link( '← All games', '../../' ) ];
		if ( back ) {
			back.hidden = true;
			ways.unshift( link( '← Tables', back.href ) );
		}
		panel.prepend( ...ways );
	}

	/** In the controls' Options: a button back to the first view, the lamp moved round the table and up, and the flat table. */
	#lightControls() {
		const panel = this.hud?.optionsPanel;
		if ( ! panel ) {
			return;
		}
		const flat = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'hud-button', textContent: 'Flat table (2D)' } );
		flat.addEventListener( 'click', () => chooseView( '2d', this ) );
		panel.append( flat );
		const reset = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'hud-button view-reset', textContent: 'Reset view' } );
		reset.setAttribute( 'aria-label', 'Reset the camera and the light to where they start' );
		reset.addEventListener( 'click', () => this.#resetView() );
		const slider = ( label, min, max, step, value ) => {
			const input = Object.assign( document.createElement( 'input' ), { type: 'range', min, max, step, value, defaultValue: value } );
			const wrapper = Object.assign( document.createElement( 'label' ), { textContent: label } );
			wrapper.append( input );
			return [ wrapper, input ];
		};
		const [ directionLabel, direction ] = slider( 'Light direction', -180, 180, 1, LAMP.direction );
		const [ heightLabel, height ] = slider( 'Light height', ...LAMP.heights, 0.5, LAMP.height );
		const place = () => this.#placeLamp( Number( direction.value ), Number( height.value ) );
		direction.addEventListener( 'input', place );
		height.addEventListener( 'input', place );
		this.lightInputs = [ direction, height ];
		panel.append( reset, directionLabel, heightLabel, this.#freePhysicsToggle(), this.#physicsControls() );
	}

	/**
	 * Free physics: the server does not choose the number; the ball is thrown harder, unplanned, and the number is
	 * wherever it comes to rest. No bet is placed or settled (roulette-2.js, handleSpin), so Spin needs no chips.
	 */
	#freePhysicsToggle() {
		const input = Object.assign( document.createElement( 'input' ), { type: 'checkbox', checked: Boolean( this.freePhysics ) } );
		const wrapper = Object.assign( document.createElement( 'label' ), { className: 'hud-check', title: 'The number comes from the ball, not the server; no coins are won or lost' } );
		wrapper.append( input, 'Free physics (no bets)' );
		input.addEventListener( 'change', () => {
			this.freePhysics = input.checked;
			this.hud?.update();
		} );
		return wrapper;
	}

	/**
	 * The ball's physics and the heights of the wheel's parts, a slider for each (PhysicsSettings.js): kept in this
	 * browser, they hold from the next throw; the wheel is drawn again when a height changes. Copy hands the settings
	 * over as JSON (to be made the defaults); Reset puts the defaults back.
	 */
	#physicsControls() {
		const store = ( value ) => {
			try {
				window.localStorage.setItem( PHYSICS_KEY, value );
			} catch ( error ) {
				console.warn( '[Roulette] the physics settings cannot be kept:', error );
			}
		};
		let kept = null; // this browser's own tuning: over the defaults (the admin's saved settings, else the game's)
		try {
			kept = window.localStorage.getItem( PHYSICS_KEY );
			restorePhysics( kept );
		} catch ( error ) {
			console.warn( '[Roulette] the kept physics settings cannot be read:', error );
		}
		const redraw = () => {
			this.wheel3d?.rebuildGold();
			if ( this.wide?.matches && ! this.spinDraws ) {
				this.renderCanvasWheel(); // a spin draws every frame itself
			}
		};
		const group = Object.assign( document.createElement( 'fieldset' ), { className: 'hud-physics' } );
		group.append( Object.assign( document.createElement( 'legend' ), { textContent: 'Physics' } ), this.#exitChoice() );
		const inputs = PHYSICS_CONTROLS.map( ( { key, label, min, max, step, geometry } ) => {
			const input = Object.assign( document.createElement( 'input' ), { type: 'range', min, max, step, value: PHYSICS[ key ] } );
			const shown = Object.assign( document.createElement( 'output' ), { value: String( PHYSICS[ key ] ) } );
			const wrapper = Object.assign( document.createElement( 'label' ), { textContent: `${ label } ` } );
			wrapper.append( shown, input );
			input.addEventListener( 'input', () => {
				PHYSICS[ key ] = Number( input.value );
				shown.value = input.value;
				store( JSON.stringify( PHYSICS ) );
				if ( geometry ) {
					redraw();
				}
			} );
			group.append( wrapper );
			return [ key, input, shown ];
		} );
		const button = ( text, onClick ) => {
			const element = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'hud-button', textContent: text } );
			element.addEventListener( 'click', onClick );
			return element;
		};
		const copy = button( 'Copy settings', async () => {
			const json = JSON.stringify( PHYSICS );
			try {
				await navigator.clipboard.writeText( json );
				this.hud?.say( 'Physics settings copied' );
			} catch ( error ) {
				console.warn( '[Roulette] the physics settings cannot be copied:', error );
				this.hud?.say( json ); // to be copied by hand
			}
		} );
		const sync = () => {
			for ( const [ key, input, shown ] of inputs ) {
				[ input.value, shown.value ] = [ PHYSICS[ key ], String( PHYSICS[ key ] ) ];
			}
			redraw();
		};
		let defaults = { ...PHYSICS_DEFAULTS };
		// Reset: back to the defaults, and this browser's own tuning forgotten (later saves of the admin then hold).
		const reset = button( 'Reset physics', () => {
			Object.assign( PHYSICS, defaults );
			try {
				window.localStorage.removeItem( PHYSICS_KEY );
			} catch ( error ) {
				console.warn( '[Roulette] the kept physics settings cannot be forgotten:', error );
			}
			kept = null;
			sync();
		} );
		group.append( copy, reset );
		redraw(); // as the kept settings have it
		this.#savedPhysics( ( saved ) => {
			defaults = saved;
			Object.assign( PHYSICS, saved );
			restorePhysics( kept );
			sync();
		} );
		return group;
	}

	/**
	 * The physics settings the roulette's admin saved (/games/roulette/admin/): the game's defaults, each clamped to
	 * its range (restorePhysics). use(defaults) is called once they are read; nothing saved: never.
	 */
	#savedPhysics( use ) {
		fetch( '/api/roulette/physics', { credentials: 'same-origin', headers: { Accept: 'application/json' } } )
			.then( ( response ) => ( response.ok ? response.json() : Promise.reject( new Error( `HTTP ${ response.status }` ) ) ) )
			.then( ( { settings } ) => {
				if ( ! settings ) {
					return;
				}
				const own = { ...PHYSICS };
				Object.assign( PHYSICS, PHYSICS_DEFAULTS );
				restorePhysics( JSON.stringify( settings ) );
				const saved = { ...PHYSICS };
				Object.assign( PHYSICS, own );
				use( saved );
			} )
			.catch( ( error ) => console.warn( '[Roulette] the saved physics settings cannot be read:', error ) );
	}

	/**
	 * How the ball leaves its pocket, kept in this browser: through the hinged trapdoor, or under the inner ring,
	 * which is lifted (roulette-2.js, exitMode). It holds from the next spin.
	 */
	#exitChoice() {
		const key = 'roulette-exit';
		const ways = [ [ 'doors', 'Trapdoor (hinged doors)' ], [ 'ring', 'Lifting inner ring' ] ];
		try {
			const kept = window.localStorage.getItem( key );
			this.exitMode = ways.some( ( [ value ] ) => value === kept ) ? kept : 'doors';
		} catch ( error ) {
			console.warn( '[Roulette] the kept way out cannot be read:', error );
			this.exitMode = 'doors';
		}
		const select = document.createElement( 'select' );
		select.append( ...ways.map( ( [ value, text ] ) => Object.assign( document.createElement( 'option' ), { value, textContent: text, selected: value === this.exitMode } ) ) );
		select.addEventListener( 'change', () => {
			this.exitMode = select.value;
			if ( this.wide?.matches && ! this.spinDraws ) {
				this.renderCanvasWheel(); // with or without the doors; a spin draws every frame itself
			}
			try {
				window.localStorage.setItem( key, select.value );
			} catch ( error ) {
				console.warn( '[Roulette] the way out cannot be kept:', error );
			}
		} );
		const wrapper = Object.assign( document.createElement( 'label' ), { textContent: 'Ball exit' } );
		wrapper.append( select );
		return wrapper;
	}

	/** On the 3D table the game's messages are shown in the bar above it, not as toasts. */
	showToast( message, options ) {
		if ( ! this.wide?.matches || ! this.hud ) {
			return super.showToast( message, options );
		}
		this.hud.say( String( message ) );
		return { dismiss() {}, remove() {}, dataset: {} };
	}

	#overTable( element, hit, event ) {
		const over = this.#onTable( hit, event, ( at ) => this.handleRouletteMouseMove( at ) );
		if ( ! over && this.overTable === element ) {
			this.handleRouletteMouseLeave();
		}
		this.overTable = over ? element : null;
		element.style.cursor = over ? 'pointer' : '';
	}
}

customElements.define( 'mini-roulette-table', MiniRouletteTable );
