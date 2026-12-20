// The round of a table of the hall of roulettes, told from the clock alone (docs/roulette-room.md): the server says
// once when a table's round started and how long each part lasts (GET state: `starts_ms`, `clock`), and from then on
// the page knows by itself which round runs and where it is, for as long as it likes. The clock it is asked with
// is the server's: the page's own plus the offset it measured from `now_ms`.

export const PHASES = Object.freeze( [ 'betting', 'warning', 'locked', 'spinning', 'result' ] );

/**
 * The lengths of a round as GET state gives them, in seconds; null when they are not ones a round can be told by.
 *
 * @param {*} raw state.clock
 * @return {{bet: number, warning: number, lock: number, spin: number, rest: number, cycle: number}|null}
 */
export function readClock( raw ) {
	if ( ! raw || typeof raw !== 'object' ) {
		return null;
	}
	const { bet, warning, lock, spin, rest, cycle } = raw;
	const sound = [ bet, warning, lock, spin, rest, cycle ].every( ( seconds ) => Number.isFinite( seconds ) && seconds > 0 );
	return sound && warning < lock && lock < bet && bet + spin + rest === cycle ? { bet, warning, lock, spin, rest, cycle } : null;
}

/**
 * The round a table plays at a moment, and where in it that moment is.
 *
 * @param {{round_no: number, starts_ms: number}} table a table of GET state: any round of it and when that one started
 * @param {Object} clock readClock()'s
 * @param {number} nowMs the server's clock
 * @return {{roundNo: number, phase: string, startsMs: number, lockMs: number, throwMs: number, landsMs: number, endsMs: number}|null}
 *   null when the table or the moment is not told in numbers
 */
export function roundAt( table, clock, nowMs ) {
	if ( ! table || ! clock || ! Number.isInteger( table.round_no ) || ! Number.isFinite( table.starts_ms ) || ! Number.isFinite( nowMs ) ) {
		return null;
	}
	const cycleMs = clock.cycle * 1000;
	const later = Math.floor( ( nowMs - table.starts_ms ) / cycleMs ); // whole rounds since the one the server told of
	const startsMs = table.starts_ms + later * cycleMs;
	const seconds = ( nowMs - startsMs ) / 1000;
	let phase = 'result';
	if ( seconds < clock.warning ) {
		phase = 'betting';
	} else if ( seconds < clock.lock ) {
		phase = 'warning';
	} else if ( seconds < clock.bet ) {
		phase = 'locked';
	} else if ( seconds < clock.bet + clock.spin ) {
		phase = 'spinning';
	}
	const throwMs = startsMs + clock.bet * 1000;
	return { roundNo: table.round_no + later, phase, startsMs, lockMs: startsMs + clock.lock * 1000, throwMs, landsMs: throwMs + clock.spin * 1000, endsMs: startsMs + cycleMs };
}

/** When the ball of a round of that table is (or was) thrown; NaN when it cannot be told. */
export function throwMsOf( table, clock, roundNo ) {
	if ( ! table || ! clock || ! Number.isInteger( roundNo ) || ! Number.isInteger( table.round_no ) || ! Number.isFinite( table.starts_ms ) ) {
		return NaN;
	}
	return table.starts_ms + ( ( roundNo - table.round_no ) * clock.cycle + clock.bet ) * 1000;
}

/**
 * Whether a round's ball is in the air: from its throw until the page sees it lie in its pocket (when the wheel
 * stands, roomSpin's restS), at the latest until the round's spin is over by the clock.
 *
 * @param {Object} round roundAt()'s
 * @param {number} nowMs the server's clock
 * @param {boolean} lies the ball is seen in its pocket
 */
export const ballRolls = ( round, nowMs, lies ) => Boolean( round ) && nowMs >= round.throwMs && nowMs < round.landsMs && ! lies;

/** Whether chips can be placed and taken back in this part of a round. */
export const betsOpen = ( phase ) => phase === 'betting' || phase === 'warning';

const wholeSeconds = ( ms ) => Math.max( 1, Math.ceil( ms / 1000 ) );
const counted = ( seconds ) => `${ seconds } second${ seconds === 1 ? '' : 's' }`;

/**
 * The line that tells a player where the round is.
 *
 * @param {Object} round roundAt()'s
 * @param {number} nowMs the server's clock
 */
export function roundText( round, nowMs ) {
	if ( ! round ) {
		return '';
	}
	if ( round.phase === 'betting' ) {
		const left = wholeSeconds( round.lockMs - nowMs );
		return `Place your bets: ${ Math.floor( left / 60 ) }:${ String( left % 60 ).padStart( 2, '0' ) }`;
	}
	if ( round.phase === 'warning' ) {
		// Counted to the moment the bets close, a second before the throw: "5 seconds" from six seconds before it.
		return `The ball is thrown in ${ counted( wholeSeconds( round.lockMs - nowMs ) ) }`;
	}
	if ( round.phase === 'locked' ) {
		return 'No more bets';
	}
	if ( round.phase === 'spinning' ) {
		return 'The ball is rolling';
	}
	return `Next round in ${ counted( wholeSeconds( round.endsMs - nowMs ) ) }`;
}

export const ASK_AFTER_THROW_MS = 1500; // a visitor's page asks for a round's number this long after its throw
export const ASK_AGAIN_MS = 6000; // and again this often while the number is not there (nobody played the round yet)
const ASK_LOST_MS = 30_000; // nothing to tell the time by: tried again then

/**
 * How long a visitor's page waits before it asks the public feed again (GET public): until a moment after the next
 * throw of any table; sooner while a table's ball is in the air and the feed has not told its number yet (it is
 * drawn by a player's page or, within a minute, by the server's own task).
 *
 * @param {{round_no: number, starts_ms: number, results: {round_no: number}[]}[]} tables the feed's tables
 * @param {Object} clock readClock()'s
 * @param {number} nowMs the server's clock
 * @return {number} milliseconds
 */
export function publicAskIn( tables, clock, nowMs ) {
	let wait = Infinity;
	for ( const table of Array.isArray( tables ) ? tables : [] ) {
		const round = roundAt( table, clock, nowMs );
		if ( ! round ) {
			continue;
		}
		const told = table.results?.[ 0 ]?.round_no >= round.roundNo;
		const rolling = nowMs >= round.throwMs && nowMs < round.landsMs;
		const nextThrowMs = nowMs < round.throwMs ? round.throwMs : round.throwMs + clock.cycle * 1000;
		wait = Math.min( wait, rolling && ! told ? ASK_AGAIN_MS : nextThrowMs - nowMs + ASK_AFTER_THROW_MS );
	}
	return Number.isFinite( wait ) ? wait : ASK_LOST_MS;
}
