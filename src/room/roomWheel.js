// What the hall knows about a roulette wheel without drawing it: the colour of a pocket and the fields of the layout
// in the picture on a terminal. A wheel's order is the list of its pockets as RouletteGame.php has it (the page
// hands the four orders over). The wheel itself and its ball are the roulettes' own (RoomRoulette.js, roomSpin.js).

const RED = new Set( [ '1', '3', '5', '7', '9', '12', '14', '16', '18', '19', '21', '23', '25', '27', '30', '32', '34', '36' ] );

/** How long a spin lasts (the contract's SPIN phase). */
export const SPIN_MS = 20_000;

/** 'green' (a zero), 'red' or 'black'; on the mini wheel (wheel 'mini') the odd numbers are red. */
export function pocketColour( number, wheel ) {
	if ( /^0+$/.test( number ) ) {
		return 'green';
	}
	const red = wheel === 'mini' ? Number( number ) % 2 === 1 : RED.has( number );
	return red ? 'red' : 'black';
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
