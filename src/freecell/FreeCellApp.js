import { PreferenceStore } from '../js/PreferenceStore.js';
import { FreeCellGame, MAX_DEAL } from './FreeCellGame.js';

const SAVE_KEY = 'freecell-game';
const DOUBLE_TAP_MS = 400;
const RANKS = [ '', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K' ];
const RANK_NAMES = [ '', 'Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King' ];
const SUIT_NAMES = [ 'spades', 'hearts', 'diamonds', 'clubs' ];
// U+FE0E asks for the text glyph, so phones do not swap ♥ and ♦ for emoji.
const SYMBOLS = [ '♠', '♥', '♦', '♣' ].map( ( s ) => s + '︎' );
const HINT = 'Pick a card, then where it goes. Tap a card twice to send it home or to a free cell.';

const TEMPLATE = `
	<nav class="freecell__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
	<section class="freecell__game" aria-labelledby="freecell-title">
		<header class="freecell__bar">
			<h2 id="freecell-title" class="freecell__title">FreeCell</h2>
			<p class="freecell__stat">Deal <strong data-deal>1</strong></p>
			<p class="freecell__stat">Moves <strong data-moves>0</strong></p>
			<button class="chat__button" type="button" data-undo>Undo</button>
			<button class="chat__button chat__button--primary" type="button" data-new>New game</button>
			<form class="freecell__pick" data-pick>
				<label class="freecell__label" for="freecell-deal">Deal no.</label>
				<input class="freecell__input" id="freecell-deal" type="number" inputmode="numeric" min="1" max="${ MAX_DEAL }" placeholder="Deal no." required data-pick-input>
				<button class="chat__button" type="submit">Play</button>
			</form>
		</header>
		<div class="freecell__table" data-table></div>
		<p class="freecell__status" aria-live="polite" data-status>${ HINT }</p>
	</section>`;

const cardName = ( card ) => `${ RANK_NAMES[ card.rank ] } of ${ SUIT_NAMES[ card.suit ] }`;
const samePlace = ( a, b ) => a !== null && b !== null && a.pile === b.pile && a.index === b.index && a.card === b.card;

/** The FreeCell page (/games/freecell/): every card and slot is a button; the game is kept in this browser. */
export class FreeCellApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.selected = null;
		this.lastTap = { place: null, time: 0 };
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.table = this.root.querySelector( '[data-table]' );
		this.status = this.root.querySelector( '[data-status]' );
		this.undoButton = this.root.querySelector( '[data-undo]' );
		this.game = FreeCellGame.restore( this.readSave() ) ?? new FreeCellGame( this.randomDeal() );
		this.root.querySelector( '[data-new]' ).addEventListener( 'click', () => this.newGame( this.randomDeal() ) );
		this.root.querySelector( '[data-pick]' ).addEventListener( 'submit', ( event ) => this.onPick( event ) );
		this.undoButton.addEventListener( 'click', () => this.undo() );
		this.table.addEventListener( 'click', ( event ) => this.onClick( event ) );
		this.table.addEventListener( 'keydown', ( event ) => this.onKey( event ) );
		this.render();
	}

	readSave() {
		const saved = this.store.read( SAVE_KEY );
		if ( saved === null ) {
			return null;
		}
		try {
			return JSON.parse( saved );
		} catch ( error ) {
			console.warn( '[FreeCell] the saved game is unreadable, starting a new one', error );
			return null;
		}
	}

	randomDeal() {
		return 1 + Math.floor( Math.random() * MAX_DEAL );
	}

	newGame( deal ) {
		this.game = new FreeCellGame( deal );
		this.selected = null;
		this.say( `Deal ${ deal }. ${ HINT }` );
		this.render();
	}

	onPick( event ) {
		event.preventDefault();
		const input = this.root.querySelector( '[data-pick-input]' );
		const deal = Number( input.value );
		if ( ! Number.isInteger( deal ) || deal < 1 || deal > MAX_DEAL ) {
			this.say( `Deal numbers run from 1 to ${ MAX_DEAL }.` );
			return;
		}
		input.value = '';
		this.newGame( deal );
	}

	undo() {
		if ( this.game.undo() ) {
			this.selected = null;
			this.say( 'Move undone.' );
			this.render();
		}
	}

	onKey( event ) {
		if ( event.key === 'Escape' && this.selected ) {
			this.selected = null;
			this.say( 'Selection cleared.' );
			this.render();
		}
	}

	onClick( event ) {
		const button = event.target.closest( '[data-pile]' );
		if ( ! button || this.game.won ) {
			return;
		}
		const place = { pile: button.dataset.pile, index: Number( button.dataset.index ) };
		if ( 'card' in button.dataset ) {
			place.card = Number( button.dataset.card );
		}
		const now = event.timeStamp;
		const double = samePlace( place, this.lastTap.place ) && now - this.lastTap.time < DOUBLE_TAP_MS;
		this.lastTap = { place: double ? null : place, time: now };
		if ( double ) {
			this.sendHome( place );
		} else {
			this.choose( place );
		}
	}

	sendHome( place ) {
		this.selected = null;
		if ( this.game.sendHome( place ) ) {
			this.afterMove();
		} else {
			this.say( 'That card has no free cell or foundation to go to.' );
			this.render();
		}
	}

	/** First pick selects a card (and the run below it); the second pick is where it goes. */
	choose( place ) {
		if ( samePlace( place, this.selected ) ) {
			this.selected = null;
			this.render();
			return;
		}
		if ( this.selected && this.game.move( this.selected, { pile: place.pile, index: place.index } ) ) {
			this.selected = null;
			this.afterMove();
			return;
		}
		const cards = this.game.lift( place );
		if ( cards ) {
			this.selected = place;
			this.say( cards.length === 1 ? `${ cardName( cards[ 0 ] ) } picked.` : `${ cards.length } cards picked, from the ${ cardName( cards[ 0 ] ) }.` );
		} else if ( this.selected ) {
			this.say( this.refusal( place ) );
		} else if ( place.pile === 'column' && 'card' in place ) {
			this.say( 'Only the ordered run at the bottom of a column can move.' );
		}
		this.render();
	}

	/** Why the selected cards cannot go to `place`, in words. */
	refusal( place ) {
		const count = this.game.lift( this.selected ).length;
		const limit = this.game.maxRun( place.pile === 'column' && this.game.columns[ place.index ].length === 0 );
		if ( place.pile === 'column' && count > limit ) {
			return `Not enough free cells and empty columns to move ${ count } cards; ${ limit } can move now.`;
		}
		return 'That move is not allowed.';
	}

	afterMove() {
		const home = this.game.autoPlay();
		if ( this.game.won ) {
			this.say( `You won deal ${ this.game.deal } in ${ this.game.moves } moves!` );
		} else {
			this.say( home.length ? `Moved. ${ home.map( cardName ).join( ', ' ) } went home.` : 'Moved.' );
		}
		this.render();
	}

	/** Redraws the table and keeps the keyboard focus on the same spot. */
	render() {
		const focused = this.table.contains( document.activeElement ) ? document.activeElement.dataset : null;
		const cells = this.game.cells.map( ( card, index ) => this.cellSlot( card, index ) ).join( '' );
		const homes = this.game.foundations.map( ( height, suit ) => this.foundationSlot( height, suit ) ).join( '' );
		const columns = this.game.columns.map( ( pile, index ) => this.column( pile, index ) ).join( '' );
		this.table.innerHTML = `<div class="freecell__row freecell__row--cells" role="group" aria-label="Free cells">${ cells }</div>
			<div class="freecell__row freecell__row--homes" role="group" aria-label="Foundations">${ homes }</div>
			<div class="freecell__row freecell__row--columns">${ columns }</div>`;
		// On phones the overlap of column cards shrinks with the longest column, so the table fits the screen.
		this.table.style.setProperty( '--fc-depth', String( Math.max( 1, ...this.game.columns.map( ( pile ) => pile.length ) ) ) );
		this.table.classList.toggle( 'freecell__table--won', this.game.won );
		this.root.querySelector( '[data-deal]' ).textContent = String( this.game.deal );
		this.root.querySelector( '[data-moves]' ).textContent = String( this.game.moves );
		this.undoButton.disabled = ! this.game.canUndo;
		this.store.write( SAVE_KEY, JSON.stringify( this.game.save() ) );
		if ( focused ) {
			this.refocus( focused );
		}
	}

	refocus( { pile, index, card } ) {
		const inPile = `[data-pile="${ pile }"][data-index="${ index }"]`;
		const exact = card === undefined ? inPile : `${ inPile }[data-card="${ card }"]`;
		const all = this.table.querySelectorAll( inPile );
		( this.table.querySelector( exact ) ?? all[ all.length - 1 ] )?.focus();
	}

	cellSlot( card, index ) {
		const place = { pile: 'cell', index };
		if ( card ) {
			return this.cardButton( card, place, `Free cell ${ index + 1 }: ${ cardName( card ) }`, true );
		}
		return `<button class="freecell__slot" type="button" data-pile="cell" data-index="${ index }"
			aria-label="Free cell ${ index + 1 }, empty"><span aria-hidden="true">free</span></button>`;
	}

	foundationSlot( height, suit ) {
		const name = `${ SUIT_NAMES[ suit ][ 0 ].toUpperCase() }${ SUIT_NAMES[ suit ].slice( 1 ) } foundation`;
		if ( height ) {
			return this.cardButton( { suit, rank: height }, { pile: 'foundation', index: suit }, `${ name }: up to the ${ cardName( { suit, rank: height } ) }`, true );
		}
		return `<button class="freecell__slot freecell__slot--home" type="button" data-pile="foundation" data-index="${ suit }"
			data-red="${ suit === 1 || suit === 2 }" aria-label="${ name }, empty"><span aria-hidden="true">${ SYMBOLS[ suit ] }</span></button>`;
	}

	column( pile, index ) {
		const label = `Column ${ index + 1 }`;
		if ( ! pile.length ) {
			return `<div class="freecell__column" role="group" aria-label="${ label }">
				<button class="freecell__slot" type="button" data-pile="column" data-index="${ index }" aria-label="${ label }, empty"></button></div>`;
		}
		const run = this.game.runStart( index );
		const cards = pile.map( ( card, at ) => this.cardButton( card, { pile: 'column', index, card: at }, cardName( card ), at >= run ) );
		return `<div class="freecell__column" role="group" aria-label="${ label }, ${ pile.length } cards">${ cards.join( '' ) }</div>`;
	}

	/** One card face; buried cards that cannot move leave the tab order (a click still targets their column). */
	cardButton( card, place, label, reachable ) {
		const chosen = this.isChosen( place );
		const at = place.card === undefined ? '' : ` data-card="${ place.card }"`;
		return `<button class="freecell__card" type="button" data-pile="${ place.pile }" data-index="${ place.index }"${ at }
			data-red="${ card.suit === 1 || card.suit === 2 }" aria-label="${ label }" aria-pressed="${ chosen }"${ reachable ? '' : ' tabindex="-1"' }>
			<span class="freecell__corner" aria-hidden="true">${ RANKS[ card.rank ] }${ SYMBOLS[ card.suit ] }</span>
			<span class="freecell__pip" aria-hidden="true">${ SYMBOLS[ card.suit ] }</span></button>`;
	}

	/** True for the selected card and, in a column, every card of the run lifted with it. */
	isChosen( place ) {
		const s = this.selected;
		if ( ! s || s.pile !== place.pile || s.index !== place.index ) {
			return false;
		}
		return s.pile !== 'column' || place.card >= s.card;
	}

	say( text ) {
		this.status.textContent = text;
	}
}
