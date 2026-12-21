// The game in the hall of roulettes (docs/roulette-room.md), for a logged-in account. Two things:
// - every table's ball: whatever number the hall hears a round threw (the state's last results, the live 'result'
//   events) is spun on that table's wheel from the moment of its throw (RoomApp.spinTo), on the server's clock;
// - the betting table of the table one sits at: the roulette's own table (RoomRoulette.js), lying on the seat's
//   terminal in the hall's picture, bet on where it is clicked; over it, unseen, its fields as buttons (for the
//   keyboard and a screen reader); under the view the bars with the chips, one's own bets and credits as the server
//   answered them, and the round as the clock tells it (the countdown, the warning, the lock, the roll, the result);
// - every seat's chips on its terminal, at every table, as the state and the hall's events tell them (roomChips.js).
// The server decides everything: this page only asks, and shows what it was told. The bars (coins, bet, history,
// winning number, chips) are the roulette's own RouletteHud, which reads `this.hudGame` as it reads its game.
import { RouletteHud } from '../space/RouletteHud.js';
import { FreeCamera } from './FreeCamera.js';
import { HUD_STYLE, chipColour } from '../space/hudStyle.js';
import { BATCH_MS, BetBatch, TableBets } from './roomBets.js';
import { boardFields, fieldKeyOf } from './roomBoard.js';
import { CHIP, seatStacks, writeChip } from './roomChips.js';
import { TABLES } from './roomData.js';
import { ballRolls, betsOpen, readClock, roundAt, roundText, throwMsOf } from './roomRound.js';
import { SPIN_MS, pocketColour } from './roomWheel.js';

const TICK_MS = 200; // how often the clock is read: phases change on the clock, not on events
const RESULT_TRIES = 6; // GET result right at the throw can be a moment early by the server's clock
const RESULT_RETRY_MS = 500;
const NOTE_MS = 10_000; // how long the note about one's bets stays after standing up
const HISTORY = 10;
const OVER_BARS_PX = 36; // the betting table ends this far over the bars: a line of the bars that comes later has room
const UNDER_BAR_PX = 8; // on an upright screen it begins this far under the round's line and the Menu button
const WHEEL_ZOOM = 0.0015; // the zoom grows e^(this) times with every pixel the mouse wheel turns
const LINE_PX = 16; // a wheel that counts in lines: a line's pixels
const DOUBLE_TAP_MS = 350; // a second tap off the fields this soon after one brings the fitted table back
const FINGER_PX = 13; // a finger this near a number's middle means the number: 24 px across, whatever lies round it, and a pixel for where the picture and its buttons round
// The parts of the layout in the order they are read; the zeros, the numbers and the fields between them share the table.
const GROUPS = [ 'zones', [ 'zeros', 'numbers', 'inside' ], 'columns', 'dozens', 'chances' ];
const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -Infinity, End: Infinity };
const SAID = { betting: 'Place your bets.', warning: 'The ball is thrown in 5 seconds.', locked: 'No more bets.', spinning: 'The ball is rolling.' };
const element = ( tag, className, text ) => Object.assign( document.createElement( tag ), { className, ...( text === undefined ? {} : { textContent: text } ) } );
const capital = ( word ) => word.charAt( 0 ).toUpperCase() + word.slice( 1 );

/** A refusal in plain words: the server's own, or that it did not answer. */
function refusal( error ) {
	if ( error?.status === 429 ) {
		return 'Too many requests: wait a moment and try again.';
	}
	return error?.status ? error.message : 'The server did not answer. Try again.';
}

export class RoomGame {
	/**
	 * @param {RoomApp} app the hall, with its player (whose link to the server is shared)
	 * @param {number} id the account's id
	 */
	constructor( app, id ) {
		this.app = app;
		this.id = id;
		this.link = app.player.link;
		const find = ( name ) => app.root.querySelector( `[data-${ name }]` );
		this.parts = { terminal: find( 'room-terminal' ), title: find( 'terminal-title' ), round: find( 'terminal-round' ), say: find( 'terminal-say' ), board: find( 'terminal-board' ), fit: find( 'terminal-fit' ), note: find( 'room-note' ), credits: find( 'room-credits' ), menu: find( 'room-menu-open' ) };
		if ( Object.values( this.parts ).includes( null ) ) {
			throw new Error( 'the hall\'s page is missing a part of the betting terminal' );
		}
		this.clock = null; // the lengths of a round, once the state told them
		this.chips = []; // the chips' worths the server takes
		this.rounds = new Map(); // table key => { round_no, starts_ms }: a round of it and when that one started
		this.results = new Map(); // table key => what its last rounds threw, newest first
		this.offsetMs = 0; // the server's clock minus this page's
		this.seat = null; // the key of the table one sits at
		this.seatNo = null; // and which of its seats
		this.roulette = null; // that table's roulette, whose betting table lies on the seat's terminal
		this.laid = ''; // what the fields' places in the picture were worked out for
		this.fitted = ''; // the picture's size and the bars' place the seat's view was fitted to (and, on an upright screen, what it looks at)
		this.eyes = null; // the view from the seat as the player took it (RoomPlayer)
		this.shown = ''; // the chips the betting table shows
		this.hallCredits = null; // the account's credits as the last state told them
		this.hallBets = new Map( TABLES.map( ( { key } ) => [ key, new TableBets( key, null ) ] ) ); // every seat's chips, by table
		this.table = null; // and what is known of it: { wheel, fields, buttons, bets, batch }
		this.hud = null;
		this.chip = 0; // the chip that is placed with a click
		this.round = null; // the round that runs at the seat's table (roundAt)
		this.landed = false; // its ball lies still, and what it threw and paid was told
		this.asked = -1; // the round whose result was asked for
		this.sending = false;
		this.timers = { batch: 0, note: 0 };
		this.hudGame = this.#hudGame();
		app.now = () => Date.now() + this.offsetMs; // the wheels and balls turn on the server's clock
		this.#listen();
		this.ticker = setInterval( () => this.#tick(), TICK_MS );
	}

	/** Stops listening and asking (the page is left). */
	destroy() {
		clearInterval( this.ticker );
		clearTimeout( this.timers.batch );
		clearTimeout( this.timers.note );
		this.listeners.abort();
	}

	/** What RouletteHud reads of its game (see hudState), told from the terminal. */
	#hudGame() {
		const game = this;
		return {
			state: {
				// The bar shows the coins less the bet; the server's credits are already less it.
				get credits() {
					const credits = game.table?.bets.credits ?? null;
					return credits === null ? null : credits + game.#stake();
				},
			},
			calculateTotalBet: () => this.#stake(),
			betMultiplier: 1,
			activeMultiplier: null,
			removeMode: false,
			get currentChipValue() {
				return game.chip;
			},
			set currentChipValue( value ) {
				game.chip = value;
			},
			get controlButtons() {
				return [ { key: 'clear', enabled: game.#open() && game.#stake() > 0 && ! game.sending } ];
			},
			get winningDisplayState() {
				if ( game.round?.phase === 'spinning' && ! game.landed ) {
					return 'spinning';
				}
				return game.#payout() ? 'result' : 'welcome';
			},
			get lastWinningNumber() {
				return game.#payout()?.number ?? null;
			},
			get lastWonCredits() {
				return game.#payout()?.won ?? 0;
			},
			get winningHistory() {
				return game.#history();
			},
			getChipColor: chipColour,
			getNumberColorClass: ( number ) => pocketColour( number, this.table?.wheel ),
			handleButtonClick: ( key ) => key === 'clear' && this.#clear(),
			drawRouletteCanvas: () => this.#render(),
		};
	}

	/** The credits the page may show: the table keeps back what a round paid until its ball lies (TableBets.hold). */
	#credits() {
		return this.table?.bets.credits ?? 0;
	}

	/** What the round threw and paid, once its ball lies; null before. */
	#payout() {
		return this.table?.bets.payout ?? null;
	}

	#stake() {
		return this.table?.bets.stake ?? 0;
	}

	#open() {
		return this.table !== null && this.round !== null && betsOpen( this.round.phase );
	}

	/** The seat's table's last numbers whose ball lies still by now, newest first. */
	#history() {
		const now = this.app.now();
		const landed = this.#payout() ? this.round?.roundNo : null; // the running round's ball lies (before its 20 s are up)
		const shown = [];
		for ( const { round_no: roundNo, number } of this.results.get( this.seat ) ?? [] ) {
			if ( roundNo === landed || throwMsOf( this.rounds.get( this.seat ), this.clock, roundNo ) + SPIN_MS <= now ) {
				shown.push( number );
			}
		}
		return shown;
	}

	#listen() {
		const { app, link, parts } = this;
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		link.addEventListener( 'state', ( { detail } ) => this.#state( detail ), { signal } );
		link.addEventListener( 'event', ( { detail } ) => this.#heard( detail ), { signal } );
		app.root.addEventListener( 'roulette-room:seated', ( { detail } ) => this.#sat( detail.table, detail.seat ), { signal } );
		app.root.addEventListener( 'roulette-room:wheels', () => this.#wheels(), { signal } );
		app.root.addEventListener( 'roulette-room:stood', () => this.#stood(), { signal } );
		// V changed the seat's view (eyes or over the shoulder): the betting table is fitted into the new one.
		app.root.addEventListener( 'roulette-room:view', () => {
			const { camera } = app;
			this.eyes = camera.goal ?? { position: [ ...camera.position ], yaw: camera.yaw, pitch: camera.pitch };
			this.fitted = '';
			this.#fitView();
		}, { signal } );
		parts.board.addEventListener( 'click', ( event ) => this.#place( event.target.closest( 'button[data-field]' ) ), { signal } );
		parts.board.addEventListener( 'keydown', ( event ) => this.#step( event ), { signal } );
		// The field with the keyboard's focus is lit on the table, as the one under the pointer is.
		parts.board.addEventListener( 'focusin', ( event ) => this.#focused( event.target.dataset?.field ?? null ), { signal } );
		parts.board.addEventListener( 'scroll', () => parts.board.scrollTo( 0, 0 ), { signal } ); // a focused field off the picture would scroll it
		parts.fit.addEventListener( 'click', () => this.app.camera.zoom.reset(), { signal } );
		parts.board.addEventListener( 'focusout', () => this.roulette?.pointAt( null ), { signal } );
		this.#listenToPicture( signal );
	}

	/**
	 * The pointer on the hall's picture: over the betting table it lights a field, and a click or a tap puts a chip on
	 * it. Seated, the mouse wheel and two fingers zoom the picture, one finger drags it while it is zoomed (the camera's
	 * zoom, roomZoom.js); a drag or a pinch never bets, and a double tap off the fields brings the fitted table back.
	 */
	#listenToPicture( signal ) {
		const { canvas, camera } = this.app;
		const { zoom } = camera;
		let finger = false;
		let lastTap = { ms: -Infinity, x: 0, y: 0 };
		const at = ( event ) => {
			const box = canvas.getBoundingClientRect();
			Object.assign( zoom, { width: box.width || 1, height: box.height || 1 } );
			return [ event.clientX - box.left, event.clientY - box.top ];
		};
		canvas.addEventListener( 'pointerdown', ( event ) => {
			finger = event.pointerType === 'touch';
			if ( this.roulette ) {
				zoom.press( event.pointerId, ...at( event ) );
			}
		}, { signal } );
		canvas.addEventListener( 'pointermove', ( event ) => {
			if ( this.roulette && zoom.drag( event.pointerId, ...at( event ) ) ) {
				this.roulette.pointAt( null );
			} else if ( this.roulette && event.pointerType === 'mouse' && event.buttons === 0 ) {
				const key = this.#fieldUnder( event );
				this.roulette.pointAt( key );
				canvas.style.cursor = key === null ? '' : 'pointer';
			}
		}, { signal } );
		for ( const end of [ 'pointerup', 'pointercancel' ] ) {
			canvas.addEventListener( end, ( event ) => zoom.release( event.pointerId ), { signal } );
		}
		canvas.addEventListener( 'pointerleave', () => this.roulette?.pointAt( null ), { signal } );
		canvas.addEventListener( 'wheel', ( event ) => {
			if ( ! this.roulette || ( ! zoom.zoomed && this.#pointUnder( event ) === null ) ) {
				return; // the table's own: beside it the wheel is the page's (which does not scroll)
			}
			event.preventDefault(); // neither the page nor (with Ctrl, or a touchpad's pinch) the browser zooms
			zoom.zoomAt( ...at( event ), Math.exp( -event.deltaY * ( event.deltaMode === 1 ? LINE_PX : 1 ) * WHEEL_ZOOM ) );
		}, { signal, passive: false } );
		canvas.addEventListener( 'click', ( event ) => {
			if ( ! this.roulette || ! zoom.tapped ) {
				return;
			}
			const key = this.#fieldUnder( event, finger );
			if ( key !== null ) {
				this.#place( this.table?.buttons.get( key )?.button ?? null );
				return;
			}
			const tap = { ms: event.timeStamp, x: event.clientX, y: event.clientY };
			if ( tap.ms - lastTap.ms < DOUBLE_TAP_MS && Math.hypot( tap.x - lastTap.x, tap.y - lastTap.y ) < FINGER_PX * 2 ) {
				zoom.reset();
				tap.ms = -Infinity;
			}
			lastTap = tap;
		}, { signal } );
	}

	/**
	 * The point of the betting table (RoomRoulette.boardPoint) under a pointer's event, through the zoom of the
	 * picture (FreeCamera.ray); null beside the table.
	 */
	#pointUnder( event ) {
		const { app, roulette } = this;
		const box = app.canvas.getBoundingClientRect();
		if ( ! box.width || ! box.height ) {
			return null;
		}
		const ray = app.camera.ray( ( event.clientX - box.left ) / box.width * 2 - 1, 1 - ( event.clientY - box.top ) / box.height * 2, box.width / box.height );
		return roulette.boardPoint( app.camera.position, ray );
	}

	/**
	 * A field has the keyboard's focus: it is lit on the table. One that the zoom keeps off the screen brings the
	 * fitted table back, where every field is in the screen.
	 */
	#focused( key ) {
		const { canvas, camera } = this.app;
		const at = key === null ? null : this.table?.buttons.get( key )?.at;
		if ( camera.zoom.zoomed && ( ! at || at[ 0 ] < 0 || at[ 1 ] < 0 || at[ 0 ] > canvas.clientWidth || at[ 1 ] > canvas.clientHeight ) ) {
			camera.zoom.reset();
		}
		this.roulette?.pointAt( key );
	}

	/**
	 * The key of the field of the betting table under a pointer's event; null beside the table. A finger is broader
	 * than the borders between the numbers, which are bets of their own: near a number's middle it means the number.
	 */
	#fieldUnder( event, finger = false ) {
		const box = this.app.canvas.getBoundingClientRect();
		for ( const [ key, { at } ] of finger ? this.table?.buttons ?? [] : [] ) {
			if ( at && key.startsWith( 'straight-' ) && Math.hypot( event.clientX - box.left - at[ 0 ], event.clientY - box.top - at[ 1 ] ) <= FINGER_PX ) {
				return key;
			}
		}
		const point = this.#pointUnder( event );
		return point ? this.roulette.fieldAt( point.x, point.y ) : null;
	}

	/**
	 * The seat's view shows the whole betting table over the bars, whatever the window's shape, so that every field
	 * can be clicked. A wide window looks down so far that the table's near edge lies just over the bars. An upright
	 * one (a phone) is narrower than the table: there the view is square down on it, its whole breadth in the screen
	 * between the round's line at the top and the bars, while bets are taken, and on the wheel while the ball rolls; the wheel and
	 * two fingers zoom it closer (roomZoom.js). Done when one sits down, when the window or the bars change and when
	 * the bets open or close; the zoom goes back to the fit then.
	 */
	#fitView() {
		const { app, roulette, parts } = this;
		const { camera, canvas } = app;
		const box = canvas.getBoundingClientRect();
		const upright = box.width < box.height;
		const down = upright && this.#open();
		const barsTop = parts.terminal.getBoundingClientRect().top; // (the bars grow when a line of theirs wraps)
		const fitted = `${ upright ? 'upright ' : '' }${ box.width }x${ box.height } ${ Math.round( barsTop ) }${ down ? ' down' : '' }`;
		if ( ! roulette || ! box.height || fitted === this.fitted ) {
			return;
		}
		const wasUpright = this.fitted.startsWith( 'upright' );
		this.fitted = fitted;
		camera.zoom.reset();
		const height = ( y ) => 1 - 2 * ( y - box.top ) / box.height; // of a line of the window in the picture: -1 to 1
		const bars = height( barsTop - OVER_BARS_PX );
		const go = ( view ) => ( app.calm ? camera.place( view ) : camera.flyTo( view ) );
		if ( upright ) {
			// Under what stays at the top while one plays: the round's line and the touch screen's Menu button.
			const top = Math.max( box.top, ...[ parts.round, parts.menu ].map( ( part ) => part.getBoundingClientRect().bottom ) );
			const under = height( top + UNDER_BAR_PX );
			const table = down ? roulette.lying : null;
			go( table ? FreeCamera.over( table, box.width / box.height, under, bars ) : this.eyes );
			return;
		}
		// Where the edge is in the view the camera has, or flies to; the camera is put back as it was.
		const here = { position: [ ...camera.position ], yaw: camera.yaw, pitch: camera.pitch };
		const flying = camera.goal;
		const view = wasUpright ? this.eyes : flying ?? here; // (the window was upright until now: from the seat's own view)
		camera.place( view );
		const edge = roulette.shownAt( roulette.edges[ 1 ], camera.viewProjection( box.width / box.height ) );
		camera.place( here );
		const tan = Math.tan( FreeCamera.FOV / 2 );
		const pitch = edge ? view.pitch - ( Math.atan( -edge.y * tan ) - Math.atan( -bars * tan ) ) : view.pitch;
		if ( flying || wasUpright ) {
			go( { ...view, pitch } );
		} else {
			camera.place( { ...view, pitch } );
		}
	}

	/**
	 * Every field's button is put over its place in the picture, as the camera shows the betting table now: the
	 * keyboard's focus is seen there. Worked out again only when the camera or the window changed.
	 */
	#layFields() {
		const { app, roulette, table } = this;
		if ( ! roulette || ! table ) {
			return;
		}
		this.#fitView();
		const { camera, canvas } = app;
		const { zoom } = camera;
		const laid = [ ...camera.position, camera.yaw, camera.pitch, canvas.clientWidth, canvas.clientHeight, zoom.scale, zoom.x, zoom.y ].map( ( value ) => value.toFixed( 3 ) ).join();
		if ( laid === this.laid ) {
			return;
		}
		this.laid = laid;
		this.parts.fit.hidden = ! zoom.zoomed;
		const matrix = camera.viewProjection( canvas.clientWidth / Math.max( 1, canvas.clientHeight ) );
		// The round's line stands over the table's far edge.
		const far = roulette.shownAt( roulette.edges[ 0 ], matrix );
		this.parts.round.style.setProperty( '--y', far ? `${ ( ( 1 - far.y ) * 50 ).toFixed( 2 ) }%` : '' );
		for ( const [ key, part ] of table.buttons ) {
			const { button } = part;
			const at = roulette.fields.get( key );
			const shown = at ? roulette.shownAt( at, matrix ) : null;
			part.at = shown ? [ ( shown.x + 1 ) / 2 * canvas.clientWidth, ( 1 - shown.y ) / 2 * canvas.clientHeight ] : null; // in the picture, in px
			// (A field the camera does not show keeps its button, off the picture: the keyboard still reaches it.)
			button.style.setProperty( '--x', shown ? `${ ( ( shown.x + 1 ) * 50 ).toFixed( 2 ) }%` : '-100px' );
			button.style.setProperty( '--y', shown ? `${ ( ( 1 - shown.y ) * 50 ).toFixed( 2 ) }%` : '-100px' );
		}
	}

	/**
	 * An arrow key on a field: the focus goes to the next or the previous field of its part of the layout (Home and
	 * End to its first and last). Each part is one stop of the Tab key: the field that had the focus last.
	 */
	#step( event ) {
		const button = event.target.closest( 'button[data-field]' );
		if ( ! button || ! Object.hasOwn( STEPS, event.key ) || event.altKey || event.ctrlKey || event.metaKey ) {
			return;
		}
		const fields = Array.from( button.parentElement.children );
		const index = Math.min( fields.length - 1, Math.max( 0, fields.indexOf( button ) + STEPS[ event.key ] ) );
		event.preventDefault(); // an arrow would scroll the terminal
		button.tabIndex = -1;
		fields[ index ].tabIndex = 0;
		fields[ index ].focus();
	}

	/** GET state: the clock, every table's round and last numbers, and for the seat's table everybody's chips. */
	#state( state ) {
		const clock = readClock( state?.clock );
		if ( ! clock || ! Number.isFinite( state.now_ms ) || ! Array.isArray( state.tables ) ) {
			console.warn( '[Roulette room] a state without a clock or tables:', state );
			return;
		}
		this.clock = clock;
		this.offsetMs = state.now_ms - Date.now();
		if ( Array.isArray( state.limits?.chips ) && state.limits.chips.length > 0 ) {
			this.chips = state.limits.chips.filter( Number.isInteger );
		}
		for ( const table of state.tables ) {
			if ( ! TABLES.some( ( { key } ) => key === table.key ) || ! Number.isInteger( table.round_no ) || ! Number.isFinite( table.starts_ms ) ) {
				continue;
			}
			this.rounds.set( table.key, { round_no: table.round_no, starts_ms: table.starts_ms } );
			const results = ( Array.isArray( table.results ) ? table.results : [] ).filter( ( result ) => Number.isInteger( result?.round_no ) && typeof result.number === 'string' );
			this.results.set( table.key, results.slice( 0, HISTORY ) );
			this.app.expect( table.key, throwMsOf( table, clock, table.round_no ), clock.cycle * 1000 );
			if ( results.length > 0 ) {
				this.#spin( table.key, results[ 0 ] );
			}
		}
		// Seated before the first state came (or in another window): the terminal opens now.
		if ( this.seat && ! this.table ) {
			this.#openTerminal();
		}
		this.#tick(); // first the clock: a state that comes while the ball rolls has what the round paid already
		this.table?.bets.state( state );
		this.hallBets.forEach( ( bets ) => bets.state( state ) );
		this.#stack();
		if ( Number.isFinite( state.me?.credits ) ) {
			this.hallCredits = state.me.credits;
		}
		this.#tick();
		this.#render();
		this.#showCredits();
	}

	/**
	 * The account's credits in the hall's bar: at a seat the table's count, which holds a win back until the ball lies,
	 * and walking the last state's.
	 */
	#showCredits() {
		const credits = this.table?.bets.credits ?? this.hallCredits;
		const text = Number.isFinite( credits ) ? String( credits ) : '–';
		if ( this.parts.credits.textContent !== text ) {
			this.parts.credits.textContent = text;
		}
	}

	/** An event of the hall: a number that was thrown, or chips at a table (on its seats' terminals; at mine, on my board too). */
	#heard( event ) {
		if ( event.e === 'result' ) {
			this.#result( event );
		} else if ( event.e === 'bets' || event.e === 'clear' ) {
			this.hallBets.get( event.table )?.hear( event );
			this.#stack();
			if ( this.table ) {
				this.table.bets.hear( event );
				this.#render();
			}
		}
	}

	/** Every table's round: when one is over, the chips are gone from its seats' terminals, as from one's own board. */
	#hallRounds() {
		const now = this.app.now();
		let over = false;
		for ( const [ key, bets ] of this.hallBets ) {
			const round = roundAt( this.rounds.get( key ), this.clock, now );
			if ( round && round.roundNo > bets.roundNo ) {
				over ||= bets.others.size > 0;
				bets.round( round.roundNo );
			}
		}
		if ( over ) {
			this.#stack();
		}
	}

	/**
	 * Stands every seat's chips on its terminal, as the server told them: at one's own seat the live board shows them
	 * instead. Written anew when they change (a few times a second at most), drawn with one call.
	 */
	#stack() {
		const { app } = this;
		const { renderer } = app;
		const shown = [];
		for ( const table of TABLES ) {
			const roulette = app.roulettes[ table.index ];
			if ( ! roulette?.ready ) {
				continue; // stacked when the tables' roulettes are there (#wheels)
			}
			for ( const { seat, key, chip, tokens } of seatStacks( this.hallBets.get( table.key ).others, table.key === this.seat ? this.seatNo : null ) ) {
				const spot = roulette.spotOf( key, chip );
				if ( spot && shown.length < CHIP.capacity ) {
					writeChip( renderer.chips, shown.length, { table, seat, tokens, ...spot } );
					shown.push( `${ table.key }:${ seat }:${ key }:${ chip }x${ tokens }` );
				}
			}
		}
		renderer.setChips( shown.length );
		app.root.dataset.seatChips = shown.join( ' ' ); // what the terminals show, for the page's tests
	}

	/** A round's number is known: it is kept with the table's last numbers, and its ball is thrown on every page alike. */
	#result( result ) {
		if ( ! this.rounds.has( result?.table ) || ! Number.isInteger( result.round_no ) || typeof result.number !== 'string' ) {
			return;
		}
		const results = this.results.get( result.table ) ?? [];
		if ( results.some( ( known ) => known.round_no === result.round_no ) ) {
			return;
		}
		results.push( { round_no: result.round_no, number: result.number, color: result.color } );
		results.sort( ( a, b ) => b.round_no - a.round_no );
		this.results.set( result.table, results.slice( 0, HISTORY ) );
		if ( results[ 0 ].round_no === result.round_no ) {
			this.#spin( result.table, result );
		}
	}

	/** The ball of a table's round, from the moment it was thrown: one that is over by now simply lies in its pocket. */
	#spin( key, { round_no: roundNo, number } ) {
		const atMs = throwMsOf( this.rounds.get( key ), this.clock, roundNo );
		const index = TABLES.findIndex( ( table ) => table.key === key );
		const running = this.app.spins[ index ];
		if ( running?.atMs !== atMs || running.number !== number ) {
			this.app.spinTo( key, number, atMs );
		}
	}

	/** The tables' roulettes are there (again): the betting table of the seat is laid, if one sits. */
	#wheels() {
		if ( this.table ) {
			this.table = null; // built anew on the new roulette
		}
		this.#stack();
		if ( this.seat && this.clock ) {
			this.#openTerminal();
			this.link.refresh();
		}
	}

	#sat( key, seat ) {
		const { camera } = this.app;
		this.seat = key;
		this.seatNo = seat;
		this.#stack(); // my seat's chips are on my live board
		this.eyes = camera.goal ?? { position: [ ...camera.position ], yaw: camera.yaw, pitch: camera.pitch };
		if ( this.clock ) {
			this.#openTerminal();
			this.link.refresh(); // the chips on this table, mine among them
		}
	}

	/**
	 * The betting table of the seat's table is laid on the seat's terminal, with its fields as buttons; the state
	 * fills it. Not before the table's roulette has set itself up (#wheels, #tick try again).
	 */
	#openTerminal() {
		const { parts, app } = this;
		const place = TABLES.find( ( { key } ) => key === this.seat );
		const roulette = place ? app.roulettes[ place.index ] : null;
		if ( ! roulette?.ready ) {
			return;
		}
		roulette.sitAt( this.seatNo );
		Object.assign( this, { roulette, laid: '', shown: '', fitted: '' } );
		const fields = boardFields( place.wheel, app.tableWheels[ place.wheel ], roulette.sectors() );
		const unseen = fields.filter( ( field ) => ! roulette.fields.has( field.key ) );
		if ( unseen.length > 0 ) {
			console.warn( '[Roulette room] fields the betting table does not show:', unseen.map( ( field ) => field.key ) );
		}
		this.table = { wheel: place.wheel, fields, buttons: new Map(), bets: new TableBets( place.key, this.id, this.seatNo ), batch: new BetBatch() };
		Object.assign( this, { round: null, landed: false, asked: -1 } );
		if ( ! this.hud ) {
			document.head.append( element( 'style', '', HUD_STYLE ) );
			this.chip = this.chips.includes( 10 ) ? 10 : this.chips[ 0 ] ?? 0;
			this.hud = new RouletteHud( this.hudGame, parts.terminal, this.chips, null, [ 'clear' ] );
		}
		parts.title.textContent = `${ place.name }: your terminal`;
		parts.board.dataset.wheel = place.wheel;
		const group = ( name ) => this.#group( name, fields.filter( ( field ) => field.group === name ) );
		const boxes = GROUPS.map( ( name ) => {
			if ( ! Array.isArray( name ) ) {
				return group( name );
			}
			const table = element( 'div', 'room-board__table' );
			table.append( ...name.map( group ) );
			return table;
		} );
		parts.board.replaceChildren( parts.board.querySelector( 'legend' ), ...boxes.filter( Boolean ) );
		parts.terminal.hidden = false;
		this.#layFields();
		this.#tick();
		this.#render();
	}

	/**
	 * One part of the layout with its fields as buttons (the first of them is the part's stop of the Tab key, see
	 * #step); nothing for a part this table does not have. Where each lies in the picture: #layFields.
	 */
	#group( group, fields ) {
		if ( fields.length === 0 ) {
			return null;
		}
		const box = element( 'div', `room-board__${ group }` );
		for ( const field of fields ) {
			const button = Object.assign( element( 'button', field.spot ? 'room-board__spot' : 'room-board__field' ), { type: 'button', tabIndex: box.childElementCount === 0 ? 0 : -1 } );
			button.dataset.field = field.key;
			const mine = element( 'span', 'room-board__chip' );
			const others = element( 'span', 'room-board__chip room-board__chip--others' );
			button.append( element( 'span', 'room-board__label', field.label ), others, mine );
			this.table.buttons.set( field.key, { button, mine, others, shown: '', at: null } );
			box.append( button );
		}
		return box;
	}

	/** Standing up closes the terminal. The bets stay on the table (the server's rule), and the player is told so. */
	#stood() {
		const { parts, app } = this;
		const staked = this.#stake() > 0;
		clearTimeout( this.timers.batch );
		if ( parts.terminal.contains( document.activeElement ) ) {
			app.canvas.focus();
		}
		parts.terminal.hidden = true;
		this.roulette?.pointAt( null );
		this.roulette?.sitAt( null );
		this.roulette = null;
		app.camera.zoom.reset();
		parts.fit.hidden = true;
		app.canvas.style.cursor = '';
		this.hallCredits = this.table?.bets.credits ?? this.hallCredits;
		this.seat = null;
		this.table = null;
		this.round = null;
		this.#stack(); // the chips I leave on the table are on my seat's terminal now
		clearTimeout( this.timers.note );
		parts.note.textContent = staked ? 'You stood up. Your bets stay on the table at this seat and are settled with the round; the seat stays yours until then.' : '';
		this.timers.note = setTimeout( () => {
			parts.note.textContent = '';
		}, NOTE_MS );
	}

	/** A click on a field: one chip more on it, sent with the others of this moment. */
	#place( button ) {
		const field = button && this.table?.fields.find( ( { key } ) => key === button.dataset.field );
		if ( ! field || ! this.#open() || this.chip <= 0 ) {
			return;
		}
		this.table.batch.add( field, this.chip );
		clearTimeout( this.timers.batch );
		this.timers.batch = setTimeout( () => this.#send(), BATCH_MS );
	}

	/** Sends the chips clicked so far. Only what the server answers is shown; a refusal is said in its own words. */
	async #send() {
		const { table } = this;
		if ( ! table || this.sending || table.batch.size === 0 ) {
			return; // one request at a time: the chips clicked meanwhile go when it has answered
		}
		this.sending = true;
		try {
			table.bets.placed( await this.link.bets( this.seat, table.batch.take() ) );
		} catch ( error ) {
			console.warn( '[Roulette room] the bet was refused:', error );
			table.batch.clear(); // nothing of the request was placed; what was clicked after it belongs to the same try
			this.hud.say( refusal( error ) );
			if ( error.status === 403 || error.status === 409 ) {
				// The seat is gone (the state says so, and the figure stands up), or the bets closed while this page
				// thought them open: its clock is off, and the state sets it right.
				this.link.refresh();
			}
		} finally {
			this.sending = false;
		}
		this.#render();
		if ( this.table === table && table.batch.size > 0 ) {
			this.#send();
		}
	}

	async #clear() {
		const { table } = this;
		if ( ! table || this.sending || ! this.#open() ) {
			return;
		}
		clearTimeout( this.timers.batch );
		table.batch.clear();
		this.sending = true;
		try {
			table.bets.cleared( await this.link.clear( this.seat ) );
		} catch ( error ) {
			console.warn( '[Roulette room] the bets could not be taken back:', error );
			this.hud.say( refusal( error ) );
		} finally {
			this.sending = false;
		}
		this.#render();
	}

	/** Reads the clock: the round at the seat's table, its phase, its line, its result when due. */
	#tick() {
		if ( this.seat && ! this.table && this.clock ) {
			this.#openTerminal(); // seated before the table's roulette was there
		}
		if ( this.clock ) {
			this.#hallRounds();
		}
		const { table, parts, app } = this;
		if ( ! table || ! this.clock ) {
			return;
		}
		this.#layFields();
		const now = app.now();
		const round = roundAt( this.rounds.get( this.seat ), this.clock, now );
		if ( ! round ) {
			return;
		}
		const before = this.round;
		this.round = round;
		if ( before?.roundNo !== round.roundNo ) {
			// A new round: the table is empty, the board opens.
			table.bets.round( round.roundNo );
			table.batch.clear();
			this.landed = false;
		}
		const rolling = ballRolls( round, now, app.ballPocket( this.seat ) !== null );
		if ( table.bets.held !== rolling ) {
			table.bets.hold( rolling );
			this.#render(); // the credits a round paid show when its ball lies, with or without its result
		}
		if ( before?.roundNo !== round.roundNo || before.phase !== round.phase ) {
			this.#phase( round );
		}
		const line = roundText( round, now );
		if ( parts.round.textContent !== line ) {
			parts.round.textContent = line;
		}
		if ( now >= round.throwMs && this.asked !== round.roundNo ) {
			this.asked = round.roundNo;
			this.#askResult( this.seat, round.roundNo, RESULT_TRIES );
		}
		if ( ! this.landed && table.bets.payout ) {
			this.#land( table.bets.payout );
		}
		const pocket = app.ballPocket( this.seat ) ?? '';
		if ( parts.terminal.dataset.ball !== pocket ) {
			parts.terminal.dataset.ball = pocket;
		}
	}

	/** The round entered a phase: the board is locked or opened, and the change is said aloud once. */
	#phase( round ) {
		const { parts } = this;
		const open = betsOpen( round.phase );
		parts.terminal.dataset.phase = round.phase;
		this.#fitView(); // an upright screen looks at the betting table while bets are taken, at the wheel then
		if ( ! open && parts.board.contains( document.activeElement ) ) {
			parts.terminal.focus(); // a disabled button would drop the keyboard's focus to the page
		}
		parts.board.disabled = ! open;
		if ( SAID[ round.phase ] ) {
			parts.say.textContent = SAID[ round.phase ];
		}
		this.#render();
	}

	/** Asks what the round threw and paid: the first to ask at the throw also has the server draw the number. */
	async #askResult( key, roundNo, tries ) {
		try {
			const answer = await this.link.result( key, roundNo );
			this.#result( answer );
			if ( this.seat !== key ) {
				return; // stood up
			}
			// What the round paid is in the credits already: the table shows it when the ball lies. An answer that came
			// after the next round began (a slow line) is news of the credits only.
			this.table.bets.paid( answer );
			this.#tick();
			this.#render();
		} catch ( error ) {
			if ( error.status === 409 && tries > 1 && this.seat === key ) {
				setTimeout( () => this.#askResult( key, roundNo, tries - 1 ), RESULT_RETRY_MS ); // a moment early by the server's clock
				return;
			}
			console.warn( '[Roulette room] the round\'s result could not be read:', error );
			if ( this.seat === key ) {
				this.hud.say( `The result could not be read. ${ refusal( error ) }` );
				this.link.refresh(); // the credits, at least, as they are now
			}
		}
	}

	/** The ball lies still: the number, its colour and what it paid are told, and the fields that won are marked. */
	#land( payout ) {
		const { parts } = this;
		this.landed = true;
		const told = [ `${ payout.number }, ${ payout.color }.` ];
		if ( payout.won > 0 ) {
			told.push( `You won ${ payout.won }.` );
		} else if ( this.#stake() > 0 ) {
			told.push( 'No win this round.' );
		}
		told.push( `Your credits: ${ this.#credits() }.` );
		parts.say.textContent = told.join( ' ' );
		this.#render();
	}

	/** Shows the table as it is: every field's chips, the fields that won, and the bars. */
	#render() {
		const { table, roulette } = this;
		if ( ! table ) {
			return;
		}
		const chips = table.bets.fields();
		const won = this.#payout()?.number ?? null;
		// On the betting table in the picture: only what the server said lies there.
		const mine = table.bets.mine.map( ( bet ) => ( { key: fieldKeyOf( bet ), chip: bet.chip, tokens: bet.tokens } ) ).filter( ( bet ) => bet.key !== null && bet.chip > 0 && bet.tokens > 0 );
		const shown = JSON.stringify( [ mine, [ ...chips ] ] );
		if ( roulette && shown !== this.shown ) {
			this.shown = shown;
			roulette.showBets( mine, chips );
		}
		roulette?.showWon( won );
		for ( const field of table.fields ) {
			const part = table.buttons.get( field.key );
			const { stake = 0, chip = 0, others = 0, othersChip = 0 } = chips.get( field.key ) ?? {};
			// A field between the numbers is marked when chips lie on it: round a number there are a dozen of them.
			const wins = won !== null && field.covers.includes( won ) && ( ! field.spot || stake > 0 || others > 0 );
			const shown = `${ stake }|${ chip }|${ others }|${ othersChip }|${ wins }`;
			if ( shown === part.shown ) {
				continue;
			}
			part.shown = shown;
			part.mine.hidden = stake === 0;
			part.mine.textContent = stake === 0 ? '' : String( stake );
			part.mine.style.setProperty( '--chip', chipColour( chip ) );
			part.others.hidden = others === 0;
			part.others.textContent = others === 0 ? '' : String( others );
			part.others.style.setProperty( '--chip', chipColour( othersChip ) );
			part.button.toggleAttribute( 'data-won', wins );
			const named = [ capital( field.name ) ];
			if ( stake > 0 ) {
				named.push( `your stake ${ stake }` );
			}
			if ( others > 0 ) {
				named.push( `${ others } chip${ others === 1 ? '' : 's' } of other players` );
			}
			if ( wins ) {
				named.push( 'won' );
			}
			part.button.setAttribute( 'aria-label', named.join( ', ' ) );
		}
		this.hud.update();
		this.#showCredits();
	}
}
