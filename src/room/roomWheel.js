// What the hall knows about a roulette wheel without drawing it: the colour of a pocket, where it is on the wheel,
// the fields of the layout on a terminal, and how far the wheel has turned at a moment of the (server's) clock.
// A wheel's order is the list of its pockets as RouletteGame.php has it (the page hands the four orders over).

const RED = new Set( [ '1', '3', '5', '7', '9', '12', '14', '16', '18', '19', '21', '23', '25', '27', '30', '32', '34', '36' ] );
const TURN = Math.PI * 2;

/** How long a spin lasts (the contract's SPIN phase). */
export const SPIN_MS = 20_000;
const IDLE_SPEED = 0.35; // radians a second: the wheel never stands still
const SPIN_TURNS = 5; // whole turns a spin adds, so that the wheel is back in step with the clock afterwards

/** 'green' (a zero), 'red' or 'black'; on the mini wheel (wheel 'mini') the odd numbers are red. */
export function pocketColour( number, wheel ) {
	if ( /^0+$/.test( number ) ) {
		return 'green';
	}
	const red = wheel === 'mini' ? Number( number ) % 2 === 1 : RED.has( number );
	return red ? 'red' : 'black';
}

/** Where the middle of a pocket is on the wheel's own drawing: radians from +x towards +z; null: no such pocket. */
export function pocketAngle( order, number ) {
	const index = order.indexOf( number );
	return index < 0 ? null : index / order.length * TURN;
}

/**
 * The fields of the betting layout, in a picture 1 wide and 1 high: the zeros in the first column, the numbers in
 * three rows (1 at the bottom left), and under them the six even chances.
 *
 * @param {string[]} order the wheel's pockets
 * @return {{label: string, colour: string, x: number, y: number, w: number, h: number}[]}
 */
export function layoutCells( order ) {
	const wheel = order.length === 13 ? 'mini' : 'full';
	const zeros = order.filter( ( number ) => pocketColour( number, wheel ) === 'green' ).sort( ( a, b ) => a.length - b.length );
	const highest = order.length - zeros.length;
	const columns = highest / 3;
	const [ w, h, rows ] = [ 1 / ( columns + 1 ), 0.24, 0.72 ];
	const cells = zeros.map( ( label, index ) => ( { label, colour: 'green', x: 0, y: index * rows / zeros.length, w, h: rows / zeros.length } ) );
	for ( let number = 1; number <= highest; number++ ) {
		const label = String( number );
		cells.push( { label, colour: pocketColour( label, wheel ), x: w * Math.ceil( number / 3 ), y: h * ( ( 3 - number % 3 ) % 3 ), w, h } );
	}
	const chances = [ [ `1-${ highest / 2 }`, 'felt' ], [ 'EVEN', 'felt' ], [ 'RED', 'red' ], [ 'BLACK', 'black' ], [ 'ODD', 'felt' ], [ `${ highest / 2 + 1 }-${ highest }`, 'felt' ] ];
	chances.forEach( ( [ label, colour ], index ) => cells.push( { label, colour, x: w + index * ( 1 - w ) / 6, y: rows, w: ( 1 - w ) / 6, h: 1 - rows } ) );
	return cells;
}

/**
 * How far a wheel has turned (radians) at a moment of the clock. It turns idly all the time; a spin thrown at
 * spin.atMs speeds it up and lets it run out over SPIN_MS.
 *
 * @param {number} nowMs the clock (the server's, so that everyone sees the same)
 * @param {{atMs: number}|null} spin
 */
export function wheelTurn( nowMs, spin ) {
	const idle = nowMs / 1000 * IDLE_SPEED;
	if ( ! spin || ! Number.isFinite( spin.atMs ) || nowMs <= spin.atMs ) {
		return idle;
	}
	const left = 1 - Math.min( 1, ( nowMs - spin.atMs ) / SPIN_MS );
	return idle + SPIN_TURNS * TURN * ( 1 - left * left * left );
}
