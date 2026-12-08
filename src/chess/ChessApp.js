import { Page } from '../js/Page.js';
import { ChessApi } from './ChessApi.js';
import { SPRITE, pieceSvg } from './ChessPieces.js';
import { kingSquare, moveRows, movesBetween, pieceName, squareName, takenBy, targetsFrom, viewOrder } from './ChessBoard.js';

const POLL_MS = 2000;
const COLOURS = { w: 'White', b: 'Black' };
const PROMOTIONS = [ [ 'q', 'Queen' ], [ 'r', 'Rook' ], [ 'b', 'Bishop' ], [ 'n', 'Knight' ] ];
/** How a game that ended in a draw ended. */
const DRAWS = {
	stalemate: 'Stalemate: the game is a draw.',
	agreement: 'Draw agreed.',
	fifty: 'Fifty moves without a capture or a pawn move: the game is a draw.',
	repetition: 'The same position for the third time: the game is a draw.',
	material: 'Neither side can checkmate any more: the game is a draw.',
};
/** Arrow key => the step on the board as it is drawn: [ column, row ]. */
const ARROWS = { ArrowRight: [ 1, 0 ], ArrowLeft: [ -1, 0 ], ArrowDown: [ 0, 1 ], ArrowUp: [ 0, -1 ] };

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel" aria-labelledby="chess-login-title" data-view="auth" hidden>
		<h2 id="chess-login-title">Log in to play</h2>
		<p>Chess is played between two Blazing Sun accounts.</p>
		<div class="chat__actions">
			<a class="chat__button chat__button--primary" href="/login/?next=/games/chess/">Log in</a>
			<a class="chat__button" href="/register/?next=/games/chess/">Register</a>
			<a class="chat__button" href="/games/">All games</a>
		</div>
	</section>
	<div class="chess__lobby" data-view="lobby" hidden>
		<nav class="chess__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
		<section class="chat__panel" aria-labelledby="chess-create-title">
			<h2 id="chess-create-title">New game</h2>
			<p>Name a room and give it a password, then tell both to the other player. Who plays white is drawn by lot.</p>
			<form class="chat__form" data-form="create">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<button class="chat__button chat__button--primary" type="submit">Create the game</button>
			</form>
		</section>
		<section class="chat__panel" aria-labelledby="chess-join-title">
			<h2 id="chess-join-title">Join a game</h2>
			<p>Also the way back into your game after a lost connection.</p>
			<form class="chat__form" data-form="join">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<button class="chat__button chat__button--primary" type="submit">Join the game</button>
			</form>
		</section>
	</div>
	<section class="chat__panel chess__game" aria-labelledby="chess-room-title" data-view="table" hidden>
		<header class="chat__room-header">
			<h2 id="chess-room-title" data-room></h2>
			<button class="chat__button" type="button" data-leave>Leave</button>
		</header>
		<p class="chess__turn" role="status" aria-live="polite" data-turn></p>
		<div class="chess__play">
			<div class="chess__main">
				<p class="chess__player" data-player="them"><span class="chess__name" data-name></span><span class="chess__taken" role="img" data-taken></span></p>
				<div class="chess__board" role="group" aria-label="Chessboard" data-board></div>
				<p class="chess__player" data-player="you"><span class="chess__name" data-name></span><span class="chess__taken" role="img" data-taken></span></p>
			</div>
			<aside class="chess__side" aria-labelledby="chess-moves-title">
				<h3 class="chess__moves-title" id="chess-moves-title">Moves</h3>
				<ol class="chess__moves" data-moves></ol>
				<div class="chess__actions">
					<button class="chat__button chat__button--primary" type="button" data-act="accept" hidden>Accept the draw</button>
					<button class="chat__button" type="button" data-act="decline" hidden>Decline the draw</button>
					<button class="chat__button" type="button" data-act="offer" hidden>Offer a draw</button>
					<button class="chat__button" type="button" data-act="resign" hidden>Resign</button>
					<button class="chat__button chat__button--primary" type="button" data-act="rematch" hidden>Rematch</button>
				</div>
			</aside>
		</div>
		<div class="chess__promotion" role="dialog" aria-modal="true" aria-labelledby="chess-promotion-title" data-promotion hidden>
			<p id="chess-promotion-title">Promote the pawn to</p>
			<div class="chess__choices" data-choices></div>
			<button class="chat__button" type="button" data-cancel>Cancel</button>
		</div>
	</section>
`;

/**
 * The chess page: one account creates a room with a password, another joins it, and the two play. The server decides
 * everything (the colours, whose turn it is, which moves are allowed, how the game ended) and sends the moves this
 * player may make; this class shows the game it is given and asks for it again every two seconds (unless the server
 * sends every change on an open connection), which is also how the server knows the player is still there.
 *
 * A move is two taps (or clicks, or Enter): the piece, then one of the squares marked on the board.
 */
export class ChessApp {
	constructor( root, api = new ChessApi() ) {
		this.root = root;
		this.api = api;
		this.room = null;
		this.game = null;
		this.shown = '';
		this.timer = 0;
		// Counts the player's own actions: the answer to a question asked before one is out of date.
		this.actions = 0;
		this.offline = false;
		this.events = null;
		this.live = false;
		// The square of the piece about to move ('e2'), the side the board is drawn from, and the place (0–63, as
		// drawn) of the one square of the board that the Tab key stops at.
		this.selected = null;
		this.side = null;
		this.cursor = 0;
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE + SPRITE );
		this.board = this.#find( 'board' );
		this.squares = Array.from( { length: 64 }, ( _, index ) => this.#square( index ) );
		this.#form( 'create', ( form ) => this.#enter( form.room.value.trim(), form.password.value, true ) );
		this.#form( 'join', ( form ) => this.#enter( form.room.value.trim(), form.password.value, false ) );
		this.#find( 'leave' ).addEventListener( 'click', () => this.#leave( '' ) );
		this.root.querySelectorAll( '[data-act]' ).forEach( ( button ) => {
			button.addEventListener( 'click', () => this.#guard( () => this.#act( button.dataset.act ) ) );
		} );
		this.#find( 'cancel' ).addEventListener( 'click', () => this.#closePromotion() );
		this.#find( 'promotion' ).addEventListener( 'keydown', ( event ) => event.key === 'Escape' && this.#closePromotion() );
		this.board.addEventListener( 'keydown', ( event ) => this.#arrow( event ) );
		document.addEventListener( Page.LEAVING, () => this.#stop(), { once: true } );
		await this.#guard( () => this.#open() );
	}

	/** The room named in the address (/games/chess/{room}/), or '' on the page of the game itself. */
	static #roomInAddress() {
		try {
			return decodeURIComponent( window.location.pathname.match( /\/games\/chess\/([^/]+)\/?$/ )?.[ 1 ] ?? '' );
		} catch ( error ) {
			console.warn( '[ChessApp] the room name in the address is not readable', error );
			return '';
		}
	}

	/** Shows the room's name in the address bar ('' for none), so the address of a game can be passed on and reloaded. */
	static #address( room ) {
		const game = window.location.pathname.replace( /(\/games\/chess)(\/.*)?$/, '$1/' );
		window.history.replaceState( window.history.state, '', room ? `${ game }${ encodeURIComponent( room ) }/` : game );
	}

	/**
	 * The first view. With a room in the address, a player of that room is back at the table at once (the account
	 * is the key); anybody else gets the lobby with the room's name filled in, to join with the password.
	 */
	async #open() {
		if ( ! ( await this.api.session() ).user ) {
			// Logging in leads back to this address, room and all.
			this.root.querySelectorAll( '[data-view="auth"] a[href*="next="]' ).forEach( ( link ) => {
				link.href = link.href.replace( /next=.*$/, `next=${ encodeURIComponent( window.location.pathname ) }` );
			} );
			this.#show( 'auth' );
			return;
		}
		const room = ChessApp.#roomInAddress();
		this.root.querySelectorAll( 'input[name="room"]' ).forEach( ( input ) => ( input.value = room ) );
		try {
			if ( room ) {
				this.#sit( room, await this.api.chessState( room ) );
				return;
			}
		} catch ( error ) {
			// Not a player of this room (yet), or no such room (yet): the lobby is where to join or create it.
			console.warn( '[ChessApp] not at the table of the room in the address', error );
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
			console.warn( '[ChessApp]', error );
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
			this.#show( 'auth' );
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

	async #enter( room, password, create ) {
		this.#sit( room, await this.api.enterChess( room, password, create ) );
	}

	/** Shows the table of a room this account plays in. */
	#sit( room, game ) {
		this.room = room;
		ChessApp.#address( room );
		this.root.querySelectorAll( 'input[type="password"]' ).forEach( ( input ) => ( input.value = '' ) );
		this.#find( 'room' ).textContent = room;
		this.#show( 'table' );
		this.#render( game );
		this.#schedule();
		this.#listen( room );
	}

	/**
	 * Hears of every change at once, instead of asking every two seconds. Whenever that connection is not open
	 * (the network is gone, or the server ended it), asking goes on as before.
	 */
	#listen( room ) {
		this.events = this.api.chessEvents( room );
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
		ChessApp.#address( '' );
		this.#show( 'lobby' );
		this.#status( message );
	}

	#stop() {
		clearTimeout( this.timer );
		this.events?.close();
		this.events = null;
		this.live = false;
		this.room = null;
		this.game = null;
		this.shown = '';
		this.selected = null;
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
			const game = await this.api.chessState( room );
			if ( this.room === room && this.actions === actions ) {
				this.#render( game );
			}
			if ( this.offline ) {
				this.offline = false;
				this.#status( '' );
			}
		} catch ( error ) {
			console.warn( '[ChessApp] could not ask for the game', error );
			// Without an HTTP status the network is down: keep asking, the game waits on the server.
			this.offline = ! error.status;
			this.#failed( this.offline ? new Error( 'No connection to the server. Trying again…' ) : error );
		}
		if ( this.room === room ) {
			this.#schedule();
		}
	}

	async #act( action, move = '' ) {
		if ( action === 'resign' && ! window.confirm( 'Resign this game?' ) ) {
			return;
		}
		this.actions++;
		this.selected = null;
		this.#render( await this.api.playChess( this.room, action, move ) );
	}

	/** One square of the board: a button named for screen readers, e.g. "e4, white knight". */
	#square( index ) {
		const button = document.createElement( 'button' );
		button.type = 'button';
		const shade = ( Math.floor( index / 8 ) + index % 8 ) % 2 === 0 ? 'dark' : 'light';
		button.className = `chess__square chess__square--${ shade }`;
		button.dataset.square = squareName( index );
		button.tabIndex = -1;
		button.addEventListener( 'click', () => this.#pick( button.dataset.square ) );
		return button;
	}

	/** Draws the board from the side of `colour` (white until the game starts), its corners labelled. */
	#orient( colour ) {
		if ( this.side === colour ) {
			return;
		}
		this.side = colour;
		const order = viewOrder( colour );
		order.forEach( ( index, place ) => {
			const name = squareName( index );
			Object.assign( this.squares[ index ].dataset, { file: place >= 56 ? name[ 0 ] : '', rank: place % 8 === 0 ? name[ 1 ] : '' } );
		} );
		this.board.replaceChildren( ...order.map( ( index ) => this.squares[ index ] ) );
		this.#focusable( this.cursor );
	}

	/** Makes the square at `place` (as drawn) the one the Tab key stops at. */
	#focusable( place ) {
		this.board.children[ this.cursor ]?.setAttribute( 'tabindex', '-1' );
		this.cursor = place;
		this.board.children[ place ].tabIndex = 0;
	}

	/** The arrow keys move between the squares. */
	#arrow( event ) {
		const step = ARROWS[ event.key ];
		if ( ! step ) {
			return;
		}
		event.preventDefault();
		const column = Math.min( 7, Math.max( 0, this.cursor % 8 + step[ 0 ] ) );
		const row = Math.min( 7, Math.max( 0, Math.floor( this.cursor / 8 ) + step[ 1 ] ) );
		this.#focusable( row * 8 + column );
		this.board.children[ this.cursor ].focus();
	}

	/** A tap on a square: picks up one of the player's pieces, or moves the picked one there. */
	#pick( name ) {
		const moves = this.game?.game?.moves ?? [];
		if ( this.selected && targetsFrom( moves, this.selected ).includes( name ) ) {
			const choices = movesBetween( moves, this.selected, name );
			if ( choices.length > 1 ) {
				this.#askPromotion( choices );
				return;
			}
			this.#guard( () => this.#act( 'move', choices[ 0 ] ) );
			return;
		}
		this.selected = this.selected !== name && targetsFrom( moves, name ).length ? name : null;
		this.#renderBoard();
	}

	/** A pawn reaches the last rank: the player picks the piece it becomes. */
	#askPromotion( choices ) {
		const dialog = this.#find( 'promotion' );
		this.#find( 'choices' ).replaceChildren( ...PROMOTIONS.map( ( [ kind, label ] ) => {
			const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'chess__choice' } );
			button.setAttribute( 'aria-label', label );
			button.append( pieceSvg( this.game.colour === 'w' ? kind.toUpperCase() : kind ) );
			button.addEventListener( 'click', () => {
				this.#closePromotion();
				this.#guard( () => this.#act( 'move', choices.find( ( move ) => move.endsWith( kind ) ) ) );
			} );
			return button;
		} ) );
		dialog.hidden = false;
		dialog.querySelector( 'button' ).focus();
	}

	#closePromotion() {
		this.#find( 'promotion' ).hidden = true;
		this.board.children[ this.cursor ]?.focus();
	}

	/** Shows the game, unless it is the one already shown (most answers to the two-second question are). */
	#render( view ) {
		const json = JSON.stringify( view );
		if ( json === this.shown ) {
			return;
		}
		this.shown = json;
		this.game = view;
		const moves = view.game?.moves ?? [];
		if ( this.selected && ! targetsFrom( moves, this.selected ).length ) {
			this.selected = null;
		}
		if ( ! moves.length ) {
			this.#find( 'promotion' ).hidden = true;
		}
		this.#orient( view.colour ?? 'w' );
		this.#renderBoard();
		this.#renderPlayers();
		this.#renderMoves();
		this.#renderActions();
		this.#find( 'turn' ).textContent = this.#turnText();
	}

	#renderBoard() {
		const game = this.game?.game;
		const board = game?.board ?? '.'.repeat( 64 );
		const targets = this.selected ? targetsFrom( game.moves, this.selected ) : [];
		const check = game?.check ? kingSquare( board, game.turn ) : -1;
		this.squares.forEach( ( button, index ) => {
			const name = button.dataset.square;
			const piece = board[ index ];
			const target = targets.includes( name );
			button.replaceChildren( ...( piece === '.' ? [] : [ pieceSvg( piece ) ] ) );
			button.classList.toggle( 'chess__square--selected', name === this.selected );
			button.classList.toggle( 'chess__square--target', target );
			button.classList.toggle( 'chess__square--capture', target && piece !== '.' );
			button.classList.toggle( 'chess__square--last', game?.last?.includes( name ) ?? false );
			button.classList.toggle( 'chess__square--check', index === check );
			const parts = [ name, pieceName( piece ) || 'empty', name === this.selected ? 'selected' : '', target ? 'move here' : '', index === check ? 'in check' : '' ];
			button.setAttribute( 'aria-label', parts.filter( Boolean ).join( ', ' ) );
		} );
	}

	#renderPlayers() {
		const { players, you, game } = this.game;
		[ [ 'them', players[ 1 - you ] ], [ 'you', players[ you ] ] ].forEach( ( [ who, player ] ) => {
			const line = this.root.querySelector( `[data-player="${ who }"]` );
			const colour = player?.colour;
			const away = player && ! player.online ? ' (away)' : '';
			line.querySelector( '[data-name]' ).textContent = player ? `${ player.name }${ colour ? ` · ${ COLOURS[ colour ] }` : '' }${ away }` : 'Waiting for a player…';
			line.classList.toggle( 'chess__player--turn', Boolean( game && game.status === 'play' && game.turn === colour ) );
			const taken = colour && game ? takenBy( game.captured, colour ) : '';
			const box = line.querySelector( '[data-taken]' );
			box.replaceChildren( ...[ ...taken ].map( ( piece ) => pieceSvg( piece ) ) );
			box.setAttribute( 'aria-label', taken ? `Took: ${ [ ...taken ].map( pieceName ).join( ', ' ) }` : 'Took nothing yet' );
		} );
	}

	#renderMoves() {
		const list = this.#find( 'moves' );
		list.replaceChildren( ...moveRows( this.game.game?.san ?? [] ).map( ( [ , white, black ] ) => {
			const item = document.createElement( 'li' );
			item.append( ...[ white, black ].map( ( san ) => Object.assign( document.createElement( 'span' ), { textContent: san } ) ) );
			return item;
		} ) );
		// The newest move in sight (the list scrolls by itself on wide screens; not the page).
		list.scrollTop = list.scrollHeight;
	}

	#renderActions() {
		const { game, paused, colour } = this.game;
		const playing = Boolean( game ) && game.status === 'play' && ! paused;
		const offered = playing && game.offer !== null && game.offer !== colour;
		const show = { accept: offered, decline: offered, offer: playing && ! offered, resign: playing, rematch: Boolean( game ) && game.status !== 'play' && ! paused };
		Object.entries( show ).forEach( ( [ action, visible ] ) => ( this.root.querySelector( `[data-act="${ action }"]` ).hidden = ! visible ) );
		const offer = this.root.querySelector( '[data-act="offer"]' );
		offer.disabled = playing && game.offer === colour;
		offer.textContent = offer.disabled ? 'Draw offered' : 'Offer a draw';
	}

	#turnText() {
		const { game, paused, colour, players, you } = this.game;
		const other = players[ 1 - you ]?.name ?? '…';
		if ( ! game ) {
			return 'Waiting for the other player. Tell them the room name and the password.';
		}
		if ( game.status !== 'play' ) {
			return this.#resultText( other );
		}
		if ( paused ) {
			return `${ other } lost the connection. The game waits until they join the room again.`;
		}
		const offer = game.offer && game.offer !== colour ? `${ other } offers a draw. ` : '';
		if ( game.turn === colour ) {
			return `${ offer }Your move${ game.check ? ': you are in check!' : '.' }`;
		}
		return `${ offer }${ other } is thinking${ game.check ? ' (in check)' : '' }.`;
	}

	#resultText( other ) {
		const { game, colour } = this.game;
		const won = game.winner === colour;
		if ( game.status === 'checkmate' ) {
			return won ? 'Checkmate. You win!' : `Checkmate. ${ other } wins.`;
		}
		if ( game.status === 'resign' ) {
			return won ? `${ other } resigned. You win!` : `You resigned. ${ other } wins.`;
		}
		return DRAWS[ game.status ] ?? 'The game is over.';
	}
}
