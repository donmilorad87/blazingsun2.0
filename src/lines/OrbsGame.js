/**
 * Orbs: a 9 × 9 board of coloured orbs. Move one orb per turn along a free path (up, down, left, right); five or more
 * of one colour in a row, column or diagonal disappear and score. A turn that clears nothing drops the three waiting
 * orbs on the free cells chosen for them a turn ahead (an orb moved onto one sends its orb to the cell that orb came from). The game ends when the board is full. Pure logic, no DOM: tested in tests/unit.
 */
export const SIZE = 9;
export const COLOURS = 7;
export const DROP = 3;
export const LINE = 5;
const UNDO_LIMIT = 100;

const CELLS = SIZE * SIZE;
// Row, column, diagonal and anti-diagonal, as [row step, column step].
const DIRECTIONS = [ [ 0, 1 ], [ 1, 0 ], [ 1, 1 ], [ 1, -1 ] ];

/** Points for clearing `count` orbs at once: 10 for five, more than proportionally for longer lines. */
export function pointsFor( count ) {
	if ( ! Number.isInteger( count ) || count < 0 ) {
		throw new RangeError( `An orb count is a whole number from 0, not ${ count }` );
	}
	return count === 0 ? 0 : 2 * count + ( count - LINE ) ** 2;
}

/** A playing time as m:ss, or h:mm:ss from an hour on. */
export function formatDuration( seconds ) {
	if ( ! Number.isInteger( seconds ) || seconds < 0 ) {
		throw new RangeError( `A duration is a whole number of seconds from 0, not ${ seconds }` );
	}
	const two = ( value ) => String( value ).padStart( 2, '0' );
	const hours = Math.floor( seconds / 3600 );
	const minutes = Math.floor( ( seconds % 3600 ) / 60 );
	return hours ? `${ hours }:${ two( minutes ) }:${ two( seconds % 60 ) }` : `${ minutes }:${ two( seconds % 60 ) }`;
}

/** What happens to a waiting orb whose planned cell an orb was moved onto: see drop(). */
export const COVERED_RULES = [ 'origin', 'random', 'skip' ];

const isCell = ( cell ) => Number.isInteger( cell ) && cell >= 0 && cell < CELLS;

export class OrbsGame {
	/** @param {function(): number} random values in [0, 1); injectable for tests */
	constructor( random = Math.random ) {
		this.random = random;
		this.board = new Array( CELLS ).fill( 0 );
		this.score = 0;
		// Seconds of play, counted by the page while the game is open and running.
		this.seconds = 0;
		this.covered = 'origin';
		// Snapshots before each move, newest last; kept for this page only, not in the save.
		this.history = [];
		this.over = false;
		this.next = this.pickColours();
		this.nextCells = this.planCells();
		this.drop();
	}

	/** A game from save(), or null when the data is not a valid game. */
	static restore( data, random = Math.random ) {
		const colour = ( value, min ) => Number.isInteger( value ) && value >= min && value <= COLOURS;
		if ( ! data || ! Array.isArray( data.board ) || data.board.length !== CELLS || ! data.board.every( ( value ) => colour( value, 0 ) )
			|| ! Array.isArray( data.next ) || data.next.length !== DROP || ! data.next.every( ( value ) => colour( value, 1 ) )
			|| ! Number.isInteger( data.score ) || data.score < 0
			|| ( data.seconds !== undefined && ( ! Number.isInteger( data.seconds ) || data.seconds < 0 ) ) ) {
			return null;
		}
		const game = new OrbsGame( random );
		game.board = [ ...data.board ];
		game.next = [ ...data.next ];
		game.score = data.score;
		game.seconds = data.seconds ?? 0;
		game.over = ! game.board.includes( 0 );
		// Saves from before planned cells existed get a plan now.
		if ( data.nextCells === undefined ) {
			game.nextCells = game.planCells();
			return game;
		}
		const planned = Array.isArray( data.nextCells ) ? data.nextCells.filter( ( cell ) => cell !== -1 ) : null;
		if ( ! planned || data.nextCells.length !== DROP || new Set( planned ).size !== planned.length
			|| ! planned.every( ( cell ) => isCell( cell ) && game.board[ cell ] === 0 ) ) {
			return null;
		}
		game.nextCells = [ ...data.nextCells ];
		return game;
	}

	/** A player's choice, not part of the saved game: 'origin', 'random' or 'skip'. */
	setCoveredRule( rule ) {
		if ( ! COVERED_RULES.includes( rule ) ) {
			throw new RangeError( `A covered rule is one of ${ COVERED_RULES.join( ', ' ) }, not ${ rule }` );
		}
		this.covered = rule;
	}

	get canUndo() {
		return this.history.length > 0;
	}

	/** Takes the last move back; the playing time keeps running. False when there is nothing to undo. */
	undo() {
		const last = this.history.pop();
		if ( ! last ) {
			return false;
		}
		this.board = last.board;
		this.next = last.next;
		this.nextCells = last.nextCells;
		this.score = last.score;
		this.over = false;
		return true;
	}

	snapshot() {
		return { board: [ ...this.board ], next: [ ...this.next ], nextCells: [ ...this.nextCells ], score: this.score };
	}

	save() {
		return { board: [ ...this.board ], next: [ ...this.next ], nextCells: [ ...this.nextCells ], score: this.score, seconds: this.seconds };
	}

	/**
	 * Moves the orb on `from` to the free cell `to`.
	 *
	 * @return {{moved: false} | {moved: true, path: number[], cleared: number[], dropped: number[]}}
	 */
	move( from, to ) {
		if ( this.over || ! isCell( from ) || ! isCell( to ) || this.board[ from ] === 0 || this.board[ to ] !== 0 ) {
			return { moved: false };
		}
		const path = this.path( from, to );
		if ( path === null ) {
			return { moved: false };
		}
		this.history.push( this.snapshot() );
		if ( this.history.length > UNDO_LIMIT ) {
			this.history.shift();
		}
		this.board[ to ] = this.board[ from ];
		this.board[ from ] = 0;
		// cell => colour of every orb a line removed, so the page can show them exploding.
		const burst = {};
		const cleared = this.clearLines( [ to ], burst );
		const dropped = cleared.length ? [] : this.drop( from );
		if ( dropped.length ) {
			cleared.push( ...this.clearLines( dropped, burst ) );
		}
		this.over = ! this.board.includes( 0 );
		return { moved: true, path, cleared, dropped, burst };
	}

	/** The shortest free path from `from` to `to` (both ends included), or null. Breadth-first, at most CELLS steps. */
	path( from, to ) {
		const previous = new Array( CELLS ).fill( -1 );
		previous[ from ] = from;
		const queue = [ from ];
		for ( let head = 0; head < queue.length && head < CELLS; head++ ) {
			const cell = queue[ head ];
			if ( cell === to ) {
				break;
			}
			for ( const neighbour of OrbsGame.neighbours( cell ) ) {
				if ( previous[ neighbour ] === -1 && this.board[ neighbour ] === 0 ) {
					previous[ neighbour ] = cell;
					queue.push( neighbour );
				}
			}
		}
		if ( previous[ to ] === -1 ) {
			return null;
		}
		const path = [ to ];
		for ( let step = 0; path[ 0 ] !== from && step < CELLS; step++ ) {
			path.unshift( previous[ path[ 0 ] ] );
		}
		return path;
	}

	static neighbours( cell ) {
		const row = Math.floor( cell / SIZE );
		const column = cell % SIZE;
		return [ [ row - 1, column ], [ row + 1, column ], [ row, column - 1 ], [ row, column + 1 ] ]
			.filter( ( [ r, c ] ) => r >= 0 && r < SIZE && c >= 0 && c < SIZE )
			.map( ( [ r, c ] ) => r * SIZE + c );
	}

	/** Removes every line of LINE or more through the given cells and scores it; returns the cleared cells. */
	clearLines( cells, burst = {} ) {
		const cleared = new Set();
		for ( const cell of cells ) {
			for ( const line of this.linesThrough( cell ) ) {
				line.forEach( ( member ) => cleared.add( member ) );
			}
		}
		for ( const cell of cleared ) {
			burst[ cell ] = this.board[ cell ];
			this.board[ cell ] = 0;
		}
		this.score += pointsFor( cleared.size );
		return [ ...cleared ];
	}

	/** The lines of at least LINE orbs of one colour through `cell`, one per direction. */
	linesThrough( cell ) {
		const colour = this.board[ cell ];
		if ( colour === 0 ) {
			return [];
		}
		const row = Math.floor( cell / SIZE );
		const column = cell % SIZE;
		const lines = [];
		for ( const [ dRow, dColumn ] of DIRECTIONS ) {
			const line = [ cell ];
			for ( const sign of [ 1, -1 ] ) {
				for ( let step = 1; step < SIZE; step++ ) {
					const r = row + sign * step * dRow;
					const c = column + sign * step * dColumn;
					if ( r < 0 || r >= SIZE || c < 0 || c >= SIZE || this.board[ r * SIZE + c ] !== colour ) {
						break;
					}
					line.push( r * SIZE + c );
				}
			}
			if ( line.length >= LINE ) {
				lines.push( line );
			}
		}
		return lines;
	}

	/**
	 * Drops the waiting orbs on their planned cells, then picks and plans the next ones; returns the cells they landed on.
	 * An orb whose cell was taken follows the covered rule: 'origin' lands it where the covering orb came from (or,
	 * when that is taken too, like 'random'), 'random' on a random free cell no other waiting orb needs, 'skip' drops it.
	 */
	drop( origin = -1 ) {
		const landed = [];
		this.next.forEach( ( colour, index ) => {
			let cell = this.nextCells[ index ];
			const taken = ! isCell( cell ) || this.board[ cell ] !== 0;
			// -1: no cell was free when planned; only an orb whose cell was covered can be skipped.
			if ( taken && cell !== -1 && this.covered === 'skip' ) {
				return;
			}
			if ( taken && this.covered === 'origin' && isCell( origin ) && this.board[ origin ] === 0 ) {
				cell = origin;
			} else if ( taken ) {
				const reserved = new Set( this.nextCells.slice( index + 1 ) );
				const free = this.freeCells();
				const open = free.filter( ( candidate ) => ! reserved.has( candidate ) );
				cell = this.randomOf( open.length ? open : free );
			}
			if ( cell !== -1 ) {
				this.board[ cell ] = colour;
				landed.push( cell );
			}
		} );
		this.next = this.pickColours();
		this.nextCells = this.planCells();
		return landed;
	}

	/** Distinct random free cells for the waiting orbs; -1 where the board has no more room. */
	planCells() {
		const free = this.freeCells();
		return Array.from( { length: DROP }, () => {
			const cell = this.randomOf( free );
			free.splice( free.indexOf( cell ), 1 );
			return cell;
		} );
	}

	freeCells() {
		const free = [];
		this.board.forEach( ( value, cell ) => value === 0 && free.push( cell ) );
		return free;
	}

	/** A random member of `cells`, or -1 when it is empty. */
	randomOf( cells ) {
		return cells.length ? cells[ Math.min( cells.length - 1, Math.floor( this.random() * cells.length ) ) ] : -1;
	}

	pickColours() {
		return Array.from( { length: DROP }, () => Math.min( COLOURS, 1 + Math.floor( this.random() * COLOURS ) ) );
	}
}
