/**
 * Klondike solitaire: seven columns, four foundations built up by suit, a stock turned one or three cards at a time
 * onto the waste (only the waste's top card plays). Vegas mode: dollars instead of points (a $52 stake, $5 per card on a
 * foundation) and only one pass through the stock in draw one, three in draw three. Pure logic, no DOM: tested in tests/unit. A card is {suit 0–3 (♠ ♥ ♦ ♣), rank 1–13, up}.
 */
export const SUITS = 4;
export const RANKS = 13;
const COLUMNS = 7;
// Snapshots kept for undo; each is ~52 small objects, so the cap keeps memory small in a long game.
const UNDO_LIMIT = 500;
const VEGAS_STAKE = 52;
const VEGAS_PAY = 5;

export const isRed = ( suit ) => suit === 1 || suit === 2;

const copyPile = ( pile ) => pile.map( ( c ) => ( { ...c } ) );
const isCard = ( c ) => c && Number.isInteger( c.suit ) && c.suit >= 0 && c.suit < SUITS
	&& Number.isInteger( c.rank ) && c.rank >= 1 && c.rank <= RANKS && typeof c.up === 'boolean';
const arePiles = ( list, length ) => Array.isArray( list ) && list.length === length && list.every( ( p ) => Array.isArray( p ) && p.every( isCard ) );
/** True when the piles hold each of the 52 cards exactly once. */
const isFullDeck = ( piles ) => {
	const all = piles.flat();
	return all.length === SUITS * RANKS && new Set( all.map( ( c ) => c.suit * RANKS + c.rank ) ).size === all.length;
};

export class KlondikeGame {
	/**
	 * @param {function(): number} random values in [0, 1); injectable for tests
	 * @param {number} drawCount cards turned per draw: 1 or 3
	 * @param {boolean} vegas Vegas scoring and pass limit
	 */
	constructor( random = Math.random, drawCount = 1, vegas = false ) {
		if ( drawCount !== 1 && drawCount !== 3 ) {
			throw new RangeError( `drawCount must be 1 or 3, got ${ drawCount }` );
		}
		if ( typeof vegas !== 'boolean' ) {
			throw new RangeError( `vegas must be a boolean, got ${ vegas }` );
		}
		this.drawCount = drawCount;
		this.vegas = vegas;
		this.score = vegas ? -VEGAS_STAKE : 0;
		// Which pass through the stock this is; a recycle starts the next one.
		this.pass = 1;
		const deck = [];
		for ( let suit = 0; suit < SUITS; suit++ ) {
			for ( let rank = 1; rank <= RANKS; rank++ ) {
				deck.push( { suit, rank, up: false } );
			}
		}
		// Fisher–Yates.
		for ( let i = deck.length - 1; i > 0; i-- ) {
			const j = Math.min( i, Math.floor( random() * ( i + 1 ) ) );
			[ deck[ i ], deck[ j ] ] = [ deck[ j ], deck[ i ] ];
		}
		this.tableau = Array.from( { length: COLUMNS }, ( _, column ) => deck.splice( 0, column + 1 ) );
		this.tableau.forEach( ( column ) => {
			column[ column.length - 1 ].up = true;
		} );
		this.stock = deck;
		this.waste = [];
		this.foundations = Array.from( { length: SUITS }, () => [] );
		this.moves = 0;
		this.history = [];
		// The deal as dealt, for restart(); null for games saved before it was kept.
		this.initial = { tableau: this.tableau.map( copyPile ), stock: copyPile( this.stock ) };
	}

	get canRestart() {
		return this.initial !== null;
	}

	/** Deals the starting layout again: as a new game (a Vegas stake again), with no undo. False without one. */
	restart() {
		if ( ! this.initial ) {
			return false;
		}
		this.tableau = this.initial.tableau.map( copyPile );
		this.stock = copyPile( this.initial.stock );
		this.waste = [];
		this.foundations = Array.from( { length: SUITS }, () => [] );
		this.moves = 0;
		this.history = [];
		this.pass = 1;
		this.score = this.vegas ? -VEGAS_STAKE : 0;
		return true;
	}

	/** Passes through the stock allowed: Vegas 1 (draw one) or 3 (draw three), otherwise no limit. */
	get passLimit() {
		if ( ! this.vegas ) {
			return Infinity;
		}
		return this.drawCount === 1 ? 1 : 3;
	}

	/** True when a draw now would turn the waste back into the stock. */
	get canRecycle() {
		return this.stock.length === 0 && this.waste.length > 0 && this.pass < this.passLimit;
	}

	get won() {
		return this.foundations.every( ( pile ) => pile.length === RANKS );
	}

	/**
	 * True once nothing is hidden (no face-down card, empty stock, at most one waste card) and cards remain:
	 * then the lowest card left is always on top of a pile and fits its foundation, so the game can play itself out.
	 */
	get finishable() {
		const left = this.waste.length + this.tableau.reduce( ( sum, column ) => sum + column.length, 0 );
		return left > 0 && this.stock.length === 0 && this.waste.length <= 1 && this.tableau.every( ( column ) => column.every( ( c ) => c.up ) );
	}

	/** The source of the lowest top card that fits its foundation (for finishing), or null. */
	autoMove() {
		const sources = [ { pile: 'waste' }, ...this.tableau.map( ( column, index ) => ( { pile: 'tableau', index, card: column.length - 1 } ) ) ];
		let best = null;
		for ( const source of sources ) {
			const cards = this.lift( source );
			const fits = cards && cards.length === 1 && this.fits( cards, { pile: 'foundation', index: cards[ 0 ].suit }, this.foundations[ cards[ 0 ].suit ] );
			if ( fits && ( best === null || cards[ 0 ].rank < best.rank ) ) {
				best = { source, rank: cards[ 0 ].rank };
			}
		}
		return best?.source ?? null;
	}

	/** Takes back the last draw or move; false when there is nothing to take back. */
	undo() {
		const last = this.history.pop();
		if ( ! last ) {
			return false;
		}
		Object.assign( this, last );
		return true;
	}

	remember() {
		const { tableau, foundations, stock, waste, moves, score, pass } = this.save();
		this.history.push( { tableau, foundations, stock, waste, moves, score, pass } );
		if ( this.history.length > UNDO_LIMIT ) {
			this.history.shift();
		}
	}

	/** Turns the top one or three stock cards onto the waste, or the whole waste back when the stock is empty. */
	draw() {
		if ( this.stock.length === 0 && ! this.canRecycle ) {
			return false;
		}
		this.remember();
		if ( this.stock.length ) {
			const turned = this.stock.splice( -this.drawCount ).reverse();
			turned.forEach( ( c ) => {
				c.up = true;
			} );
			this.waste.push( ...turned );
		} else {
			this.stock = this.waste.reverse().map( ( c ) => ( { ...c, up: false } ) );
			this.waste = [];
			this.pass++;
		}
		this.moves++;
		return true;
	}

	/**
	 * The cards a source position would lift, or null. Sources: {pile: 'waste'}, {pile: 'foundation', index},
	 * {pile: 'tableau', index, card} (card = position in the column; it and everything above it move).
	 */
	lift( source ) {
		const pile = this.pileOf( source );
		if ( ! pile || pile.length === 0 ) {
			return null;
		}
		if ( source.pile !== 'tableau' ) {
			return [ pile[ pile.length - 1 ] ];
		}
		const from = source.card;
		if ( ! Number.isInteger( from ) || from < 0 || from >= pile.length || ! pile[ from ].up ) {
			return null;
		}
		const run = pile.slice( from );
		const ordered = run.every( ( c, i ) => i === 0 || ( c.rank === run[ i - 1 ].rank - 1 && isRed( c.suit ) !== isRed( run[ i - 1 ].suit ) ) );
		return ordered ? run : null;
	}

	/** Moves the cards at `source` onto `target` ({pile: 'tableau' | 'foundation', index}) when the rules allow it. */
	move( source, target ) {
		const cards = this.lift( source );
		const pile = this.pileOf( target );
		if ( ! cards || ! pile || pile === this.pileOf( source ) || ! this.fits( cards, target, pile ) ) {
			return false;
		}
		this.remember();
		this.pileOf( source ).splice( -cards.length );
		pile.push( ...cards );
		const rest = this.pileOf( source );
		if ( source.pile === 'tableau' && rest.length ) {
			rest[ rest.length - 1 ].up = true;
		}
		if ( this.vegas ) {
			this.score += ( target.pile === 'foundation' ? VEGAS_PAY : 0 ) - ( source.pile === 'foundation' ? VEGAS_PAY : 0 );
		}
		this.moves++;
		return true;
	}

	/** Moves the single card at `source` to the foundation of its suit, if it is the next one there. */
	toFoundation( source ) {
		const cards = this.lift( source );
		return cards !== null && cards.length === 1 && this.move( source, { pile: 'foundation', index: cards[ 0 ].suit } );
	}

	fits( cards, target, pile ) {
		const top = pile[ pile.length - 1 ];
		const [ first ] = cards;
		if ( target.pile === 'foundation' ) {
			return cards.length === 1 && first.suit === target.index && first.rank === ( top ? top.rank + 1 : 1 );
		}
		if ( target.pile !== 'tableau' ) {
			return false;
		}
		return top ? top.up && first.rank === top.rank - 1 && isRed( first.suit ) !== isRed( top.suit ) : first.rank === RANKS;
	}

	pileOf( position ) {
		const valid = ( list ) => Number.isInteger( position?.index ) && position.index >= 0 && position.index < list.length;
		switch ( position?.pile ) {
			case 'waste':
				return this.waste;
			case 'tableau':
				return valid( this.tableau ) ? this.tableau[ position.index ] : null;
			case 'foundation':
				return valid( this.foundations ) ? this.foundations[ position.index ] : null;
			default:
				return null;
		}
	}

	save() {
		const initial = this.initial && { tableau: this.initial.tableau.map( copyPile ), stock: copyPile( this.initial.stock ) };
		return { tableau: this.tableau.map( copyPile ), foundations: this.foundations.map( copyPile ), stock: copyPile( this.stock ), waste: copyPile( this.waste ),
			moves: this.moves, drawCount: this.drawCount, vegas: this.vegas, score: this.score, pass: this.pass, initial };
	}

	/** A game from save(), or null unless it holds each of the 52 cards exactly once. Saves without drawCount are draw one; without vegas, standard. */
	static restore( data ) {
		if ( ! data || ! arePiles( data.tableau, COLUMNS ) || ! arePiles( data.foundations, SUITS ) || ! arePiles( [ data.stock, data.waste ], 2 )
			|| ! Number.isInteger( data.moves ) || data.moves < 0 || ! [ undefined, 1, 3 ].includes( data.drawCount )
			|| ! [ undefined, true, false ].includes( data.vegas ) || ! [ 'undefined', 'number' ].includes( typeof data.score ) ) {
			return null;
		}
		if ( ! isFullDeck( [ ...data.tableau, ...data.foundations, data.stock, data.waste ] ) ) {
			return null;
		}
		const initial = data.initial ?? null;
		if ( initial !== null && ! ( arePiles( initial.tableau, COLUMNS ) && arePiles( [ initial.stock ], 1 ) && isFullDeck( [ ...initial.tableau, initial.stock ] ) ) ) {
			return null;
		}
		const game = new KlondikeGame( Math.random, data.drawCount ?? 1, data.vegas ?? false );
		const score = data.score ?? game.score;
		const pass = data.pass ?? 1;
		if ( ! Number.isInteger( score ) || ! Number.isInteger( pass ) || pass < 1 || pass > game.passLimit ) {
			return null;
		}
		Object.assign( game, structuredClone( { tableau: data.tableau, foundations: data.foundations, stock: data.stock, waste: data.waste, moves: data.moves } ) );
		game.score = score;
		game.pass = pass;
		game.initial = initial && structuredClone( { tableau: initial.tableau, stock: initial.stock } );
		return game;
	}
}
