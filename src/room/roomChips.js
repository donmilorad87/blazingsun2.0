// The chips on the seats' terminals of the hall of roulettes: every seat's terminal shows that seat's chips of the
// running round at their fields, to everybody in the hall (one's own seat has the live board instead). Only what the
// server said lies on the table (the state and the hall's 'bets' and 'clear' events, TableBets) is stacked here.
// A stack is one short cylinder standing on the seat's picture, with the picture of its top chip (the roulettes'
// own chip, painted into the atlas: RoomRenderer.paintChips) on top and that picture's rim down its side. All the
// stacks of the hall are one buffer, drawn with one call; they are written anew only when the chips change.
import { turned } from '../space/shapes3d.js';
import { fieldKeyOf } from './roomBoard.js';
import { SEATS_PER_TABLE } from './roomData.js';
import { ATLAS, KIND, PANEL_LEAN, STRIDE, terminalPoint } from './roomGeometry.js';

const SEGMENTS = 12; // round a chip
const BOARD_M = 0.66 / 4.45; // the hall's metres per measure of the roulette's own table (TERMINAL_BOARD.width / its board's width)
export const CHIP = Object.freeze( {
	radius: 25 * 1.25 / 2000 * 0.66, // as the game draws a chip on its board (25 of its 2000), standing a quarter larger (Wheel3D's CHIP_SCALE)
	thick: 0.016 * BOARD_M, // as one chip of Wheel3D (CHIP_HEIGHT)
	lift: 0.001, // over the picture
	most: 24, // chips a stack is shown high at most (Wheel3D's CHIP_STACK)
	painted: 0.45, // of its square in the atlas, the painted chip's radius
	capacity: 1024, // stacks in the hall; the server keeps at most 2,000 bets in its state, most of them on shared fields
} );
export const CHIP_VERTICES = 1 + 3 * ( SEGMENTS + 1 ); // the top's middle, its rim, the side's upper and lower rim
export const CHIP_INDICES = SEGMENTS * 9;

const whole = ( value ) => ( Number.isInteger( value ) && value > 0 ? value : 0 );

/**
 * The stacks on the seats' terminals: one for each seat and field, as high as all its chips there, showing the chip
 * put there last. One account's chips at two seats are two stacks, each on its own seat.
 *
 * @param {Map<string, {seat: number, bets: Object[]}>} others "seat|account id" => the seat and its bets (TableBets.others)
 * @param {?number} skip a seat whose chips are not stacked (one's own: the live board shows them)
 * @return {{seat: number, key: string, chip: number, tokens: number}[]}
 */
export function seatStacks( others, skip ) {
	const stacks = new Map();
	for ( const { seat, bets } of others.values() ) {
		if ( ! Number.isInteger( seat ) || seat < 0 || seat >= SEATS_PER_TABLE || seat === skip || ! Array.isArray( bets ) ) {
			continue;
		}
		for ( const bet of bets ) {
			const [ key, chip, tokens ] = [ fieldKeyOf( bet ), whole( bet?.chip ), whole( bet?.tokens ) ];
			if ( key === null || chip === 0 || tokens === 0 ) {
				continue;
			}
			const id = `${ seat }|${ key }`;
			const stack = stacks.get( id ) ?? stacks.set( id, { seat, key, chip, tokens: 0 } ).get( id );
			stack.chip = chip;
			stack.tokens += tokens;
		}
	}
	return [ ...stacks.values() ];
}

/** The middle of the chip picture number `picture` in the atlas, and how far round it its top shows, in uv. */
function chipPicture( picture ) {
	const [ x, y, cell, columns ] = ATLAS.chips;
	const middle = [ x + ( picture % columns + 0.5 ) * cell, y + ( Math.floor( picture / columns ) + 0.5 ) * cell ];
	return [ middle[ 0 ] / ATLAS.size, middle[ 1 ] / ATLAS.size, cell * CHIP.painted * 0.9 / ATLAS.size ];
}

/**
 * Writes the vertices of stack number `index` into `out` (CHIP_VERTICES of STRIDE numbers each).
 *
 * @param {Float32Array} out
 * @param {number} index 0 to CHIP.capacity - 1
 * @param {{table: {x: number, z: number}, seat: number, u: number, v: number, picture: number, tokens: number}} stack
 *   where its table stands, the seat, its field on the seat's picture (u from its left, v from its top, 0 to 1), the
 *   chip picture on top (its place in ATLAS.chips) and how many chips it has
 */
export function writeChip( out, index, { table, seat, u, v, picture, tokens } ) {
	const angle = seat / SEATS_PER_TABLE * Math.PI * 2;
	// The terminal's up, and the picture's right and down as the seat sees it, in the hall.
	const up = turned( [ Math.sin( PANEL_LEAN ), Math.cos( PANEL_LEAN ), 0 ], angle );
	const right = turned( [ 0, 0, -1 ], angle );
	const down = turned( [ Math.cos( PANEL_LEAN ), -Math.sin( PANEL_LEAN ), 0 ], angle );
	const [ px, py, pz ] = terminalPoint( seat, u, v );
	const high = CHIP.lift + Math.min( Math.max( tokens, 1 ), CHIP.most ) * CHIP.thick;
	const foot = [ px + table.x + up[ 0 ] * CHIP.lift, py + up[ 1 ] * CHIP.lift, pz + table.z + up[ 2 ] * CHIP.lift ];
	const top = [ px + table.x + up[ 0 ] * high, py + up[ 1 ] * high, pz + table.z + up[ 2 ] * high ];
	const [ pu, pv, reach ] = chipPicture( picture );
	let at = index * CHIP_VERTICES * STRIDE;
	const put = ( position, normal, uv ) => {
		out.set( position, at );
		out.set( normal, at + 3 );
		out.set( uv, at + 6 );
		out.set( [ 1, 1, 1, KIND.picture ], at + 8 );
		at += STRIDE;
	};
	put( top, up, [ pu, pv ] );
	const rims = [ [], [], [] ];
	for ( let part = 0; part <= SEGMENTS; part++ ) {
		const [ cos, sin ] = [ Math.cos( part / SEGMENTS * Math.PI * 2 ), Math.sin( part / SEGMENTS * Math.PI * 2 ) ];
		const out = [ 0, 1, 2 ].map( ( axis ) => right[ axis ] * cos + down[ axis ] * sin );
		const uv = [ pu + cos * reach, pv + sin * reach ];
		const rim = ( middle ) => middle.map( ( value, axis ) => value + out[ axis ] * CHIP.radius );
		rims[ 0 ].push( [ rim( top ), up, uv ] );
		rims[ 1 ].push( [ rim( top ), out, uv ] );
		rims[ 2 ].push( [ rim( foot ), out, uv ] );
	}
	for ( const rim of rims ) {
		rim.forEach( ( vertex ) => put( ...vertex ) );
	}
}

/** The indices of `count` stacks, for one buffer of them: a fan on top, a band round the side. */
export function chipIndices( count ) {
	const indices = new Uint16Array( count * CHIP_INDICES );
	let at = 0;
	for ( let chip = 0; chip < count; chip++ ) {
		const middle = chip * CHIP_VERTICES;
		const [ rim, upper, lower ] = [ middle + 1, middle + 2 + SEGMENTS, middle + 3 + 2 * SEGMENTS ];
		for ( let part = 0; part < SEGMENTS; part++ ) {
			indices.set( [ middle, rim + part, rim + part + 1, upper + part, lower + part, upper + part + 1, upper + part + 1, lower + part, lower + part + 1 ], at );
			at += 9;
		}
	}
	return indices;
}
