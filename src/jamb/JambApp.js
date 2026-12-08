import { Page } from '../js/Page.js';
import { JambApi } from './JambApi.js';
import { COLUMN_LABELS, COLUMN_NAMES, MAX_ROLLS, ROW_LABELS, ROW_NAMES, cellName, pips, rollText, sheetRows } from './JambSheet.js';

const POLL_MS = 2000;
const DICE = 6;
const DRAW = -1;

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel jamb__panel" aria-labelledby="jamb-login-title" data-view="auth" hidden>
		<h2 id="jamb-login-title">Log in to play</h2>
		<p>Jamb is played between two Blazing Sun accounts.</p>
		<div class="chat__actions">
			<a class="chat__button chat__button--primary" href="/login/?next=/games/jamb/">Log in</a>
			<a class="chat__button" href="/register/?next=/games/jamb/">Register</a>
			<a class="chat__button" href="/games/">All games</a>
		</div>
	</section>
	<div class="jamb__lobby" data-view="lobby" hidden>
		<nav class="jamb__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
		<section class="chat__panel" aria-labelledby="jamb-create-title">
			<h2 id="jamb-create-title">New game</h2>
			<p>Name a room and give it a password, then tell both to the other player.</p>
			<form class="chat__form" data-form="create">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<label class="jamb__check"><input type="checkbox" name="hand" checked> Hand column (ručna): written only with the first roll</label>
				<button class="chat__button chat__button--primary" type="submit">Create the game</button>
			</form>
		</section>
		<section class="chat__panel" aria-labelledby="jamb-join-title">
			<h2 id="jamb-join-title">Join a game</h2>
			<p>Also the way back into your game after a lost connection.</p>
			<form class="chat__form" data-form="join">
				<label>Room name <input type="text" name="room" required maxlength="40" autocomplete="off"></label>
				<label>Room password <input type="password" name="password" required maxlength="72" autocomplete="off"></label>
				<button class="chat__button chat__button--primary" type="submit">Join the game</button>
			</form>
		</section>
	</div>
	<section class="chat__panel jamb__game" aria-labelledby="jamb-room-title" data-view="table" hidden>
		<div class="jamb__side">
			<header class="chat__room-header">
				<h2 id="jamb-room-title" data-room></h2>
				<p class="jamb__score" data-score></p>
				<button class="chat__button" type="button" data-leave>Leave</button>
			</header>
			<p class="jamb__turn" data-turn></p>
			<p class="jamb__hidden" role="status" aria-live="polite" data-news></p>
			<div class="jamb__tray">
				<div class="jamb__dice" role="group" aria-label="Dice: press a die to hold it for the next roll" data-dice></div>
				<div class="jamb__controls">
					<button class="chat__button chat__button--primary" type="button" data-roll>Roll</button>
					<button class="chat__button chat__button--primary" type="button" data-rematch hidden>Rematch</button>
				</div>
			</div>
			<div class="jamb__switch" role="group" aria-label="Sheet shown">
				<button class="chat__button" type="button" aria-pressed="true" data-show="you">Your sheet</button>
				<button class="chat__button" type="button" aria-pressed="false" data-show="other">Other sheet</button>
			</div>
		</div>
		<div class="jamb__sheets" data-sheets data-shown="you">
			<section class="jamb__sheet" aria-labelledby="jamb-sheet-you" data-sheet="you">
				<h3 id="jamb-sheet-you" data-sheet-title></h3>
				<div class="jamb__scroll" data-table></div>
			</section>
			<section class="jamb__sheet" aria-labelledby="jamb-sheet-other" data-sheet="other">
				<h3 id="jamb-sheet-other" data-sheet-title></h3>
				<div class="jamb__scroll" data-table></div>
			</section>
		</div>
		<details class="jamb__rules">
			<summary>Rules</summary>
			<p>Six dice, the best five count. Roll up to three times; between rolls press dice to hold them. Every turn you write exactly one cell; a row you did not make is written as 0.</p>
			<p>↓ is filled from the top down, ↑ from the bottom up, Free in any order. Ann.: right after the first roll press a row of that column to announce it, then you must write there. Hand: only with the first roll.</p>
			<p>1–6 count that number; 60 or more in them adds 30. Max and Min are the sum of the dice; the middle sum is (Max − Min) × ones. Kenta (1–5 or 2–6) 66, 56 or 46 on the first, second or third roll; Triling 3 × number + 20; Ful sum + 30; Poker 4 × number + 40; Jamb 5 × number + 50.</p>
		</details>
	</section>
`;

/**
 * The Jamb page: one account creates a room with a password, another joins it, and the two play. The server rolls
 * the dice and decides everything (whose turn it is, which cells may be written and what they score); this class
 * shows the game it is given and asks for it again every two seconds, which is also how the server knows the player
 * is still there. Modelled on the dominoes page (src/dominoes/DominoesApp.js).
 */
export class JambApp {
	constructor( root, api = new JambApi() ) {
		this.root = root;
		this.api = api;
		this.room = null;
		this.game = null;
		this.shown = '';
		this.timer = 0;
		// Counts the player's own actions: the answer to a question asked before one is out of date.
		this.actions = 0;
		this.offline = false;
		// The open connection on which the server sends the game as it changes, and whether it is open now.
		this.events = null;
		this.live = false;
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.dice = Array.from( { length: DICE }, ( _, index ) => this.#die( index ) );
		this.#find( 'dice' ).append( ...this.dice );
		this.#form( 'create', ( form ) => this.#enter( form.room.value.trim(), form.password.value, form.hand.checked ) );
		this.#form( 'join', ( form ) => this.#enter( form.room.value.trim(), form.password.value ) );
		this.#find( 'leave' ).addEventListener( 'click', () => this.#leave( '' ) );
		this.#find( 'roll' ).addEventListener( 'click', () => this.#guard( () => this.#act( 'roll' ) ) );
		this.#find( 'rematch' ).addEventListener( 'click', () => this.#guard( () => this.#act( 'rematch' ) ) );
		this.root.querySelectorAll( '[data-show]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.#showSheet( button.dataset.show ) ) );
		document.addEventListener( Page.LEAVING, () => this.#stop(), { once: true } );
		await this.#guard( () => this.#open() );
	}

	/** The room named in the address (/games/jamb/{room}/), or '' on the page of the game itself. */
	static #roomInAddress() {
		try {
			return decodeURIComponent( window.location.pathname.match( /\/games\/jamb\/([^/]+)\/?$/ )?.[ 1 ] ?? '' );
		} catch ( error ) {
			console.warn( '[JambApp] the room name in the address is not readable', error );
			return '';
		}
	}

	/** Shows the room's name in the address bar ('' for none), so the address of a game can be passed on and reloaded. */
	static #address( room ) {
		const game = window.location.pathname.replace( /(\/games\/jamb)(\/.*)?$/, '$1/' );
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
		const room = JambApp.#roomInAddress();
		this.root.querySelectorAll( 'input[name="room"]' ).forEach( ( input ) => ( input.value = room ) );
		try {
			if ( room ) {
				this.#sit( room, await this.api.state( room ) );
				return;
			}
		} catch ( error ) {
			// Not a player of this room (yet), or no such room (yet): the lobby is where to join or create it.
			console.warn( '[JambApp] not at the table of the room in the address', error );
		}
		this.#show( 'lobby' );
	}

	#find( name, within = this.root ) {
		return within.querySelector( `[data-${ name }]` );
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
			console.warn( '[JambApp]', error );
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

	async #enter( room, password, hand = null ) {
		this.#sit( room, await this.api.enter( room, password, hand ) );
	}

	/** Shows the table of a room this account plays in. */
	#sit( room, view ) {
		this.room = room;
		JambApp.#address( room );
		this.root.querySelectorAll( 'input[type="password"]' ).forEach( ( input ) => ( input.value = '' ) );
		this.#find( 'room' ).textContent = room;
		this.#show( 'table' );
		this.#render( view );
		this.#schedule();
		this.#listen( room );
	}

	/** Hears of every change at once; whenever that connection is not open, asking every two seconds goes on. */
	#listen( room ) {
		this.events = this.api.events( room );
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
		JambApp.#address( '' );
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
			this.#schedule();
			return;
		}
		try {
			const view = await this.api.state( room );
			if ( this.room === room && this.actions === actions ) {
				this.#render( view );
			}
			if ( this.offline ) {
				this.offline = false;
				this.#status( '' );
			}
		} catch ( error ) {
			console.warn( '[JambApp] could not ask for the game', error );
			// Without an HTTP status the network is down: keep asking, the game waits on the server.
			this.offline = ! error.status;
			this.#failed( this.offline ? new Error( 'No connection to the server. Trying again…' ) : error );
		}
		if ( this.room === room ) {
			this.#schedule();
		}
	}

	async #act( action, details = {} ) {
		this.actions++;
		this.#render( await this.api.act( this.room, action, details ) );
	}

	/** Shows the game, unless it is the one already shown (most answers to the two-second question are). */
	#render( view ) {
		const json = JSON.stringify( view );
		if ( json === this.shown ) {
			return;
		}
		const before = this.game;
		this.shown = json;
		this.game = view;
		const { game, players, you, wins } = view;
		const other = players[ 1 - you ]?.name ?? '…';
		const totals = game ? [ game.sums[ you ].total, game.sums[ 1 - you ].total ] : [ 0, 0 ];
		this.#find( 'score' ).textContent = `${ players[ you ].name } ${ totals[ 0 ] } : ${ totals[ 1 ] } ${ other } · games won ${ wins[ you ] } : ${ wins[ 1 - you ] }`;
		this.#find( 'turn' ).textContent = this.#turnText( other );
		this.#find( 'show="other"' ).textContent = `${ other }’s sheet`;
		this.#news( before?.game, view, other );
		this.#renderDice( game, before?.game );
		const roll = this.#find( 'roll' );
		roll.disabled = ! game?.canRoll;
		roll.textContent = `Roll (${ MAX_ROLLS - ( game?.rolls ?? 0 ) } left)`;
		this.#find( 'rematch' ).hidden = game?.winner === null || ! game || view.paused;
		this.#renderSheet( 'you', you, 'Your sheet', true );
		this.#renderSheet( 'other', 1 - you, `${ other }’s sheet`, false );
	}

	#turnText( other ) {
		const { game, you, paused } = this.game;
		if ( ! game ) {
			return 'Waiting for the other player. Tell them the room name and the password.';
		}
		if ( paused ) {
			return `${ other } lost the connection. The game waits until they join the room again.`;
		}
		const mine = game.sums[ you ].total;
		const theirs = game.sums[ 1 - you ].total;
		if ( game.winner === DRAW ) {
			return `Both sheets are full: a draw, ${ mine } each.`;
		}
		if ( game.winner !== null ) {
			return game.winner === you ? `You win, ${ mine } to ${ theirs }!` : `${ other } wins, ${ theirs } to ${ mine }.`;
		}
		const announced = game.announced ? ROW_NAMES[ game.announced ] : '';
		if ( game.turn !== you ) {
			return `${ other } is playing.${ announced ? ` They announced ${ announced }.` : '' }`;
		}
		if ( game.rolls === 0 ) {
			return 'Your turn: roll the dice.';
		}
		if ( announced ) {
			return `You announced ${ announced }: write it in the announce column.`;
		}
		if ( Object.keys( game.previews ).length === 0 ) {
			return 'Only announce cells are left: press a row of the announce column to announce it.';
		}
		const hint = game.canRoll ? 'Press dice to hold them and roll again, or write one cell' : 'Write one cell';
		return `${ hint }${ game.announce.length ? ', or press a row of the announce column to announce it' : '' }.`;
	}

	/** Tells screen readers what changed: a roll, an announcement or a written cell. Not on the first view. */
	#news( before, view, other ) {
		const { game, you } = view;
		if ( ! before || ! game ) {
			return;
		}
		const name = ( seat ) => ( seat === you ? 'You' : other );
		let text = '';
		if ( game.last && JSON.stringify( game.last ) !== JSON.stringify( before.last ) ) {
			text = `${ name( game.last.player ) } wrote ${ game.last.score } in ${ cellName( game.last.column, game.last.row ) }.`;
		} else if ( game.rolled > before.rolled ) {
			text = `${ name( game.turn ) }: ${ rollText( game.dice, game.rolls ) }`;
		} else if ( game.announced && game.announced !== before.announced ) {
			text = `${ name( game.turn ) } announced ${ ROW_NAMES[ game.announced ] }.`;
		}
		if ( text ) {
			this.#find( 'news' ).textContent = text;
		}
	}

	/** One die: a button that holds it for the next roll. */
	#die( index ) {
		const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'jamb__die', disabled: true } );
		button.append( ...Array.from( { length: 9 }, () => document.createElement( 'i' ) ) );
		button.addEventListener( 'click', () => {
			const held = [ ...this.game.game.held ];
			held[ index ] = ! held[ index ];
			this.#guard( () => this.#act( 'hold', { held } ) );
		} );
		button.addEventListener( 'animationend', () => button.classList.remove( 'is-rolling' ) );
		return button;
	}

	#renderDice( game, before ) {
		const mine = game && ! this.game.paused && game.turn === this.game.you && game.winner === null;
		const holdable = mine && game.rolls > 0 && game.rolls < MAX_ROLLS;
		const rolled = before && game && game.rolled > before.rolled;
		this.dice.forEach( ( button, index ) => {
			const value = game?.dice[ index ] ?? 0;
			const held = Boolean( game?.held[ index ] );
			pips( value ).forEach( ( on, place ) => button.children[ place ].classList.toggle( 'is-on', on ) );
			button.disabled = ! holdable;
			button.setAttribute( 'aria-pressed', String( held ) );
			button.setAttribute( 'aria-label', value ? `Die ${ index + 1 }: ${ value }${ held ? ', held' : '' }` : `Die ${ index + 1 }: not rolled` );
			button.classList.toggle( 'is-blank', value === 0 );
			if ( rolled && ! held ) {
				// Restarted: the class is still there when the same die rolls again before its animation ended.
				button.classList.remove( 'is-rolling' );
				void button.offsetWidth;
				button.classList.add( 'is-rolling' );
			}
		} );
	}

	/** On phones one sheet is seen at a time; these buttons choose which. */
	#showSheet( which ) {
		this.#find( 'sheets' ).dataset.shown = which;
		this.root.querySelectorAll( '[data-show]' ).forEach( ( button ) => button.setAttribute( 'aria-pressed', String( button.dataset.show === which ) ) );
	}

	#renderSheet( which, seat, title, editable ) {
		const section = this.#find( `sheet="${ which }"` );
		const game = this.game.game;
		this.#find( 'sheet-title', section ).textContent = game ? `${ title } · ${ game.sums[ seat ].total }` : title;
		const holder = this.#find( 'table', section );
		holder.replaceChildren( ...( game ? [ this.#table( game, seat, title, editable ) ] : [] ) );
		section.classList.toggle( 'is-turn', Boolean( game ) && game.winner === null && game.turn === seat );
	}

	#table( game, seat, title, editable ) {
		const table = Object.assign( document.createElement( 'table' ), { className: 'jamb__table' } );
		table.createCaption().textContent = title;
		table.caption.className = 'jamb__hidden';
		const head = table.createTHead().insertRow();
		head.append( JambApp.#heading( 'col', 'Row', '' ) );
		game.columns.forEach( ( column ) => head.append( JambApp.#heading( 'col', COLUMN_NAMES[ column ], COLUMN_LABELS[ column ] ) ) );
		const body = table.createTBody();
		for ( const row of sheetRows( game, seat, editable ) ) {
			const line = body.insertRow();
			line.className = row.sum ? 'jamb__row jamb__row--sum' : 'jamb__row';
			line.append( JambApp.#heading( 'row', ROW_NAMES[ row.key ], ROW_LABELS[ row.key ] ) );
			row.cells.forEach( ( cell ) => line.append( this.#cell( cell, row.key ) ) );
		}
		return table;
	}

	/** A heading cell: its short label is seen, its full name is what screen readers say. */
	static #heading( scope, name, label ) {
		const heading = Object.assign( document.createElement( 'th' ), { scope } );
		if ( label === '' || label === name ) {
			heading.append( Object.assign( document.createElement( 'span' ), { className: label === '' ? 'jamb__hidden' : '', textContent: name } ) );
			return heading;
		}
		heading.append( Object.assign( document.createElement( 'abbr' ), { title: name, textContent: label } ) );
		heading.setAttribute( 'aria-label', name );
		return heading;
	}

	#cell( cell, row ) {
		const td = document.createElement( 'td' );
		td.classList.toggle( 'is-bonus', Boolean( cell.bonus ) );
		td.classList.toggle( 'is-announced', Boolean( cell.announced ) );
		if ( ! cell.action ) {
			td.textContent = cell.text;
			return td;
		}
		const write = cell.action === 'write';
		const label = write ? `Write ${ cell.text } in ${ cellName( cell.column, row ) }` : `Announce ${ ROW_NAMES[ row ] }`;
		const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: `jamb__cell jamb__cell--${ cell.action }`, textContent: write ? cell.text : '•', title: label } );
		button.setAttribute( 'aria-label', label );
		button.addEventListener( 'click', () => this.#guard( () => this.#act( cell.action, { column: cell.column, row } ) ) );
		td.append( button );
		return td;
	}
}
