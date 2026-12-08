/**
 * Spider solitaire: two decks (104 cards) spread over 1, 2 or 4 suits, ten columns, a stock dealt ten at a time.
 * Pure logic, no DOM: tested in tests/unit. A card is {suit 0–3 (♠ ♥ ♦ ♣), rank 1–13, up}.
 */
export const COLUMNS = 10;
export const RANKS = 13;
export const RUNS = 8; // complete king-to-ace runs in two decks
export const START_SCORE = 500;
export const RUN_BONUS = 100;
export const SUIT_CHOICES = [ 1, 2, 4 ];
const DEALT = 54;
const HISTORY_LIMIT = 500; // bounds memory; older moves simply cannot be undone

export class SpiderGame {
	/**
	 * @param {number} suits 1, 2 or 4
	 * @param {function(): number} random values in [0, 1); injectable for tests
	 */
	constructor( suits = 1, random = Math.random ) {
		if ( ! SUIT_CHOICES.includes( suits ) ) {
			throw new RangeError( `Spider is played with 1, 2 or 4 suits, not ${ suits }` );
		}
		const deck = [];
		for ( let i = 0; i < RUNS * RANKS; i++ ) {
			deck.push( { suit: Math.floor( i / RANKS ) % suits, rank: ( i % RANKS ) + 1, up: false } );
		}
		// Fisher–Yates.
		for ( let i = deck.length - 1; i > 0; i-- ) {
			const j = Math.min( i, Math.floor( random() * ( i + 1 ) ) );
			[ deck[ i ], deck[ j ] ] = [ deck[ j ], deck[ i ] ];
		}
		this.suits = suits;
		this.tableau = Array.from( { length: COLUMNS }, () => [] );
		deck.splice( 0, DEALT ).forEach( ( card, i ) => this.tableau[ i % COLUMNS ].push( card ) );
		this.tableau.forEach( ( column ) => {
			column[ column.length - 1 ].up = true;
		} );
		this.stock = deck;
		this.completed = []; // the suit of each run taken off the table, in order
		this.score = START_SCORE;
		this.moves = 0;
		this.history = [];
	}

	get won() {
		return this.completed.length === RUNS;
	}

	get canUndo() {
		return this.history.length > 0;
	}

	/** The cards from `index` to the top of `column` when they are face up and one suit in sequence, else null. */
	lift( column, index ) {
		const pile = this.tableau[ column ];
		if ( ! Number.isInteger( column ) || ! pile || ! Number.isInteger( index ) || index < 0 || index >= pile.length ) {
			return null;
		}
		const cards = pile.slice( index );
		const ordered = cards.every( ( c, i ) => c.up && ( i === 0 || ( c.suit === cards[ i - 1 ].suit && c.rank === cards[ i - 1 ].rank - 1 ) ) );
		return ordered ? cards : null;
	}

	/** Where the longest movable run of `column` starts (its length when the column is empty). */
	movableFrom( column ) {
		const pile = this.tableau[ column ] ?? [];
		let index = pile.length;
		while ( index > 0 && this.lift( column, index - 1 ) ) {
			index--;
		}
		return index;
	}

	/** True when the run at `from`/`index` may go onto column `to`: one rank lower of any suit, or anything to an empty column. */
	canMove( from, index, to ) {
		const cards = this.lift( from, index );
		const target = Number.isInteger( to ) ? this.tableau[ to ] : undefined;
		if ( ! cards || ! target || from === to ) {
			return false;
		}
		const top = target[ target.length - 1 ];
		return ! top || ( top.up && top.rank === cards[ 0 ].rank + 1 );
	}

	move( from, index, to ) {
		if ( ! this.canMove( from, index, to ) ) {
			return false;
		}
		this.remember();
		this.tableau[ to ].push( ...this.tableau[ from ].splice( index ) );
		this.turnTop( from );
		this.collect( to );
		this.charge();
		return true;
	}

	/** One face-up card from the stock onto every column; Spider allows it only when no column is empty. */
	deal() {
		if ( this.stock.length < COLUMNS || this.tableau.some( ( column ) => column.length === 0 ) ) {
			return false;
		}
		this.remember();
		this.tableau.forEach( ( column, i ) => {
			column.push( { ...this.stock.pop(), up: true } );
			this.collect( i );
		} );
		this.charge();
		return true;
	}

	undo() {
		const last = this.history.pop();
		if ( ! last ) {
			return false;
		}
		Object.assign( this, structuredClone( last ) );
		return true;
	}

	/**
	 * One useful legal move {from, index, to}, or null. Prefers a same-suit target, then one that turns a card or
	 * clears a column; never shuffles a run between equal homes or sends a whole column to an empty one.
	 */
	hint() {
		let best = null;
		let bestValue = -1;
		const empty = this.tableau.findIndex( ( column ) => column.length === 0 );
		for ( let from = 0; from < COLUMNS; from++ ) {
			const index = this.movableFrom( from );
			const pile = this.tableau[ from ];
			if ( index === pile.length ) {
				continue;
			}
			const below = pile[ index - 1 ];
			const resting = below?.up && below.rank === pile[ index ].rank + 1; // already on a valid card
			const frees = index === 0 || ! below.up ? 1 : 0;
			for ( let to = 0; to < COLUMNS; to++ ) {
				const top = this.tableau[ to ].at( -1 );
				if ( ! top || ! this.canMove( from, index, to ) ) {
					continue;
				}
				const sameSuit = top.suit === pile[ index ].suit;
				const value = ( sameSuit ? 2 : 0 ) + frees + 1;
				if ( ( ! resting || ( sameSuit && below.suit !== top.suit ) ) && value > bestValue ) {
					best = { from, index, to };
					bestValue = value;
				}
			}
			if ( ! best && empty !== -1 && index > 0 && ! resting ) {
				best = { from, index, to: empty };
				bestValue = 0;
			}
		}
		return best;
	}

	/** Copies the state before a change, for undo. */
	remember() {
		this.history.push( structuredClone( { tableau: this.tableau, stock: this.stock, completed: this.completed, score: this.score, moves: this.moves } ) );
		if ( this.history.length > HISTORY_LIMIT ) {
			this.history.shift();
		}
	}

	charge() {
		this.moves++;
		this.score--;
	}

	turnTop( column ) {
		const pile = this.tableau[ column ];
		if ( pile.length ) {
			pile[ pile.length - 1 ].up = true;
		}
	}

	/** Takes a finished king-to-ace run of one suit off the top of `column`. */
	collect( column ) {
		const pile = this.tableau[ column ];
		const start = pile.length - RANKS;
		if ( start < 0 || pile[ start ].rank !== RANKS || ! this.lift( column, start ) ) {
			return;
		}
		this.completed.push( pile[ start ].suit );
		pile.splice( start );
		this.score += RUN_BONUS;
		this.turnTop( column );
	}

	/** The game without its undo history (that stays in memory only). */
	save() {
		const copy = ( pile ) => pile.map( ( c ) => ( { ...c } ) );
		return { suits: this.suits, tableau: this.tableau.map( copy ), stock: copy( this.stock ), completed: [ ...this.completed ], score: this.score, moves: this.moves };
	}

	/** A game from save(), or null unless it holds exactly the cards of a two-deck game with that many suits. */
	static restore( data ) {
		const suits = data?.suits;
		if ( ! SUIT_CHOICES.includes( suits ) ) {
			return null;
		}
		const isCard = ( c ) => c && Number.isInteger( c.suit ) && c.suit >= 0 && c.suit < suits
			&& Number.isInteger( c.rank ) && c.rank >= 1 && c.rank <= RANKS && typeof c.up === 'boolean';
		const isPile = ( p ) => Array.isArray( p ) && p.every( isCard );
		if ( ! Array.isArray( data.tableau ) || data.tableau.length !== COLUMNS || ! data.tableau.every( isPile ) || ! isPile( data.stock )
			|| data.stock.length % COLUMNS !== 0 || ! Array.isArray( data.completed ) || data.completed.length > RUNS
			|| ! data.completed.every( ( s ) => Number.isInteger( s ) && s >= 0 && s < suits )
			|| ! Number.isInteger( data.score ) || ! Number.isInteger( data.moves ) || data.moves < 0 ) {
			return null;
		}
		// Every suit/rank must appear 8 / suits times, counting the completed runs.
		const counts = new Array( suits * RANKS ).fill( 0 );
		for ( const c of [ ...data.tableau.flat(), ...data.stock ] ) {
			counts[ c.suit * RANKS + c.rank - 1 ]++;
		}
		for ( const suit of data.completed ) {
			for ( let rank = 0; rank < RANKS; rank++ ) {
				counts[ suit * RANKS + rank ]++;
			}
		}
		if ( ! counts.every( ( n ) => n === RUNS / suits ) ) {
			return null;
		}
		const game = new SpiderGame( suits );
		Object.assign( game, structuredClone( { tableau: data.tableau, stock: data.stock, completed: data.completed, score: data.score, moves: data.moves } ) );
		return game;
	}
}
