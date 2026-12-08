import { Page } from '../js/Page.js';
import { PreferenceStore } from '../js/PreferenceStore.js';
import { DEFAULT_COLOURS, parseColours } from './OrbsColours.js';
import { COVERED_RULES, OrbsGame, SIZE, formatDuration } from './OrbsGame.js';
import { SAVES_TEMPLATE, SavedGames } from './SavedGames.js';

const SAVE_KEY = 'orbs-game';
const BEST_KEY = 'orbs-best';
const COLOURS_KEY = 'orbs-colours';
const PREVIEW_KEY = 'orbs-preview';
const COVERED_KEY = 'orbs-covered';
// One hop per cell; matches the orbs-step animation in lines.scss.
const STEP_MS = 60;
// Matches the orbs-burst animation in lines.scss.
const BURST_MS = 520;
const TICK_MS = 1000;
// Colours can be changed by the player, so screen readers hear a number, not a colour name.
const nameOf = ( colour ) => `colour ${ colour }`;
const COLOUR_INPUTS = DEFAULT_COLOURS.map( ( _, index ) => `
				<label class="orbs__swatch"><input type="color" data-colour-input="${ index }"><span>Colour ${ index + 1 }</span></label>` ).join( '' );

const TEMPLATE = `
	<section class="orbs__game" aria-labelledby="orbs-title">
		<nav class="orbs__back" aria-label="Site"><a class="chat__button" href="/games/">← All games</a></nav>
		<header class="orbs__bar">
			<h2 id="orbs-title" class="orbs__title">Lines</h2>
			<p class="orbs__stat">Score <strong data-score>0</strong></p>
			<p class="orbs__stat">Best <strong data-best>0</strong></p>
			<p class="orbs__stat">Time <strong data-time>0:00</strong></p>
			<p class="orbs__stat orbs__next" aria-label="Next orbs"><span data-next></span></p>
			<button class="chat__button" type="button" data-undo aria-keyshortcuts="Control+Z">Undo</button>
			<button class="chat__button" type="button" data-new>New game</button>
		</header>
		<div class="orbs__board" role="grid" aria-label="Board, 9 by 9" data-board></div>
		<p class="orbs__status" aria-live="polite" data-status>Pick an orb, then a free cell. Five or more in a line disappear.</p>
		<details class="orbs__options">
			<summary class="chat__button">Options</summary>
			<fieldset class="orbs__colours">
				<legend>Orb colours</legend>${ COLOUR_INPUTS }
				<button class="chat__button" type="button" data-reset-colours>Default colours</button>
			</fieldset>
			<label class="orbs__toggle"><input type="checkbox" data-preview-toggle> Show where the next three orbs will land (small orbs)</label>
			<fieldset class="orbs__covered" data-covered>
				<legend>When an orb is moved onto a small orb, the small orb…</legend>
				<label><input type="radio" name="orbs-covered" value="origin"> appears where the moved orb came from</label>
				<label><input type="radio" name="orbs-covered" value="random"> appears on a new random cell</label>
				<label><input type="radio" name="orbs-covered" value="skip"> does not appear at all</label>
			</fieldset>
		</details>${ SAVES_TEMPLATE }
	</section>`;

/** The Lines page (/games/lines/): the board as a grid of buttons, the game kept in this browser. */
export class OrbsApp {
	constructor( root, store = new PreferenceStore() ) {
		this.root = root;
		this.store = store;
		this.selected = -1;
		this.focused = 0;
		this.busy = false;
		this.timer = 0;
		this.clock = 0;
		// The clock runs from the first move of a game (or a resumed game that has time on it) until it ends.
		this.playing = false;
	}

	start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.board = this.root.querySelector( '[data-board]' );
		this.status = this.root.querySelector( '[data-status]' );
		this.cells = this.buildCells();
		this.game = OrbsGame.restore( this.readSave() ) ?? new OrbsGame();
		this.colours = parseColours( this.store.read( COLOURS_KEY ) );
		this.preview = this.store.read( PREVIEW_KEY ) !== '0';
		const rule = this.store.read( COVERED_KEY );
		this.coveredRule = COVERED_RULES.includes( rule ) ? rule : 'origin';
		this.bindOptions();
		this.best = Math.max( 0, Number.parseInt( this.store.read( BEST_KEY ) ?? '0', 10 ) || 0 );
		this.root.querySelector( '[data-new]' ).addEventListener( 'click', () => this.newGame() );
		this.root.querySelector( '[data-undo]' ).addEventListener( 'click', () => this.undo() );
		this.root.addEventListener( 'keydown', ( event ) => {
			if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 'z' && event.target.type !== 'text' ) {
				event.preventDefault();
				this.undo();
			}
		} );
		this.board.addEventListener( 'click', ( event ) => this.onClick( event ) );
		this.board.addEventListener( 'keydown', ( event ) => this.onKey( event ) );
		document.addEventListener( Page.LEAVING, () => {
			clearTimeout( this.timer );
			clearInterval( this.clock );
		}, { once: true } );
		this.playing = this.game.seconds > 0;
		this.clock = setInterval( () => this.tick(), TICK_MS );
		new SavedGames( this.root, {
			current: () => this.game,
			load: ( data ) => this.load( data ),
			say: ( text ) => this.say( text ),
		} ).start();
		this.render();
	}

	bindOptions() {
		const toggle = this.root.querySelector( '[data-preview-toggle]' );
		toggle.checked = this.preview;
		toggle.addEventListener( 'change', () => {
			this.preview = toggle.checked;
			this.store.write( PREVIEW_KEY, this.preview ? '1' : '0' );
			this.applyRule();
			this.render();
		} );
		const covered = this.root.querySelector( '[data-covered]' );
		covered.querySelector( `[value="${ this.coveredRule }"]` ).checked = true;
		covered.addEventListener( 'change', ( event ) => {
			if ( COVERED_RULES.includes( event.target.value ) ) {
				this.coveredRule = event.target.value;
				this.store.write( COVERED_KEY, this.coveredRule );
				this.applyRule();
			}
		} );
		this.root.querySelector( '.orbs__colours' ).addEventListener( 'input', ( event ) => {
			const index = Number( event.target.dataset.colourInput );
			if ( Number.isInteger( index ) && index >= 0 && index < this.colours.length ) {
				this.colours[ index ] = event.target.value;
				this.saveColours();
			}
		} );
		this.root.querySelector( '[data-reset-colours]' ).addEventListener( 'click', () => {
			this.colours = [ ...DEFAULT_COLOURS ];
			this.saveColours();
		} );
		this.applyColours();
		this.applyRule();
	}

	/** The covered rule only applies while the small orbs are shown; hidden ones land on a random cell, as they always did. */
	applyRule() {
		this.root.querySelector( '[data-covered]' ).hidden = ! this.preview;
		this.game?.setCoveredRule( this.preview ? this.coveredRule : 'random' );
	}

	saveColours() {
		this.store.write( COLOURS_KEY, JSON.stringify( this.colours ) );
		this.applyColours();
	}

	/** The colours as CSS variables on the game (orbs.scss paints with them) and in the colour pickers. */
	applyColours() {
		this.colours.forEach( ( colour, index ) => {
			this.root.style.setProperty( `--orb-${ index + 1 }`, colour );
			this.root.querySelector( `[data-colour-input="${ index }"]` ).value = colour;
		} );
	}

	readSave() {
		const saved = this.store.read( SAVE_KEY );
		if ( saved === null ) {
			return null;
		}
		try {
			return JSON.parse( saved );
		} catch ( error ) {
			console.warn( '[Lines] the saved game is unreadable, starting a new one', error );
			return null;
		}
	}

	buildCells() {
		const cells = [];
		for ( let row = 0; row < SIZE; row++ ) {
			const line = document.createElement( 'div' );
			line.setAttribute( 'role', 'row' );
			for ( let column = 0; column < SIZE; column++ ) {
				const cell = document.createElement( 'button' );
				cell.type = 'button';
				cell.className = 'orbs__cell';
				cell.setAttribute( 'role', 'gridcell' );
				cell.dataset.cell = String( row * SIZE + column );
				cell.tabIndex = row === 0 && column === 0 ? 0 : -1;
				line.append( cell );
				cells.push( cell );
			}
			this.board.append( line );
		}
		return cells;
	}

	newGame() {
		this.replace( new OrbsGame() );
		this.say( 'New game.' );
	}

	/** Takes a saved game's data (from the Saved games panel); false when it is not a valid game. */
	load( data ) {
		const game = OrbsGame.restore( data );
		if ( game ) {
			this.replace( game );
		}
		return game !== null;
	}

	replace( game ) {
		clearTimeout( this.timer );
		this.busy = false;
		this.board.classList.remove( 'orbs__board--moving' );
		this.selected = -1;
		this.game = game;
		this.applyRule();
		this.playing = game.seconds > 0;
		this.render();
	}

	undo() {
		if ( this.busy || ! this.game.undo() ) {
			return;
		}
		this.selected = -1;
		this.say( 'Move undone.' );
		this.render();
	}

	/** One second of play: only while the game runs and the page is in view. */
	tick() {
		if ( ! this.playing || this.game.over || document.visibilityState !== 'visible' ) {
			return;
		}
		this.game.seconds++;
		this.showTime();
		this.store.write( SAVE_KEY, JSON.stringify( this.game.save() ) );
	}

	showTime() {
		this.root.querySelector( '[data-time]' ).textContent = formatDuration( this.game.seconds );
	}

	onClick( event ) {
		const button = event.target.closest( '[data-cell]' );
		if ( button && ! this.busy ) {
			this.choose( Number( button.dataset.cell ) );
		}
	}

	/** Arrow keys move the focus over the board (one tab stop); Enter and Space press the cell as usual. */
	onKey( event ) {
		const steps = { ArrowUp: -SIZE, ArrowDown: SIZE, ArrowLeft: -1, ArrowRight: 1 };
		if ( ! ( event.key in steps ) ) {
			return;
		}
		event.preventDefault();
		const target = this.focused + steps[ event.key ];
		const sameRow = Math.abs( steps[ event.key ] ) === SIZE || Math.floor( target / SIZE ) === Math.floor( this.focused / SIZE );
		if ( target >= 0 && target < SIZE * SIZE && sameRow ) {
			this.cells[ this.focused ].tabIndex = -1;
			this.focused = target;
			this.cells[ target ].tabIndex = 0;
			this.cells[ target ].focus();
		}
	}

	choose( cell ) {
		this.focused = cell;
		if ( this.game.over ) {
			return;
		}
		if ( this.game.board[ cell ] !== 0 ) {
			this.selected = this.selected === cell ? -1 : cell;
			this.render();
			return;
		}
		if ( this.selected === -1 ) {
			return;
		}
		const colour = this.game.board[ this.selected ];
		// The board as it was: shown while the orb travels, so nothing lands, drops or clears before it arrives.
		const before = this.game.snapshot();
		const result = this.game.move( this.selected, cell );
		if ( ! result.moved ) {
			this.say( 'No free path to that cell.' );
			return;
		}
		this.selected = -1;
		this.playing = true;
		before.board[ result.path[ 0 ] ] = 0;
		this.animate( result.path, colour, before, () => this.finish( result ) );
	}

	/** The orb hops cell by cell along its path over the board as it was; then the board after the move. */
	animate( path, colour, before, done ) {
		this.busy = true;
		this.render( before );
		this.board.classList.add( 'orbs__board--moving' );
		let index = 0;
		const step = () => {
			const from = this.cells[ path[ index ] ];
			from.dataset.colour = String( before.board[ path[ index ] ] );
			delete from.dataset.hop;
			index++;
			const to = this.cells[ path[ index ] ];
			to.dataset.colour = String( colour );
			to.dataset.hop = '';
			this.timer = setTimeout( index < path.length - 1 ? step : () => {
				delete to.dataset.hop;
				this.board.classList.remove( 'orbs__board--moving' );
				done();
			}, STEP_MS );
		};
		step();
	}

	finish( result ) {
		if ( result.cleared.length ) {
			this.say( `${ result.cleared.length } orbs cleared.` );
		}
		if ( this.game.score > this.best ) {
			this.best = this.game.score;
			this.store.write( BEST_KEY, String( this.best ) );
		}
		if ( this.game.over ) {
			this.say( `The board is full. Final score ${ this.game.score } in ${ formatDuration( this.game.seconds ) }.` );
		}
		this.render();
		this.explode( result.burst );
	}

	/** The orbs of a completed line stay in view and burst, then the board shows them gone. */
	explode( burst ) {
		const cells = Object.keys( burst ).map( Number );
		if ( cells.length === 0 ) {
			this.busy = false;
			return;
		}
		for ( const cell of cells ) {
			this.cells[ cell ].dataset.colour = String( burst[ cell ] );
			this.cells[ cell ].dataset.burst = '';
		}
		this.timer = setTimeout( () => {
			this.busy = false;
			this.render();
		}, BURST_MS );
	}

	/** Draws `view` (the game, or a snapshot of it while an orb travels): its board, waiting orbs and their cells. */
	render( view = this.game ) {
		view.board.forEach( ( shown, cell ) => {
			const button = this.cells[ cell ];
			button.dataset.colour = String( shown );
			delete button.dataset.burst;
			const waiting = this.preview && shown === 0 ? view.nextCells.indexOf( cell ) : -1;
			button.dataset.preview = waiting === -1 ? '0' : String( view.next[ waiting ] );
			const landing = waiting === -1 ? '' : `, next ${ nameOf( view.next[ waiting ] ) } orb lands here`;
			button.setAttribute( 'aria-label', `Row ${ Math.floor( cell / SIZE ) + 1 }, column ${ ( cell % SIZE ) + 1 }: ${ shown ? nameOf( shown ) + ' orb' : 'free' }${ landing }` );
			button.setAttribute( 'aria-selected', String( cell === this.selected ) );
		} );
		this.root.querySelector( '[data-score]' ).textContent = String( view.score );
		this.root.querySelector( '[data-best]' ).textContent = String( this.best );
		this.showTime();
		this.root.querySelector( '[data-next]' ).innerHTML = view.next
			.map( ( colour ) => `<span class="orbs__orb" data-colour="${ colour }" title="${ nameOf( colour ) }"></span>` ).join( '' );
		this.board.classList.toggle( 'orbs__board--over', this.game.over );
		this.root.querySelector( '[data-undo]' ).disabled = ! this.game.canUndo;
		this.store.write( SAVE_KEY, JSON.stringify( this.game.save() ) );
	}

	say( text ) {
		this.status.textContent = text;
	}
}
