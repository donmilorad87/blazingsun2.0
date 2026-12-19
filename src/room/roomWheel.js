// What the hall knows about a roulette wheel without drawing it: the colour of a pocket, where it is on the wheel,
// the fields of the layout on a terminal, and how far the wheel has turned at a moment of the (server's) clock.
// A wheel's order is the list of its pockets as RouletteGame.php has it (the page hands the four orders over).
// And the ball of a spin: where it is at any moment is a matter of that moment, the throw and the pocket alone
// (ballAt), so every page shows the same ball, also one that opens in the middle of a spin.
import { BALL_RADIUS, ORBIT_RADIUS, POCKET_DEPTH, POCKET_OUTER, REST_RADIUS } from '../space/BallPhysics.js';
import { SLOPE } from '../space/shapes3d.js';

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

/** The ball is drawn a little larger than it would be (BallPhysics's): it is seen from a seat, through the dome. */
export const BALL_SCALE = 1.4;
const LANDED = 0.8; // this part of the spin has passed when the ball lies in its pocket; it rides with the wheel after
const BALL_TURNS = 14; // how often the ball goes round against the wheel before it lies still
const FALLS = [ 0.5, 0.92 ]; // between these parts of its way the ball comes down from the rim to the pocket
const HOPS = { from: 0.62, count: 5, height: 0.06 }; // on its way down it hops, lower each time
// What the ball rolls on, from the pocket out to the track under the rim: [radius, height], in the wheel's own measures.
const FLOOR = [ [ REST_RADIUS, -POCKET_DEPTH ], [ POCKET_OUTER, -POCKET_DEPTH ], [ 0.688, 0 ], [ 0.82, 0.03 ], ...[ ...SLOPE ].reverse().filter( ( [ radius ] ) => radius <= ORBIT_RADIUS ) ];

/** How high the floor lies this far from the axis. */
function floorAt( radius ) {
	for ( let index = 1; index < FLOOR.length; index++ ) {
		if ( radius <= FLOOR[ index ][ 0 ] ) {
			const [ [ fromRadius, fromY ], [ toRadius, toY ] ] = [ FLOOR[ index - 1 ], FLOOR[ index ] ];
			return fromY + ( toY - fromY ) * Math.max( 0, radius - fromRadius ) / ( toRadius - fromRadius );
		}
	}
	return FLOOR[ FLOOR.length - 1 ][ 1 ];
}

/**
 * Where the ball of a spin is at a moment of the clock: it circles under the rim against the wheel, slows, comes
 * down the slope in a few hops and lies in the spin's pocket from four fifths of the spin on, turning with the wheel.
 * Nothing is remembered between two calls.
 *
 * @param {Float64Array|number[]} out written: the angle in the hall (radians from +x towards +z, the wheel's turn
 *   in it), how far from the wheel's axis, and how high the ball's middle is over the wheel's own zero height; the
 *   lengths in the wheel's own measures (TABLE.wheelScale of roomData.js makes metres of them)
 * @param {number} nowMs the clock the spin was started on
 * @param {{atMs: number, angle: number}|null} spin RoomApp.spinTo()'s
 * @return {boolean} whether there is a ball (none without a spin)
 */
export function ballAt( out, nowMs, spin ) {
	if ( ! spin || ! Number.isFinite( spin.atMs ) || ! Number.isFinite( spin.angle ) || ! Number.isFinite( nowMs ) ) {
		return false;
	}
	const way = Math.min( 1, Math.max( 0, ( nowMs - spin.atMs ) / SPIN_MS ) / LANDED );
	const fall = Math.min( 1, Math.max( 0, ( way - FALLS[ 0 ] ) / ( FALLS[ 1 ] - FALLS[ 0 ] ) ) );
	const radius = ORBIT_RADIUS + ( REST_RADIUS - ORBIT_RADIUS ) * fall * fall * ( 3 - 2 * fall );
	const hopping = Math.min( 1, Math.max( 0, ( way - HOPS.from ) / ( 1 - HOPS.from ) ) );
	const hop = HOPS.height * ( 1 - hopping ) * Math.abs( Math.sin( hopping * Math.PI * HOPS.count ) );
	out[ 0 ] = wheelTurn( nowMs, spin ) + spin.angle + BALL_TURNS * TURN * ( 1 - way ) ** 2.5;
	out[ 1 ] = radius;
	out[ 2 ] = floorAt( radius ) + BALL_RADIUS * BALL_SCALE + hop;
	return true;
}

/** The pocket of a wheel at this angle on the wheel's own drawing (as pocketAngle() counts); null without pockets. */
export function pocketUnder( order, angleOnWheel ) {
	if ( ! Array.isArray( order ) || order.length === 0 || ! Number.isFinite( angleOnWheel ) ) {
		return null;
	}
	const index = Math.round( angleOnWheel / TURN * order.length ) % order.length;
	return order[ ( index + order.length ) % order.length ];
}
