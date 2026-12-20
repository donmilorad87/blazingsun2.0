// A table of the hall of roulettes as the roulette it is: the existing roulettes' game (MiniRouletteGame.js with the
// 3D wheel of roulette-2.js and the board on the felt of tableBoard.js), hidden in the page, drawing into the hall's
// picture. Its wheel is the roulettes' wheel (Wheel3D, the same shape, pockets and materials) and its ball the
// roulettes' ball (BallPhysics), thrown at the round's moment on the server's clock (roomSpin.js); its betting table
// is the roulettes' table, laid on the terminal of the seat one sits at. The game here never asks the server for
// anything and decides nothing: the hall tells it the round's number and the chips the server took.
import { pocketAt, wheelAngle } from '../space/BallPhysics.js';
import { MiniRoulette3D, PICKER, SPIN_UP, pickerChip, settling } from '../space/roulette-2.js';
import { BoardOnFelt, TABLE as CANVAS, boardArea } from '../space/tableBoard.js';
import { placement } from '../space/shapes3d.js';
import { Wheel3D } from '../space/Wheel3D.js';
import { fieldKeyOf } from './roomBoard.js';
import { SEATS_PER_TABLE, TABLE } from './roomData.js';
import { PANEL_LEAN, TERMINAL_BOARD, panelY } from './roomGeometry.js';
import { LEAD_S, aimed, leadAngle, leadOf, seeded } from './roomSpin.js';

const FACE = 640; // the wheel's picture, in pixels: a wheel of the hall is seen from a seat at the nearest
const BOARD = boardArea( [ 1.75, 6.2 ] ); // where it lies on the roulette's own table: lit as there, out of the bowl's shade
const BOARD_LIFT = 0.008; // over the terminal's glass, its picture and its screen
const LAMP = [ 0.9, 5.5, 0.9 ]; // the lamp over the table, in the wheel's own measures
const FAR_M = 5; // from further than this a wheel is drawn with its large shapes only (Wheel3D's far)
const FAR_EASE_M = 0.3; // and back with its small ones only this much nearer: no flicker for one who stands at 5 m
const CATCH_UP_S = 1 / 30; // a page that opens while the ball lies in its pocket rolls it there in steps of this
const SAMPLE = 10; // the betting table is looked through in steps of this many of its pixels for where its fields lie
const MOST_CHIPS = 200; // of one bet that are stood on the table
const OTHERS = { shift: 30, radius: 17, most: 5 }; // the other seats' chips beside one's own: smaller, a few high
const OUTSIDE = { low: 'range-low', high: 'range-high', even: 'parity-even', odd: 'parity-odd', red: 'color-red', black: 'color-black', '1st12': 'dozen-1st12', '2nd12': 'dozen-2nd12', '3rd12': 'dozen-3rd12' };
const FRENCH_ZONES = [ 'tiers', 'orphelins', 'voisins', 'zero' ];
const through = ( matrix, [ x, y, z ], row ) => matrix[ row ] * x + matrix[ 4 + row ] * y + matrix[ 8 + row ] * z + matrix[ 12 + row ];

export class RoomRoulette extends BoardOnFelt( MiniRoulette3D ) {
	/**
	 * The roulette of a table, hidden in the hall's page; it draws once its game has set itself up (`ready`).
	 *
	 * @param {RoomApp} app the hall
	 * @param {Object} table one of roomData's TABLES
	 */
	static at( app, table ) {
		const game = document.createElement( 'room-roulette' );
		Object.assign( game.dataset, { wheel: table.wheel, wheelOrder: JSON.stringify( app.tableWheels[ table.wheel ] ), chipMultipliers: JSON.stringify( PICKER.values ), maxTokens: '100000', credits: '0' } );
		game.hall = { gl: app.renderer.gl, canvas: app.canvas, table, renderer: app.renderer };
		game.hidden = true;
		game.setAttribute( 'aria-hidden', 'true' );
		app.root.append( game );
		return game;
	}

	/** The hall has no flat wheel. */
	flatWanted() {
		return false;
	}

	faceSize() {
		return FACE;
	}

	/** The roulettes' wheel, drawn into the hall's picture. */
	createWheel() {
		const { gl, canvas } = this.hall;
		return new Wheel3D( canvas, this.flatSize, { slots: this.wheelOrder.length, ...this.wheelOptions(), gl, coarse: true } );
	}

	cacheElements() {
		this.onSeat = false; // whether its betting table is shown (the table one sits at)
		this.others = []; // the other seats' stacks on it
		this.thrown = null; // the throw it shows: { atMs, number, lead, spin, frame }
		this.beat ??= null; // the beat of the table's rounds: [a throw's moment, a round's length] (expect)
		this.faceShown = null; // what the wheel's picture was drawn with
		this.farAway = false; // whether its wheel is drawn as from afar (#farFrom)
		this.fields = null; // field key => where it lies on the betting table and how the game names it
		this.spread = null; // from where to where its fields reach, in the pixels of the game's canvas: { x, y }
		this.turned = false; // whether the betting table lies turned a quarter, its long side up the terminal
		super.cacheElements();
		this.state.credits = Number.MAX_SAFE_INTEGER; // what a chip costs and whether it may be put is the server's business
		const { table } = this.hall;
		this.wheelPlace = placement( { at: [ table.x, TABLE.wheelY, table.z ], scale: TABLE.wheelScale } );
		this.boardPlace = null;
		this.ready = Boolean( this.wheel3d );
		if ( this.ready ) {
			this.#paintTerminals();
		}
		if ( this.ready && this.early ) {
			this.spinTo( ...this.early );
		}
	}

	/**
	 * Every terminal of the table shows the roulette's own betting table, empty (one's own seat lays the real one over
	 * it); the seats' chips stand on it (roomChips.js), with the pictures of the game's own chips.
	 */
	#paintTerminals() {
		this.pulseAnimationRunning = true; // the game's own pulse (of a Spin button that is not here) never starts
		super.drawRouletteCanvas();
		const { rouletteCanvas: canvas, hall } = this;
		const [ top, bottom ] = CANVAS.board.map( ( y ) => y / CANVAS.height * canvas.height );
		hall.renderer.paintLayout( hall.table.index, canvas, [ 0, top, canvas.width, bottom - top ] );
		hall.renderer.paintChips( PICKER.values, ( context, x, y, radius, value ) => this.paintChip( context, x, y, radius, this.getChipColor( value ), value ) );
	}

	/**
	 * Where a field lies on the table's terminals (u from the picture's left, v from its top, 0 to 1), and which of
	 * the chips' pictures (PICKER's order) a chip of this worth has; null for a field this table does not have.
	 *
	 * @param {string} key roomBoard's key of the field
	 * @param {number} chip what the chip is worth
	 */
	spotOf( key, chip ) {
		this.fields ??= this.#findFields();
		const field = this.fields.get( key );
		if ( ! field ) {
			return null;
		}
		const [ top, bottom ] = CANVAS.board;
		return { u: field.x / CANVAS.width, v: ( field.y - top ) / ( bottom - top ), picture: Math.max( 0, PICKER.values.indexOf( chip ) ) };
	}

	/** The wheel is drawn with the hall's picture (draw); the game's wish to draw it only says its picture is old. */
	renderCanvasWheel() {
		this.faceShown = null;
	}

	/** The game's betting table is drawn for the seat one sits at only, and when the hall changed something on it. */
	drawRouletteCanvas() {
		if ( ! this.onSeat || this.quiet ) {
			return;
		}
		this.pulseAnimationRunning = true; // the game's own pulse (of a Spin button that is not here) never starts
		this.tableState = null; // every picture the hall asks for is shown
		super.drawRouletteCanvas();
	}

	moreChips() {
		return this.others;
	}

	/** The wheel from above without its turn: the 3D wheel turns the picture itself. */
	drawFace() {
		const turn = this.wheelRotation;
		this.wheelRotation = 0;
		super.drawFace();
		this.wheelRotation = turn;
	}

	// ---- The round's throw ----

	/** The beat of the table's rounds: a moment its ball is thrown at, and how long a round lasts. */
	expect( atMs, cycleMs ) {
		if ( Number.isFinite( atMs ) && cycleMs > 0 ) {
			this.beat = [ atMs, cycleMs ];
		}
	}

	/** The number of the round whose ball is thrown at atMs. An older round than the one shown is not shown again. */
	spinTo( number, atMs ) {
		if ( ! this.ready ) {
			this.early = [ number, atMs ]; // told before the game has set itself up: shown then (cacheElements)
			return;
		}
		const winning = this.wheelOrder.indexOf( String( number ) );
		if ( winning === -1 || ! Number.isFinite( atMs ) || ( this.thrown && atMs < this.thrown.atMs ) ) {
			return;
		}
		if ( this.thrown?.atMs !== atMs ) {
			this.#begin( atMs );
		}
		if ( this.thrown.winning !== winning ) {
			Object.assign( this.thrown, { winning, spin: aimed( this.thrown.lead, winning, this.wheelOrder.length ), frame: null } );
		}
	}

	/** A throw begins: the wheel is brought up to speed from where it stands. */
	#begin( atMs ) {
		this.thrown = { atMs, winning: -1, lead: leadOf( this.hall.table.index, atMs ), spin: null, frame: null, stoodAt: this.wheelRotation || 0 };
	}

	/** Puts the wheel and the ball where they are at this moment of the server's clock. */
	step( nowMs ) {
		if ( this.beat && nowMs >= this.beat[ 0 ] ) {
			// The last throw by now: its wheel is brought up to speed whether its number is told yet or not.
			const due = this.beat[ 0 ] + Math.floor( ( nowMs - this.beat[ 0 ] ) / this.beat[ 1 ] ) * this.beat[ 1 ];
			if ( ! this.thrown || this.thrown.atMs < due ) {
				this.#begin( due );
			}
		}
		const { thrown } = this;
		if ( ! thrown?.lead ) {
			return;
		}
		const seconds = ( nowMs - thrown.atMs ) / 1000;
		const { spin } = thrown;
		if ( seconds < LEAD_S || ! spin ) {
			// Up to speed, the number perhaps not told yet: no ball; later than the lead the wheel turns on as it will.
			const lead = spin ?? thrown.lead;
			this.wheelRotation = seconds < LEAD_S ? leadAngle( lead, seconds, thrown.stoodAt ) : wheelAngle( leadAngle( lead, LEAD_S ), seconds - LEAD_S, lead.pace );
			[ this.ballVisible, this.highlightedPocket, this.gate ] = [ false, -1, null ];
			return;
		}
		// The roulette's own spin, with the wheel stopped first; it ends when the wheel stands, the ball in its pocket.
		const flying = Math.min( seconds, spin.restS ) - LEAD_S;
		if ( ! thrown.frame ) {
			thrown.frame = { winning: spin.thrown.pocket, pace: spin.pace, thrown: spin.thrown, wheelStart: spin.wheelStart, settle: settling( seeded( spin.seed + 1 ) ), stopFirst: true, ring: false, punctual: true, turning: 0, shown: false, stop: null };
			// Opened while the ball lies already: it is rolled into its pocket as the other pages saw it roll.
			for ( let resting = 0; resting < flying - spin.thrown.seconds; resting += CATCH_UP_S ) {
				this.spinFrame( thrown.frame, SPIN_UP + spin.thrown.seconds + resting, () => {} );
			}
		}
		this.spinFrame( thrown.frame, SPIN_UP + flying, () => {} );
		thrown.frame.lies = seconds >= spin.restS; // this picture has the ball in its pocket (lyingIn)
	}

	/** The pocket the ball lies in once the round's spin is over; null while it rolls or when there is no ball. */
	lyingIn( nowMs ) {
		const { thrown } = this;
		if ( ! thrown?.frame?.lies || nowMs < thrown.atMs + thrown.spin.restS * 1000 || ! this.ballVisible ) {
			return null;
		}
		return this.wheelOrder[ pocketAt( this.ballAngle - this.wheelRotation, this.wheelOrder.length ) ];
	}

	// ---- Drawn into the hall's picture ----

	/**
	 * The wheel, its ball and (at the seat one sits at) the betting table with its chips.
	 *
	 * @param {Float32Array} viewProjection the hall's camera
	 * @param {number[]} eye where it is
	 */
	draw( viewProjection, eye ) {
		const { wheel3d, wheelPlace, boardPlace } = this;
		const ball = this.ballVisible ? { angle: this.ballAngle, radius: this.ballRadiusRatio || 0, height: this.ballHeight || 0, scale: this.ballScale ?? 1 } : null;
		let face = null;
		if ( this.faceShown !== this.highlightedPocket ) {
			this.faceShown = this.highlightedPocket;
			this.drawFace();
			face = this.wheelCanvas;
		}
		wheel3d.showDoors = true;
		wheel3d.drawIn( viewProjection, { matrix: wheelPlace.matrix, eye: wheelPlace.local( eye ), lamp: LAMP }, { turn: this.wheelRotation || 0, ball, gate: this.gate ?? null, far: this.#farFrom( eye ) }, face );
		if ( this.onSeat && boardPlace && wheel3d.board ) {
			wheel3d.boardIn( viewProjection, { matrix: boardPlace.matrix, eye: boardPlace.local( eye ), lamp: boardPlace.lamp } );
		}
	}

	/** Whether the wheel is far from where the camera is (Wheel3D's far shapes); it stays so until it is clearly near. */
	#farFrom( eye ) {
		const distance = Math.hypot( eye[ 0 ] - this.hall.table.x, eye[ 2 ] - this.hall.table.z );
		this.farAway = distance > FAR_M - ( this.farAway ? FAR_EASE_M : 0 );
		return this.farAway;
	}

	// ---- The betting table at one's seat ----

	/**
	 * Sitting at a seat of this table lays the betting table on that seat's terminal; null (standing up) takes it off.
	 *
	 * @param {number|null} seat 0 to 7
	 * @param {boolean} turned a quarter, for an upright screen: its long side up the terminal, the zeros at the wheel
	 */
	sitAt( seat, turned = false ) {
		this.onSeat = Number.isInteger( seat );
		this.turned = this.onSeat && turned;
		const { table, renderer } = this.hall;
		if ( ! this.onSeat ) {
			this.boardPlace = null; // the board's shapes and picture are kept for the next time
			renderer.hide( null );
			return;
		}
		const angle = seat / SEATS_PER_TABLE * Math.PI * 2;
		const { width, depth, edge } = TERMINAL_BOARD;
		const pictured = edge - depth / 2 * Math.cos( PANEL_LEAN ); // the middle of the seat's picture
		renderer.hide( [ table.x + Math.cos( angle ) * pictured, table.z + Math.sin( angle ) * pictured, Math.hypot( width, depth ) / 2 + 0.01 ] );
		const scale = width / ( BOARD.x[ 1 ] - BOARD.x[ 0 ] );
		// The terminal leans up towards the wheel; the board lies on it from its outer edge in, over its picture.
		const lean = PANEL_LEAN;
		const middle = edge - ( this.turned ? width : depth ) / 2 * Math.cos( lean );
		if ( ! this.wheel3d.board ) {
			this.wheel3d.setBoard( this.rouletteCanvas, BOARD );
		}
		const at = [ table.x + Math.cos( angle ) * middle, panelY( middle ) + BOARD_LIFT, table.z + Math.sin( angle ) * middle ];
		this.boardPlace = placement( { at, of: [ ( BOARD.x[ 0 ] + BOARD.x[ 1 ] ) / 2, this.wheel3d.board.y, 0 ], scale, yaw: angle - Math.PI / 2, lean, turn: this.turned ? Math.PI / 2 : 0 } );
		this.boardPlace.lamp = this.boardPlace.local( [ table.x, TABLE.signY, table.z ] );
		this.showBets( [], new Map() );
		this.fields ??= this.#findFields();
	}

	/**
	 * The point of the betting table (in the pixels of the game's canvas) under a point of the hall's picture; null
	 * beside the table.
	 *
	 * @param {number[]} eye where the camera is
	 * @param {number[]} ray the way from it through that point (FreeCamera.ray)
	 */
	boardPoint( eye, ray ) {
		const { boardPlace, wheel3d } = this;
		if ( ! boardPlace || ! wheel3d.board ) {
			return null;
		}
		const from = boardPlace.local( eye );
		const to = boardPlace.local( eye.map( ( value, axis ) => value + ray[ axis ] ) );
		const down = to[ 1 ] - from[ 1 ];
		if ( down >= 0 ) {
			return null;
		}
		const reach = ( wheel3d.board.y - from[ 1 ] ) / down;
		const [ u, v ] = [ ( from[ 0 ] + ( to[ 0 ] - from[ 0 ] ) * reach - BOARD.x[ 0 ] ) / ( BOARD.x[ 1 ] - BOARD.x[ 0 ] ), ( from[ 2 ] + ( to[ 2 ] - from[ 2 ] ) * reach - BOARD.z[ 0 ] ) / ( BOARD.z[ 1 ] - BOARD.z[ 0 ] ) ];
		return u < 0 || u > 1 || v < 0 || v > 1 ? null : { x: u * CANVAS.width, y: CANVAS.board[ 0 ] + v * ( CANVAS.board[ 1 ] - CANVAS.board[ 0 ] ) };
	}

	/**
	 * Where a point of the betting table is in the hall's picture: x and y from -1 to 1; null behind the camera.
	 *
	 * @param {{x: number, y: number}} point in the pixels of the game's canvas
	 * @param {Float32Array} viewProjection the hall's camera
	 */
	shownAt( point, viewProjection ) {
		const { boardPlace, wheel3d } = this;
		if ( ! boardPlace || ! wheel3d.board ) {
			return null;
		}
		const inHall = this.#inHall( point );
		const depth = through( viewProjection, inHall, 3 );
		return depth <= 0 ? null : { x: through( viewProjection, inHall, 0 ) / depth, y: through( viewProjection, inHall, 1 ) / depth };
	}

	/** Where a point of the betting table (in the pixels of the game's canvas) is in the hall. */
	#inHall( point ) {
		const local = [ BOARD.x[ 0 ] + point.x / CANVAS.width * ( BOARD.x[ 1 ] - BOARD.x[ 0 ] ), this.wheel3d.board.y, BOARD.z[ 0 ] + ( point.y - CANVAS.board[ 0 ] ) / ( CANVAS.board[ 1 ] - CANVAS.board[ 0 ] ) * ( BOARD.z[ 1 ] - BOARD.z[ 0 ] ) ];
		return [ 0, 1, 2 ].map( ( row ) => through( this.boardPlace.matrix, local, row ) );
	}

	/**
	 * The middles of the betting table's edges, the far one and the one nearest the seat, in the pixels of the game's
	 * canvas. Of a turned table: the ends of its fields (the felt round them needs no room on a small screen).
	 */
	get edges() {
		if ( ! this.turned ) {
			return CANVAS.board.map( ( y ) => ( { x: CANVAS.width / 2, y } ) );
		}
		const { x, y } = this.spread;
		return x.map( ( end ) => ( { x: end, y: ( y[ 0 ] + y[ 1 ] ) / 2 } ) );
	}

	/**
	 * The betting table as a camera looks down on it (FreeCamera.over): the far and the near end of its fields in the
	 * hall, how broad they lie and the table's own up. Null when it is not laid.
	 */
	get lying() {
		const { boardPlace, wheel3d, spread } = this;
		if ( ! boardPlace || ! wheel3d.board || ! spread ) {
			return null;
		}
		const [ far, near ] = this.edges.map( ( edge ) => this.#inHall( edge ) );
		const up = boardPlace.matrix.slice( 4, 7 );
		return { far, near, width: ( spread.y[ 1 ] - spread.y[ 0 ] ) / CANVAS.width * TERMINAL_BOARD.width, up: up.map( ( value ) => value / Math.hypot( ...up ) ) };
	}

	/** The key (roomBoard's) of the field at a point of the betting table; null where there is none. */
	fieldAt( x, y ) {
		return this.#keyOf( this.getBoardCell( x, y ), this.getRouletteZone( x, y ) );
	}

	/** What the game finds at a point of its table, as roomBoard's key of that field. */
	#keyOf( cell, zone ) {
		if ( cell ) {
			return fieldKeyOf( cell );
		}
		if ( ! zone ) {
			return null;
		}
		if ( OUTSIDE[ zone ] || FRENCH_ZONES.includes( zone ) ) {
			return OUTSIDE[ zone ] ?? `sector-${ zone }`;
		}
		const index = this.trackZones.findIndex( ( { key } ) => key === zone );
		return index === -1 ? null : fieldKeyOf( { type: 'sector', value: null, targets: this.trackZoneNumbers( index ) } );
	}

	/** The racetrack's zones that are a chip on each of their numbers (every table's but the French): [name, numbers]. */
	sectors() {
		return this.european ? [] : this.trackZones.map( ( zone, index ) => [ zone.label, this.trackZoneNumbers( index ) ] );
	}

	/**
	 * Every field of the betting table, found with the game's own geometry: where it lies (the point of it nearest
	 * its middle) and what the game calls it. Field key => { x, y, cell, zone }.
	 */
	#findFields() {
		const found = new Map();
		const spread = { x: [ Infinity, -Infinity ], y: [ Infinity, -Infinity ] };
		const note = ( x, y, cell, zone ) => {
			const key = this.#keyOf( cell, zone );
			if ( key !== null ) {
				spread.x = [ Math.min( spread.x[ 0 ], x ), Math.max( spread.x[ 1 ], x ) ];
				spread.y = [ Math.min( spread.y[ 0 ], y ), Math.max( spread.y[ 1 ], y ) ];
				const field = found.get( key ) ?? found.set( key, { cell, zone, points: [] } ).get( key );
				field.points.push( [ x, y ] );
			}
		};
		for ( let y = CANVAS.board[ 0 ]; y <= CANVAS.board[ 1 ]; y += SAMPLE ) {
			for ( let x = 0; x <= CANVAS.width; x += SAMPLE ) {
				const cell = this.getBoardCell( x, y );
				note( x, y, cell, cell ? null : this.getRouletteZone( x, y ) );
			}
		}
		// The bets round the zeros are small: the game says where each lies.
		for ( const { x, y, ...cell } of this.zeroSpots() ) {
			found.delete( fieldKeyOf( cell ) );
			note( x, y, cell, null );
		}
		for ( const field of found.values() ) {
			const middle = [ 0, 1 ].map( ( axis ) => field.points.reduce( ( sum, point ) => sum + point[ axis ], 0 ) / field.points.length );
			const nearest = field.points.reduce( ( best, point ) => ( Math.hypot( point[ 0 ] - middle[ 0 ], point[ 1 ] - middle[ 1 ] ) < Math.hypot( best[ 0 ] - middle[ 0 ], best[ 1 ] - middle[ 1 ] ) ? point : best ) );
			Object.assign( field, { x: nearest[ 0 ], y: nearest[ 1 ], points: undefined } );
		}
		this.spread = spread;
		return found;
	}

	/** The field under the pointer (or with the keyboard's focus) is lit as the roulette lights it; null: none. */
	pointAt( key ) {
		const field = key === null ? null : this.fields?.get( key );
		const [ cell, zone ] = [ field?.cell ?? null, field?.zone ?? null ];
		if ( JSON.stringify( cell ) !== JSON.stringify( this.hoveredBoardCell ) || zone !== this.rouletteHoveredZone ) {
			[ this.hoveredBoardCell, this.rouletteHoveredZone ] = [ cell, zone ];
			this.drawRouletteCanvas();
		}
	}

	/**
	 * Shows the chips the server said lie on the table: one's own as the roulette shows a player's chips, the other
	 * seats' beside them.
	 *
	 * @param {{key: string, chip: number, tokens: number}[]} mine one's bets, each on its field
	 * @param {Map<string, {others: number, othersChip: number}>} lying field key => the other seats' chips there
	 */
	showBets( mine, lying ) {
		this.quiet = true; // the game would draw its table after every chip
		this.state.placements = [];
		for ( const { key, chip, tokens } of mine ) {
			const field = this.fields?.get( key );
			this.currentChipValue = chip;
			for ( let token = 0; field && token < Math.min( tokens, MOST_CHIPS ); token++ ) {
				this.undoStack = []; // the game keeps the table as it was before every chip: nothing is undone here
				if ( field.cell ) {
					this.placeBoardBet( field.cell );
				} else {
					this.placeRouletteBet( field.zone );
				}
			}
		}
		this.others = [];
		for ( const [ key, { others, othersChip } ] of lying ) {
			const field = this.fields?.get( key );
			if ( field && others > 0 ) {
				this.others.push( { u: ( field.x + OTHERS.shift ) / CANVAS.width, v: ( field.y - OTHERS.shift / 2 ) / CANVAS.height, radius: OTHERS.radius / CANVAS.width, layers: new Array( Math.min( others, OTHERS.most ) ).fill( pickerChip( othersChip ) ) } );
			}
		}
		this.quiet = false;
		this.drawRouletteCanvas();
	}

	/** The last number is lit on the betting table as the roulette lights it; null: none. */
	showWon( number ) {
		const state = number === null ? 'welcome' : 'result';
		if ( this.lastWinningNumber !== number || this.winningDisplayState !== state ) {
			[ this.lastWinningNumber, this.winningDisplayState ] = [ number, state ];
			this.drawRouletteCanvas();
		}
	}
}

customElements.define( 'room-roulette', RoomRoulette );
