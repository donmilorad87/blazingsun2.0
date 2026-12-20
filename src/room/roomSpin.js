// A spin of a wheel in the hall of roulettes, worked out from what every page knows: the table, the moment of the
// throw on the server's clock (docs/roulette-room.md) and, once the round's number is told, that number. The ball is
// the roulettes' own (BallPhysics.js's plan): the same throw on every page, also one opened in the middle of it.
// From the throw's moment the wheel is brought up to speed (LEAD_S; the number may still be on its way), then the
// ball is let go and the spin is the roulette's (roulette-2.js's spinFrame), with the wheel stopped first.
import { plan, wheelSpeed, wheelStop } from '../space/BallPhysics.js';

/** From the throw's moment until the ball is let go, in seconds. */
export const LEAD_S = 3.6;
/** The ball lies and the wheel stands this long after the throw's moment at the latest (the contract's spin: 20 s). */
export const LANDED_BY_S = 19;
// In this part of the lead the wheel is turned on to where the throw needs it: before it, a page need not know the number.
const AIM_S = [ 2, LEAD_S ];
const TRIES = 8; // throws looked at for one that is over in time
const TURN = Math.PI * 2;

const eased = ( part ) => Math.min( 1, Math.max( 0, part ) ) ** 2 * ( 3 - 2 * Math.min( 1, Math.max( 0, part ) ) );

/** Numbers from 0 to 1 that follow from a seed (mulberry32), the same on every page. */
export function seeded( seed ) {
	let state = seed >>> 0;
	return () => {
		state = ( state + 0x6D2B79F5 ) >>> 0;
		let mixed = Math.imul( state ^ ( state >>> 15 ), state | 1 );
		mixed ^= mixed + Math.imul( mixed ^ ( mixed >>> 7 ), mixed | 61 );
		return ( ( mixed ^ ( mixed >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

/**
 * How a table's wheel is brought up to speed for a throw; nothing of it depends on the round's number.
 *
 * @param {number} table the table's index
 * @param {number} atMs the throw's moment on the server's clock
 * @return {{seed: number, from: number, pace: number, strength: number, speed: number, extra: number}|null} from:
 *   where the spin starts the wheel from (every page the same, wherever its wheel stood: see leadAngle); pace and
 *   strength as BallPhysics takes them; speed: the wheel's when the ball is let go; null for a moment that is none
 */
export function leadOf( table, atMs ) {
	if ( ! Number.isInteger( table ) || ! Number.isFinite( atMs ) ) {
		return null;
	}
	const seed = ( Math.imul( table + 1, 0x9E3779B1 ) ^ Math.imul( Math.round( atMs / 1000 ), 0x85EBCA6B ) ) >>> 0;
	const random = seeded( seed );
	const pace = 1 + random() * 0.3;
	return { seed, from: random() * TURN, pace, strength: 1.1 + random() ** 2 * 0.5, speed: wheelSpeed( 0, pace ), extra: 0 };
}

/**
 * The throw that ends in the round's pocket: of the first few that do, the first that is over in time (else the
 * shortest).
 *
 * @param {Object} lead leadOf()'s
 * @param {number} winning the pocket's place in the wheel's order
 * @param {number} slots the wheel's pockets
 * @return {Object|null} the lead with thrown (BallPhysics's throw), wheelStart (the wheel's angle when the ball is
 *   let go), extra (how far the wheel is turned on for it during the lead) and restS (seconds after the throw's
 *   moment when the ball lies and the wheel stands); null without such a pocket
 */
export function aimed( lead, winning, slots ) {
	if ( ! lead || ! Number.isInteger( slots ) || ! Number.isInteger( winning ) || winning < 0 || winning >= slots ) {
		return null;
	}
	const wheelNow = lead.from + lead.speed * LEAD_S / 2;
	let best = null;
	for ( let attempt = 0; attempt < TRIES && ( best === null || best.restS > LANDED_BY_S ); attempt++ ) {
		const { throw: thrown, wheelStart } = plan( winning, wheelNow, ( lead.seed + attempt * 7919 ) >>> 1, lead.strength, slots, lead.pace );
		const restS = LEAD_S + thrown.seconds + wheelStop( wheelSpeed( thrown.seconds, lead.pace ), 0 ).seconds;
		if ( best === null || restS < best.restS ) {
			best = { ...lead, thrown, wheelStart, extra: ( ( wheelStart - wheelNow ) % TURN + TURN ) % TURN, restS };
		}
	}
	return best;
}

/**
 * Where the wheel is this long after the throw's moment, while it is brought up to speed (leadOf's or aimed's).
 * stoodAt: where this page's wheel stood before (a page that saw the rounds before, or none of them): it is turned on
 * from there, forwards, and is where every page has it by the time the wheel is aimed.
 */
export function leadAngle( lead, seconds, stoodAt = lead.from ) {
	const part = Math.min( 1, Math.max( 0, seconds / LEAD_S ) );
	const behind = ( ( lead.from - stoodAt ) % TURN + TURN ) % TURN;
	return lead.from + lead.speed * LEAD_S / 2 * part * part + lead.extra * eased( ( seconds - AIM_S[ 0 ] ) / ( AIM_S[ 1 ] - AIM_S[ 0 ] ) ) - behind * ( 1 - eased( seconds / AIM_S[ 0 ] ) );
}
