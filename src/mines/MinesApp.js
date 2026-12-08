import { Page } from '../js/Page.js';
import { PreferenceStore } from '../js/PreferenceStore.js';
import { MinesGame, LEVELS } from './MinesGame.js';

const LEVEL_KEY = 'mines-level';
const FIT_KEY = 'mines-fit';
const BEST_KEY = 'mines-best-';
const LONG_PRESS_MS = 450;
const PRESS_SLOP_PX = 10;
const TICK_MS = 250;
const NAMES = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };

const TEMPLATE = `
	<nav class="mines__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
	<section class="mines__game" aria-labelledby="mines-title">
		<header class="mines__bar">
			<h2 id="mines-title" class="mines__title">Mines</h2>
			<div class="mines__levels" role="group" aria-label="Level">
				${ Object.keys( LEVELS ).map( ( level ) => `<button class="chat__button mines__level" type="button" data-level="${ level }" aria-pressed="false">${ NAMES[ level ] }</button>` ).join( '' ) }
			</div>
			<p class="mines__stat">Mines <strong data-left>0</strong></p>
			<p class="mines__stat">Time <strong data-time>0</strong></p>
			<p class="mines__stat">Best <strong data-best>–</strong></p>
			<button class="chat__button mines__fit" type="button" data-fit aria-pressed="false">Fit board</button>
			<button class="chat__button chat__button--primary" type="button" data-new>New game</button>
		</header>
		<div class="mines__scroll"><div class="mines__board" role="grid" data-board></div></div>
		<p class="mines__status" aria-live="polite" data-status></p>
		<p class="mines__help">Flag with right-click, a long press or F. Click a number whose mines are all flagged (or press both mouse buttons on it) to open the rest around it.</p>
	</section>`;

/** The Mines page (/games/mines/): the board as a grid of buttons; the level and best times are kept in this browser. */
export class MinesApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.focused = 0;
		this.ticker = 0;
		this.press = { timer: 0, x: 0, y: 0, fired: false };
		// The both-buttons (or middle-button) chord press: the cell under the pointer and the cells shown pressed.
		this.gesture = { active: false, cell: -1, pressed: [], swallowClick: false };
		this.onMouseUp = ( event ) => this.endGesture( event );
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.board = this.root.querySelector( '[data-board]' );
		this.status = this.root.querySelector( '[data-status]' );
		this.root.querySelector( '[data-new]' ).addEventListener( 'click', () => this.newGame( this.game.level ) );
		this.root.querySelectorAll( '[data-level]' ).forEach( ( button ) => {
			button.addEventListener( 'click', () => this.newGame( button.dataset.level ) );
		} );
		this.listenToFit();
		this.listenToBoard();
		document.addEventListener( 'mouseup', this.onMouseUp );
		document.addEventListener( Page.LEAVING, () => {
			this.stop();
			document.removeEventListener( 'mouseup', this.onMouseUp );
		}, { once: true } );
		const saved = this.store.read( LEVEL_KEY );
		this.newGame( Object.hasOwn( LEVELS, saved ?? '' ) ? saved : 'beginner' );
	}

	/** On a phone the board is either tap-sized and panned, or fitted whole on the screen; the choice is remembered. */
	listenToFit() {
		const button = this.root.querySelector( '[data-fit]' );
		const show = ( fit ) => {
			button.setAttribute( 'aria-pressed', String( fit ) );
			this.board.toggleAttribute( 'data-fitted', fit );
		};
		show( this.store.read( FIT_KEY ) === '1' );
		button.addEventListener( 'click', () => {
			const fit = ! this.board.hasAttribute( 'data-fitted' );
			this.store.write( FIT_KEY, fit ? '1' : '0' );
			show( fit );
		} );
	}

	listenToBoard() {
		this.board.addEventListener( 'click', ( event ) => this.onClick( event ) );
		// Right-click flags on release (see endGesture), so the browser menu is never wanted on the board.
		this.board.addEventListener( 'contextmenu', ( event ) => event.preventDefault() );
		this.board.addEventListener( 'keydown', ( event ) => this.onKey( event ) );
		this.board.addEventListener( 'mousedown', ( event ) => this.onMouseDown( event ) );
		this.board.addEventListener( 'mousemove', ( event ) => this.gesture.active && this.highlight( this.cellOf( event ) ) );
		this.board.addEventListener( 'mouseleave', () => this.gesture.active && this.highlight( -1 ) );
		this.board.addEventListener( 'pointerdown', ( event ) => this.onPointerDown( event ) );
		this.board.addEventListener( 'pointermove', ( event ) => this.onPointerMove( event ) );
		for ( const type of [ 'pointerup', 'pointercancel', 'pointerleave' ] ) {
			this.board.addEventListener( type, () => clearTimeout( this.press.timer ) );
		}
	}

	stop() {
		clearInterval( this.ticker );
		clearTimeout( this.press.timer );
		this.highlight( -1 );
		this.gesture.active = false;
	}

	newGame( level ) {
		this.stop();
		this.game = new MinesGame( level );
		this.startedAt = 0;
		this.store.write( LEVEL_KEY, level );
		this.root.querySelectorAll( '[data-level]' ).forEach( ( button ) => {
			button.setAttribute( 'aria-pressed', String( button.dataset.level === level ) );
		} );
		this.cells = this.buildCells();
		this.root.querySelector( '[data-time]' ).textContent = '0';
		const best = this.readBest();
		this.root.querySelector( '[data-best]' ).textContent = best === null ? '–' : `${ best }s`;
		this.say( `${ NAMES[ level ] }: ${ this.game.mines } mines. Open any cell to start; the first one is always safe.` );
		this.render();
	}

	readBest() {
		const best = Number.parseInt( this.store.read( BEST_KEY + this.game.level ) ?? '', 10 );
		return Number.isInteger( best ) && best >= 0 ? best : null;
	}

	buildCells() {
		const { rows, columns } = this.game;
		this.board.replaceChildren();
		this.board.style.setProperty( '--columns', String( columns ) );
		this.board.style.setProperty( '--rows', String( rows ) );
		// A wide board is drawn turned on a portrait phone (see mines.scss); the cells and their order stay the same.
		this.board.toggleAttribute( 'data-wide', columns > rows );
		this.board.setAttribute( 'aria-label', `Board, ${ rows } rows by ${ columns } columns` );
		this.focused = 0;
		const cells = [];
		for ( let row = 0; row < rows; row++ ) {
			const line = document.createElement( 'div' );
			line.setAttribute( 'role', 'row' );
			for ( let column = 0; column < columns; column++ ) {
				const cell = document.createElement( 'button' );
				cell.type = 'button';
				cell.className = 'mines__cell';
				cell.setAttribute( 'role', 'gridcell' );
				cell.dataset.cell = String( row * columns + column );
				cell.tabIndex = cells.length === 0 ? 0 : -1;
				line.append( cell );
				cells.push( cell );
			}
			this.board.append( line );
		}
		return cells;
	}

	cellOf( event ) {
		const button = event.target.closest( '[data-cell]' );
		return button ? Number( button.dataset.cell ) : -1;
	}

	onClick( event ) {
		const cell = this.cellOf( event );
		// After a long press (it flagged) or a chord press, the click that the left release fires is not a reveal.
		if ( this.press.fired || this.gesture.active || this.gesture.swallowClick ) {
			this.press.fired = false;
			this.gesture.swallowClick = false;
			return;
		}
		if ( cell >= 0 ) {
			this.act( cell, false );
		}
	}

	/** Both buttons held (buttons 3) or the middle button starts a chord press: the touched cells look pressed. */
	onMouseDown( event ) {
		this.gesture.swallowClick = false;
		const cell = this.cellOf( event );
		if ( cell < 0 || ( event.buttons !== 3 && event.button !== 1 ) ) {
			return;
		}
		event.preventDefault(); // no autoscroll on a middle press
		this.gesture.active = true;
		this.highlight( cell );
	}

	/**
	 * A mouse release anywhere. Ends the chord press once every button is up (chording the cell under the pointer);
	 * otherwise a right release on a cell flags it, unless it was part of a chord press.
	 */
	endGesture( event ) {
		if ( ! this.gesture.active ) {
			const cell = event.button === 2 && this.board.contains( event.target ) ? this.cellOf( event ) : -1;
			if ( cell >= 0 ) {
				this.act( cell, true );
			}
			return;
		}
		if ( event.buttons !== 0 ) {
			return;
		}
		const cell = this.gesture.cell;
		this.gesture.active = false;
		this.gesture.swallowClick = true;
		this.highlight( -1 );
		if ( cell >= 0 && this.game.open[ cell ] ) {
			this.act( cell, false );
		}
	}

	/** Shows the cells a chord press on `cell` touches as pressed (-1 clears it). */
	highlight( cell ) {
		this.gesture.pressed.forEach( ( index ) => this.cells[ index ]?.removeAttribute( 'data-pressed' ) );
		this.gesture.cell = cell;
		this.gesture.pressed = cell >= 0 ? this.game.chordTargets( cell ) : [];
		this.gesture.pressed.forEach( ( index ) => this.cells[ index ].setAttribute( 'data-pressed', '' ) );
	}

	/** On touch, a long press flags (the click that follows the release is swallowed in onClick). */
	onPointerDown( event ) {
		const cell = this.cellOf( event );
		this.press.fired = false;
		clearTimeout( this.press.timer );
		if ( event.pointerType !== 'touch' || cell < 0 ) {
			return;
		}
		this.press.x = event.clientX;
		this.press.y = event.clientY;
		this.press.timer = setTimeout( () => {
			this.press.fired = true;
			this.act( cell, true );
		}, LONG_PRESS_MS );
	}

	/** A finger that moves is scrolling the board, not pressing a cell. */
	onPointerMove( event ) {
		if ( Math.hypot( event.clientX - this.press.x, event.clientY - this.press.y ) > PRESS_SLOP_PX ) {
			clearTimeout( this.press.timer );
		}
	}

	/** Arrow keys move the focus over the board (one tab stop); F flags; Enter and Space press the cell as usual. */
	onKey( event ) {
		this.gesture.swallowClick = false;
		if ( event.key === 'f' || event.key === 'F' ) {
			event.preventDefault();
			this.act( this.focused, true );
			return;
		}
		const steps = { ArrowUp: [ -1, 0 ], ArrowDown: [ 1, 0 ], ArrowLeft: [ 0, -1 ], ArrowRight: [ 0, 1 ] };
		if ( ! Object.hasOwn( steps, event.key ) ) {
			return;
		}
		event.preventDefault();
		// On a turned board the arrows follow what is seen: down is the next column.
		const [ rowStep, columnStep ] = steps[ event.key ];
		const turned = getComputedStyle( this.board ).gridAutoFlow.startsWith( 'column' );
		const target = turned ? this.game.step( this.focused, columnStep, rowStep ) : this.game.step( this.focused, rowStep, columnStep );
		if ( target >= 0 ) {
			this.cells[ this.focused ].tabIndex = -1;
			this.focused = target;
			this.cells[ target ].tabIndex = 0;
			this.cells[ target ].focus();
		}
	}

	/** Opens or flags `cell`; an open number chords instead. */
	act( cell, flagging ) {
		const game = this.game;
		this.moveFocus( cell );
		if ( game.over ) {
			return;
		}
		if ( game.open[ cell ] ) {
			game.chord( cell );
		} else if ( flagging ) {
			game.toggleFlag( cell );
		} else {
			game.reveal( cell );
		}
		if ( game.state !== 'ready' && this.startedAt === 0 ) {
			this.startedAt = Date.now();
			this.ticker = setInterval( () => this.showTime(), TICK_MS );
		}
		if ( game.over ) {
			this.finish();
		}
		this.render();
	}

	moveFocus( cell ) {
		this.cells[ this.focused ].tabIndex = -1;
		this.focused = cell;
		this.cells[ cell ].tabIndex = 0;
	}

	seconds() {
		return this.startedAt ? Math.floor( ( Date.now() - this.startedAt ) / 1000 ) : 0;
	}

	showTime() {
		this.root.querySelector( '[data-time]' ).textContent = String( this.seconds() );
	}

	finish() {
		this.stop();
		this.showTime();
		if ( this.game.state === 'lost' ) {
			this.say( 'A mine went off. Every mine is shown, and crossed flags were wrong. Press New game to try again.' );
			return;
		}
		const time = this.seconds();
		const best = this.readBest();
		if ( best === null || time < best ) {
			this.store.write( BEST_KEY + this.game.level, String( time ) );
			this.root.querySelector( '[data-best]' ).textContent = `${ time }s`;
			this.say( `Cleared in ${ time } seconds. A new best for ${ NAMES[ this.game.level ] }!` );
			return;
		}
		this.say( `Cleared in ${ time } seconds. Your best is ${ best } seconds.` );
	}

	/** What a cell shows: its state for the CSS, its text and its label for screen readers. */
	describe( cell ) {
		const game = this.game;
		const lost = game.state === 'lost';
		if ( game.open[ cell ] ) {
			const count = game.count( cell );
			return { state: 'open', text: count ? String( count ) : '', label: count ? `${ count } mine${ count === 1 ? '' : 's' } around` : 'empty' };
		}
		if ( game.flag[ cell ] ) {
			return lost && ! game.mine[ cell ] ? { state: 'wrong', text: '', label: 'wrongly flagged' } : { state: 'flag', text: '', label: 'flagged' };
		}
		if ( lost && game.mine[ cell ] ) {
			return cell === game.exploded ? { state: 'boom', text: '', label: 'exploded mine' } : { state: 'mine', text: '', label: 'mine' };
		}
		return { state: 'hidden', text: '', label: 'hidden' };
	}

	render() {
		const columns = this.game.columns;
		this.cells.forEach( ( button, cell ) => {
			const { state, text, label } = this.describe( cell );
			button.dataset.state = state;
			button.dataset.count = text;
			button.textContent = text;
			button.setAttribute( 'aria-label', `Row ${ Math.floor( cell / columns ) + 1 }, column ${ ( cell % columns ) + 1 }: ${ label }` );
		} );
		this.root.querySelector( '[data-left]' ).textContent = String( this.game.flagsLeft );
		this.board.dataset.over = this.game.state === 'won' || this.game.state === 'lost' ? this.game.state : '';
	}

	say( text ) {
		this.status.textContent = text;
	}
}
