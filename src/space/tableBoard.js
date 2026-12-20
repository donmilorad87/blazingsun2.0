// The game's betting table on a 3D felt (Wheel3D.setBoard): whatever the game (MiniRouletteGame.js) draws on its
// table canvas is the felt's picture, and the chips it draws there stand up as stacks (Wheel3D.setChips). Shared by
// the roulette's tables (roulette-3.js) and the seats of the hall of roulettes (src/room/RoomRoulette.js): one board.
import { PICKER, pickerChip } from './roulette-2.js';

// The game's table canvas, in its own units (2000 wide): the info panel, the betting table, the chips and buttons.
export const TABLE = Object.freeze( { width: 2000, height: 1640, board: Object.freeze( [ 148, 1372 ] ) } );

/**
 * Where the betting table lies on a felt, for Wheel3D.setBoard: from x[0] to x[1], as deep as its part of the canvas
 * is high, about z = 0.
 *
 * @param {number[]} x from where to where, left to right
 */
export function boardArea( x ) {
	const depth = ( x[ 1 ] - x[ 0 ] ) * ( TABLE.board[ 1 ] - TABLE.board[ 0 ] ) / TABLE.width;
	return { x, z: [ -depth / 2, depth / 2 ], v: TABLE.board.map( ( y ) => y / TABLE.height ) };
}

/** A game whose betting table lies on the felt of its 3D wheel (this.wheel3d, of roulette-2.js's MiniRoulette3D). */
export const BoardOnFelt = ( Game ) => class extends Game {
	/** The table's wheel: its bowl is narrower at its foot than under its gold top. */
	wheelOptions() {
		return { taper: 0.2, fine: true };
	}

	/** The game tells where it draws a chip on its table: those of the betting table stand up. */
	onSmallChip( x, y, size, color ) {
		if ( ! this.tableChips || y < TABLE.board[ 0 ] || y > TABLE.board[ 1 ] ) {
			return;
		}
		const values = this.stackAt( x, y );
		// A place the game's own geometry does not name: one chip of the colour the game drew.
		const stack = values.length ? values : [ PICKER.values.find( ( value ) => this.getChipColor( value ) === color ) ?? PICKER.values[ 0 ] ];
		this.tableChips.push( { u: x / TABLE.width, v: y / TABLE.height, radius: size / 2 / TABLE.width, layers: stack.map( pickerChip ) } );
	}

	/** The chips that were put on the place of the betting table at this point, in the order they were put: their values. */
	stackAt( x, y ) {
		const cell = this.getBoardCell( x, y );
		if ( ! cell ) {
			return [];
		}
		// On a number lie the chips put on it and those of the race track's sectors that cover it.
		const number = cell.type === 'straight' ? String( cell.targets?.[ 0 ] ) : null;
		const here = ( bet ) => bet.key === cell.key || ( number !== null && bet.type === 'sector' && ( bet.targets ?? [] ).map( String ).includes( number ) );
		return this.state.placements.filter( here ).flatMap( ( bet ) => new Array( Math.max( 1, Number( bet.tokens ) || 1 ) ).fill( Number( bet.multiplier ) ) );
	}

	/** Stacks that stand on the felt beside the game's own (the hall: the other seats' chips). */
	moreChips() {
		return [];
	}

	/** Whatever the game draws on its table is seen on the 3D table; the bar and the controls show the game as it is. */
	drawRouletteCanvas() {
		this.tableChips = [];
		super.drawRouletteCanvas();
		this.hud?.update();
		const table = this.rouletteCanvas;
		if ( ! this.wheel3d?.board || ! table?.width ) {
			return;
		}
		const chips = [ ...this.tableChips, ...this.moreChips() ];
		// While chips lie on the table the game draws it again on every frame, for the pulse of its Spin button. The
		// 3D table takes a new picture only when something on the betting table can have changed: its chips, what
		// the mouse is over, the last number; and every second and a half anyway (less often where drawing it is slow), for what this list does not know.
		const state = JSON.stringify( [ chips, this.hoveredBoardCell, this.rouletteHoveredZone, this.lastWinningNumber, this.winningDisplayState, this.removeMode ] );
		const now = performance.now();
		if ( state === this.tableState && now - this.tableShown < Math.max( 1500, ( this.tableCost ?? 0 ) * 20 ) ) {
			return;
		}
		[ this.tableState, this.tableShown ] = [ state, now ];
		this.wheel3d.setChips( chips );
		this.wheel3d.boardChanged();
		if ( ! this.spinDraws ) {
			this.renderCanvasWheel(); // a spin draws every frame itself
		}
		this.tableCost = performance.now() - now;
	}
};
