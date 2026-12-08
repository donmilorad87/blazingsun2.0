/**
 * Mines: open every safe cell of a board without touching a mine. A number tells how many of the eight neighbours are
 * mines. The mines are laid on the first reveal, away from that cell and its neighbours, so the opening is always
 * safe. Pure logic, no DOM: tested in tests/unit.
 */
export const LEVELS = Object.freeze( {
	beginner: Object.freeze( { rows: 9, columns: 9, mines: 10 } ),
	intermediate: Object.freeze( { rows: 16, columns: 16, mines: 40 } ),
	expert: Object.freeze( { rows: 16, columns: 30, mines: 99 } ),
} );

export class MinesGame {
	/**
	 * @param {string} level a key of LEVELS
	 * @param {function(): number} random values in [0, 1); injectable for tests
	 */
	constructor( level = 'beginner', random = Math.random ) {
		if ( ! Object.hasOwn( LEVELS, level ) ) {
			throw new RangeError( `A level is one of ${ Object.keys( LEVELS ).join( ', ' ) }, not ${ level }` );
		}
		const { rows, columns, mines } = LEVELS[ level ];
		this.level = level;
		this.random = random;
		this.rows = rows;
		this.columns = columns;
		this.mines = mines;
		this.cells = rows * columns;
		this.mine = new Array( this.cells ).fill( false );
		this.open = new Array( this.cells ).fill( false );
		this.flag = new Array( this.cells ).fill( false );
		this.opened = 0;
		this.flags = 0;
		this.placed = false;
		this.exploded = -1;
		/** @type {'ready' | 'playing' | 'won' | 'lost'} */
		this.state = 'ready';
	}

	get over() {
		return this.state === 'won' || this.state === 'lost';
	}

	/** Mines minus flags; below zero when the player has flagged too much. */
	get flagsLeft() {
		return this.mines - this.flags;
	}

	check( cell ) {
		if ( ! Number.isInteger( cell ) || cell < 0 || cell >= this.cells ) {
			throw new RangeError( `A cell is a whole number from 0 to ${ this.cells - 1 }, not ${ cell }` );
		}
	}

	neighbours( cell ) {
		const row = Math.floor( cell / this.columns );
		const column = cell % this.columns;
		const around = [];
		for ( let r = row - 1; r <= row + 1; r++ ) {
			for ( let c = column - 1; c <= column + 1; c++ ) {
				if ( ( r !== row || c !== column ) && r >= 0 && r < this.rows && c >= 0 && c < this.columns ) {
					around.push( r * this.columns + c );
				}
			}
		}
		return around;
	}

	/** The mines around `cell`. */
	count( cell ) {
		return this.neighbours( cell ).filter( ( near ) => this.mine[ near ] ).length;
	}

	/** Lays the mines on exactly these cells (tests use this; play lays them on the first reveal). */
	setMines( cells ) {
		cells.forEach( ( cell ) => this.check( cell ) );
		this.mine.fill( false );
		cells.forEach( ( cell ) => {
			this.mine[ cell ] = true;
		} );
		this.mines = new Set( cells ).size;
		this.placed = true;
	}

	/** Picks the mines at random among the cells outside `safe` and its neighbours (a partial Fisher-Yates shuffle). */
	placeMines( safe ) {
		const keepClear = new Set( [ safe, ...this.neighbours( safe ) ] );
		const free = [];
		for ( let cell = 0; cell < this.cells; cell++ ) {
			if ( ! keepClear.has( cell ) ) {
				free.push( cell );
			}
		}
		const count = Math.min( this.mines, free.length );
		for ( let index = 0; index < count; index++ ) {
			const pick = index + Math.min( free.length - index - 1, Math.floor( this.random() * ( free.length - index ) ) );
			[ free[ index ], free[ pick ] ] = [ free[ pick ], free[ index ] ];
		}
		this.setMines( free.slice( 0, count ) );
	}

	/** Opens `cell` (a zero opens its whole area); returns the cells it opened. A mine ends the game. */
	reveal( cell ) {
		this.check( cell );
		if ( this.over || this.open[ cell ] || this.flag[ cell ] ) {
			return [];
		}
		if ( ! this.placed ) {
			this.placeMines( cell );
		}
		this.state = 'playing';
		if ( this.mine[ cell ] ) {
			this.state = 'lost';
			this.exploded = cell;
			return [];
		}
		const opened = this.flood( cell );
		if ( this.opened === this.cells - this.mines ) {
			this.win();
		}
		return opened;
	}

	/** Opens `start` and, through every zero, its area. Iterative: each cell enters the stack at most once. */
	flood( start ) {
		const opened = [];
		const stack = [ start ];
		this.open[ start ] = true;
		for ( let step = 0; stack.length && step < this.cells; step++ ) {
			const cell = stack.pop();
			opened.push( cell );
			this.opened++;
			if ( this.count( cell ) === 0 ) {
				for ( const near of this.neighbours( cell ) ) {
					if ( ! this.open[ near ] && ! this.flag[ near ] && ! this.mine[ near ] ) {
						this.open[ near ] = true;
						stack.push( near );
					}
				}
			}
		}
		return opened;
	}

	win() {
		this.state = 'won';
		for ( let cell = 0; cell < this.cells; cell++ ) {
			this.flag[ cell ] = this.mine[ cell ];
		}
		this.flags = this.mines;
	}

	/** Flags or unflags a hidden cell; returns whether anything changed. */
	toggleFlag( cell ) {
		this.check( cell );
		if ( this.over || this.open[ cell ] ) {
			return false;
		}
		this.flag[ cell ] = ! this.flag[ cell ];
		this.flags += this.flag[ cell ] ? 1 : -1;
		return true;
	}

	/** On an open number with as many flags around it, opens its other hidden neighbours; returns the cells opened. */
	chord( cell ) {
		this.check( cell );
		const number = this.count( cell );
		const around = this.neighbours( cell );
		if ( this.over || ! this.open[ cell ] || number === 0 || around.filter( ( near ) => this.flag[ near ] ).length !== number ) {
			return [];
		}
		const opened = [];
		for ( const near of this.chordTargets( cell ) ) {
			opened.push( ...this.reveal( near ) );
		}
		return opened;
	}

	/** The cells a chord press on `cell` touches: its hidden, unflagged neighbours, and itself when hidden and unflagged. */
	chordTargets( cell ) {
		this.check( cell );
		if ( this.over ) {
			return [];
		}
		return [ cell, ...this.neighbours( cell ) ].filter( ( near ) => ! this.open[ near ] && ! this.flag[ near ] );
	}

	/** The cell `rowStep` rows and `columnStep` columns away from `cell`, or -1 off the board (no wrapping). */
	step( cell, rowStep, columnStep ) {
		this.check( cell );
		const row = Math.floor( cell / this.columns ) + rowStep;
		const column = ( cell % this.columns ) + columnStep;
		return row >= 0 && row < this.rows && column >= 0 && column < this.columns ? row * this.columns + column : -1;
	}
}
