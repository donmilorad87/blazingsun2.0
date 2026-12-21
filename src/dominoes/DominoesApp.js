import { AccountApi } from '../account/AccountApi.js';
import { Page } from '../js/Page.js';
import { STRAIGHT_BEFORE_TURN, cellUnder, cellsOf, fits, lying, placements, snap, untilt } from './DominoTable.js';
import { dominoElement } from './DominoTile.js';

const POLL_MS = 2000;
const MIN_SIZE = 4;
const MAX_SIZE = 16;
const DEFAULT_SIZE = 6;
/** Whoever reaches this many points loses the game, unless the creator of the room chooses another number. */
const DEFAULT_TARGET = 101;
/** The pile is drawn as stacks of this many dominoes. */
const STACK = 5;
/** A pointer that moved less than this far tapped the domino (turns it) instead of dragging it. */
const DRAG_START_PX = 6;
/** In the hand a domino stands with its low number up, until the player turns it. */
const HAND_DIR = 1;
/** The size of a cell of the table in pixels: as dealt, and the smallest the Center button zooms out to. */
const CELL_PX = 40;
const MIN_CELL_PX = 12;
/** The largest a cell gets by zooming in, and how much one notch of the mouse wheel zooms. */
const MAX_CELL_PX = 80;
const WHEEL_ZOOM = 1.12;
/** The table is seen in perspective: how far it leans back, and how far away the viewer is (the CSS perspective). */
const TILT_DEG = 26;
const VIEW_DISTANCE_PX = 1400;
/** A finger would hide the domino it drags: on a touch screen the domino is held this far above it. */
const TOUCH_LIFT_PX = 44;
const ARROWS = { ArrowRight: [ 1, 0 ], ArrowDown: [ 0, 1 ], ArrowLeft: [ -1, 0 ], ArrowUp: [ 0, -1 ] };

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<div class="dominoes__lobby" data-view="lobby" hidden>
		<nav class="dominoes__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
		<section class="chat__panel" aria-labelledby="dominoes-create-title">
			<h2 id="dominoes-create-title">New game</h2>
			<p>Name a room and give it a password, then tell both to the other player.</p>
			<form class="chat__form" data-form="create">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<label>Dominoes <select name="size" data-sizes></select></label>
				<label>Whoever reaches this many points loses <input type="number" name="target" min="20" max="1000" step="1" value="${ DEFAULT_TARGET }" required inputmode="numeric"></label>
				<button class="chat__button chat__button--primary" type="submit">Create the game</button>
			</form>
		</section>
		<section class="chat__panel" aria-labelledby="dominoes-join-title">
			<h2 id="dominoes-join-title">Join a game</h2>
			<p>Also the way back into your game after a lost connection.</p>
			<form class="chat__form" data-form="join">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<button class="chat__button chat__button--primary" type="submit">Join the game</button>
			</form>
		</section>
	</div>
	<section class="chat__panel dominoes__game" aria-labelledby="dominoes-room-title" data-view="table" hidden>
		<header class="chat__room-header">
			<h2 id="dominoes-room-title" data-room></h2>
			<p class="dominoes__score" data-score></p>
			<div class="dominoes__top">
				<div class="dominoes__pile">
					<div class="dominoes__stacks" role="img" data-pile></div>
					<p class="dominoes__count" data-count></p>
				</div>
				<button class="chat__button dominoes__help-button" type="button" aria-haspopup="dialog" data-help-open><span class="dominoes__icon" aria-hidden="true">?</span><span class="dominoes__label">Instructions</span></button>
				<button class="chat__button" type="button" data-leave>Leave</button>
			</div>
		</header>
		<p class="dominoes__turn" role="status" aria-live="polite" data-turn></p>
		<div class="dominoes__hand dominoes__hand--opponent" role="group" data-opponent></div>
		<div class="dominoes__play">
			<div class="dominoes__scene" data-scene>
				<div class="dominoes__board" role="group" aria-label="Table" tabindex="0" data-board>
					<div class="dominoes__surface" data-surface></div>
				</div>
			</div>
			<div class="dominoes__tools">
				<button class="chat__button dominoes__tool" type="button" aria-label="Buy a domino" title="Buy a domino" data-act="draw" hidden>
					<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M12 8v8M8 12h8"/></svg><span class="dominoes__label">Buy</span>
				</button>
				<button class="chat__button dominoes__tool" type="button" aria-label="Center the table" title="Center the table" data-center>
					<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/></svg><span class="dominoes__label">Center</span>
				</button>
				<button class="chat__button chat__button--primary" type="button" data-act="next" hidden>Next round</button>
			</div>
		</div>
		<div class="dominoes__hand" role="group" aria-label="Your dominoes" data-hand></div>
	</section>
	<dialog class="dominoes__help" aria-labelledby="dominoes-help-title" data-help>
		<div class="dominoes__help-body">
			<h2 id="dominoes-help-title" tabindex="-1" autofocus>How to play</h2>
			<ul>
				<li>Drag a domino to an open end: it turns by itself to fit. A tap (or R) turns a domino in your hand.</li>
				<li>Dominoes lie in two rows, each half a domino further than the last. After ${ STRAIGHT_BEFORE_TURN } dominoes in a row the line can turn: the outlines show where, and R or the mouse wheel turns the domino.</li>
				<li>With nothing to play, buy a domino from the pile (the + button on the table). Whoever reaches the target number of points loses.</li>
				<li>Drag the table to move it; the mouse wheel or two fingers zoom it. The target button centers it again.</li>
				<li>With the keyboard: the arrows move a domino over the table, Enter puts it down.</li>
			</ul>
			<form method="dialog"><button class="chat__button chat__button--primary" type="submit">Close</button></form>
		</div>
	</dialog>
`;

/**
 * The dominoes page: one account creates a room with a password, another joins it, and the two play. The server
 * decides everything (the deal, whose turn it is, what may be played and where); this class shows the game it is
 * given and asks for it again every two seconds, which is also how the server knows the player is still there.
 *
 * A domino is played by dragging it from the hand to the table. Near an open end it is drawn to a place where it
 * fits and turned as that place needs; where the line may turn, the other places of that end are outlined and
 * turning the domino (R, the mouse wheel) steps through them.
 */
export class DominoesApp {
	/**
	 * @param {HTMLElement} root
	 * @param {AccountApi} [api]
	 * @param {{table?: ?number, taken?: boolean}} [hall] at a domino table of the Roulette Room's game room (0–3): its
	 *   fixed room, no room names and no address; `taken`: somebody already set its password (join, not create).
	 *   Leave there dispatches 'dominoes:leave' (the hall stands the figure up).
	 */
	constructor( root, api = new AccountApi(), { table = null, taken = false } = {} ) {
		this.root = root;
		this.api = api;
		this.hall = Number.isInteger( table ) ? { room: `hall:${ table }`, name: `Domino table ${ table + 1 }`, taken } : null;
		this.room = null;
		this.game = null;
		this.shown = '';
		this.timer = 0;
		// Counts the player's own actions: the answer to a question asked before one is out of date.
		this.actions = 0;
		this.offline = false;
		// The open connection on which the server sends the game as it changes (null: none), and whether it is
		// open now: while it is, nothing is asked.
		this.events = null;
		this.live = false;
		// "low-high" => the direction the player turned that domino to.
		this.turned = new Map();
		// The domino being dragged: { tile, floating, pointer, places, end, turns }; while it is, a new state of the
		// game waits in `pending`.
		this.drag = null;
		this.pending = null;
		// A drag ends with a click on the domino, which must not turn it.
		this.dragged = false;
		// The size of a cell of the table in pixels: the zoom.
		this.cell = CELL_PX;
		// Where a domino would land: { tile, x, y, dir, ok }.
		this.ghost = null;
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.board = this.#find( 'board' );
		this.surface = this.#find( 'surface' );
		this.scene = this.#find( 'scene' );
		this.scene.style.setProperty( '--tilt', `${ TILT_DEG }deg` );
		this.scene.style.setProperty( '--distance', `${ VIEW_DISTANCE_PX }px` );
		this.#find( 'sizes' ).append( ...Array.from( { length: MAX_SIZE - MIN_SIZE + 1 }, ( _, index ) => {
			const size = MIN_SIZE + index;
			const tiles = ( size + 1 ) * ( size + 2 ) / 2;
			return new Option( `${ size }:${ size } (${ tiles } dominoes)`, String( size ), size === DEFAULT_SIZE, size === DEFAULT_SIZE );
		} ) );
		this.#form( 'create', ( form ) => this.#enter( form.room.value.trim(), form.password.value, Number( form.size.value ), Number( form.target.value ) ) );
		this.#form( 'join', ( form ) => this.#enter( form.room.value.trim(), form.password.value ) );
		this.#find( 'leave' ).addEventListener( 'click', () => this.#leave( '' ) );
		if ( this.hall ) {
			this.#atTable();
		}
		this.root.querySelectorAll( '[data-act]' ).forEach( ( button ) => {
			button.addEventListener( 'click', () => this.#guard( () => this.#act( button.dataset.act ) ) );
		} );
		this.#find( 'center' ).addEventListener( 'click', () => this.#center() );
		this.#listenToHelp();
		this.#listenToTable();
		document.addEventListener( Page.LEAVING, () => this.#stop(), { once: true } );
		await this.#guard( () => this.#open() );
	}

	/** At a table of the hall: its room is fixed, so no names to give and no way back to the other games from here. */
	#atTable() {
		this.root.querySelector( '.dominoes__back' )?.remove();
		this.root.querySelectorAll( 'input[name="room"]' ).forEach( ( input ) => {
			input.value = this.hall.room;
			input.closest( 'label' ).hidden = true;
		} );
		const [ create, join ] = [ 'create', 'join' ].map( ( name ) => this.root.querySelector( `[data-form="${ name }"]` ).closest( 'section' ) );
		create.querySelector( 'p' ).textContent = 'The table is free: choose a password for it and the set, then tell the password to the friend you play with.';
		join.querySelector( 'p' ).textContent = 'Somebody sits at this table: give its password to play (also the way back to your game).';
		create.hidden = this.hall.taken;
		join.hidden = ! this.hall.taken;
	}

	/** Stops asking for the game and listening (the hall closed it). */
	stop() {
		this.#stop();
	}

	/**
	 * The Instructions button opens how to play as a modal dialog. Escape and its Close button close it natively; a
	 * click on the backdrop (the dialog itself, outside its body) too. Focus goes back to the button.
	 */
	#listenToHelp() {
		const open = this.#find( 'help-open' );
		const dialog = this.#find( 'help' );
		open.addEventListener( 'click', () => dialog.showModal() );
		dialog.addEventListener( 'click', ( event ) => event.target === dialog && dialog.close() );
		dialog.addEventListener( 'close', () => open.focus() );
	}

	/** The room named in the address (/games/dominoes/{room}/), or '' on the page of the game itself. */
	static #roomInAddress() {
		try {
			return decodeURIComponent( window.location.pathname.match( /\/games\/dominoes\/([^/]+)\/?$/ )?.[ 1 ] ?? '' );
		} catch ( error ) {
			console.warn( '[DominoesApp] the room name in the address is not readable', error );
			return '';
		}
	}

	/** Shows the room's name in the address bar ('' for none), so the address of a game can be passed on and reloaded. */
	#address( room ) {
		if ( this.hall ) {
			return; // the hall's address stays
		}
		const game = window.location.pathname.replace( /(\/games\/dominoes)(\/.*)?$/, '$1/' );
		window.history.replaceState( window.history.state, '', room ? `${ game }${ encodeURIComponent( room ) }/` : game );
	}

	/**
	 * The first view. With a room in the address, a player of that room is back at the table at once (the account
	 * is the key); anybody else gets the lobby with the room's name filled in, to join with the password.
	 */
	async #open() {
		if ( ! ( await this.api.session() ).user ) {
			Page.toLogin(); // playing needs the account; logging in leads back to this address, room and all
			return;
		}
		const room = this.hall?.room ?? DominoesApp.#roomInAddress();
		this.root.querySelectorAll( 'input[name="room"]' ).forEach( ( input ) => ( input.value = room ) );
		try {
			if ( room ) {
				this.#sit( room, await this.api.dominoesState( room ) );
				return;
			}
		} catch ( error ) {
			// Not a player of this room (yet), or no such room (yet): the lobby is where to join or create it.
			console.warn( '[DominoesApp] not at the table of the room in the address', error );
		}
		this.#show( 'lobby' );
	}

	#find( name ) {
		return this.root.querySelector( `[data-${ name }]` );
	}

	#form( name, handler ) {
		const form = this.root.querySelector( `[data-form="${ name }"]` );
		form.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#guard( () => handler( form ), form );
		} );
	}

	/** Runs one user action: disables the form meanwhile and shows any error as the status line. */
	async #guard( action, form = null ) {
		const buttons = form ? [ ...form.querySelectorAll( 'button' ) ] : [];
		buttons.forEach( ( button ) => ( button.disabled = true ) );
		this.#status( '' );
		try {
			await action();
		} catch ( error ) {
			console.warn( '[DominoesApp]', error );
			this.#failed( error );
		} finally {
			buttons.forEach( ( button ) => ( button.disabled = false ) );
		}
	}

	/** An error of the server: without a session or a seat in the room there is no game to show. */
	#failed( error ) {
		const message = error.message || 'Something went wrong';
		if ( error.status === 401 ) {
			this.#stop();
			Page.toLogin();
		} else if ( this.room && ( error.status === 403 || error.status === 404 ) ) {
			this.#leave( message );
			return;
		}
		this.#status( message );
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	#show( view ) {
		this.root.querySelectorAll( '[data-view]' ).forEach( ( section ) => ( section.hidden = section.dataset.view !== view ) );
	}

	async #enter( room, password, size = null, target = DEFAULT_TARGET ) {
		try {
			this.#sit( room, await this.api.enterDominoes( room, password, size, target ) );
		} catch ( error ) {
			if ( this.hall && error.status === 409 && size !== null ) {
				// Somebody sat down first: their password is the table's now.
				this.hall.taken = true;
				this.#atTable();
				throw Object.assign( new Error( 'Somebody else just set this table\'s password: give it to play with them.' ), { status: 409 } );
			}
			throw error;
		}
	}

	/** Shows the table of a room this account plays in. */
	#sit( room, game ) {
		this.room = room;
		this.#address( room );
		this.root.querySelectorAll( 'input[type="password"]' ).forEach( ( input ) => ( input.value = '' ) );
		this.#find( 'room' ).textContent = this.hall?.name ?? room;
		// Shown first: the table can only be scrolled to its middle once it has a size.
		this.#show( 'table' );
		this.#render( game );
		this.#schedule();
		this.#listen( room );
	}

	/**
	 * Hears of every change at once, instead of asking every two seconds. Whenever that connection is not open
	 * (no live hub on the server, or the network is gone), asking goes on as before.
	 */
	#listen( room ) {
		this.events = this.api.dominoesEvents( room );
		this.events.addEventListener( 'open', () => ( this.live = true ) );
		// The browser opens it again by itself, unless the server refused it.
		this.events.addEventListener( 'error', () => ( this.live = false ) );
		this.events.addEventListener( 'message', ( event ) => {
			if ( this.room === room ) {
				this.#render( JSON.parse( event.data ) );
			}
		} );
	}

	/** Back to the lobby. The server is not told: to the other player this is a lost connection, and the game waits. */
	#leave( message ) {
		this.#stop();
		this.#address( '' );
		if ( this.hall && message === '' ) {
			this.root.dispatchEvent( new CustomEvent( 'dominoes:leave', { bubbles: true } ) );
		}
		this.#show( 'lobby' );
		this.#status( message );
	}

	#stop() {
		clearTimeout( this.timer );
		this.events?.close();
		this.events = null;
		this.live = false;
		this.pending = null;
		this.#release();
		this.room = null;
		this.game = null;
		this.shown = '';
	}

	#schedule() {
		clearTimeout( this.timer );
		this.timer = setTimeout( () => this.#poll(), POLL_MS );
	}

	async #poll() {
		const room = this.room;
		const actions = this.actions;
		if ( ! room || ! this.root.isConnected ) {
			return;
		}
		if ( this.live ) {
			// The server sends every change, and sees that this page is there.
			this.#schedule();
			return;
		}
		try {
			const game = await this.api.dominoesState( room );
			if ( this.room === room && this.actions === actions ) {
				this.#render( game );
			}
			if ( this.offline ) {
				this.offline = false;
				this.#status( '' );
			}
		} catch ( error ) {
			console.warn( '[DominoesApp] could not ask for the game', error );
			// Without an HTTP status the network is down: keep asking, the game waits on the server.
			this.offline = ! error.status;
			this.#failed( this.offline ? new Error( 'No connection to the server. Trying again…' ) : error );
		}
		if ( this.room === room ) {
			this.#schedule();
		}
	}

	async #act( action, tile, place ) {
		this.actions++;
		this.#render( await this.api.playDominoes( this.room, action, tile, place ) );
	}

	/** Shows the game, unless it is the one already shown (most answers to the two-second question are). */
	#render( game ) {
		if ( this.drag ) {
			// The hand is not rebuilt under a domino that is being dragged.
			this.pending = game;
			return;
		}
		const json = JSON.stringify( game );
		if ( json === this.shown ) {
			return;
		}
		const before = this.game?.round;
		this.shown = json;
		this.game = game;
		this.ghost = null;
		const { round, players, you, points, target } = game;
		const other = players[ 1 - you ]?.name ?? '…';
		this.#find( 'score' ).textContent = `${ players[ you ].name } ${ points[ you ] } : ${ points[ 1 - you ] } ${ other } · ${ target } loses`;
		this.#find( 'turn' ).textContent = this.#turnText( other );

		const opponent = this.#find( 'opponent' );
		opponent.setAttribute( 'aria-label', round ? `${ other }: ${ round.opponent } dominoes` : other );
		opponent.replaceChildren( ...( round?.opponentHand ?? Array.from( { length: round?.opponent ?? 0 }, () => null ) ).map( ( tile ) => dominoElement( tile, true ) ) );

		this.#renderTable( round, before );
		this.#renderPile( round?.pile ?? 0 );
		this.#find( 'hand' ).replaceChildren( ...( round?.hand ?? [] ).map( ( tile ) => this.#handTile( tile ) ) );
		// Buying is open to whoever is on turn, while the pile has dominoes that may be bought.
		Object.assign( this.root.querySelector( '[data-act="draw"]' ), { hidden: ! round, disabled: ! round?.canDraw } );
		const next = this.root.querySelector( '[data-act="next"]' );
		next.hidden = ! round || round.winner === null || game.paused;
		next.textContent = game.loser === null ? 'Next round' : 'New game';
	}

	#turnText( other ) {
		const { round, you, paused, loser, target } = this.game;
		if ( ! round ) {
			return this.hall ? 'Waiting for the other player: tell them this table\'s password.' : 'Waiting for the other player. Tell them the room name and the password.';
		}
		if ( paused ) {
			return `${ other } lost the connection. The game waits until they join the room again.`;
		}
		if ( round.winner !== null && round.winner < 0 ) {
			return 'Nobody can play and both hands count the same: nobody gets points for this round.';
		}
		if ( round.winner !== null ) {
			// The loser of a round counts the dominoes left in their hand; reaching the target loses the game.
			const won = round.winner === you;
			const counted = won ? `${ other } counts ${ round.counted }` : `you count ${ round.counted }`;
			const game = loser === null ? '' : ( won ? ` ${ other } reached ${ target }: you win the game!` : ` You reached ${ target }: ${ other } wins the game.` );
			return `${ won ? 'You' : other } won this round, ${ counted }.${ game }`;
		}
		// Nobody says "pass": the game passes a player who can neither play nor buy.
		const passed = round.passed === null ? '' : ( round.passed === you ? 'You could neither play nor buy, so you were passed. ' : `${ other } could neither play nor buy and was passed. ` );
		if ( round.turn !== you ) {
			return `${ passed }${ other } is playing.`;
		}
		if ( round.moves.length ) {
			return passed + ( round.table.length ? 'Your turn.' : 'You open this round.' );
		}
		return `${ passed }You have no domino to play: buy one from the pile.`;
	}

	/** Puts an element on the cell (x, y) of the table. */
	static #onCell( element, x, y ) {
		element.style.setProperty( '--x', String( x ) );
		element.style.setProperty( '--y', String( y ) );
		return element;
	}

	/** A domino as it lies on the table. */
	static #lyingElement( placed ) {
		const { x, y, upright, values } = lying( placed );
		return DominoesApp.#onCell( dominoElement( values, upright ), x, y );
	}

	#renderTable( round, before ) {
		const placed = ( round?.table ?? [] ).map( ( domino ) => DominoesApp.#lyingElement( domino ) );
		// The open ends, marked: a new domino goes next to one of them.
		const ends = ( round?.ends ?? [] ).map( ( end ) => DominoesApp.#onCell( Object.assign( document.createElement( 'span' ), { className: 'dominoes__end' } ), end.x, end.y ) );
		this.surface.style.setProperty( '--cols', String( round?.cols ?? 0 ) );
		this.surface.style.setProperty( '--rows', String( round?.rows ?? 0 ) );
		this.surface.replaceChildren( ...placed, ...ends );
		if ( round && ( ! before || before.cols !== round.cols || round.table.length < before.table.length ) ) {
			// A new table: look at its middle.
			this.#center();
		} else if ( placed.slice( before?.table.length ?? 0 ).some( ( domino ) => ! this.#isSeen( domino ) ) ) {
			// The line grew out of the window: zoom out until all of it is seen again.
			this.#center();
		}
	}

	/**
	 * The Center button: zooms the table so that every domino on it is seen (never larger than dealt) and moves
	 * their middle to the middle of the window. An empty table shows its own middle.
	 */
	#center() {
		const round = this.game?.round;
		if ( ! round ) {
			return;
		}
		const cells = round.table.flatMap( ( placed ) => cellsOf( placed.x, placed.y, placed.dir ) );
		const xs = cells.length ? cells.map( ( cell ) => cell[ 0 ] ) : [ round.cols / 2 ];
		const ys = cells.length ? cells.map( ( cell ) => cell[ 1 ] ) : [ round.rows / 2 ];
		// A cell and a half of felt around the dominoes: the near edge of the leaning table is drawn larger.
		const wide = Math.max( ...xs ) - Math.min( ...xs ) + 4;
		const high = Math.max( ...ys ) - Math.min( ...ys ) + 4;
		const cell = Math.max( MIN_CELL_PX, Math.min( CELL_PX, Math.floor( Math.min( this.board.clientWidth / wide, this.board.clientHeight / high ) ) ) );
		this.cell = cell;
		this.surface.style.setProperty( '--u', `${ cell }px` );
		this.board.scrollLeft = this.surface.offsetLeft + ( Math.min( ...xs ) + Math.max( ...xs ) + 1 ) / 2 * cell - this.board.clientWidth / 2;
		this.board.scrollTop = this.surface.offsetTop + ( Math.min( ...ys ) + Math.max( ...ys ) + 1 ) / 2 * cell - this.board.clientHeight / 2;
	}

	/**
	 * Zooms the table to this size of a cell, keeping the point of the felt under (clientX, clientY) where it is.
	 */
	#zoom( cell, clientX, clientY ) {
		const { window: at, cells } = this.#onTable( clientX, clientY );
		this.cell = Math.min( MAX_CELL_PX, Math.max( MIN_CELL_PX, cell ) );
		this.surface.style.setProperty( '--u', `${ this.cell }px` );
		this.board.scrollLeft = this.surface.offsetLeft + cells[ 0 ] * this.cell - at[ 0 ];
		this.board.scrollTop = this.surface.offsetTop + cells[ 1 ] * this.cell - at[ 1 ];
	}

	/**
	 * What of the table is drawn at a point of the screen. The table leans back in perspective, so this is not
	 * what the rectangles of the elements say.
	 *
	 * @return {{ inside: boolean, window: number[], cells: number[] }} inside: the point is on the table's window;
	 *   window: the point in the window on the felt, in pixels from its top left; cells: the same on the felt, in cells
	 */
	#onTable( clientX, clientY ) {
		// The scene is not tilted; the table is tilted around its middle, which is the scene's.
		const scene = this.scene.getBoundingClientRect();
		const [ x, y ] = untilt( clientX - ( scene.left + scene.width / 2 ), clientY - ( scene.top + scene.height / 2 ), TILT_DEG * Math.PI / 180, VIEW_DISTANCE_PX );
		const at = [ x + this.board.offsetWidth / 2 - this.board.clientLeft, y + this.board.offsetHeight / 2 - this.board.clientTop ];
		return {
			inside: at[ 0 ] >= 0 && at[ 1 ] >= 0 && at[ 0 ] <= this.board.clientWidth && at[ 1 ] <= this.board.clientHeight,
			window: at,
			cells: [ ( at[ 0 ] + this.board.scrollLeft - this.surface.offsetLeft ) / this.cell, ( at[ 1 ] + this.board.scrollTop - this.surface.offsetTop ) / this.cell ],
		};
	}

	/**
	 * The table has no scroll bars: one pointer on it (the mouse button held, or a finger) drags it, two fingers
	 * zoom it around the point between them, and so does the mouse wheel around the pointer.
	 */
	#listenToTable() {
		// pointer id => where it was last seen
		const pointers = new Map();
		const end = ( event ) => {
			pointers.delete( event.pointerId );
			this.board.classList.toggle( 'is-panned', pointers.size > 0 );
		};
		this.board.addEventListener( 'pointerdown', ( event ) => {
			if ( event.pointerType === 'mouse' && event.button !== 0 ) {
				return;
			}
			pointers.set( event.pointerId, [ event.clientX, event.clientY ] );
			this.board.setPointerCapture( event.pointerId );
			this.board.classList.add( 'is-panned' );
		} );
		this.board.addEventListener( 'pointermove', ( event ) => {
			const last = pointers.get( event.pointerId );
			if ( ! last ) {
				return;
			}
			const now = [ event.clientX, event.clientY ];
			const other = [ ...pointers ].find( ( [ id ] ) => id !== event.pointerId )?.[ 1 ];
			if ( ! other ) {
				this.board.scrollLeft -= now[ 0 ] - last[ 0 ];
				this.board.scrollTop -= now[ 1 ] - last[ 1 ];
			} else if ( Math.hypot( last[ 0 ] - other[ 0 ], last[ 1 ] - other[ 1 ] ) > 0 ) {
				const spread = Math.hypot( now[ 0 ] - other[ 0 ], now[ 1 ] - other[ 1 ] ) / Math.hypot( last[ 0 ] - other[ 0 ], last[ 1 ] - other[ 1 ] );
				this.#zoom( this.cell * spread, ( now[ 0 ] + other[ 0 ] ) / 2, ( now[ 1 ] + other[ 1 ] ) / 2 );
			}
			pointers.set( event.pointerId, now );
		} );
		this.board.addEventListener( 'pointerup', end );
		this.board.addEventListener( 'pointercancel', end );
		this.board.addEventListener( 'wheel', ( event ) => {
			// The page does not scroll under the table. While a domino is dragged the wheel turns that domino.
			event.preventDefault();
			if ( ! this.drag ) {
				this.#zoom( this.cell * ( event.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM ), event.clientX, event.clientY );
			}
		}, { passive: false } );
	}

	/** Whether an element on the felt lies in the table's window, all of it. */
	#isSeen( element ) {
		const left = this.surface.offsetLeft + element.offsetLeft - this.board.scrollLeft;
		const top = this.surface.offsetTop + element.offsetTop - this.board.scrollTop;
		return left >= 0 && top >= 0 && left + element.offsetWidth <= this.board.clientWidth && top + element.offsetHeight <= this.board.clientHeight;
	}

	/** Scrolls the table (not the page) just far enough to show this element with some felt around it. */
	#reveal( element ) {
		const margin = element.offsetHeight;
		for ( const [ scroll, offset, size, client ] of [ [ 'scrollLeft', 'offsetLeft', 'offsetWidth', 'clientWidth' ], [ 'scrollTop', 'offsetTop', 'offsetHeight', 'clientHeight' ] ] ) {
			const start = element[ offset ] - margin;
			const end = element[ offset ] + element[ size ] + margin;
			this.board[ scroll ] = Math.min( Math.max( this.board[ scroll ], end - this.board[ client ] ), start );
		}
	}

	/** The pile as stacks of five dominoes, seen from the side. */
	#renderPile( count ) {
		const pile = this.#find( 'pile' );
		pile.setAttribute( 'aria-label', `Pile: ${ count } dominoes` );
		pile.replaceChildren( ...Array.from( { length: Math.ceil( count / STACK ) }, ( _, index ) => {
			const stack = Object.assign( document.createElement( 'span' ), { className: 'dominoes__stack' } );
			stack.append( ...Array.from( { length: Math.min( STACK, count - index * STACK ) }, ( _unused, level ) => {
				const brick = document.createElement( 'i' );
				brick.style.setProperty( '--level', String( level ) );
				return brick;
			} ) );
			return stack;
		} ) );
		this.#find( 'count' ).textContent = this.game.round ? `Pile: ${ count }` : '';
	}

	#dir( tile ) {
		return this.turned.get( tile.join( '-' ) ) ?? HAND_DIR;
	}

	/** A domino in the direction its player holds it. */
	#heldElement( tile ) {
		const { upright, values } = lying( { tile, x: 0, y: 0, dir: this.#dir( tile ) } );
		return dominoElement( values, upright );
	}

	/** A domino of the player's hand: a button when it can be played now. */
	#handTile( tile ) {
		const playable = this.game.round.moves.some( ( move ) => move.tile[ 0 ] === tile[ 0 ] && move.tile[ 1 ] === tile[ 1 ] );
		const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'dominoes__tile', disabled: ! playable } );
		button.append( this.#heldElement( tile ) );
		button.addEventListener( 'click', () => {
			if ( ! this.dragged ) {
				this.#turn( tile, button );
			}
			this.dragged = false;
		} );
		button.addEventListener( 'pointerdown', ( event ) => this.#grab( event, tile, button ) );
		button.addEventListener( 'keydown', ( event ) => this.#key( event, tile, button ) );
		button.addEventListener( 'blur', () => this.#showGhost( null ) );
		return button;
	}

	/** Turns a domino of the hand by a quarter, also while it is dragged or shown on the table. */
	#turn( tile, button ) {
		this.turned.set( tile.join( '-' ), ( this.#dir( tile ) + 1 ) % 4 );
		button.replaceChildren( this.#heldElement( tile ) );
		if ( this.drag ) {
			this.drag.floating.replaceChildren( ...this.#heldElement( tile ).childNodes );
			this.drag.floating.classList.toggle( 'domino--upright', this.#dir( tile ) % 2 === 1 );
		}
		if ( this.ghost ) {
			this.#showGhost( { ...this.ghost, dir: this.#dir( tile ) } );
		}
	}

	/** Starts dragging a domino of the hand; without a real move of the pointer it stays a tap. */
	#grab( event, tile, button ) {
		if ( event.button !== 0 || this.drag ) {
			return;
		}
		this.dragged = false;
		const start = [ event.clientX, event.clientY ];
		const lift = event.pointerType === 'touch' ? TOUCH_LIFT_PX : 0;
		const move = ( moved ) => {
			if ( ! this.drag && Math.hypot( moved.clientX - start[ 0 ], moved.clientY - start[ 1 ] ) < DRAG_START_PX ) {
				return;
			}
			if ( ! this.drag ) {
				const floating = this.#heldElement( tile );
				floating.classList.add( 'domino--floating' );
				this.root.append( floating );
				// places: where it fits on this table; end, turns: the end it is drawn to, and how often it was turned there.
				this.drag = { tile, floating, places: placements( this.game.round, tile ), end: null, turns: 0 };
				this.dragged = true;
			}
			this.drag.pointer = [ moved.clientX, moved.clientY - lift ];
			this.drag.floating.style.left = `${ moved.clientX }px`;
			this.drag.floating.style.top = `${ moved.clientY - lift }px`;
			this.#hover();
		};
		// R and the mouse wheel turn the domino in the air: at an open end to its next place there, else as it is held.
		const turn = ( pressed ) => {
			if ( this.drag && ( pressed.type === 'wheel' || pressed.key.toLowerCase() === 'r' ) ) {
				if ( this.drag.end === null ) {
					this.#turn( tile, button );
				} else {
					this.drag.turns++;
				}
				this.#hover();
			}
		};
		const end = ( ended ) => {
			button.removeEventListener( 'pointermove', move );
			button.removeEventListener( 'pointerup', end );
			button.removeEventListener( 'pointercancel', end );
			document.removeEventListener( 'keydown', turn );
			document.removeEventListener( 'wheel', turn );
			const ghost = ended.type === 'pointerup' && this.drag ? this.ghost : null;
			this.#release();
			if ( ghost ) {
				this.#drop( ghost );
			}
		};
		// Captured: the domino keeps following the pointer outside of its button.
		button.setPointerCapture( event.pointerId );
		button.addEventListener( 'pointermove', move );
		button.addEventListener( 'pointerup', end );
		button.addEventListener( 'pointercancel', end );
		document.addEventListener( 'keydown', turn );
		document.addEventListener( 'wheel', turn, { passive: true } );
	}

	/** Ends a drag without playing, and shows the game that arrived meanwhile. */
	#release() {
		this.drag?.floating.remove();
		this.drag = null;
		this.#showGhost( null );
		if ( this.pending ) {
			const game = this.pending;
			this.pending = null;
			this.#render( game );
		}
	}

	/**
	 * Shows where the dragged domino would land, when the pointer is over the table. The first domino lies on the
	 * cells under its middle, as it is held. Later ones are drawn to the nearest place where they fit and turned as
	 * that place needs; far from every place nothing is shown, and nothing is played.
	 */
	#hover() {
		const { tile, pointer, places, floating } = this.drag;
		const { inside, cells: at } = this.#onTable( ...pointer );
		if ( ! inside ) {
			floating.classList.remove( 'is-snapped' );
			this.drag.end = null;
			this.#showGhost( null );
			return;
		}
		if ( ! this.game.round.table.length ) {
			const dir = this.#dir( tile );
			const [ x, y ] = cellUnder( ...at, dir );
			this.#showGhost( { tile, x, y, dir } );
			return;
		}
		let drawn = snap( places, ...at, this.drag.turns );
		if ( ( drawn?.place.end ?? null ) !== this.drag.end ) {
			// At another end the turning starts again.
			this.drag.end = drawn?.place.end ?? null;
			this.drag.turns = 0;
			drawn = snap( places, ...at );
		}
		// The domino in the air stays as it was held; the one on the table shows how it will lie.
		floating.classList.toggle( 'is-snapped', drawn !== null );
		this.#showGhost( drawn && { tile, ...drawn.place }, drawn?.others );
	}

	/**
	 * Draws (or with null removes) a see-through domino on the table: green where it may lie, red where not, and
	 * around it the outlines of the other places it could take at that end.
	 */
	#showGhost( ghost, others = [] ) {
		this.surface.querySelectorAll( '.domino--ghost, .dominoes__slot' ).forEach( ( element ) => element.remove() );
		this.ghost = ghost && { ...ghost, ok: fits( this.game.round, ghost.tile, ghost.x, ghost.y, ghost.dir ) };
		if ( this.ghost ) {
			this.surface.append( ...others.map( ( place ) => {
				const { x, y, upright } = lying( { tile: ghost.tile, ...place } );
				const slot = Object.assign( document.createElement( 'span' ), { className: 'dominoes__slot' } );
				slot.classList.toggle( 'dominoes__slot--upright', upright );
				return DominoesApp.#onCell( slot, x, y );
			} ) );
			const element = DominoesApp.#lyingElement( this.ghost );
			element.classList.add( 'domino--ghost' );
			element.classList.toggle( 'is-bad', ! this.ghost.ok );
			this.surface.append( element );
		}
		return this.ghost;
	}

	#drop( ghost ) {
		if ( ! ghost.ok ) {
			this.#status( 'A domino lies on free cells, with its matching number next to an open end.' );
			return;
		}
		this.#guard( () => this.#act( 'play', ghost.tile, [ ghost.x, ghost.y, ghost.dir ] ) );
	}

	/** The keyboard's way to play: R turns the domino, the arrows move it over the table, Enter puts it down. */
	#key( event, tile, button ) {
		if ( this.drag ) {
			return; // while a domino is dragged, R belongs to the drag
		}
		const round = this.game.round;
		const step = ARROWS[ event.key ];
		if ( event.key.toLowerCase() === 'r' ) {
			this.#turn( tile, button );
		} else if ( step ) {
			// It starts beside the line of dominoes, or in the middle of an empty table.
			const from = this.ghost ?? { x: ( round.ends[ 1 ]?.x ?? Math.floor( round.cols / 2 ) ) - step[ 0 ], y: ( round.ends[ 1 ]?.y ?? Math.floor( round.rows / 2 ) ) - step[ 1 ] };
			const x = Math.min( Math.max( from.x + step[ 0 ], 0 ), round.cols - 1 );
			const y = Math.min( Math.max( from.y + step[ 1 ], 0 ), round.rows - 1 );
			this.#showGhost( { tile, x, y, dir: this.#dir( tile ) } );
			this.#reveal( this.surface.querySelector( '.domino--ghost' ) );
		} else if ( event.key === 'Enter' && this.ghost ) {
			this.#drop( this.ghost );
		} else {
			return;
		}
		// Not the page's scrolling, and not the click that Enter makes on a button.
		event.preventDefault();
	}
}
