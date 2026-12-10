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
// foot: how high the slope lies under them (Wheel3D's SLOPE). Each stands towards the top of the turret (deflectorAxis),
// PHYSICS.deflectorHeight long.
export const DEFLECTORS = { count: 8, radius: 1.01, long: 0.065, short: 0.028, foot: 0.129 };
const TURRET_SPAN = { foot: 0.148, top: 0.568 }; // the turret's foot and top, as Wheel3D's TURRET has them

/** The direction the diamonds stand in, from their foot towards the turret's top: [inwards, up], of length 1. */
export function deflectorAxis() {
	const top = TURRET_SPAN.foot + ( TURRET_SPAN.top - TURRET_SPAN.foot ) * PHYSICS.turretHeight;
	const [ inward, up ] = [ DEFLECTORS.radius, top - DEFLECTORS.foot ];
	const length = Math.hypot( inward, up );
	return [ inward / length, up / length ];
}

/** How far from the axis a diamond's middle lies this high over the slope (it leans in towards the turret). */
function deflectorRing( height ) {
	const [ inward, up ] = deflectorAxis();
	return DEFLECTORS.radius - Math.max( 0, height ) / up * inward;
}

const STEP = 1 / 240;
const MAX_SECONDS = 40; // a throw that has not come to rest by then is put to rest where it is
const ROTOR_RADIUS = 0.83; // inside this the surface turns with the wheel
// The frets between the pockets: thin walls (PHYSICS.fretHeight high over the pockets' floor), half as thick as this.
export const FRET = { half: 0.0045 };
// The band of the numbers, outside the pockets: a low gold ridge between every two numbers (PHYSICS.ridgeHeight), a
// gold ring at either edge (PHYSICS.seatRingHeight next to the pockets, PHYSICS.woodRingHeight next to the bowl).
export const RIDGE = { from: 0.69, to: 0.82, half: 0.004 };
// What the page's Options may tune (roulette-3.js); read on every step, so a change holds from the next throw.
// slopeGravity: pulls the ball down the bowl's slope; hopGravity: pulls it down out of a hop; centrifugal: its speed
// presses it out against the rim (1: it lets go below about 2.7 radians a second); centripetal: the wheel's cone pulls
// it in; bounce: how high it is thrown and how much it rebounds; slowing: the friction on its circle; wildShare,
// livelyShare: the shares of wild and lively throws (the rest are tame). The heights (the wheel is drawn with them
// too, Wheel3D.rebuildGold): fretHeight (low: the ball hops over the frets into other pockets, never quite foreseen),
// ridgeHeight, seatRingHeight, woodRingHeight over the band of the numbers, deflectorHeight over the bowl's slope.
export const PHYSICS = {
	slopeGravity: 3, hopGravity: 18, centrifugal: 1, centripetal: 1, bounce: 1, slowing: 0.3, wildShare: 0.02, livelyShare: 0.03,
	fretHeight: 0.028, ridgeHeight: 0.005, seatRingHeight: 0.009, woodRingHeight: 0.025, deflectorHeight: 0.04,
	// pocketDrop: how much lower the pockets' floor lies at their inner end (they are tilted towards the middle);
	// innerRingHeight: the gold ring between the pockets and the cone; ringLift: how high it is lifted to let the ball
	// out (the lifting ring); the turret and its handles: their size, of the usual.
	// inertia: how strongly the ball in its pocket keeps its speed as the wheel slows or speeds up (the Euler force).
	pocketDrop: 0.012, innerRingHeight: 0.035, ringLift: 0.075, inertia: 1,
	turretHeight: 1, turretWidth: 1, handleLength: 1, handleThickness: 1, knobSize: 1,
};
export const PHYSICS_DEFAULTS = Object.freeze( { ...PHYSICS } );
// A throw's temper: mostly tame (the ball rattles over the frets but flies little: low throws off the diamonds, low
// hops, small bounces), now and then lively (it hops more), rarely wild (it is thrown high about the wheel).
const TEMPERS = { tame: 0, lively: 1, wild: 2 };
/** The temper of a throw from a roll in [0, 1). */
export const temperOf = ( roll ) => ( roll < PHYSICS.wildShare ? 'wild' : roll < PHYSICS.wildShare + PHYSICS.livelyShare ? 'lively' : 'tame' );
const MAX_RISE = [ 1.7, 3.0, 3.9 ]; // tame, lively, wild: however hard it is struck, the ball jumps no higher than about 0.08 / 0.25 / 0.42 (it stays in the bowl)
const lively = ( ball, tame, livelier, wild ) => [ tame, livelier, wild ][ TEMPERS[ ball.temper ] ];
const WHEEL_SPEED = Math.PI * 1.3; // of the wheel when the ball is thrown, about two thirds of a turn a second
const WHEEL_SLOWING = 0.09;
const BALL_SPEED = Math.PI * 3.4;
const AIR_DRAG = 0.025; // a fast ball loses more: a hard throw flies fast, yet is not much longer
const HOLD_SPEED = 2.7; // at the rim, slower than this the ball no longer holds its circle and starts down the slope

/** How far the wheel has turned this long after the throw; pace: how fast it was turned (1 the usual, up to 2.5). */
export function wheelAngle( start, seconds, pace = 1 ) {
	return start + pace * WHEEL_SPEED / WHEEL_SLOWING * ( 1 - Math.exp( -WHEEL_SLOWING * seconds ) );
}

export function wheelSpeed( seconds, pace = 1 ) {
	return pace * WHEEL_SPEED * Math.exp( -WHEEL_SLOWING * seconds );
}

const STOP_SLOWING = 0.8; // rad/s², when the wheel is let run out to a stop (held between STOP_SECONDS)
const STOP_SECONDS = [ 1.5, 6 ];

/**
 * A wheel let run out from this speed (rad/s): it slows down evenly and stops after `seconds`; how far it has turned
 * and how fast it turns this long after it was let go.
 */
export function wheelStop( speed, seconds ) {
	const total = Math.min( STOP_SECONDS[ 1 ], Math.max( STOP_SECONDS[ 0 ], speed / STOP_SLOWING ) );
	const time = Math.min( Math.max( 0, seconds ), total );
	return { turned: speed * time - speed * time * time / ( 2 * total ), speed: speed * ( 1 - time / total ), seconds: total };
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

/**
 * How far a point is from a diamond (a rhombus with these half diagonals, a along the first axis, b along the
 * second), and the nearest point of it; the point given as distances from its middle along both (either sign).
 */
function nearestOnDiamond( u, w, a, b ) {
	const [ x, y ] = [ Math.abs( u ), Math.abs( w ) ];
	if ( x / a + y / b <= 1 ) {
		return { distance: 0, at: [ u, w ] };
	}
	// Its edge in this quarter, from ( a, 0 ) to ( 0, b ).
	const part = Math.min( 1, Math.max( 0, ( ( x - a ) * -a + y * b ) / ( a * a + b * b ) ) );
	const [ nx, ny ] = [ a - a * part, b * part ];
	return { distance: Math.hypot( x - nx, y - ny ), at: [ Math.sign( u ) * nx, Math.sign( w ) * ny ] };
}

/**
 * The deflector (diamond) a ball here touches, -1: none. The ball touches it when its outline (a rhombus: every other
 * one long across the slope instead of along it) is nearer to the ball's middle than the ball's radius, and the ball
 * is not over it.
 *
 * @param {number} angle where the ball is round the bowl
 * @param {number} radius how far from the axis
 * @param {number} height how far over the slope its foot is
 */
export function deflectorAt( angle, radius, height ) {
	const { count, long, short } = DEFLECTORS;
	const ring = deflectorRing( height );
	if ( height > PHYSICS.deflectorHeight * deflectorAxis()[ 1 ] || radius > ORBIT_RADIUS - 0.004 ) {
		return -1; // at full speed the ball circles above them; they catch it once it has started down the slope
	}
	for ( let index = 0; index < count; index++ ) {
		const [ along, across ] = index % 2 === 0 ? [ long, short ] : [ short, long ];
		if ( nearestOnDiamond( between( angle, index * Math.PI * 2 / count ) * radius, radius - ring, along, across ).distance < BALL_RADIUS ) {
			return index;
		}
	}
	return -1;
}

/**
 * The ball strikes a diamond: it bounces off the edge it touches (along the line from that point of the edge to its
 * middle), livelier than a heavy ball would, and is thrown up; a little at random, as the diamond's faces are cut.
 */
function strikeDiamond( ball, index, random ) {
	const { count, long, short } = DEFLECTORS;
	const ring = deflectorRing( ball.height );
	const [ along, across ] = index % 2 === 0 ? [ long, short ] : [ short, long ];
	const [ u, w ] = [ between( ball.angle, index * Math.PI * 2 / count ) * ball.radius, ball.radius - ring ];
	const { distance, at } = nearestOnDiamond( u, w, along, across );
	let normal;
	if ( distance > 0 ) {
		normal = [ ( u - at[ 0 ] ) / distance, ( w - at[ 1 ] ) / distance ];
	} else {
		const [ x, y ] = [ ( Math.sign( u ) || 1 ) / along, ( Math.sign( w ) || 1 ) / across ];
		normal = [ x / Math.hypot( x, y ), y / Math.hypot( x, y ) ];
	}
	// Out of it, along the normal.
	const out = BALL_RADIUS - distance;
	ball.angle += normal[ 0 ] * out / ball.radius;
	ball.radius += normal[ 1 ] * out;
	const velocity = [ ball.speed * ball.radius, -ball.inward ]; // along the track, outwards
	const towards = velocity[ 0 ] * normal[ 0 ] + velocity[ 1 ] * normal[ 1 ];
	if ( towards >= 0 ) {
		return;
	}
	const bounce = lively( ball, 0.25, 0.4, 0.65 ) + random() * lively( ball, 0.2, 0.3, 0.3 );
	const after = velocity.map( ( part, axis ) => part - ( 1 + bounce ) * towards * normal[ axis ] );
	const scatter = ( random() - 0.5 ) * 0.6;
	const [ cos, sin ] = [ Math.cos( scatter ), Math.sin( scatter ) ];
	ball.speed = ( after[ 0 ] * cos - after[ 1 ] * sin ) / ball.radius;
	ball.inward = -( after[ 0 ] * sin + after[ 1 ] * cos );
	ball.rise = Math.max( ball.rise, Math.min( 3.6, ( Math.abs( towards ) * ( 0.3 + random() * 0.5 ) + 0.3 ) * lively( ball, 0.35, 0.55, 1 ) * PHYSICS.bounce ) ); // never out of the bowl
	ball.deflectorStrikes++;
}

const POCKET_SPAN = POCKET_OUTER - POCKET_INNER;
// Where the pocket's ends are, as the ball meets them at its middle's height: the inner ring's face (Wheel3D's
// innerRing) and the face of the ring between the pockets and the numbers (Wheel3D's rings()).
export const POCKET_WALLS = { inner: 0.505, outer: 0.671 };

/**
 * How far (radians) the ball's middle may lie off its pocket's middle this far from the axis, before it touches a
 * fret: its middle stays a ball's radius and half a fret from the fret's face (r·sin(π/slots − θ) = R + half).
 */
export function pocketRoom( radius, slots ) {
	return Math.max( 0, Math.PI / slots - Math.asin( Math.min( 1, ( BALL_RADIUS + FRET.half ) / Math.max( radius, 1e-6 ) ) ) );
}

/**
 * How much lower than at its outer end the pockets' floor lies here (negative); on, in under the inner ring too.
 * drop: how much lower at the inner end (the pockets lean in only where the ball leaves under the lifted ring).
 */
export function pocketFloorDrop( radius, drop = PHYSICS.pocketDrop ) {
	return radius >= POCKET_OUTER ? 0 : -drop * ( POCKET_OUTER - radius ) / POCKET_SPAN;
}

const SEAT = { pull: 300, grip: 10 }; // a flat pocket's seat (cupped): how it holds the ball in its middle, and slows it
const DIP = 20; // across, every pocket dips a little in its middle: how it rolls the ball back there (per radian off it)

/**
 * The ball lying in its pocket as the wheel turns: the centrifugal force (ω²r) presses it out against the tilt of the
 * floor, which rolls it in; it bounces a little off either end. open: the inner ring is lifted, the ball rolls on in.
 * cupped: the pocket is a flat seat instead (with the trapdoors), which holds the ball in its middle (REST_RADIUS).
 * Across the pocket its inertia (the Euler force, -α) runs it on ahead as the wheel slows, back as it speeds up,
 * between the frets (room: from the middle to a fret, radians); the floor's grip slows it against the pocket, and its
 * dip rolls the ball back to the middle once the wheel turns steadily or stands still.
 *
 * @param {{radius: number, inward: number, open?: boolean, across?: number, turning?: number, slots?: number, room?: number}} ball
 *   inward: its speed towards the middle; across: how far ahead of the pocket's middle (radians), turning: how fast;
 *   slots: the wheel's pockets (the frets then stop it as pocketRoom has them), or room: a fixed one
 * @param {number} wheelSpeed radians a second
 * @param {number} seconds how long (a frame)
 * @param {number} [wheelAccel] how fast the wheel's speed changes (radians a second, a second)
 * @returns {{radius: number, inward: number, open?: boolean, across: number, turning: number}}
 */
export function pocketRoll( ball, wheelSpeed, seconds, wheelAccel = 0 ) {
	const steps = Math.min( 240, Math.ceil( Math.max( 0, seconds ) / STEP ) );
	// Gravity along the floor, inwards; under the lifted ring the floor always falls away, however flat the pockets are.
	const tilt = ball.cupped ? 0 : Math.max( ball.open ? 0.6 : 0, PHYSICS.hopGravity * PHYSICS.pocketDrop / POCKET_SPAN );
	let { radius, inward, across = 0, turning = 0 } = ball;
	for ( let step = 0; step < steps; step++ ) {
		const dt = seconds / steps;
		turning = ( turning - ( PHYSICS.inertia * wheelAccel + DIP * across ) * dt ) * Math.exp( -1.5 * dt );
		across += turning * dt;
		const seat = ball.cupped ? SEAT.pull * ( radius - REST_RADIUS ) : 0;
		inward = ( inward + ( tilt + seat - PHYSICS.centrifugal * wheelSpeed * wheelSpeed * radius ) * dt ) * Math.exp( -( ball.cupped ? SEAT.grip : 2 ) * dt );
		radius -= inward * dt;
		const [ low, high ] = [ ball.open ? -Infinity : POCKET_WALLS.inner + BALL_RADIUS, POCKET_WALLS.outer - BALL_RADIUS ];
		if ( radius < low || radius > high ) {
			radius = Math.min( high, Math.max( low, radius ) );
			inward *= -0.25;
		}
		// The frets, as near as they are at this radius (the pocket narrows inwards): it stops against them.
		const room = ball.slots ? pocketRoom( radius, ball.slots ) : ( ball.room ?? 0 );
		if ( Math.abs( across ) > room ) {
			across = Math.sign( across ) * room;
			turning *= -0.25;
		}
	}
	return { ...ball, radius, inward, across, turning };
}

/** In the bowl: the ball slows, lets go of its circle and rolls down; a diamond it meets throws it somewhere else. */
function rollInBowl( ball, random ) {
	ball.speed *= Math.exp( -( PHYSICS.slowing + AIR_DRAG * Math.abs( ball.speed ) ) * STEP );
	// The centrifugal force (ω²r) against the slope's pull: the further in, the less it holds the ball out.
	const centrifugal = PHYSICS.centrifugal * ( ball.speed / HOLD_SPEED ) ** 2 * ball.radius / ORBIT_RADIUS;
	const hold = Math.min( 1, centrifugal ** 2 ); // squared: the ball lets go of the rim briskly
	ball.inward = ( ball.inward + PHYSICS.slopeGravity * ( 1 - hold ) * STEP ) * Math.exp( -0.3 * STEP );
	if ( ball.radius >= ORBIT_RADIUS && hold >= 1 ) {
		ball.inward = 0;
	}
	const deflector = deflectorAt( ball.angle, ball.radius, ball.height );
	if ( deflector !== -1 ) {
		strikeDiamond( ball, deflector, random );
	}
}

/**
 * The ball against a low wall, in the plane across it: the wall is wall.height high and 2 × wall.half thick, with a
 * rounded top edge; across: the ball's middle from the wall's middle; velocity: the ball's speed across it and up.
 * The ball strikes its side, or its top edge (which throws it up and over); it bounces off along the normal of the
 * contact (a light ball: lively), keeps most of its speed along the wall, and is pushed out of it.
 *
 * @returns {{velocity: number[], out: number[], hard: boolean, towards: number, side: boolean}|null} null: no contact
 */
function strikeWall( wall, across, velocity, height, random ) {
	const side = across < 0 ? -1 : 1;
	const up = height + BALL_RADIUS - wall.height; // the ball's middle over the wall's top
	const [ dx, dy ] = up < 0 ? [ Math.abs( across ) - wall.half, 0 ] : [ Math.max( 0, Math.abs( across ) - wall.half ), up ];
	const distance = Math.hypot( dx, dy );
	if ( distance >= BALL_RADIUS || distance === 0 ) {
		return null;
	}
	const normal = [ side * dx / distance, dy / distance ];
	const out = [ normal[ 0 ] * ( BALL_RADIUS - distance ), normal[ 1 ] * ( BALL_RADIUS - distance ) ];
	const towards = velocity[ 0 ] * normal[ 0 ] + velocity[ 1 ] * normal[ 1 ];
	if ( towards >= 0 ) {
		return { velocity, out, hard: false, towards: 0, side: up < 0 }; // already moving away
	}
	const hard = Math.abs( towards ) > 0.2; // not the ball merely leaning on the wall as it settles
	if ( ! hard && ! wall.fret ) {
		return { velocity, out, hard, towards: 0, side: up < 0 }; // gently, it rolls up over a low ridge or ring
	}
	const bounce = hard ? 0.7 + random() * 0.3 : 0.25;
	const grip = 0.88 + random() * 0.1; // what is left of the speed along the wall's surface
	const along = [ velocity[ 0 ] - towards * normal[ 0 ], velocity[ 1 ] - towards * normal[ 1 ] ];
	return { velocity: [ along[ 0 ] * grip - bounce * towards * normal[ 0 ], along[ 1 ] * grip - bounce * towards * normal[ 1 ] ], out, hard, towards, side: up < 0 };
}

/**
 * The frets between the pockets and, on the band of the numbers, the low ridges between them: walls across the
 * wheel's turn, struck as it turns under the ball. A hard strike on a fret's side throws the ball up as a diamond
 * does, and a little in or out; now and then a lively or wild one throws it over the frets into another pocket, or several.
 *
 * @returns {number} the slip after it (the ball's speed against the wheel's, radians a second)
 */
function strikeWalls( ball, turning, slip, random ) {
	let wall = null;
	let count = null;
	if ( ball.radius >= POCKET_INNER && ball.radius <= POCKET_OUTER ) {
		[ wall, count ] = [ { height: PHYSICS.fretHeight, half: FRET.half, fret: true }, 'strikes' ];
	} else if ( ball.radius >= RIDGE.from && ball.radius <= RIDGE.to ) {
		[ wall, count ] = [ { height: PHYSICS.ridgeHeight, half: RIDGE.half }, 'ridgeStrikes' ];
	}
	if ( ! wall ) {
		return slip;
	}
	const slice = Math.PI * 2 / ball.slots;
	const onWheel = ball.angle - turning.angle;
	const at = Math.round( ( onWheel + Math.PI / 2 ) / slice ) * slice - Math.PI / 2;
	// A fret is struck falling as well as sideways; a ridge only sideways (landing on its top, the ball is held up by it).
	const struck = strikeWall( wall, ( onWheel - at ) * ball.radius, [ slip * ball.radius, wall.fret ? ball.rise : 0 ], ball.height, random );
	if ( ! struck ) {
		return slip;
	}
	if ( ! wall.fret && struck.towards === 0 ) {
		climb( ball, struck );
		return slip;
	}
	ball.angle += struck.out[ 0 ] / ball.radius;
	ball.height = Math.max( 0, ball.height + struck.out[ 1 ] );
	if ( struck.towards === 0 ) {
		return slip;
	}
	ball[ count ] += struck.hard ? 1 : 0;
	const strength = Math.abs( struck.towards );
	if ( ! wall.fret ) {
		// A ridge is far lower than the ball: it rolls over it with a jolt, a hop and a little less speed.
		ball.rise = Math.max( ball.rise, Math.min( 1.6, strength * ( 0.35 + random() * 0.45 ) * lively( ball, 0.3, 0.5, 1 ) * PHYSICS.bounce ) );
		ball.inward += ( random() - 0.5 ) * Math.min( 1, strength ) * 0.4;
		return slip * ( 0.86 + random() * 0.1 );
	}
	const kick = strength * ( random() < lively( ball, 0.15, 0.35, 0.35 ) ? 1.4 + random() * 1.4 : 0.5 + random() * 0.7 ) * lively( ball, 0.65, 0.75, 1 ) * PHYSICS.bounce;
	ball.rise = Math.max( struck.velocity[ 1 ], 0 ) + ( struck.hard ? kick * ( struck.side ? 1 : 0.35 ) : 0 );
	ball.inward += struck.hard ? ( random() - 0.5 ) * strength * 1.6 : 0;
	return struck.velocity[ 0 ] / ball.radius;
}

/** Gently against a low ridge or ring, the ball rolls up its rounded edge and over it: it is only lifted. */
function climb( ball, struck ) {
	ball.height += Math.hypot( ...struck.out );
	ball.rise = Math.max( ball.rise, 0 );
}

/**
 * The gold rings at the inner and outer edge of the band of the numbers: walls round the wheel, far lower than the
 * ball. Struck rolling in or out, a ring throws the ball up and takes some of that speed, but the ball goes on over
 * it; on the ring's rounded top the ball is held up a moment and rolls off down whichever side it leans to.
 */
function strikeRings( ball, random ) {
	for ( const [ ring, height ] of [ [ RIDGE.from, PHYSICS.seatRingHeight ], [ RIDGE.to, PHYSICS.woodRingHeight ] ] ) {
		const struck = strikeWall( { height, half: RIDGE.half }, ball.radius - ring, [ -ball.inward, 0 ], ball.height, random );
		if ( ! struck ) {
			continue;
		}
		if ( struck.towards === 0 ) {
			climb( ball, struck );
			continue;
		}
		ball.radius += struck.out[ 0 ];
		ball.height = Math.max( 0, ball.height + struck.out[ 1 ] );
		{
			ball.ringStrikes++;
			ball.inward *= 0.7 + random() * 0.2;
			ball.rise = Math.max( ball.rise, Math.min( 1.4, Math.abs( struck.towards ) * ( 0.4 + random() * 0.5 ) * lively( ball, 0.3, 0.5, 1 ) * PHYSICS.bounce ) );
		}
	}
}

/** On the wheel: its surface drags the ball along, the slope and then the pocket pull it in, the frets stop it. */
function rollOnWheel( ball, turning, random ) {
	const inPocket = ball.radius < POCKET_OUTER;
	let slip = ball.speed - turning.speed;
	if ( ball.height === 0 ) {
		slip *= Math.exp( -( inPocket ? 2.5 : 1.2 ) * STEP );
		ball.inward = inPocket
			? ( ball.inward + ( 30 * ( ball.radius - REST_RADIUS ) - 6 * ball.inward ) * STEP )
			: ball.inward + 0.6 * PHYSICS.centripetal * STEP; // the cone's pull to the middle
	}
	strikeRings( ball, random );
	slip = strikeWalls( ball, turning, slip, random );
	ball.speed = turning.speed + slip;
	return inPocket && ball.height === 0 && ball.rise === 0 && Math.abs( slip ) < 0.25 && Math.abs( ball.inward ) < 0.05 && Math.abs( ball.radius - REST_RADIUS ) < 0.02;
}

/** The ball's hop: thrown up by a deflector or a fret, it falls back and bounces a little. */
function hop( ball ) {
	if ( ball.height === 0 && ball.rise === 0 ) {
		return;
	}
	ball.rise = Math.min( ball.rise, lively( ball, ...MAX_RISE ) * Math.max( 1, PHYSICS.bounce ) ) - PHYSICS.hopGravity * STEP;
	ball.height += ball.rise * STEP;
	if ( ball.height <= 0 ) {
		ball.height = 0;
		ball.rise = ball.rise < -0.35 ? -ball.rise * Math.min( 0.9, lively( ball, 0.4, 0.5, 0.68 ) * PHYSICS.bounce ) : 0; // a tame ball soon lies still, a wild one bounces on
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
	const temper = temperOf( random() );
	const ball = { temper, slots, angle: random() * Math.PI * 2, speed: -BALL_SPEED * Math.min( 2.2, Math.max( 0.6, strength ) ), radius: ORBIT_RADIUS, inward: 0, height: 0, rise: 0, strikes: 0, ridgeStrikes: 0, ringStrikes: 0, deflectorStrikes: 0 };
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
		if ( ball.radius < POCKET_WALLS.inner + BALL_RADIUS ) {
			// The wall of the cone at the inner end of the pocket.
			ball.radius = POCKET_WALLS.inner + BALL_RADIUS;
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
	return { step: STEP, path: path.subarray( 0, count * 3 ), seconds, pocket: pocketAt( ball.angle - wheelAngle( wheelStart, seconds, pace ), slots ), temper: ball.temper, wild: ball.temper === 'wild', strikes: ball.strikes, ridgeStrikes: ball.ridgeStrikes, ringStrikes: ball.ringStrikes, deflectorStrikes: ball.deflectorStrikes };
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
	// throw that passes a fret within a rounding error of it (or, rarely, hops differently once the wheel is turned).
	for ( let attempt = 0; attempt < 12 && found === null; attempt++ ) {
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
