// The info bar and the controls of the roulette's 3D table (roulette-3.js), as real buttons over the scene: the
// coins, the bet, the history and the winning number above the table; the chips, the multipliers and the game's
// buttons under it. They call the game's own code (MiniRouletteGame.js), as its canvas buttons did.

const MULTIPLIERS = [ 'x1', 'x2', 'x3', 'x4', 'x5' ];
const ACTIONS = [ [ 'clear', 'Clear' ], [ 'remove', 'Remove' ], [ 'undo', 'Undo' ], [ 'redo', 'Redo' ], [ 'rebet', 'Re-bet' ], [ 'spin', 'Spin' ] ];
const HISTORY = 12;
const COLOUR_NAMES = { red: 'Red', black: 'Black', green: 'Green' };

/** What the winning number shows: nothing yet, a spin under way, or the number with its colour, parity and winnings. */
function winning( game ) {
	if ( game.winningDisplayState === 'spinning' ) {
		return { number: '…', colour: 'none', note: 'Spinning' };
	}
	const number = game.lastWinningNumber;
	if ( game.winningDisplayState !== 'result' || number === null || number === undefined ) {
		return { number: '–', colour: 'none', note: 'Place your bets' };
	}
	const text = String( number );
	const colour = game.getNumberColorClass( text );
	const parity = /^0+$/.test( text ) ? [] : [ Number( text ) % 2 === 0 ? 'Even' : 'Odd' ];
	return { number: text, colour, note: [ COLOUR_NAMES[ colour ], ...parity, `Won ${ game.lastWonCredits ?? 0 }` ].join( ' · ' ) };
}

/**
 * Everything the bar and the controls show, from the game as it is now.
 *
 * @param {object} game the roulette element (MiniRouletteGame.js's game)
 * @param {number[]} values the chips to choose from
 */
export function hudState( game, values ) {
	const bet = game.calculateTotalBet?.() ?? 0;
	const multiplier = game.betMultiplier || 1;
	const enabled = new Map( ( game.controlButtons ?? [] ).map( ( button ) => [ button.key, Boolean( button.enabled ) ] ) );
	const buttons = {};
	for ( const key of MULTIPLIERS ) {
		buttons[ key ] = { enabled: true, pressed: game.activeMultiplier === key };
	}
	for ( const [ key ] of ACTIONS ) {
		buttons[ key ] = { enabled: enabled.get( key ) ?? false, pressed: false };
	}
	// Free physics (the page's option): the ball is only watched, no bet is needed.
	buttons.spin.enabled ||= Boolean( game.freePhysics ) && ! game.isSpinning && ! game.wheelAnimating;
	buttons.remove = { enabled: true, pressed: Boolean( game.removeMode ), label: game.removeMode ? 'Stop removing' : 'Remove' };
	return {
		coins: game.state?.credits === null ? '–' : String( Math.max( 0, ( game.state?.credits ?? 0 ) - bet ) ), // null: not told yet
		bet: multiplier > 1 ? `${ bet } ×${ multiplier }` : String( bet ),
		chips: values.map( ( value ) => ( { value, colour: game.getChipColor( value ), pressed: game.currentChipValue === value } ) ),
		buttons,
		win: winning( game ),
		history: ( game.winningHistory ?? [] ).slice( 0, HISTORY ).map( ( number ) => ( { number: String( number ), colour: game.getNumberColorClass( String( number ) ) } ) ),
	};
}

const element = ( tag, className, text ) => Object.assign( document.createElement( tag ), { className, ...( text === undefined ? {} : { textContent: text } ) } );

/** The bar above the table and the controls under it; update() shows the game as it is now. */
export class RouletteHud {
	/**
	 * @param {object} game the roulette element
	 * @param {HTMLElement} parent where the bar and the controls go (the game's board section)
	 * @param {number[]} values the chips to choose from
	 * @param {(value: number) => {u: number, v: number, radius: number}} picture where the game draws the chip of a
	 *   value on its table canvas: each chip button shows that picture, as the chips on the 3D table do; without it
	 *   (a game with no table canvas: the Roulette Room's terminal) a chip shows its value on its colour
	 * @param {string[]|null} [only] the game's buttons to show, of clear, remove, undo, redo, rebet and spin; then
	 *   there are no multipliers and no Options either. null: everything
	 */
	constructor( game, parent, values, picture = null, only = null ) {
		this.game = game;
		this.values = values;
		this.picture = picture;
		this.painted = false;
		this.shown = '';
		this.info = element( 'header', 'hud-info' );
		this.info.setAttribute( 'aria-label', 'Coins, bet and winning numbers' );
		const stat = ( label ) => {
			const box = element( 'div', 'hud-stat' );
			const value = element( 'dd', 'hud-stat-value' );
			box.append( element( 'dt', 'hud-stat-label', label ), value );
			return [ box, value ];
		};
		const stats = element( 'dl', 'hud-stats' );
		const [ coinsBox, coins ] = stat( 'Coins' );
		const [ betBox, bet ] = stat( 'Bet' );
		stats.append( coinsBox, betBox );
		const history = element( 'div', 'hud-history' );
		this.historyList = element( 'ol', 'hud-history-list' );
		this.historyList.setAttribute( 'aria-label', 'Last winning numbers, newest first' );
		history.append( element( 'span', 'hud-label', 'History' ), this.historyList );
		const win = element( 'output', 'hud-win' );
		win.setAttribute( 'aria-live', 'polite' );
		win.setAttribute( 'aria-label', 'Winning number' );
		const winText = element( 'div', 'hud-win-text' );
		const winNote = element( 'span', 'hud-win-note' );
		const winNumber = element( 'span', 'hud-win-number' );
		winText.append( element( 'span', 'hud-label', 'Winning number' ), winNote );
		win.append( winText, winNumber );
		// The game's messages (not enough credits, too many chips…), shown here a moment instead of as toasts.
		this.message = element( 'p', 'hud-message' );
		this.message.setAttribute( 'role', 'status' );
		this.info.append( stats, history, this.message, win );
		Object.assign( this, { coins, bet, winNote, winNumber } );

		this.controls = element( 'div', 'hud-controls' );
		this.controls.setAttribute( 'role', 'toolbar' );
		this.controls.setAttribute( 'aria-label', 'Chips and bets' );
		const group = ( label, className ) => {
			const box = element( 'div', `hud-group ${ className }` );
			box.setAttribute( 'role', 'group' );
			box.setAttribute( 'aria-label', label );
			this.controls.append( box );
			return box;
		};
		const button = ( box, className, text, data ) => {
			const one = Object.assign( element( 'button', className, text ), { type: 'button' } );
			Object.assign( one.dataset, data );
			box.append( one );
			return one;
		};
		const chips = group( 'Chip value', 'hud-chips' );
		this.chipButtons = values.map( ( value ) => {
			const chip = button( chips, 'hud-chip', undefined, { chip: value } );
			chip.setAttribute( 'aria-label', `Chip of ${ value }` );
			chip.append( picture ? Object.assign( document.createElement( 'canvas' ), { width: 76, height: 76 } ) : element( 'span', 'hud-chip-value', String( value ) ) );
			return chip;
		} );
		this.actionButtons = new Map();
		if ( ! only ) {
			const multipliers = group( 'Multiplier', 'hud-multipliers' );
			MULTIPLIERS.forEach( ( key ) => this.actionButtons.set( key, button( multipliers, 'hud-button hud-multiplier', key, { action: key } ) ) );
		}
		const actions = group( 'Bets', 'hud-actions' );
		for ( const [ key, label ] of ACTIONS.filter( ( [ action ] ) => ! only || only.includes( action ) ) ) {
			this.actionButtons.set( key, button( actions, `hud-button hud-${ key }`, label, { action: key } ) );
		}
		this.controls.addEventListener( 'click', ( event ) => this.#press( event.target.closest( 'button[data-chip], button[data-action]' ) ) );
		parent.append( this.info, this.controls );
		// The scene leaves room for the controls as they are: one row, or more when the window is too narrow for one.
		this.sizer = new ResizeObserver( () => parent.style.setProperty( '--controls-height', `${ this.controls.offsetHeight }px` ) );
		this.sizer.observe( this.controls );
		if ( ! only ) {
			this.#buildOptions();
		}
	}

	#buildOptions() {
		// Options, at the left end: the game's history and logs (its own dialogs), and what the page adds (optionsPanel).
		const options = element( 'details', 'hud-options' );
		options.append( element( 'summary', 'hud-button hud-options-toggle', 'Options' ) );
		this.optionsPanel = element( 'div', 'hud-options-panel' );
		for ( const [ label, opener ] of [ [ 'History', 'historyButton' ], [ 'Logs', 'logsButton' ] ] ) {
			const one = Object.assign( element( 'button', 'hud-button', label ), { type: 'button' } );
			one.addEventListener( 'click', () => {
				options.open = false;
				this.game[ opener ]?.click();
			} );
			this.optionsPanel.append( one );
		}
		options.append( this.optionsPanel );
		this.controls.prepend( options ); // first, on the left: the same bar in the 3D and the flat table
	}

	/** Shows one of the game's messages in the bar for a moment. */
	say( text ) {
		this.message.textContent = text;
		clearTimeout( this.messageTimer );
		this.messageTimer = setTimeout( () => {
			this.message.textContent = '';
		}, 6000 );
	}

	#press( button ) {
		if ( ! button || button.disabled ) {
			return;
		}
		if ( button.dataset.chip ) {
			this.game.currentChipValue = Number( button.dataset.chip );
			this.game.drawRouletteCanvas();
			return;
		}
		this.game.handleButtonClick( button.dataset.action );
		this.update(); // the game redraws for most buttons, not for all
	}

	/** Each chip button shows the picture of its chip from the game's table canvas, once the game has drawn it. */
	#paintChips() {
		const table = this.game.rouletteCanvas;
		if ( this.painted || ! this.picture || ! table?.width ) {
			return;
		}
		this.painted = true;
		this.values.forEach( ( value, index ) => {
			const { u, v, radius } = this.picture( value );
			const size = radius * 2 * table.width;
			const canvas = this.chipButtons[ index ].querySelector( 'canvas' );
			const ctx = canvas.getContext( '2d' );
			ctx.beginPath();
			ctx.arc( canvas.width / 2, canvas.height / 2, canvas.width / 2, 0, Math.PI * 2 );
			ctx.clip();
			ctx.drawImage( table, ( u - radius ) * table.width, v * table.height - size / 2, size, size, 0, 0, canvas.width, canvas.height );
		} );
	}

	/** Shows the game as it is now; nothing is touched when nothing has changed (the game redraws on every frame at times). */
	update() {
		this.#paintChips();
		const state = hudState( this.game, this.values );
		const key = JSON.stringify( state );
		if ( key === this.shown ) {
			return;
		}
		this.shown = key;
		this.coins.textContent = state.coins;
		this.bet.textContent = state.bet;
		this.winNumber.textContent = state.win.number;
		this.winNumber.dataset.colour = state.win.colour;
		this.winNote.textContent = state.win.note;
		this.historyList.replaceChildren( ...state.history.map( ( { number, colour } ) => {
			const item = element( 'li', 'hud-history-number', number );
			item.dataset.colour = colour;
			return item;
		} ) );
		state.chips.forEach( ( { colour, pressed }, index ) => {
			this.chipButtons[ index ].style.setProperty( '--chip', colour );
			this.chipButtons[ index ].setAttribute( 'aria-pressed', String( pressed ) );
		} );
		for ( const [ name, { enabled, pressed, label } ] of Object.entries( state.buttons ) ) {
			const button = this.actionButtons.get( name );
			if ( ! button ) {
				continue; // not one of this game's buttons
			}
			button.disabled = ! enabled;
			if ( MULTIPLIERS.includes( name ) || name === 'remove' ) {
				button.setAttribute( 'aria-pressed', String( pressed ) );
			}
			if ( label ) {
				button.textContent = label;
			}
		}
	}
}
