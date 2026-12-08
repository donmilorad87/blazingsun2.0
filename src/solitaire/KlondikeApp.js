import { Page } from '../js/Page.js';
import { PreferenceStore } from '../js/PreferenceStore.js';
import { KlondikeGame, isRed } from './KlondikeGame.js';
import { columnDepth } from './KlondikeLayout.js';

const SAVE_KEY = 'solitaire-game';
// The game's first name; a game saved under it is picked up once and then saved under SAVE_KEY.
const OLD_SAVE_KEY = 'klondike-game';
const DRAW_KEY = 'solitaire-draw';
const VEGAS_KEY = 'solitaire-vegas';
// Vegas winnings over all Vegas games before the current one (the bar adds the current game's score).
const BANK_KEY = 'solitaire-bank';
// A pile's edge shows one layer per four cards under the top one, up to six (24 cards, the full stock).
const CARDS_PER_LAYER = 4;
const MAX_LAYERS = 6;
const FINISH_STEP_MS = 110;
const DRAG_START_PX = 6;
const SUIT_SYMBOLS = [ '♠', '♥', '♦', '♣' ];
const SUIT_NAMES = [ 'spades', 'hearts', 'diamonds', 'clubs' ];
const RANK_LABELS = [ '', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K' ];
const RANK_NAMES = [ '', 'ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king' ];
const HELP = 'Pick a card, then the pile it goes to. Double-click or right-click a card, or press F on it, to send it to its foundation.';

const TEMPLATE = `
	<nav class="solitaire__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
	<section class="solitaire__game" aria-labelledby="solitaire-title" data-game>
		<header class="solitaire__bar">
			<h2 id="solitaire-title" class="solitaire__title">Solitaire</h2>
			<p class="solitaire__stat">Moves <strong data-moves>0</strong></p>
			<p class="solitaire__stat" data-money hidden>Score <strong data-score>$0</strong></p>
			<p class="solitaire__stat" data-money hidden>Bank <strong data-bank>$0</strong></p>
			<button class="chat__button" type="button" data-undo>Undo</button>
			<button class="chat__button" type="button" data-new>New game</button>
			<button class="chat__button" type="button" data-reset>Reset game</button>
		</header>
		<details class="solitaire__options">
			<summary class="chat__button">Options</summary>
			<fieldset class="solitaire__choice">
				<legend>Draw</legend>
				<label><input type="radio" name="solitaire-draw" value="1" data-draw> 1 card</label>
				<label><input type="radio" name="solitaire-draw" value="3" data-draw> 3 cards</label>
			</fieldset>
			<fieldset class="solitaire__choice">
				<legend>Scoring</legend>
				<label><input type="checkbox" data-vegas> Vegas mode</label>
				<button class="chat__button" type="button" data-reset-bank>Reset bank</button>
				<p class="solitaire__note">Each game costs $52, each card on a foundation pays $5. One pass through the stock when drawing 1 card, three when drawing 3. The bank adds up all Vegas games.</p>
			</fieldset>
		</details>
		<div class="solitaire__table" data-table></div>
		<p class="solitaire__status" aria-live="polite" data-status>${ HELP }</p>
	</section>`;

const cardName = ( card ) => `${ RANK_NAMES[ card.rank ] } of ${ SUIT_NAMES[ card.suit ] }`;

/** "tableau:2:5" ⇄ {pile: 'tableau', index: 2, card: 5}: positions travel through data-pos attributes. */
const encode = ( position ) => [ position.pile, position.index, position.card ].filter( ( part ) => part !== undefined ).join( ':' );
const count = ( n ) => `${ n } card${ n === 1 ? '' : 's' }`;
const money = ( n ) => ( n < 0 ? `−$${ -n }` : `$${ n }` );
const layers = ( cards ) => Math.min( MAX_LAYERS, Math.ceil( Math.max( 0, cards - 1 ) / CARDS_PER_LAYER ) );
const stackClass = ( cards ) => `solitaire__stack solitaire__stack--${ layers( cards ) }`;
const pileKey = ( position ) => encode( { pile: position.pile, index: position.index } );
function decode( text ) {
	const [ pile, index, card ] = text.split( ':' );
	const position = { pile };
	if ( index !== undefined ) {
		position.index = Number( index );
	}
	if ( card !== undefined ) {
		position.card = Number( card );
	}
	return position;
}

/** The Solitaire page (/games/solitaire/, Klondike rules): draw one or three, every card a button, the game kept in this browser. */
export class KlondikeApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.selected = null;
		this.timer = 0;
		this.drag = null;
		this.dragged = false;
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.table = this.root.querySelector( '[data-table]' );
		this.status = this.root.querySelector( '[data-status]' );
		this.undoButton = this.root.querySelector( '[data-undo]' );
		this.game = KlondikeGame.restore( this.readSave() ) ?? new KlondikeGame();
		this.bankBase = Number.parseInt( this.store.read( BANK_KEY ) ?? '0', 10 ) || 0;
		this.bindOptions();
		this.root.querySelector( '[data-new]' ).addEventListener( 'click', () => this.newGame() );
		this.undoButton.addEventListener( 'click', () => this.undo() );
		this.resetButton = this.root.querySelector( '[data-reset]' );
		this.resetButton.addEventListener( 'click', () => this.resetGame() );
		this.table.addEventListener( 'click', ( event ) => this.onClick( event ) );
		this.table.addEventListener( 'contextmenu', ( event ) => this.onContextMenu( event ) );
		this.table.addEventListener( 'keydown', ( event ) => this.onKey( event ) );
		this.table.addEventListener( 'pointerdown', ( event ) => this.onPointerDown( event ) );
		this.table.addEventListener( 'pointermove', ( event ) => this.onPointerMove( event ) );
		this.table.addEventListener( 'pointerup', ( event ) => this.onPointerUp( event ) );
		this.table.addEventListener( 'pointercancel', () => this.cancelDrag() );
		document.addEventListener( Page.LEAVING, () => clearTimeout( this.timer ), { once: true } );
		this.render();
		this.checkEnd();
	}

	/** The options are what the next new game uses; the current game keeps its own until then. */
	bindOptions() {
		const draw = this.store.read( DRAW_KEY );
		const vegas = this.store.read( VEGAS_KEY );
		this.drawCount = draw === '1' || draw === '3' ? Number( draw ) : this.game.drawCount;
		this.vegas = vegas === '1' || vegas === '0' ? vegas === '1' : this.game.vegas;
		this.root.querySelectorAll( '[data-draw]' ).forEach( ( radio ) => {
			radio.checked = Number( radio.value ) === this.drawCount;
			radio.addEventListener( 'change', () => {
				this.drawCount = Number( radio.value );
				this.store.write( DRAW_KEY, radio.value );
				this.applyOptions( `Drawing ${ count( this.drawCount ) } from your next new game.` );
			} );
		} );
		const vegasBox = this.root.querySelector( '[data-vegas]' );
		vegasBox.checked = this.vegas;
		vegasBox.addEventListener( 'change', () => {
			this.vegas = vegasBox.checked;
			this.store.write( VEGAS_KEY, this.vegas ? '1' : '0' );
			this.applyOptions( `${ this.vegas ? 'Vegas' : 'Standard' } scoring from your next new game.` );
		} );
		this.root.querySelector( '[data-reset-bank]' ).addEventListener( 'click', () => this.resetBank() );
	}

	/** A game not yet started is dealt again with the new options; a game in progress keeps its own. */
	applyOptions( message ) {
		if ( this.game.moves === 0 && ! this.finishing ) {
			this.newGame();
		} else {
			this.say( message );
			this.render();
		}
	}

	/** The same deal from the start; in Vegas a new game, so the stake is paid again. */
	resetGame() {
		if ( ! this.game.canRestart ) {
			return;
		}
		this.stopFinishing();
		this.selected = null;
		this.bankResult();
		if ( this.game.restart() ) {
			this.say( this.game.vegas ? 'Same deal again, as a new Vegas game: −$52.' : 'Same deal again.' );
		}
		this.render();
	}

	/** A played Vegas game's result goes into the bank; a deal left untouched costs nothing. */
	bankResult() {
		if ( this.game.vegas && this.game.moves > 0 ) {
			this.bankBase += this.game.score;
			this.store.write( BANK_KEY, String( this.bankBase ) );
		}
	}

	get bank() {
		return this.bankBase + ( this.game.vegas ? this.game.score : 0 );
	}

	resetBank() {
		this.bankBase = this.game.vegas ? -this.game.score : 0;
		this.store.write( BANK_KEY, String( this.bankBase ) );
		this.say( 'Bank reset to $0.' );
		this.render();
	}

	readSave() {
		const saved = this.store.read( SAVE_KEY ) ?? this.store.read( OLD_SAVE_KEY );
		if ( saved === null ) {
			return null;
		}
		try {
			return JSON.parse( saved );
		} catch ( error ) {
			console.warn( '[Solitaire] the saved game is unreadable, starting a new one', error );
			return null;
		}
	}

	get finishing() {
		return this.timer !== 0;
	}

	newGame() {
		this.stopFinishing();
		this.selected = null;
		this.bankResult();
		this.game = new KlondikeGame( Math.random, this.drawCount, this.vegas );
		this.say( `New game, drawing ${ count( this.drawCount ) }${ this.vegas ? ', Vegas scoring' : '' }. ${ HELP }` );
		this.render();
	}

	undo() {
		this.stopFinishing();
		this.selected = null;
		this.say( this.game.undo() ? 'Move taken back.' : 'Nothing to undo.' );
		this.render();
	}

	onClick( event ) {
		if ( this.dragged && event.detail > 0 ) {
			this.dragged = false;
			return;
		}
		const target = event.target.closest( '[data-pos], [data-pile]' );
		if ( ! target || this.finishing ) {
			return;
		}
		// The second click of a double-click (counted by the browser, so it survives the redraw after the first).
		if ( event.detail === 2 && target.matches( 'button.solitaire__card:not(.solitaire__card--down)' ) ) {
			this.sendHome( decode( target.dataset.pos ) );
		} else {
			this.pick( decode( target.dataset.pos ?? target.dataset.pile ) );
		}
	}

	/** Right-click on a face-up card sends it to its foundation; elsewhere the browser's menu stays. */
	onContextMenu( event ) {
		const target = event.target.closest( 'button.solitaire__card:not(.solitaire__card--down)' );
		if ( ! target ) {
			return;
		}
		event.preventDefault();
		if ( ! this.finishing ) {
			this.sendHome( decode( target.dataset.pos ) );
		}
	}

	/** F sends the focused card home, U undoes, Escape drops the selection; Enter and Space click as usual. */
	onKey( event ) {
		const key = event.key.toLowerCase();
		if ( key === 'escape' && this.selected ) {
			this.selected = null;
			this.say( 'Selection cleared.' );
			this.render();
		} else if ( key === 'f' && event.target.dataset.pos && ! this.finishing ) {
			this.sendHome( decode( event.target.dataset.pos ) );
		} else if ( key === 'u' ) {
			this.undo();
		}
	}

	/** One click: draws from the stock, selects a card, or puts the selected card(s) on the clicked pile. */
	pick( position ) {
		if ( position.pile === 'stock' ) {
			this.selected = null;
			const drawn = this.game.draw();
			const spent = ! drawn && this.game.stock.length === 0 && this.game.waste.length > 0;
			this.change( drawn, spent ? 'No more passes through the stock.' : '' );
			return;
		}
		const chosen = this.selected;
		if ( chosen && encode( chosen ) === encode( position ) ) {
			this.selected = null;
			this.render();
			return;
		}
		if ( chosen && pileKey( chosen ) !== pileKey( position ) ) {
			const moving = this.game.lift( chosen );
			if ( this.game.move( chosen, { pile: position.pile, index: position.index } ) ) {
				this.selected = null;
				this.change( true, `${ cardName( moving[ 0 ] ) } moved.` );
				return;
			}
		}
		this.select( position, chosen !== null );
	}

	select( position, afterRefusal ) {
		const cards = position.pile === 'tableau' && position.card === undefined ? null : this.game.lift( position );
		this.selected = cards ? position : null;
		if ( cards ) {
			this.say( `${ cardName( cards[ 0 ] ) }${ cards.length > 1 ? ` and ${ cards.length - 1 } more` : '' } selected.` );
		} else if ( afterRefusal ) {
			this.say( 'That move is not allowed.' );
		}
		this.render();
	}

	sendHome( position ) {
		const cards = this.game.lift( position );
		this.selected = null;
		const moved = cards !== null && this.game.toFoundation( position );
		let message = 'That card cannot go to a foundation.';
		if ( moved ) {
			message = `${ cardName( cards[ 0 ] ) } to its foundation.`;
		} else if ( cards?.length === 1 ) {
			message = `The ${ cardName( cards[ 0 ] ) } cannot go to its foundation yet.`;
		}
		this.change( moved, message );
	}

	/** After a draw or move: redraw, save, and see whether the game is won or can finish by itself. */
	change( done, message ) {
		if ( message ) {
			this.say( message );
		}
		this.render();
		if ( done ) {
			this.checkEnd();
		}
	}

	checkEnd() {
		if ( this.game.won ) {
			const winnings = this.game.vegas ? ` Score ${ money( this.game.score ) }.` : '';
			this.say( `Solved in ${ this.game.moves } moves!${ winnings } Press New game to deal again.` );
		} else if ( this.game.finishable && ! this.finishing ) {
			this.say( 'Every card is showing: finishing the game.' );
			this.timer = setTimeout( () => this.finishStep(), FINISH_STEP_MS );
		}
	}

	finishStep() {
		this.timer = 0;
		const source = this.game.autoMove();
		if ( source && this.game.toFoundation( source ) ) {
			this.render();
		}
		this.checkEnd();
	}

	stopFinishing() {
		clearTimeout( this.timer );
		this.timer = 0;
	}

	onPointerDown( event ) {
		this.dragged = false;
		const card = event.target.closest( '[data-pos]' );
		if ( ! card || event.pointerType === 'touch' || event.button !== 0 || this.finishing ) {
			return;
		}
		const position = decode( card.dataset.pos );
		if ( position.pile === 'stock' || ! this.game.lift( position ) ) {
			return;
		}
		// The dragged run is the card and the face-up cards stacked on it.
		const run = position.pile === 'tableau' ? [ ...card.parentElement.querySelectorAll( '[data-pos]' ) ].slice( position.card - this.firstUp( position.index ) ) : [ card ];
		this.drag = { position, run, x: event.clientX, y: event.clientY, moving: false };
		card.setPointerCapture( event.pointerId );
	}

	firstUp( column ) {
		return this.game.tableau[ column ].findIndex( ( card ) => card.up );
	}

	onPointerMove( event ) {
		const drag = this.drag;
		if ( ! drag ) {
			return;
		}
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		if ( ! drag.moving && Math.hypot( dx, dy ) < DRAG_START_PX ) {
			return;
		}
		drag.moving = true;
		drag.run.forEach( ( element ) => {
			element.classList.add( 'solitaire__card--dragging' );
			element.style.transform = `translate(${ dx }px, ${ dy }px)`;
		} );
	}

	onPointerUp( event ) {
		const drag = this.drag;
		if ( ! drag?.moving ) {
			this.drag = null;
			return;
		}
		this.dragged = true;
		// The dragged cards ignore the pointer (CSS), so this finds what lies under them.
		const under = document.elementFromPoint( event.clientX, event.clientY )?.closest( '[data-pos], [data-pile]' );
		this.cancelDrag();
		if ( ! under ) {
			return;
		}
		const target = decode( under.dataset.pos ?? under.dataset.pile );
		const moving = this.game.lift( drag.position );
		this.selected = null;
		const moved = this.game.move( drag.position, { pile: target.pile, index: target.index } );
		this.change( moved, moved ? `${ cardName( moving[ 0 ] ) } moved.` : '' );
	}

	cancelDrag() {
		this.drag?.run.forEach( ( element ) => {
			element.classList.remove( 'solitaire__card--dragging' );
			element.style.transform = '';
		} );
		this.drag = null;
	}

	/** Redraws the table (keeping keyboard focus on the same place), the counter, and saves. */
	render() {
		const focused = this.table.contains( document.activeElement ) ? document.activeElement.dataset.pos : undefined;
		const game = this.game;
		this.table.innerHTML = [
			this.stockHtml(),
			this.wasteHtml(),
			...game.foundations.map( ( pile, index ) => this.foundationHtml( pile, index ) ),
			...game.tableau.map( ( column, index ) => this.columnHtml( column, index ) ),
		].join( '' );
		// Phones fit the columns to the screen's height (see solitaire.scss); wider screens ignore it.
		this.table.style.setProperty( '--depth', String( columnDepth( game.tableau ) ) );
		this.root.querySelector( '[data-moves]' ).textContent = String( game.moves );
		this.root.querySelector( '[data-score]' ).textContent = money( game.score );
		this.root.querySelector( '[data-bank]' ).textContent = money( this.bank );
		this.root.querySelectorAll( '[data-money]' ).forEach( ( stat ) => {
			stat.hidden = ! game.vegas && ! this.vegas;
		} );
		this.root.querySelector( '[data-score]' ).parentElement.hidden = ! game.vegas;
		this.undoButton.disabled = game.history.length === 0;
		// Games saved before the starting layout was kept cannot be reset.
		this.resetButton.disabled = ! game.canRestart;
		this.resetButton.textContent = game.vegas ? 'Reset game (−$52)' : 'Reset game';
		this.root.querySelector( '[data-game]' ).classList.toggle( 'solitaire__game--won', game.won );
		this.store.write( SAVE_KEY, JSON.stringify( game.save() ) );
		if ( focused ) {
			this.restoreFocus( decode( focused ) );
		}
	}

	restoreFocus( position ) {
		const same = this.table.querySelector( `[data-pos="${ encode( position ) }"]` );
		const pile = position.pile === 'tableau' ? this.table.querySelector( `[data-pile="tableau:${ position.index }"]` ) : null;
		const fallback = pile ? [ ...pile.querySelectorAll( 'button' ) ].pop() : null;
		( same ?? fallback ?? this.table.querySelector( '[data-pos="stock"]' ) )?.focus();
	}

	/** The stock as a stack whose edge thickness (0–6 layers) follows the cards left; empty, it offers to recycle. */
	stockHtml() {
		const { stock, waste, drawCount, vegas, pass, passLimit } = this.game;
		const more = passLimit - pass;
		const passes = vegas ? `, ${ more ? `${ more } more pass${ more === 1 ? '' : 'es' }` : 'last pass' }` : '';
		if ( stock.length ) {
			const badge = vegas ? `<span class="solitaire__passes" aria-hidden="true">↻${ more }</span>` : '';
			return `<button type="button" class="solitaire__card solitaire__card--down solitaire__stock ${ stackClass( stock.length ) }" data-pos="stock"
				aria-label="Stock, ${ count( stock.length ) }: draw ${ drawCount }${ passes }">${ badge }<span class="solitaire__count" aria-hidden="true">${ stock.length }</span></button>`;
		}
		if ( this.game.canRecycle ) {
			return `<button type="button" class="solitaire__slot solitaire__slot--recycle" data-pos="stock" aria-label="Stock empty: turn the waste over${ passes }"><span aria-hidden="true">↻</span></button>`;
		}
		return waste.length
			? '<button type="button" class="solitaire__slot solitaire__slot--spent" data-pos="stock" aria-label="Stock empty: no more passes"><span>No more passes</span></button>'
			: this.slotHtml( { pile: 'stock' }, 'Stock and waste empty', '' );
	}

	/**
	 * The waste over two grid cells: in draw three its top three cards fan out (only the last is a button). The first
	 * shown card carries the pile's thickness: it and every card under it.
	 */
	wasteHtml() {
		const { waste, drawCount } = this.game;
		if ( ! waste.length ) {
			return `<div class="solitaire__waste" data-pile="waste">${ this.slotHtml( { pile: 'waste' }, 'Waste, empty', '' ) }</div>`;
		}
		const shown = waste.slice( -drawCount );
		const base = stackClass( waste.length - shown.length + 1 );
		const under = shown.slice( 0, -1 ).map( ( card, at ) => `<span class="solitaire__card solitaire__fan solitaire__fan--${ at }${ at === 0 ? ` ${ base }` : '' }${ isRed( card.suit ) ? ' solitaire__card--red' : '' }"
			role="img" aria-label="Under the waste top: ${ cardName( card ) }">${ this.faceHtml( card ) }</span>` ).join( '' );
		const topClass = `solitaire__fan solitaire__fan--${ shown.length - 1 }${ shown.length === 1 ? ` ${ base }` : '' }`;
		const top = this.cardHtml( waste[ waste.length - 1 ], { pile: 'waste' }, `Waste, ${ count( waste.length ) }: `, topClass );
		return `<div class="solitaire__waste" data-pile="waste">${ under }${ top }</div>`;
	}

	faceHtml( card ) {
		const symbol = SUIT_SYMBOLS[ card.suit ];
		return `<span class="solitaire__corner" aria-hidden="true">${ RANK_LABELS[ card.rank ] }<span>${ symbol }</span></span>
			<span class="solitaire__pip" aria-hidden="true">${ card.rank > 10 ? RANK_LABELS[ card.rank ] : symbol }</span>`;
	}

	foundationHtml( pile, index ) {
		const label = `${ SUIT_NAMES[ index ][ 0 ].toUpperCase() }${ SUIT_NAMES[ index ].slice( 1 ) } foundation`;
		return pile.length
			? this.cardHtml( pile[ pile.length - 1 ], { pile: 'foundation', index }, `${ label }, ${ count( pile.length ) }: `, stackClass( pile.length ) )
			: this.slotHtml( { pile: 'foundation', index }, `${ label }, empty`, SUIT_SYMBOLS[ index ] );
	}

	columnHtml( column, index ) {
		const label = `Column ${ index + 1 }`;
		const cards = column.length
			? column.map( ( card, at ) => this.cardHtml( card, { pile: 'tableau', index, card: at } ) ).join( '' )
			: this.slotHtml( { pile: 'tableau', index }, `${ label }, empty`, 'K' );
		return `<div class="solitaire__column" role="group" aria-label="${ label }" data-pile="tableau:${ index }">${ cards }</div>`;
	}

	cardHtml( card, position, prefix = '', extraClass = '' ) {
		if ( ! card.up ) {
			return '<span class="solitaire__card solitaire__card--down" role="img" aria-label="face down"></span>';
		}
		const picked = this.isSelected( position );
		const classes = [ 'solitaire__card', isRed( card.suit ) ? 'solitaire__card--red' : '', card.rank > 10 ? 'solitaire__card--face' : '', picked ? 'solitaire__card--selected' : '', extraClass ];
		return `<button type="button" class="${ classes.filter( Boolean ).join( ' ' ) }" data-pos="${ encode( position ) }" aria-pressed="${ picked && encode( position ) === encode( this.selected ) }"
			aria-label="${ prefix }${ cardName( card ) }">${ this.faceHtml( card ) }</button>`;
	}

	slotHtml( position, label, mark ) {
		return `<button type="button" class="solitaire__slot" data-pos="${ encode( position ) }" aria-label="${ label }"><span aria-hidden="true">${ mark }</span></button>`;
	}

	/** True for the selected card and, in a column, every card stacked on it. */
	isSelected( position ) {
		const selected = this.selected;
		if ( ! selected || selected.pile !== position.pile || selected.index !== position.index ) {
			return false;
		}
		return position.pile !== 'tableau' || position.card >= selected.card;
	}

	say( text ) {
		this.status.textContent = text.charAt( 0 ).toUpperCase() + text.slice( 1 );
	}
}
