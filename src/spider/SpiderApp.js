import { Page } from '../js/Page.js';
import { PreferenceStore } from '../js/PreferenceStore.js';
import { SpiderGame, COLUMNS, RUNS, SUIT_CHOICES } from './SpiderGame.js';

const SAVE_KEY = 'spider-game';
const SUITS_KEY = 'spider-suits';
const HINT_MS = 2200;
const DRAG_START_PX = 8;
const SUIT_NAMES = [ 'spades', 'hearts', 'diamonds', 'clubs' ];
const SYMBOLS = [ '♠', '♥', '♦', '♣' ];
const RANK_NAMES = [ '', 'ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king' ];
const RANK_SHORT = [ '', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K' ];
const INTRO = 'Pick a card, then a column. Build down; runs of one suit move together, king to ace leaves the table.';

const nameOf = ( card ) => `${ RANK_NAMES[ card.rank ] } of ${ SUIT_NAMES[ card.suit ] }`;

const TEMPLATE = `
	<nav class="spider__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
	<section class="spider__game" aria-labelledby="spider-title">
		<header class="spider__bar">
			<h2 id="spider-title" class="spider__title">Spider</h2>
			<p class="spider__stat">Score <strong data-score>0</strong></p>
			<p class="spider__stat">Moves <strong data-moves>0</strong></p>
			<p class="spider__stat">Runs <strong data-runs>0</strong></p>
		</header>
		<div class="spider__controls">
			<label class="spider__suits">Suits
				<select data-suits>${ SUIT_CHOICES.map( ( n ) => `<option value="${ n }">${ n }</option>` ).join( '' ) }</select>
			</label>
			<button class="chat__button" type="button" data-new>New game</button>
			<button class="chat__button" type="button" data-undo>Undo</button>
			<button class="chat__button" type="button" data-hint>Hint</button>
			<button class="chat__button chat__button--primary" type="button" data-deal>Deal</button>
		</div>
		<ol class="spider__done" aria-label="Completed runs" data-done></ol>
		<div class="spider__table" aria-label="Table, 10 columns" role="group" data-table></div>
		<p class="spider__status" aria-live="polite" data-status>${ INTRO }</p>
	</section>`;

/** The Spider page (/games/spider/): columns of card buttons, click (or drag) to move, the game kept in this browser. */
export class SpiderApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.selected = null; // {col, idx} of the picked run
		this.hinted = null;
		this.drag = null;
		this.dragEndedAt = -Infinity;
		this.timer = 0;
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		const find = ( name ) => this.root.querySelector( `[data-${ name }]` );
		[ this.table, this.status, this.suits, this.done ] = [ find( 'table' ), find( 'status' ), find( 'suits' ), find( 'done' ) ];
		[ this.undoButton, this.dealButton ] = [ find( 'undo' ), find( 'deal' ) ];
		this.game = SpiderGame.restore( this.readSave() ) ?? new SpiderGame( this.preferredSuits() );
		this.suits.value = String( this.game.suits );
		find( 'new' ).addEventListener( 'click', () => this.newGame() );
		this.undoButton.addEventListener( 'click', () => this.undo() );
		find( 'hint' ).addEventListener( 'click', () => this.hint() );
		this.dealButton.addEventListener( 'click', () => this.deal() );
		this.suits.addEventListener( 'change', () => this.chooseSuits() );
		this.table.addEventListener( 'click', ( event ) => this.onClick( event ) );
		this.table.addEventListener( 'keydown', ( event ) => this.onKey( event ) );
		this.table.addEventListener( 'pointerdown', ( event ) => this.onPointerDown( event ) );
		this.table.addEventListener( 'pointermove', ( event ) => this.onPointerMove( event ) );
		this.table.addEventListener( 'pointerup', ( event ) => this.onPointerUp( event ) );
		this.table.addEventListener( 'pointercancel', () => this.cancelDrag() );
		document.addEventListener( Page.LEAVING, () => clearTimeout( this.timer ), { once: true } );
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
			console.warn( '[Spider] the saved game is unreadable, starting a new one', error );
			return null;
		}
	}

	preferredSuits() {
		const suits = Number( this.store.read( SUITS_KEY ) );
		return SUIT_CHOICES.includes( suits ) ? suits : 1;
	}

	chooseSuits() {
		this.store.write( SUITS_KEY, this.suits.value );
		this.say( `New games use ${ this.suits.value } suit${ this.suits.value === '1' ? '' : 's' }. Press New game to start one.` );
	}

	newGame() {
		this.game = new SpiderGame( this.preferredSuits() );
		this.suits.value = String( this.game.suits );
		this.selected = null;
		this.say( `New game with ${ this.game.suits } suit${ this.game.suits === 1 ? '' : 's' }. ${ INTRO }` );
		this.render();
	}

	undo() {
		this.selected = null;
		this.say( this.game.undo() ? 'Move undone.' : 'Nothing to undo.' );
		this.render();
	}

	deal() {
		this.selected = null;
		const before = this.game.completed.length;
		if ( this.game.deal() ) {
			this.say( `Dealt a card to every column. ${ this.game.stock.length / COLUMNS } deals left.${ this.runNews( before ) }` );
		} else {
			this.say( this.game.stock.length ? 'Fill every empty column before dealing.' : 'The stock is empty.' );
		}
		this.render();
	}

	hint() {
		const hint = this.game.hint();
		this.selected = null;
		if ( ! hint ) {
			this.say( this.game.stock.length ? 'No helpful move on the table: deal from the stock.' : 'No helpful move left. Try Undo or a new game.' );
		} else {
			const top = this.game.tableau[ hint.to ].at( -1 );
			this.say( `Hint: move the ${ nameOf( this.game.tableau[ hint.from ][ hint.index ] ) } onto the ${ nameOf( top ) }.` );
			this.hinted = hint;
			clearTimeout( this.timer );
			this.timer = setTimeout( () => {
				this.hinted = null;
				this.render();
			}, HINT_MS );
		}
		this.render();
	}

	onClick( event ) {
		const target = event.target.closest( '[data-col]' );
		if ( ! target || this.game.won || event.timeStamp - this.dragEndedAt < 400 ) {
			return; // a drag just ended on this card
		}
		const col = Number( target.dataset.col );
		const idx = target.dataset.idx === undefined ? -1 : Number( target.dataset.idx );
		if ( this.selected && this.selected.col !== col ) {
			this.place( col );
		} else if ( this.selected && this.selected.idx === idx ) {
			this.selected = null;
			this.say( 'Put back.' );
			this.render( { col, idx } );
		} else if ( idx >= 0 ) {
			this.pick( col, idx );
		}
	}

	pick( col, idx ) {
		const cards = this.game.lift( col, idx );
		if ( ! cards ) {
			this.say( 'Only a face-up run of one suit in sequence moves together.' );
			return;
		}
		this.selected = { col, idx };
		const count = cards.length > 1 ? ` with ${ cards.length - 1 } more` : '';
		this.say( `The ${ nameOf( cards[ 0 ] ) }${ count } picked. Choose a column.` );
		this.render( { col, idx } );
	}

	/** Moves the picked run to column `to`, announcing the result. */
	place( to ) {
		const { col, idx } = this.selected;
		const card = this.game.tableau[ col ][ idx ];
		const top = this.game.tableau[ to ].at( -1 );
		const before = this.game.completed.length;
		this.selected = null;
		if ( ! this.game.move( col, idx, to ) ) {
			this.say( `The ${ nameOf( card ) } cannot go there.` );
			this.render( { col, idx } );
			return;
		}
		const where = top ? `onto the ${ nameOf( top ) }` : `to empty column ${ to + 1 }`;
		this.say( `Moved the ${ nameOf( card ) } ${ where }.${ this.runNews( before ) }` );
		this.render( { col: to, idx: this.game.tableau[ to ].indexOf( card ) } );
	}

	/** The sentence for runs completed since there were `before`, the win included. */
	runNews( before ) {
		const done = this.game.completed.length;
		if ( this.game.won ) {
			return ` All ${ RUNS } runs complete: you win with ${ this.game.score } points!`;
		}
		return done > before ? ` A run of ${ SUIT_NAMES[ this.game.completed.at( -1 ) ] } is complete, ${ done } of ${ RUNS }.` : '';
	}

	/** Arrows move between columns (left, right) and up and down a column's face-up cards; Escape drops the pick. */
	onKey( event ) {
		const here = event.target.closest( '[data-col]' );
		if ( event.key === 'Escape' && this.selected ) {
			this.selected = null;
			this.say( 'Put back.' );
			this.render( here ? { col: Number( here.dataset.col ), idx: Number( here.dataset.idx ?? -1 ) } : null );
			return;
		}
		const steps = { ArrowLeft: [ -1, 0 ], ArrowRight: [ 1, 0 ], ArrowUp: [ 0, -1 ], ArrowDown: [ 0, 1 ] };
		if ( ! here || ! ( event.key in steps ) ) {
			return;
		}
		event.preventDefault();
		const [ across, down ] = steps[ event.key ];
		const col = ( Number( here.dataset.col ) + across + COLUMNS ) % COLUMNS;
		const idx = across ? Infinity : Number( here.dataset.idx ?? 0 ) + down;
		this.focusCard( { col, idx: Math.max( idx, this.game.tableau[ col ].findIndex( ( c ) => c.up ) ) } );
	}

	onPointerDown( event ) {
		const card = event.target.closest( 'button[data-idx]' );
		if ( event.pointerType === 'touch' || event.button !== 0 || ! card || this.game.won ) {
			return; // touch plays by tapping, so a finger on a card can still scroll the page
		}
		const col = Number( card.dataset.col );
		const idx = Number( card.dataset.idx );
		if ( this.game.lift( col, idx ) ) {
			this.drag = { col, idx, x: event.clientX, y: event.clientY, cards: null, handle: card };
		}
	}

	onPointerMove( event ) {
		const drag = this.drag;
		if ( ! drag ) {
			return;
		}
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		if ( ! drag.cards ) {
			if ( Math.hypot( dx, dy ) < DRAG_START_PX ) {
				return;
			}
			drag.cards = [ ...this.table.querySelectorAll( `[data-col="${ drag.col }"][data-idx]` ) ].filter( ( el ) => Number( el.dataset.idx ) >= drag.idx );
			drag.cards.forEach( ( el ) => el.classList.add( 'spider__card--drag' ) );
			drag.handle.setPointerCapture( event.pointerId ); // keeps the drag when the pointer leaves the table
		}
		drag.cards.forEach( ( el ) => {
			el.style.transform = `translate(${ dx }px, ${ dy }px)`;
		} );
	}

	onPointerUp( event ) {
		const drag = this.drag;
		this.cancelDrag();
		if ( ! drag?.cards ) {
			return;
		}
		this.dragEndedAt = event.timeStamp;
		const target = document.elementFromPoint( event.clientX, event.clientY )?.closest( '[data-col]' );
		const to = target && this.table.contains( target ) ? Number( target.dataset.col ) : drag.col;
		if ( to === drag.col ) {
			this.render();
			return;
		}
		this.selected = { col: drag.col, idx: drag.idx };
		this.place( to );
	}

	cancelDrag() {
		this.drag?.cards?.forEach( ( el ) => {
			el.classList.remove( 'spider__card--drag' );
			el.style.transform = '';
		} );
		this.drag = null;
	}

	/** Draws the whole table; `focus` ({col, idx}) is the card to keep keyboard focus on when the table had it. */
	render( focus = null ) {
		const hadFocus = this.table.contains( document.activeElement );
		this.table.innerHTML = this.game.tableau.map( ( column, col ) => this.columnHtml( column, col ) ).join( '' );
		this.table.classList.toggle( 'spider__table--won', this.game.won );
		this.done.innerHTML = Array.from( { length: RUNS }, ( _, i ) => {
			const suit = this.game.completed[ i ];
			return suit === undefined
				? '<li class="spider__run" aria-label="Not yet"></li>'
				: `<li class="spider__run spider__run--done" data-suit="${ suit }" aria-label="${ SUIT_NAMES[ suit ] }">${ SYMBOLS[ suit ] }</li>`;
		} ).join( '' );
		this.root.querySelector( '[data-score]' ).textContent = String( this.game.score );
		this.root.querySelector( '[data-moves]' ).textContent = String( this.game.moves );
		this.root.querySelector( '[data-runs]' ).textContent = `${ this.game.completed.length }/${ RUNS }`;
		const deals = this.game.stock.length / COLUMNS;
		this.dealButton.textContent = `Deal (${ deals })`;
		this.dealButton.setAttribute( 'aria-label', `Deal a card to every column, ${ deals } deals left` );
		this.dealButton.disabled = deals === 0;
		this.undoButton.disabled = ! this.game.canUndo;
		if ( hadFocus && focus ) {
			this.focusCard( focus );
		}
		this.store.write( SAVE_KEY, JSON.stringify( this.game.save() ) );
	}

	columnHtml( column, col ) {
		const picked = this.selected?.col === col ? this.selected.idx : Infinity;
		const hint = this.hinted?.from === col ? this.hinted.index : Infinity;
		const target = this.hinted?.to === col ? column.length - 1 : -1;
		const cards = column.map( ( card, idx ) => {
			if ( ! card.up ) {
				return '<span class="spider__card spider__card--down" role="img" aria-label="face down"></span>';
			}
			const classes = [ 'spider__card', idx >= picked && 'spider__card--picked', ( idx >= hint || idx === target ) && 'spider__card--hint' ];
			const label = `${ nameOf( card ) }${ idx === picked ? ', picked' : '' }`;
			return `<button class="${ classes.filter( Boolean ).join( ' ' ) }" type="button" data-col="${ col }" data-idx="${ idx }" data-suit="${ card.suit }" aria-label="${ label }">`
				+ `<span class="spider__corner" aria-hidden="true">${ RANK_SHORT[ card.rank ] }${ SYMBOLS[ card.suit ] }</span>`
				+ `<span class="spider__pip" aria-hidden="true">${ SYMBOLS[ card.suit ] }</span></button>`;
		} );
		const slot = column.length ? '' : `<button class="spider__slot" type="button" data-col="${ col }" aria-label="Empty column ${ col + 1 }"></button>`;
		const long = column.length > 14 ? ' spider__column--long' : '';
		return `<div class="spider__column${ long }" role="group" aria-label="Column ${ col + 1 }, ${ column.length } cards" data-col="${ col }">${ cards.join( '' ) }${ slot }</div>`;
	}

	/** Focuses card `idx` of column `col` (clamped to its top), or the empty slot. */
	focusCard( { col, idx } ) {
		const buttons = [ ...this.table.querySelectorAll( `button[data-col="${ col }"]` ) ];
		const exact = buttons.find( ( el ) => Number( el.dataset.idx ) === idx );
		( exact ?? ( idx < 0 ? buttons[ 0 ] : buttons.at( -1 ) ) )?.focus();
	}

	/** Any new message means the table changed or was clicked, so an old hint no longer applies. */
	say( text ) {
		this.hinted = null;
		this.status.textContent = text;
	}
}
