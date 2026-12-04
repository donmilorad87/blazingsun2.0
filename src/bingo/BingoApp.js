import { AccountApi } from '../account/AccountApi.js';

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel" aria-labelledby="bingo-login-title" data-view="auth" hidden>
		<h2 id="bingo-login-title">Log in to play</h2>
		<p>Bingo is played with the play credits of your Blazing Sun account. New accounts get credits to start with.</p>
		<div class="chat__actions">
			<a class="chat__button chat__button--primary" href="/login/?next=/games/bingo/">Log in</a>
				<a class="chat__button" href="/register/?next=/games/bingo/">Register</a>
		</div>
	</section>
	<div class="bingo__game" data-view="game" hidden>
		<section class="chat__panel" aria-labelledby="bingo-player-title">
			<header class="chat__room-header">
				<h2 id="bingo-player-title">Hello, <span data-username></span></h2>
				<p class="bingo__credits">Credits: <strong data-credits></strong></p>
			</header>
			<div class="chat__actions">
				<a class="chat__button" href="/profile/#wallet">Add credits</a>
			</div>
		</section>
		<section class="chat__panel" aria-labelledby="bingo-ticket-title">
			<h2 id="bingo-ticket-title">New ticket</h2>
			<p data-rules></p>
			<div class="bingo__numbers" role="group" aria-label="Numbers" data-numbers></div>
			<form class="chat__form chat__form--send" data-form="ticket">
				<label>Stake (credits) <input type="number" name="stake" min="1" step="1" value="100" required inputmode="numeric"></label>
				<button class="chat__button" type="submit">Add ticket</button>
			</form>
			<ul class="bingo__tickets" aria-label="Your tickets" data-tickets></ul>
			<button class="chat__button chat__button--primary" type="button" data-draw disabled>Start the draw</button>
		</section>
		<section class="chat__panel" aria-labelledby="bingo-result-title" data-result hidden>
			<h2 id="bingo-result-title">The draw</h2>
			<ol class="bingo__balls" aria-label="Drawn numbers" data-balls></ol>
			<ul class="bingo__tickets" aria-label="Results" data-results></ul>
			<p data-summary></p>
		</section>
		<section class="chat__panel" aria-labelledby="bingo-odds-title">
			<h2 id="bingo-odds-title">Odds</h2>
			<table class="bingo__odds">
				<thead><tr><th scope="col">Numbers on the ticket</th><th scope="col">A winning ticket pays stake ×</th></tr></thead>
				<tbody data-odds></tbody>
			</table>
		</section>
	</div>
`;

/**
 * The bingo page: the logged-in Blazing Sun account builds up to five tickets, stakes play credits and starts the draw.
 * The server decides everything (rules, draw, winnings, balance); this class only shows it.
 */
export class BingoApp {
	constructor( root, api = new AccountApi() ) {
		this.root = root;
		this.api = api;
		this.rules = null;
		this.picks = new Set();
		this.tickets = [];
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.#form( 'ticket', ( form ) => this.#addTicket( form ) );
		this.#find( 'draw' ).addEventListener( 'click', () => this.#guard( () => this.#draw() ) );
		await this.#guard( () => this.#load() );
	}

	static #format( amount ) {
		return amount.toLocaleString( 'en-US' );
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
			console.warn( '[BingoApp]', error );
			this.#status( error.message || 'Something went wrong' );
			if ( error.status === 401 && this.rules ) {
				this.#show( 'auth' ); // the session expired
			}
		} finally {
			buttons.forEach( ( button ) => ( button.disabled = false ) );
		}
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	#show( view ) {
		this.root.querySelectorAll( '[data-view]' ).forEach( ( section ) => ( section.hidden = section.dataset.view !== view ) );
	}

	async #load() {
		const { user, rules } = await this.api.bingoSession();
		this.rules = rules;
		this.#renderRules();
		if ( user ) {
			this.#showGame( user );
		} else {
			this.#show( 'auth' );
		}
	}

	#renderRules() {
		const { numbers, drawn, maxPicks, maxTickets, oddsHundredths } = this.rules;
		this.#find( 'rules' ).textContent = `Pick 1 to ${ maxPicks } numbers and set a stake, up to ${ maxTickets } tickets per draw. ${ drawn } of the ${ numbers } numbers are drawn; a ticket wins when all of its numbers are among them.`;
		this.#find( 'numbers' ).replaceChildren( ...Array.from( { length: numbers }, ( _, index ) => {
			const button = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'bingo__number', textContent: String( index + 1 ) } );
			button.setAttribute( 'aria-pressed', 'false' );
			button.addEventListener( 'click', () => this.#togglePick( index + 1, button ) );
			return button;
		} ) );
		this.#find( 'odds' ).replaceChildren( ...oddsHundredths.map( ( odds, index ) => {
			const row = document.createElement( 'tr' );
			row.append(
				Object.assign( document.createElement( 'td' ), { textContent: String( index + 1 ) } ),
				Object.assign( document.createElement( 'td' ), { textContent: ( odds / 100 ).toFixed( 2 ) } ),
			);
			return row;
		} ) );
	}

	#showGame( { username, credits } ) {
		this.#find( 'username' ).textContent = username;
		this.#showCredits( credits );
		this.#find( 'result' ).hidden = true;
		this.#clearPicks();
		this.#renderTickets();
		this.#show( 'game' );
	}

	#showCredits( credits ) {
		this.#find( 'credits' ).textContent = BingoApp.#format( credits );
	}

	#togglePick( number, button ) {
		if ( ! this.picks.has( number ) && this.picks.size >= this.rules.maxPicks ) {
			this.#status( `A ticket has at most ${ this.rules.maxPicks } numbers.` );
			return;
		}
		this.#status( '' );
		const picked = ! this.picks.delete( number );
		if ( picked ) {
			this.picks.add( number );
		}
		button.setAttribute( 'aria-pressed', String( picked ) );
	}

	#clearPicks() {
		this.picks.clear();
		this.#find( 'numbers' ).querySelectorAll( '[aria-pressed="true"]' ).forEach( ( button ) => button.setAttribute( 'aria-pressed', 'false' ) );
	}

	#addTicket( form ) {
		const stake = Number( form.stake.value );
		if ( this.picks.size === 0 ) {
			throw new Error( 'Pick at least one number first' );
		}
		if ( ! Number.isSafeInteger( stake ) || stake < 1 || stake > this.rules.maxStake ) {
			throw new Error( 'The stake is a whole number of credits, at least 1' );
		}
		if ( this.tickets.length >= this.rules.maxTickets ) {
			throw new Error( `You can play at most ${ this.rules.maxTickets } tickets per draw` );
		}
		this.tickets.push( { numbers: [ ...this.picks ].sort( ( a, b ) => a - b ), stake } );
		this.#clearPicks();
		this.#renderTickets();
	}

	#odds( ticket ) {
		return this.rules.oddsHundredths[ ticket.numbers.length - 1 ];
	}

	#renderTickets() {
		this.#find( 'tickets' ).replaceChildren( ...this.tickets.map( ( ticket, index ) => {
			const possible = Math.floor( ticket.stake * this.#odds( ticket ) / 100 );
			const item = Object.assign( document.createElement( 'li' ), { className: 'bingo__ticket' } );
			const text = `Ticket ${ index + 1 }: ${ ticket.numbers.join( ', ' ) } · stake ${ BingoApp.#format( ticket.stake ) } · odds ${ ( this.#odds( ticket ) / 100 ).toFixed( 2 ) } · can win ${ BingoApp.#format( possible ) }`;
			const remove = Object.assign( document.createElement( 'button' ), { type: 'button', className: 'chat__button', textContent: 'Remove' } );
			remove.setAttribute( 'aria-label', `Remove ticket ${ index + 1 }` );
			remove.addEventListener( 'click', () => {
				this.tickets.splice( index, 1 );
				this.#renderTickets();
			} );
			item.append( Object.assign( document.createElement( 'span' ), { textContent: text } ), remove );
			return item;
		} ) );
		this.#find( 'draw' ).disabled = this.tickets.length === 0;
	}

	async #draw() {
		const played = this.tickets;
		const { drawn, tickets: results, credits } = await this.api.playBingo( played );
		const hit = new Set( drawn );
		this.#find( 'balls' ).replaceChildren( ...drawn.map( ( number, index ) => {
			const ball = Object.assign( document.createElement( 'li' ), { className: 'bingo__ball', textContent: String( number ) } );
			ball.style.setProperty( '--order', String( index ) );
			return ball;
		} ) );
		this.#find( 'results' ).replaceChildren( ...played.map( ( ticket, index ) => {
			const { hits, win } = results[ index ];
			const item = Object.assign( document.createElement( 'li' ), { className: win > 0 ? 'bingo__ticket bingo__ticket--won' : 'bingo__ticket' } );
			const numbers = ticket.numbers.map( ( number ) => ( hit.has( number ) ? `${ number } ✓` : String( number ) ) ).join( ', ' );
			const outcome = win > 0 ? `won ${ BingoApp.#format( win ) }` : 'no win';
			item.textContent = `Ticket ${ index + 1 }: ${ numbers } · ${ hits } of ${ ticket.numbers.length } drawn · stake ${ BingoApp.#format( ticket.stake ) } · ${ outcome }`;
			return item;
		} ) );
		const staked = played.reduce( ( sum, ticket ) => sum + ticket.stake, 0 );
		const won = results.reduce( ( sum, result ) => sum + result.win, 0 );
		const summary = this.#find( 'summary' );
		summary.dataset.staked = String( staked );
		summary.dataset.won = String( won );
		summary.textContent = `You staked ${ BingoApp.#format( staked ) } credits and won ${ BingoApp.#format( won ) }.`;
		this.#find( 'result' ).hidden = false;
		this.#showCredits( credits );
		this.tickets = [];
		this.#renderTickets();
		this.#find( 'result' ).scrollIntoView( { block: 'nearest', behavior: window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ? 'instant' : 'smooth' } );
	}
}
