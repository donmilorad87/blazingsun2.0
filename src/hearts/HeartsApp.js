import { Page } from '../js/Page.js';
import { PreferenceStore } from '../js/PreferenceStore.js';
import { HeartsGame, HEARTS, PLAYERS, sameCard } from './HeartsGame.js';
import { HeartsBot } from './HeartsBot.js';

const SAVE_KEY = 'hearts-game';
const BOT_MS = 650;
const TRICK_MS = 1200;
const HUMAN = 0;
const NAMES = [ 'You', 'West', 'North', 'East' ];
const SEATS = [ 'south', 'west', 'north', 'east' ];
const SYMBOLS = [ '♠', '♥', '♦', '♣' ];
const SUIT_NAMES = [ 'spades', 'hearts', 'diamonds', 'clubs' ];
const RANK_LABELS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const RANK_NAMES = { 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };
const DIRECTIONS = { 1: 'left', 3: 'right', 2: 'across' };

const label = ( card ) => RANK_LABELS[ card.rank ] ?? String( card.rank );
const spoken = ( card ) => `${ RANK_NAMES[ card.rank ] ?? card.rank } of ${ SUIT_NAMES[ card.suit ] }`;
const plural = ( count, word ) => `${ count } ${ word }${ count === 1 ? '' : 's' }`;

/** The face of a card; the accessible name lives on the element that holds it. */
const face = ( card ) => `<span class="hearts__corner" aria-hidden="true">${ label( card ) }<br>${ SYMBOLS[ card.suit ] }</span>`
	+ `<span class="hearts__pip" aria-hidden="true">${ SYMBOLS[ card.suit ] }</span>`;

const seat = ( player ) => `
	<div class="hearts__seat hearts__seat--${ SEATS[ player ] }" data-seat="${ player }">
		${ player === HUMAN ? '' : '<span class="hearts__deck" aria-hidden="true"></span>' }
		<span class="hearts__name">${ NAMES[ player ] }</span>
		<span class="hearts__info" data-info></span>
	</div>`;

const TEMPLATE = `
	<nav class="hearts__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
	<section class="hearts__game" aria-labelledby="hearts-title">
		<header class="hearts__bar">
			<h2 id="hearts-title" class="hearts__title">Hearts</h2>
			<p class="hearts__stat">Hand <strong data-hand-number>1</strong></p>
			<p class="hearts__stat">Pass <strong data-direction>left</strong></p>
			<button class="chat__button" type="button" data-new>New game</button>
		</header>
		<div class="hearts__table">
			${ seat( 2 ) }${ seat( 1 ) }
			<div class="hearts__trick" role="group" aria-label="Cards on the table" data-trick></div>
			${ seat( 3 ) }${ seat( 0 ) }
		</div>
		<p class="hearts__hint" data-hint></p>
		<p class="hearts__status" aria-live="polite" data-status></p>
		<div class="hearts__actions" data-actions></div>
		<div class="hearts__hand" role="group" aria-label="Your hand" data-cards></div>
		<section class="hearts__scores" aria-labelledby="hearts-scores">
			<h3 id="hearts-scores" class="hearts__subtitle">Scores</h3>
			<table class="hearts__table-scores" data-scores></table>
		</section>
	</section>`;

/** The Hearts page (/games/hearts/): you against three computer players, the game kept in this browser. */
export class HeartsApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.timer = 0;
		this.pausing = false; // a finished trick stays on the table for a moment
		this.chosen = []; // the cards picked to pass
		this.received = [];
		this.refocus = false;
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		const find = ( selector ) => this.root.querySelector( selector );
		this.cards = find( '[data-cards]' );
		this.trick = find( '[data-trick]' );
		this.actions = find( '[data-actions]' );
		this.status = find( '[data-status]' );
		this.hint = find( '[data-hint]' );
		this.game = HeartsGame.restore( this.readSave() ) ?? new HeartsGame();
		find( '[data-new]' ).addEventListener( 'click', () => this.newGame() );
		this.cards.addEventListener( 'click', ( event ) => this.onCard( event ) );
		this.actions.addEventListener( 'click', ( event ) => this.onAction( event ) );
		document.addEventListener( Page.LEAVING, () => clearTimeout( this.timer ), { once: true } );
		this.render();
		this.advance();
	}

	readSave() {
		const saved = this.store.read( SAVE_KEY );
		if ( saved === null ) {
			return null;
		}
		try {
			return JSON.parse( saved );
		} catch ( error ) {
			console.warn( '[Hearts] the saved game is unreadable, starting a new one', error );
			return null;
		}
	}

	newGame() {
		clearTimeout( this.timer );
		this.pausing = false;
		this.chosen = [];
		this.received = [];
		this.game = new HeartsGame();
		this.say( 'New game. Choose three cards to pass.' );
		this.render();
		this.advance();
	}

	/** Schedules the next computer move, if it is a computer's turn. */
	advance() {
		clearTimeout( this.timer );
		if ( this.game.phase === 'play' && this.game.turn !== HUMAN && ! this.pausing ) {
			this.timer = setTimeout( () => this.play( this.game.turn, HeartsBot.chooseCard( this.game, this.game.turn ) ), BOT_MS );
		}
	}

	onCard( event ) {
		const button = event.target.closest( '[data-index]' );
		if ( ! button || button.disabled ) {
			return;
		}
		const card = this.game.hands[ HUMAN ][ Number( button.dataset.index ) ];
		if ( this.game.phase === 'pass' ) {
			this.toggleChosen( card );
		} else if ( ! this.pausing && this.game.turn === HUMAN ) {
			this.refocus = true;
			this.received = [];
			this.play( HUMAN, card );
		}
	}

	toggleChosen( card ) {
		const index = this.chosen.findIndex( ( chosen ) => sameCard( chosen, card ) );
		if ( index !== -1 ) {
			this.chosen.splice( index, 1 );
		} else if ( this.chosen.length < 3 ) {
			this.chosen.push( card );
		} else {
			this.say( 'Three cards are already chosen; unselect one first.' );
		}
		this.render();
	}

	onAction( event ) {
		const action = event.target.closest( '[data-action]' )?.dataset.action;
		this.refocus = Boolean( action );
		if ( action === 'pass' && this.chosen.length === 3 ) {
			this.pass();
		} else if ( action === 'next' && this.game.phase === 'scored' ) {
			this.game.nextHand();
			this.say( `Hand ${ this.game.handNumber + 1 }.` );
			this.render();
			this.advance();
		} else if ( action === 'new' ) {
			this.newGame();
		}
	}

	/** Swaps the human's three cards with the computers' choices. */
	pass() {
		const choices = this.game.hands.map( ( hand, player ) => ( player === HUMAN ? this.chosen : HeartsBot.choosePass( hand ) ) );
		const from = ( PLAYERS - this.game.passOffset ) % PLAYERS;
		this.received = choices[ from ];
		this.chosen = [];
		this.game.pass( choices );
		this.say( `${ NAMES[ from ] } passed you the ${ this.received.map( spoken ).join( ', ' ) }.` );
		this.render();
		this.advance();
	}

	play( player, card ) {
		const broken = this.game.heartsBroken;
		const result = this.game.play( player, card );
		const lines = [ `${ NAMES[ player ] } ${ player === HUMAN ? 'play' : 'plays' } the ${ spoken( card ) }.` ];
		if ( ! broken && this.game.heartsBroken ) {
			lines.push( 'Hearts are broken.' );
		}
		if ( result.winner !== -1 ) {
			lines.push( `${ NAMES[ result.winner ] } ${ result.winner === HUMAN ? 'take' : 'takes' } the trick${ result.points ? `, ${ plural( result.points, 'point' ) }` : '' }.` );
			this.pausing = true;
			this.timer = setTimeout( () => this.endPause(), TRICK_MS );
		}
		this.say( lines.join( ' ' ) );
		this.render();
		if ( ! this.pausing ) {
			this.advance();
		}
	}

	endPause() {
		this.pausing = false;
		if ( this.game.phase === 'scored' || this.game.over ) {
			this.say( this.handSummary() );
		}
		this.render();
		this.advance();
	}

	handSummary() {
		const last = this.game.history.at( -1 );
		const moon = last.moon === -1 ? '' : `${ NAMES[ last.moon ] } shot the moon! `;
		if ( ! this.game.over ) {
			return `${ moon }Hand over: you took ${ plural( last.added[ HUMAN ], 'point' ) }.`;
		}
		const winners = this.game.winners;
		const text = winners.includes( HUMAN ) ? 'You win the game!' : `${ winners.map( ( player ) => NAMES[ player ] ).join( ' and ' ) } ${ winners.length > 1 ? 'win' : 'wins' } the game.`;
		return `${ moon }Game over. ${ text }`;
	}

	render() {
		const game = this.game;
		this.root.querySelector( '[data-hand-number]' ).textContent = String( game.handNumber + 1 );
		this.root.querySelector( '[data-direction]' ).textContent = DIRECTIONS[ game.passOffset ] ?? 'none';
		this.renderSeats();
		this.renderTrick();
		this.renderHand();
		this.renderActions();
		this.renderScores();
		this.hint.textContent = this.hintText();
		this.store.write( SAVE_KEY, JSON.stringify( game.save() ) );
		this.restoreFocus();
	}

	renderSeats() {
		this.root.querySelectorAll( '[data-seat]' ).forEach( ( element ) => {
			const player = Number( element.dataset.seat );
			const cards = this.game.hands[ player ].length;
			element.querySelector( '[data-info]' ).textContent = `${ player === HUMAN ? '' : plural( cards, 'card' ) + ' · ' }${ this.game.taken[ player ] } pts`;
			element.toggleAttribute( 'data-empty', cards === 0 );
			element.toggleAttribute( 'data-turn', this.game.phase === 'play' && ! this.pausing && this.game.turn === player );
		} );
	}

	/** The cards on the table: the trick in progress, or the finished one during the pause. */
	renderTrick() {
		const shown = this.pausing && this.game.lastTrick ? this.game.lastTrick : { cards: this.game.trick, winner: -1 };
		this.trick.innerHTML = shown.cards.map( ( { player, card } ) => `
			<span class="hearts__card hearts__card--${ SEATS[ player ] }" data-suit="${ card.suit }" role="img"
				aria-label="${ NAMES[ player ] }: ${ spoken( card ) }"${ shown.winner === player ? ' data-won' : '' }>${ face( card ) }</span>` ).join( '' );
	}

	renderHand() {
		const game = this.game;
		const passing = game.phase === 'pass';
		const myTurn = game.phase === 'play' && game.turn === HUMAN && ! this.pausing;
		const legal = myTurn ? game.legalMoves( HUMAN ) : [];
		this.cards.dataset.mode = passing ? 'pass' : ( myTurn ? 'play' : 'wait' );
		this.cards.innerHTML = game.hands[ HUMAN ].map( ( card, index ) => {
			const playable = passing || legal.some( ( c ) => sameCard( c, card ) );
			const chosen = this.chosen.some( ( c ) => sameCard( c, card ) );
			const isNew = this.received.some( ( c ) => sameCard( c, card ) );
			return `<button class="hearts__card" type="button" data-index="${ index }" data-suit="${ card.suit }"
				aria-label="${ spoken( card ) }${ isNew ? ', just received' : '' }"${ passing ? ` aria-pressed="${ chosen }"` : '' }
				${ playable ? '' : 'disabled' }${ isNew ? ' data-new' : '' }>${ face( card ) }</button>`;
		} ).join( '' );
	}

	renderActions() {
		const game = this.game;
		let html = '';
		if ( game.phase === 'pass' ) {
			const target = NAMES[ game.passTarget( HUMAN ) ];
			html = `<button class="chat__button chat__button--primary" type="button" data-action="pass"${ this.chosen.length === 3 ? '' : ' disabled' }>
				Pass ${ this.chosen.length }/3 ${ DIRECTIONS[ game.passOffset ] } to ${ target }</button>`;
		} else if ( game.phase === 'scored' && ! this.pausing ) {
			html = '<button class="chat__button chat__button--primary" type="button" data-action="next">Next hand</button>';
		} else if ( game.over && ! this.pausing ) {
			html = '<button class="chat__button chat__button--primary" type="button" data-action="new">Play again</button>';
		}
		this.actions.innerHTML = html;
	}

	renderScores() {
		const head = NAMES.map( ( name ) => `<th scope="col">${ name }</th>` ).join( '' );
		const rows = this.game.history.map( ( { added, moon }, hand ) => `<tr><th scope="row">${ hand + 1 }${ moon === -1 ? '' : ' ☾' }</th>`
			+ added.map( ( points ) => `<td>${ points }</td>` ).join( '' ) + '</tr>' ).join( '' );
		const best = this.game.history.length ? Math.min( ...this.game.scores ) : -1;
		const totals = this.game.scores.map( ( score ) => `<td${ score === best ? ' data-best' : '' }>${ score }</td>` ).join( '' );
		this.root.querySelector( '[data-scores]' ).innerHTML = `<caption class="hearts__caption">Points per hand; ☾ marks a shot moon. Lowest total wins at 100.</caption>
			<thead><tr><th scope="col">Hand</th>${ head }</tr></thead>
			<tbody>${ rows || `<tr><td colspan="${ PLAYERS + 1 }">No hands played yet.</td></tr>` }</tbody>
			<tfoot><tr><th scope="row">Total</th>${ totals }</tr></tfoot>`;
	}

	hintText() {
		const game = this.game;
		if ( game.phase === 'pass' ) {
			return `Choose three cards to pass ${ DIRECTIONS[ game.passOffset ] } to ${ NAMES[ game.passTarget( HUMAN ) ] }.`;
		}
		if ( this.pausing || game.phase !== 'play' ) {
			return '';
		}
		if ( game.turn !== HUMAN ) {
			return `${ NAMES[ game.turn ] } is playing…`;
		}
		if ( game.tricksPlayed === 0 && game.trick.length === 0 ) {
			return 'Your lead: the 2 of clubs opens the hand.';
		}
		const leadingHearts = game.trick.length === 0 && ! game.heartsBroken && game.hands[ HUMAN ].some( ( card ) => card.suit !== HEARTS );
		return `Your turn${ game.trick.length ? ': follow suit if you can' : '' }${ leadingHearts ? '; hearts are not broken yet' : '' }.`;
	}

	/** After the player acts, the focus goes back to the hand (or the next button) instead of being lost. */
	restoreFocus() {
		if ( ! this.refocus ) {
			return;
		}
		const target = this.actions.querySelector( 'button:not(:disabled)' ) ?? this.cards.querySelector( 'button:not(:disabled)' );
		if ( target ) {
			target.focus();
			this.refocus = false;
		}
	}

	say( text ) {
		this.status.textContent = text;
	}
}
