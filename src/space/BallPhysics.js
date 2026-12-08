// The ball of Roulette 2: one throw, simulated before it is shown. The ball circles the bowl against the wheel, slows,
// rolls down the slope, is thrown about by the deflectors it meets, drops onto the turning wheel, rattles over the
// frets between the pockets and comes to rest in one of them.
//
// The number that wins is decided by the server, not here. The wheel has 38 (French 37, triple zero 39, mini 13) equal pockets, so turning it by whole
// pockets before the throw changes nothing about the throw except which number lies where: the game simulates a
// throw, sees which pocket it ends in, and starts the wheel so that the winning number is in that pocket (plan()).
//
// Lengths are parts of the wheel's radius, angles are radians as the game's canvas turns, time is in seconds.

export const SLOTS = 38;
export const SLICE = Math.PI * 2 / SLOTS;
export const BALL_RADIUS = 0.033;
export const ORBIT_RADIUS = 1.17; // where the ball circles, under the roof of the wooden bowl
export const POCKET_OUTER = 0.672;
export const POCKET_INNER = 0.5;
export const POCKET_DEPTH = 0.05; // the pockets' floor lies this far under the ring of the numbers
export const REST_RADIUS = 0.6; // where a ball lies in its pocket
// The deflectors (diamonds) in the middle of the wood of the bowl's slope: eight, every other one lies across the slope. They do not turn.
export const DEFLECTORS = { count: 8, radius: 1.01, long: 0.065, short: 0.028, height: 0.04 };

const STEP = 1 / 240;
const MAX_SECONDS = 40; // a throw that has not come to rest by then is put to rest where it is
const ROTOR_RADIUS = 0.83; // inside this the surface turns with the wheel
// The frets between the pockets: thin walls this high over the pockets' floor, half as thick as this.
export const FRET = { height: 0.04, half: 0.0045 };
// The band of the numbers, outside the pockets: a low gold ridge between every two numbers, a gold ring at either edge.
export const RIDGE = { from: 0.69, to: 0.82, height: 0.008, half: 0.004 };
const GRAVITY = 18;
const WHEEL_SPEED = Math.PI * 1.3; // of the wheel when the ball is thrown, about two thirds of a turn a second
const WHEEL_SLOWING = 0.09;
const BALL_SPEED = Math.PI * 3.4;
const BALL_SLOWING = 0.3;
const AIR_DRAG = 0.025; // a fast ball loses more: a hard throw flies fast, yet is not much longer
const HOLD_SPEED = 2.7; // slower than this the ball no longer holds its circle and starts down the slope

/** How far the wheel has turned this long after the throw; pace: how fast it was turned (1 the usual, up to 2.5). */
export function wheelAngle( start, seconds, pace = 1 ) {
	return start + pace * WHEEL_SPEED / WHEEL_SLOWING * ( 1 - Math.exp( -WHEEL_SLOWING * seconds ) );
}

export function wheelSpeed( seconds, pace = 1 ) {
	return pace * WHEEL_SPEED * Math.exp( -WHEEL_SLOWING * seconds );
}

/** The pocket (index of the wheel's order) at this angle on the wheel; the game draws pocket 0 from the top. */
export function pocketAt( angleOnWheel, slots = SLOTS ) {
	const slot = Math.floor( ( angleOnWheel + Math.PI / 2 ) / ( Math.PI * 2 / slots ) ) % slots;
	return ( slot + slots ) % slots;
}

/** The middle of a pocket, as an angle on the wheel. */
export function pocketCentre( pocket, slots = SLOTS ) {
	return ( pocket + 0.5 ) * Math.PI * 2 / slots - Math.PI / 2;
}

/** A repeatable source of numbers from 0 to 1 (mulberry32), so that a throw can be simulated twice. */
function numbers( seed ) {
	let state = seed >>> 0;
	return () => {
		state = ( state + 0x6D2B79F5 ) >>> 0;
		let mixed = Math.imul( state ^ ( state >>> 15 ), state | 1 );
		mixed ^= mixed + Math.imul( mixed ^ ( mixed >>> 7 ), mixed | 61 );
		return ( ( mixed ^ ( mixed >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

/** The difference between two angles, between -π and π. */
function between( angle, other ) {
	const turn = Math.PI * 2;
	return ( ( angle - other + Math.PI ) % turn + turn ) % turn - Math.PI;
}

/** The deflector the ball is on (-1: none). Every other one is long across the slope instead of along it. */
function deflectorUnder( ball ) {
	const { count, radius, long, short, height } = DEFLECTORS;
	// At full speed the ball circles above them; they catch it once it has started down the slope.
	if ( ball.height > height || ball.radius > ORBIT_RADIUS - 0.004 ) {
		return -1;
	}
	for ( let index = 0; index < count; index++ ) {
		const [ along, across ] = index % 2 === 0 ? [ long, short ] : [ short, long ];
		const sideways = Math.abs( between( ball.angle, index * Math.PI * 2 / count ) ) * ball.radius;
		if ( sideways < along + BALL_RADIUS * 0.8 && Math.abs( ball.radius - radius ) < across + BALL_RADIUS * 0.8 ) {
			return index;
		}
	}
	return -1;
}

/** In the bowl: the ball slows, lets go of its circle and rolls down; a deflector throws it somewhere else. */
function rollInBowl( ball, random ) {
	ball.speed *= Math.exp( -( BALL_SLOWING + AIR_DRAG * Math.abs( ball.speed ) ) * STEP );
	const hold = Math.min( 1, ( ball.speed / HOLD_SPEED ) ** 2 );
	ball.inward = ( ball.inward + 0.35 * ( 1 - hold ) * STEP ) * Math.exp( -0.8 * STEP );
	if ( ball.radius >= ORBIT_RADIUS && hold >= 1 ) {
		ball.inward = 0;
	}
	const deflector = deflectorUnder( ball );
	if ( deflector !== -1 && deflector !== ball.deflector ) {
		// Nobody knows which way a diamond throws the ball: on, back the way it came, down onto the wheel or back up the slope.
		const way = random();
		ball.rise = 0.8 + random() * ( way < 0.15 ? 2.6 : 1.4 );
		ball.speed *= way < 0.25 ? -( 0.3 + random() * 0.5 ) : 0.35 + random() * 0.75;
		ball.inward = way > 0.85 ? -( 0.1 + random() * 0.3 ) : 0.05 + random() * ( way > 0.6 ? 0.9 : 0.45 );
	}
	ball.deflector = deflector;
}

/**
 * The ball against the nearest fret, in the plane across it (along the wheel, up): a fret is a wall FRET.height high
 * with a rounded top edge. The ball strikes its side, or its top edge, which throws it up and over. It bounces off
 * along the normal of the contact (now harder, now softer), loses some speed along the fret, is thrown a little in
 * or out, and is pushed out of the fret.
 *
 * @returns {number} the slip after it (the ball's speed against the wheel's, radians a second)
 */
function strikeFret( ball, turning, slip, random ) {
	if ( ball.radius < POCKET_INNER || ball.radius > POCKET_OUTER ) {
		return slip;
	}
	const slice = Math.PI * 2 / ball.slots;
	const onWheel = ball.angle - turning.angle;
	const fret = Math.round( ( onWheel + Math.PI / 2 ) / slice ) * slice - Math.PI / 2;
	const across = ( onWheel - fret ) * ball.radius; // from the fret's middle, along the wheel
	const side = across < 0 ? -1 : 1;
	const up = ball.height + BALL_RADIUS - FRET.height; // the ball's centre over the fret's top
	// The nearest point of the fret: on its side, or (the centre higher than the top) its top edge.
	const [ dx, dy ] = up < 0 ? [ Math.abs( across ) - FRET.half, 0 ] : [ Math.max( 0, Math.abs( across ) - FRET.half ), up ];
	const distance = Math.hypot( dx, dy );
	if ( distance >= BALL_RADIUS || distance === 0 ) {
		return slip;
	}
	const normal = [ side * dx / distance, dy / distance ]; // along the wheel, up
	const velocity = [ slip * ball.radius, ball.rise ];
	const towards = velocity[ 0 ] * normal[ 0 ] + velocity[ 1 ] * normal[ 1 ];
	// Out of the fret, along the normal.
	const out = BALL_RADIUS - distance;
	ball.angle += normal[ 0 ] * out / ball.radius;
	ball.height = Math.max( 0, ball.height + normal[ 1 ] * out );
	if ( towards >= 0 ) {
		return slip; // already moving away
	}
	const hard = Math.abs( towards ) > 0.25; // not the ball merely leaning on the fret as it settles
	ball.strikes += hard ? 1 : 0;
	const bounce = hard ? 0.55 + random() * 0.4 : 0.2;
	const grip = 0.85 + random() * 0.1; // what is left of the speed along the fret's surface
	const along = [ velocity[ 0 ] - towards * normal[ 0 ], velocity[ 1 ] - towards * normal[ 1 ] ];
	const after = [ along[ 0 ] * grip - bounce * towards * normal[ 0 ], along[ 1 ] * grip - bounce * towards * normal[ 1 ] ];
	// A hard strike on a fret's side throws the ball up as a diamond does, and a little in or out.
	// Now and then a strike is a wild one and throws the ball over the frets into another pocket, or several.
	const kick = Math.abs( towards ) * ( random() < 0.35 ? 1.2 + random() * 1.2 : 0.4 + random() * 0.6 );
	ball.rise = Math.max( after[ 1 ], 0 ) + ( hard ? kick * ( up < 0 ? 1 : 0.35 ) : 0 );
	ball.inward += hard ? ( random() - 0.5 ) * Math.abs( towards ) * 1.4 : 0;
	return after[ 0 ] / ball.radius;
}

/**
 * Over the band of the numbers the ball rides over the ridges between them (each a small hop and a little of its
 * speed lost) and over the rings at its edges (a hop as it rolls in or out).
 *
 * @returns {number} the slip after it
 */
function rideRidges( ball, turning, slip, random ) {
	const band = ball.radius > RIDGE.to ? 2 : ball.radius > RIDGE.from ? 1 : 0;
	const low = ball.height < RIDGE.height;
	if ( low && ball.band !== undefined && band !== ball.band ) {
		ball.rise = Math.max( ball.rise, Math.abs( ball.inward ) * ( 0.4 + random() * 0.5 ) + 0.15 ); // a ring
		ball.inward *= 0.85;
	}
	ball.band = band;
	if ( band !== 1 ) {
		ball.cell = undefined;
		return slip;
	}
	const cell = Math.floor( ( ball.angle - turning.angle + Math.PI / 2 ) / ( Math.PI * 2 / ball.slots ) );
	if ( low && ball.cell !== undefined && cell !== ball.cell ) {
		const across = Math.abs( slip ) * ball.radius;
		ball.rise = Math.max( ball.rise, Math.min( 1.1, across * ( 0.12 + random() * 0.22 ) ) );
		ball.inward += ( random() - 0.5 ) * Math.min( 1, across ) * 0.25; // it rocks a little in or out
		slip *= 0.9 + random() * 0.07;
	}
	ball.cell = cell;
	return slip;
}

/** On the wheel: its surface drags the ball along, the slope and then the pocket pull it in, the frets stop it. */
function rollOnWheel( ball, turning, random ) {
	const inPocket = ball.radius < POCKET_OUTER;
	let slip = ball.speed - turning.speed;
	if ( ball.height === 0 ) {
		slip *= Math.exp( -( inPocket ? 2.5 : 1.2 ) * STEP );
		ball.inward = inPocket
			? ( ball.inward + ( 30 * ( ball.radius - REST_RADIUS ) - 6 * ball.inward ) * STEP )
			: ball.inward + 0.6 * STEP;
	}
	slip = strikeFret( ball, turning, rideRidges( ball, turning, slip, random ), random );
	ball.speed = turning.speed + slip;
	return inPocket && ball.height === 0 && ball.rise === 0 && Math.abs( slip ) < 0.25 && Math.abs( ball.inward ) < 0.05 && Math.abs( ball.radius - REST_RADIUS ) < 0.02;
}

/** The ball's hop: thrown up by a deflector or a fret, it falls back and bounces a little. */
function hop( ball ) {
	if ( ball.height === 0 && ball.rise === 0 ) {
		return;
	}
	ball.rise -= GRAVITY * STEP;
	ball.height += ball.rise * STEP;
	if ( ball.height <= 0 ) {
		ball.height = 0;
		ball.rise = ball.rise < -0.6 ? -ball.rise * 0.55 : 0;
	}
}

/**
 * One throw, from the moment the ball is let go until it lies in a pocket.
 *
 * @param {number} seed which throw (the same seed is the same throw)
 * @param {number} wheelStart the wheel's angle when the ball is thrown
 * @param {number} [strength] how hard the ball is thrown: 1 is the usual throw (0.6 to 2.2)
 * @param {number} [slots] pockets of the wheel: 38 (American), 37 (French), 39 (triple zero), 13 (mini)
 * @param {number} [pace] how fast the wheel turns: 1 the usual, up to 2.5 (the faster, the harder the frets strike the ball)
 * @returns {{step: number, path: Float32Array, seconds: number, pocket: number, strikes: number}} path: angle,
 *   radius and height above the surface for every step; pocket: where the ball came to rest; strikes: how often it
 *   struck a fret
 */
export function simulate( seed, wheelStart, strength = 1, slots = SLOTS, pace = 1 ) {
	if ( ! [ 13, 37, 38, 39 ].includes( slots ) ) {
		throw new RangeError( `A roulette wheel has 13, 37, 38 or 39 pockets, not ${ slots }` );
	}
	if ( ! ( pace >= 0.5 && pace <= 2.5 ) ) {
		throw new RangeError( `The wheel turns at 0.5 to 2.5 times its usual pace, not ${ pace }` );
	}
	const random = numbers( seed );
	const ball = { slots, angle: random() * Math.PI * 2, speed: -BALL_SPEED * Math.min( 2.2, Math.max( 0.6, strength ) ), radius: ORBIT_RADIUS, inward: 0, height: 0, rise: 0, deflector: -1, strikes: 0 };
	const steps = Math.round( MAX_SECONDS / STEP );
	const path = new Float32Array( steps * 3 );
	let count = 0;
	let resting = false;
	for ( ; count < steps && ! resting; count++ ) {
		const seconds = count * STEP;
		const turning = { angle: wheelAngle( wheelStart, seconds, pace ), speed: wheelSpeed( seconds, pace ) };
		ball.angle += ball.speed * STEP;
		const wasOutside = ball.radius >= POCKET_OUTER;
		ball.radius = Math.min( ORBIT_RADIUS, ball.radius - ball.inward * STEP );
		if ( ball.radius < POCKET_INNER + BALL_RADIUS ) {
			// The wall of the cone at the inner end of the pocket.
			ball.radius = POCKET_INNER + BALL_RADIUS;
			ball.inward *= -0.3;
		}
		if ( wasOutside && ball.radius < POCKET_OUTER ) {
			ball.height += POCKET_DEPTH; // the floor drops away under it
		}
		if ( ball.radius > ROTOR_RADIUS ) {
			rollInBowl( ball, random );
		} else {
			resting = rollOnWheel( ball, turning, random );
		}
		hop( ball );
		path.set( [ ball.angle, ball.radius, ball.height ], count * 3 );
	}
	const seconds = ( count - 1 ) * STEP;
	return { step: STEP, path: path.subarray( 0, count * 3 ), seconds, pocket: pocketAt( ball.angle - wheelAngle( wheelStart, seconds, pace ), slots ), strikes: ball.strikes };
}

/**
 * A throw that ends on the winning number: the angle the wheel must have when the ball is thrown.
 *
 * @param {number} winning the winning number's place in the wheel's order
 * @param {number} wheelNow the wheel's angle before the spin
 * @param {number} seed which throw
 * @param {number} [strength] how hard the ball is thrown, see simulate()
 * @param {number} [slots] pockets of the wheel, see simulate()
 * @param {number} [pace] how fast the wheel turns, see simulate()
 * @returns {{throw: ReturnType<typeof simulate>, wheelStart: number}} wheelStart is wheelNow or up to one turn more
 */
export function plan( winning, wheelNow, seed, strength = 1, slots = SLOTS, pace = 1 ) {
	let found = null;
	// Turning the wheel by whole pockets moves the throw's last pocket by as many; one more try settles the rare
	// throw that passes a fret within a rounding error of it.
	for ( let attempt = 0; attempt < 4 && found === null; attempt++ ) {
		const first = simulate( seed + attempt, wheelNow, strength, slots, pace );
		const wheelStart = wheelNow + ( ( first.pocket - winning ) % slots + slots ) % slots * Math.PI * 2 / slots;
		const thrown = simulate( seed + attempt, wheelStart, strength, slots, pace );
		found = thrown.pocket === winning ? { throw: thrown, wheelStart } : null;
	}
	if ( found === null ) {
		throw new Error( 'No throw ends on the winning number' );
	}
	return found;
}
