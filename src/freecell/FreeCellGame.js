/**
 * FreeCell solitaire: 52 cards face up in eight columns, four free cells, four foundations built up by suit.
 * Pure logic, no DOM: tested in tests/unit. A card is {suit 0–3 (♠ ♥ ♦ ♣), rank 1–13}.
 * Foundations are kept as heights (0–13) per suit, since a foundation only ever shows its top card.
 */
export const SUITS = 4;
export const RANKS = 13;
export const COLUMNS = 8;
export const CELLS = 4;
export const MAX_DEAL = 1000000;
const HISTORY_LIMIT = 500;

export const isRed = ( suit ) => suit === 1 || suit === 2;

/** True when `upper` may sit on `lower` in a column: one rank lower, the other colour. */
const stacks = ( upper, lower ) => upper.rank === lower.rank - 1 && isRed( upper.suit ) !== isRed( lower.suit );

/**
 * The 52 cards of a numbered deal, in dealing order (card i goes to column i % 8).
 * Uses the classic numbered-deal generator (a 31-bit LCG), so deal numbers match the well-known FreeCell deals.
 */
export function dealCards( deal ) {
	if ( ! Number.isInteger( deal ) || deal < 1 || deal > MAX_DEAL ) {
		throw new RangeError( `deal must be an integer from 1 to ${ MAX_DEAL }, got ${ deal }` );
	}
	let seed = deal;
	const next = () => {
		seed = ( seed * 214013 + 2531011 ) % 0x80000000; // the product stays below 2^53, so this is exact
		return Math.floor( seed / 0x10000 );
	};
	const deck = Array.from( { length: 52 }, ( _, i ) => 51 - i );
	for ( let i = 0; i < 51; i++ ) {
		const j = 51 - ( next() % ( 52 - i ) );
		[ deck[ i ], deck[ j ] ] = [ deck[ j ], deck[ i ] ];
	}
	// The generator numbers cards rank-major with suits ♣ ♦ ♥ ♠; ours are ♠ ♥ ♦ ♣, the reverse.
	return deck.map( ( id ) => ( { suit: 3 - ( id % 4 ), rank: Math.floor( id / 4 ) + 1 } ) );
}

/** A card may go home on its own once both lower cards of the other colour are already up (nothing can need it). */
export function isSafeHome( card, foundations ) {
	if ( card.rank <= 2 ) {
		return true;
	}
	const others = isRed( card.suit ) ? [ 0, 3 ] : [ 1, 2 ];
	return others.every( ( suit ) => foundations[ suit ] >= card.rank - 1 );
}

export class FreeCellGame {
	constructor( deal = 1 ) {
		const cards = dealCards( deal );
		this.deal = deal;
		this.columns = Array.from( { length: COLUMNS }, ( _, column ) => cards.filter( ( _card, i ) => i % COLUMNS === column ) );
		this.cells = Array( CELLS ).fill( null );
		this.foundations = Array( SUITS ).fill( 0 );
		this.moves = 0;
		this.history = [];
	}

	get won() {
		return this.foundations.every( ( height ) => height === RANKS );
	}

	get canUndo() {
		return this.history.length > 0;
	}

	/** How many cards can move at once: (free cells + 1) × 2^(empty columns), not counting an empty target. */
	maxRun( toEmpty ) {
		const free = this.cells.filter( ( c ) => c === null ).length;
		const empty = this.columns.filter( ( c ) => c.length === 0 ).length - ( toEmpty ? 1 : 0 );
		return ( free + 1 ) * 2 ** Math.max( 0, empty );
	}

	/** Index of the first card of the ordered run at the bottom of a column (the cards a player may pick up). */
	runStart( column ) {
		const pile = this.columns[ column ];
		let start = pile.length - 1;
		while ( start > 0 && stacks( pile[ start ], pile[ start - 1 ] ) ) {
			start--;
		}
		return Math.max( 0, start );
	}

	/**
	 * The cards a position would lift, or null. Sources: {pile: 'cell', index}, {pile: 'column', index, card}
	 * (card = position in the column; it and everything below it move). Foundation cards never come back.
	 */
	lift( source ) {
		if ( source?.pile === 'cell' ) {
			const held = this.cells[ source.index ];
			return held ? [ held ] : null;
		}
		const pile = source?.pile === 'column' ? this.columns[ source.index ] : undefined;
		if ( ! Array.isArray( pile ) || ! Number.isInteger( source.card ) || source.card < 0 || source.card >= pile.length ) {
			return null;
		}
		return source.card >= this.runStart( source.index ) ? pile.slice( source.card ) : null;
	}

	/** Moves the cards at `source` onto `target` ({pile: 'column' | 'cell' | 'foundation', index}) when the rules allow. */
	move( source, target ) {
		const cards = this.lift( source );
		if ( ! cards || ( source.pile === target?.pile && source.index === target?.index ) || ! this.fits( cards, target ) ) {
			return false;
		}
		this.remember();
		if ( source.pile === 'cell' ) {
			this.cells[ source.index ] = null;
		} else {
			this.columns[ source.index ].splice( source.card );
		}
		this.place( cards, target );
		this.moves++;
		return true;
	}

	/** The double-click move: the foundation if the card fits there, else the first free cell (a lone card only). */
	sendHome( source ) {
		const cards = this.lift( source );
		if ( ! cards || cards.length !== 1 ) {
			return false;
		}
		if ( this.move( source, { pile: 'foundation', index: cards[ 0 ].suit } ) ) {
			return true;
		}
		const free = this.cells.indexOf( null );
		return source.pile !== 'cell' && free !== -1 && this.move( source, { pile: 'cell', index: free } );
	}

	/** Sends every safe card from the cells and column ends home. Returns the cards moved, in order; not counted as moves. */
	autoPlay() {
		const moved = [];
		for ( let pass = 0; pass < SUITS * RANKS; pass++ ) {
			const card = this.takeSafe();
			if ( ! card ) {
				break;
			}
			this.foundations[ card.suit ]++;
			moved.push( card );
		}
		return moved;
	}

	/** Removes and returns one card that can safely go home now, or null. */
	takeSafe() {
		const ready = ( c ) => c && c.rank === this.foundations[ c.suit ] + 1 && isSafeHome( c, this.foundations );
		const cell = this.cells.findIndex( ready );
		if ( cell !== -1 ) {
			const card = this.cells[ cell ];
			this.cells[ cell ] = null;
			return card;
		}
		const column = this.columns.find( ( pile ) => ready( pile.at( -1 ) ) );
		return column ? column.pop() : null;
	}

	undo() {
		if ( ! this.history.length ) {
			return false;
		}
		Object.assign( this, structuredClone( this.history.pop() ) );
		return true;
	}

	fits( cards, target ) {
		const [ first ] = cards;
		switch ( target?.pile ) {
			case 'foundation':
				return cards.length === 1 && target.index === first.suit && first.rank === this.foundations[ first.suit ] + 1;
			case 'cell':
				return cards.length === 1 && Number.isInteger( target.index ) && this.cells[ target.index ] === null;
			case 'column': {
				const pile = this.columns[ target.index ];
				if ( ! Array.isArray( pile ) || cards.length > this.maxRun( pile.length === 0 ) ) {
					return false;
				}
				return pile.length === 0 || stacks( first, pile.at( -1 ) );
			}
			default:
				return false;
		}
	}

	place( cards, target ) {
		if ( target.pile === 'foundation' ) {
			this.foundations[ target.index ]++;
		} else if ( target.pile === 'cell' ) {
			this.cells[ target.index ] = cards[ 0 ];
		} else {
			this.columns[ target.index ].push( ...cards );
		}
	}

	/** Keeps the position before a move for undo; the oldest steps fall off so memory stays bounded. */
	remember() {
		const { columns, cells, foundations, moves } = this.save();
		this.history.push( { columns, cells, foundations, moves } );
		if ( this.history.length > HISTORY_LIMIT ) {
			this.history.shift();
		}
	}

	/** The position as plain data; the undo history is not kept between visits. */
	save() {
		return structuredClone( { deal: this.deal, columns: this.columns, cells: this.cells, foundations: this.foundations, moves: this.moves } );
	}

	/** A game from save(), or null unless it holds each of the 52 cards exactly once. */
	static restore( data ) {
		const isCard = ( c ) => c !== null && typeof c === 'object' && Number.isInteger( c.suit ) && c.suit >= 0 && c.suit < SUITS
			&& Number.isInteger( c.rank ) && c.rank >= 1 && c.rank <= RANKS;
		const sized = ( list, length ) => Array.isArray( list ) && list.length === length;
		if ( ! data || ! Number.isInteger( data.deal ) || data.deal < 1 || data.deal > MAX_DEAL || ! Number.isInteger( data.moves ) || data.moves < 0
			|| ! sized( data.columns, COLUMNS ) || ! data.columns.every( ( p ) => Array.isArray( p ) && p.every( isCard ) )
			|| ! sized( data.cells, CELLS ) || ! data.cells.every( ( c ) => c === null || isCard( c ) )
			|| ! sized( data.foundations, SUITS ) || ! data.foundations.every( ( h ) => Number.isInteger( h ) && h >= 0 && h <= RANKS ) ) {
			return null;
		}
		const home = data.foundations.flatMap( ( height, suit ) => Array.from( { length: height }, ( _, i ) => ( { suit, rank: i + 1 } ) ) );
		const all = [ ...data.columns.flat(), ...data.cells.filter( Boolean ), ...home ];
		if ( all.length !== SUITS * RANKS || new Set( all.map( ( c ) => c.suit * RANKS + c.rank ) ).size !== all.length ) {
			return null;
		}
		const game = new FreeCellGame( data.deal );
		Object.assign( game, structuredClone( { columns: data.columns, cells: data.cells, foundations: data.foundations, moves: data.moves } ) );
		return game;
	}
}
