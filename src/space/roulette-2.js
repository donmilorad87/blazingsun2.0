// Roulette 2: the roulette's game (MiniRouletteGame.js) with its wheel in 3D and a ball that is thrown, not drawn
// along a line (BallPhysics.js). The game fills the window. The roulette's tables (roulette-3.js) and the wheels of
// the hall of roulettes (src/room/RoomRoulette.js) build on it; the page's styles come with the page's own script.
import { doneLoading } from './loading.js';
import { MiniRouletteGame } from './MiniRouletteGame.js';
import { BALL_RADIUS, PHYSICS, POCKET_DEPTH, plan, pocketCentre, pocketRoll, pocketRoom, simulate, wheelAngle, wheelSpeed, wheelStop } from './BallPhysics.js';
import { COIN_TOP, HANDLE_REACH, NUMBERS, TUNNEL, Wheel3D, ballFloor } from './Wheel3D.js';


// The game as wide and as high as the window between the site's header and footer, without its gold frame: the
// wheel on the left (in a dark room), the table on the right, and the game's info panel (coins, winning number,
// history) across the bottom of the window. On a narrow screen they follow one another.
const STYLE = `
	.layout {
		min-height: calc(100vh - var(--site-top, 0px) - var(--site-bottom, 0px));
		border: 0;
		border-radius: 0;
		overflow: visible;
	}
	.board-section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: center;
		gap: 0;
		width: 100%;
	}
	.canvas-container {
		width: 100%;
	}
	#wheelCanvas {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 4 / 3;
		border-radius: 0;
		background: radial-gradient(ellipse at 50% 30%, #1e293b 0%, #020617 80%);
	}
	/* The game draws its info panel as the top of the table's canvas: that part is cut off here and shown below. */
	#rouletteBoard {
		overflow: hidden;
	}
	#roulette {
		margin-top: -7%;
	}
	.info-panel {
		display: block;
		grid-column: 1 / -1;
		width: 100%;
		position: sticky;
		bottom: var(--site-bottom, 0px);
	}
	@media (min-width: 980px) {
		#wheelCanvas {
			/* As high as the window above the info panel (7% of the window's width). */
			height: calc(100vh - var(--site-top, 0px) - var(--site-bottom, 0px) - 7vw);
			aspect-ratio: auto;
		}
		.board-section {
			/* The table (4:3 without its info panel, which is 7% of the window's width high) fits the window's height. */
			grid-template-columns: minmax(0, 1fr) min(64%, calc((100vh - var(--site-top, 0px) - var(--site-bottom, 0px) - 7vw) * 4 / 3));
		}
	}
`;
// The game's table canvas is 2000 × 1640 of its own units; the info panel is its top 140 (7% of its width).
const INFO_PART = 140 / 1640;
// The chips to choose from, as the game draws them in a row on its canvas (2000 × 1640): a chip in 3D (on the table
// of Roulette 3, in the heap under the wheel) shows the picture of the chip of its value.
export const PICKER = { values: [ 1, 2, 5, 10, 20, 30, 50, 100, 200, 500 ], first: 100, last: 1900, y: 1445, radius: 40 };
export const pickerChip = ( value ) => {
	const index = Math.max( 0, PICKER.values.indexOf( value ) );
	return { u: ( PICKER.first + index * ( PICKER.last - PICKER.first ) / ( PICKER.values.length - 1 ) ) / 2000, v: PICKER.y / 1640, radius: PICKER.radius / 2000 };
};

// One spin, in seconds. The wheel is brought up to speed, the ball is thrown and comes to rest in the middle of its
// pocket (as long as the throw takes; it settles there differently every time), the result is shown, the pocket's
// trapdoor opens (Wheel3D's TRAPDOOR), the ball drops into the wheel, the doors shut and the wheel runs out.
export const SPIN_UP = 1.4;
const CARRY = 0.5; // a spin started while the wheel still runs out: its old speed dies away in about this long (s)
const RESULT_AFTER = 0; // after the ball came to rest: the player may bet and spin again at once
const DROP_GRAVITY = 2.4; // how fast the ball falls through the trapdoor (of the wheel's radius / s²)
const SHUT_PAUSE = 0.9; // the doors stay open this long after the ball is gone into the wheel
const SHUTTING = 0.9; // and are drawn shut slowly
const DROP_LOOK = 1.5; // the ball is let through within this long after the first door was let go (see #dropOf)
const UNLATCH = { seconds: 0.06, open: 0.05 }; // a door first drops a little off its latch
// The other way out (the player's choice, exitMode 'ring'): the inner ring is lifted in this long, the ball rolls in
// along the tunnel under it, and the ring is let down again this long after the ball is gone into the tunnel's light.
const RING = { rising: 0.5, pause: 0.6 };
const SWING = 0.55; // then swings open, faster and faster, in this long

/**
 * How far one door of the trapdoor is open (0 shut, 1 open), this long after it was let go: it drops a little off its
 * latch, swings down faster and faster, strikes its stop and bounces back off it a few times; later it is drawn shut.
 */
function doorOpen( seconds, shutAt = Infinity ) {
	if ( seconds <= 0 ) {
		return 0;
	}
	let open;
	if ( seconds < UNLATCH.seconds ) {
		open = UNLATCH.open * seconds / UNLATCH.seconds;
	} else if ( seconds < UNLATCH.seconds + SWING ) {
		const part = ( seconds - UNLATCH.seconds ) / SWING;
		open = UNLATCH.open + ( 1 - UNLATCH.open ) * part * part;
	} else {
		const after = seconds - UNLATCH.seconds - SWING;
		open = 1 - 0.14 * Math.abs( Math.sin( after * 11 ) ) * Math.exp( -6 * after );
	}
	return open * ( 1 - eased( ( seconds - shutAt ) / SHUTTING ) );
}

/** How this ball settles in its pocket, never twice the same: how it rocks and hops, when the trapdoor opens. */
export function settling( random = Math.random ) {
	const between = ( low, high ) => low + ( high - low ) * random();
	return {
		rock: { speed: between( 9, 16 ), dying: between( 1.8, 3.6 ), phase: between( -0.6, 0.6 ) },
		hop: { speed: between( 7, 14 ), height: between( 0.006, 0.03 ), dying: between( 3, 6.5 ) },
		openAt: between( 1.8, 2.5 ), // after the ball came to rest
		lag: between( 0, 0.09 ), // the second door, after the first
		first: random() < 0.5 ? 0 : 1,
	};
}
/** How far each door is open this long after the first was let go; both are drawn shut from shutAt. */
function doorsOpen( { lag, first }, opening, shutAt = Infinity ) {
	const [ leading, following ] = [ doorOpen( opening, shutAt ), doorOpen( opening - lag, shutAt - lag ) ];
	return first === 0 ? [ leading, following ] : [ following, leading ];
}

const RUN_ON = 3; // after the ball came to rest, before the wheel starts to stop
const STOPPING = 0.8; // how fast the wheel stops at the end
const DOORS_AFTER_STOP = 0.4; // stop first (data-stop-first): the trapdoor opens this long after the wheel stands still

const eased = ( part ) => Math.min( 1, Math.max( 0, part ) ) ** 2 * ( 3 - 2 * Math.min( 1, Math.max( 0, part ) ) );

// The player's choice of a flat (2D) or 3D roulette, kept in this browser; without WebGL it is flat anyway.
const VIEW_KEY = 'roulette-view';

/** Whether the player chose the flat roulette. */
export function flatChosen() {
	try {
		return window.localStorage.getItem( VIEW_KEY ) === '2d';
	} catch ( error ) {
		console.warn( '[Roulette] the choice of 2D or 3D cannot be read:', error );
		return false;
	}
}

// The bets on the table while it is shown again the other way (2D or 3D): the same table, the same chips on it.
const TABLE_KEY = 'roulette-table';

/** Keeps the player's choice ('2d' or '3d') and shows the table again that way, with the chips that are on it. */
export function chooseView( view, game ) {
	try {
		window.localStorage.setItem( VIEW_KEY, view );
		if ( game?.state ) {
			window.sessionStorage.setItem( TABLE_KEY, JSON.stringify( {
				wheel: game.dataset.wheel ?? '',
				placements: game.state.placements,
				lastBet: game.lastBet ?? null,
				betMultiplier: game.betMultiplier,
				activeMultiplier: game.activeMultiplier,
				chip: game.currentChipValue,
			} ) );
		}
	} catch ( error ) {
		console.warn( '[Roulette] the choice of 2D or 3D cannot be kept:', error );
	}
	window.location.reload();
}

/**
 * Puts back the chips that were on this table before it was shown the other way (chooseView), once; as the game's
 * own Re-bet does. Nothing is kept for another table.
 */
export function restoreTable( game ) {
	let kept = null;
	try {
		kept = JSON.parse( window.sessionStorage.getItem( TABLE_KEY ) ?? 'null' );
		window.sessionStorage.removeItem( TABLE_KEY );
	} catch ( error ) {
		console.warn( '[Roulette] the chips on the table cannot be put back:', error );
		return;
	}
	if ( ! kept || kept.wheel !== ( game.dataset.wheel ?? '' ) || ! Array.isArray( kept.placements ) || ! game.state ) {
		return;
	}
	game.state.placements = kept.placements;
	game.lastBet = kept.lastBet;
	game.betMultiplier = kept.betMultiplier ?? game.betMultiplier;
	game.activeMultiplier = kept.activeMultiplier ?? game.activeMultiplier;
	game.currentChipValue = kept.chip ?? game.currentChipValue;
	game.updateSummary();
	game.updateBoardStacks();
	game.drawRouletteCanvas();
}

/** Whether this browser can draw the 3D roulette. */
export function canDraw3D() {
	return document.createElement( 'canvas' ).getContext( 'webgl' ) !== null;
}

/** The game as it is, except the wheel: what the game draws from above becomes the texture of the 3D wheel. */
export class MiniRoulette3D extends MiniRouletteGame {
	cacheElements() {
		super.cacheElements();
		const flat = this.wheelCanvas;
		if ( ! flat || this.flatWanted() ) {
			return; // the flat roulette, as the game draws it
		}
		// The game's canvas (it has its 2D context by now) leaves the page and stays the game's drawing surface;
		// its twin, with the same id and class, takes its place and shows the wheel in 3D.
		const canvas = Object.assign( flat.cloneNode(), { height: 338 } );
		// Off the page the game's canvas has no size of its own; the game asks for it on every frame. About 1200
		// real pixels keep the drawing sharp on the wide view without drawing more than the screen can show.
		this.flatSize = this.faceSize();
		Object.defineProperties( flat, { clientWidth: { value: this.flatSize }, clientHeight: { value: this.flatSize } } );
		try {
			this.wheel3d = this.createWheel( canvas );
		} catch ( error ) {
			console.warn( '[Roulette 2] the wheel stays flat:', error );
			return;
		}
		flat.replaceWith( canvas );
		this.wheelElement = canvas;
		this.shadowRoot.append( Object.assign( document.createElement( 'style' ), { textContent: STYLE } ) );
		this.infoCanvas = Object.assign( document.createElement( 'canvas' ), { className: 'info-panel' } );
		this.infoCanvas.setAttribute( 'role', 'img' );
		this.infoCanvas.setAttribute( 'aria-label', 'Coins, bet, winning number and its history' );
		this.shadowRoot.querySelector( '.board-section' )?.append( this.infoCanvas );
		this.renderCanvasWheel();
		this.drawRouletteCanvas();
		// The view is drawn for the size the canvas has: drawn again when the layout gives it another one.
		this.wheelResize = new ResizeObserver( () => this.renderCanvasWheel() );
		this.wheelResize.observe( canvas );
	}

	disconnectedCallback() {
		this.wheelResize?.disconnect();
		super.disconnectedCallback();
	}

	/** Whether the wheel stays flat: the player's choice. Another page may have no flat wheel (the hall). */
	flatWanted() {
		return flatChosen();
	}

	/** How wide (CSS pixels) the game draws its flat wheel, the 3D wheel's picture. Another page may want it smaller. */
	faceSize() {
		return Math.max( 600, Math.round( 1200 / ( window.devicePixelRatio || 1 ) ) );
	}

	/** The 3D wheel, on the canvas that takes the flat wheel's place. Another page may draw it elsewhere (the hall). */
	createWheel( canvas ) {
		return new Wheel3D( canvas, this.flatSize, { slots: this.wheelOrder.length, ...this.wheelOptions() } );
	}

	/** The table as the game draws it; its info panel is copied to the panel at the bottom of the window. */
	drawRouletteCanvas() {
		super.drawRouletteCanvas();
		const table = this.rouletteCanvas;
		if ( this.wheel3d && ! this.chipPictures && table?.width ) {
			// Once drawn, its chips give their pictures to the heap of chips under the wheel.
			this.chipPictures = Object.fromEntries( PICKER.values.map( ( value ) => [ value, pickerChip( value ) ] ) );
			this.wheel3d.setChipPictures( table, this.chipPictures );
		}
		if ( ! this.infoCanvas || ! table || ! table.width ) {
			return;
		}
		const height = Math.round( table.height * INFO_PART );
		if ( this.infoCanvas.width !== table.width || this.infoCanvas.height !== height ) {
			Object.assign( this.infoCanvas, { width: table.width, height } );
		}
		this.infoCanvas.getContext( '2d' ).drawImage( table, 0, 0, table.width, height, 0, 0, table.width, height );
	}

	/** How hard the ball is thrown: always the same. Another page of the game may vary it. */
	throwStrength() {
		return 1.1 + Math.random() ** 2; // mostly a little harder than the usual throw, now and then much harder
	}

	/** A spin is drawing the wheel on every frame (also while it runs out, after the ball landed): nothing else need draw it. */
	get spinDraws() {
		return this.spin?.drawing === true;
	}

	/** How fast the croupier turns the wheel: mostly as usual, about one spin in four much faster (BallPhysics' pace). */
	wheelPace() {
		return Math.random() < 0.25 ? 1.8 + Math.random() * 0.7 : 1 + Math.random() * 0.3;
	}

	/** The shape of the wheel: Wheel3D's own. Another page of the game may have another. */
	wheelOptions() {
		return {};
	}

	renderCanvasWheel() {
		if ( ! this.wheel3d ) {
			super.renderCanvasWheel();
			doneLoading(); // no WebGL: the flat wheel
			return;
		}
		const visible = this.ballVisible;
		this.drawFace();
		const ball = visible ? { angle: this.ballAngle, radius: this.ballRadiusRatio || 0, height: this.ballHeight || 0, scale: this.ballScale ?? 1 } : null;
		// The doors are there unless the ball leaves under the lifted ring: as the spin under way does, else as chosen.
		this.wheel3d.showDoors = this.spin?.drawing ? ! this.spin.ring : this.exitMode !== 'ring';
		this.wheel3d.render( this.wheelCanvas, this.wheelRotation || 0, ball, this.gate ?? null, this.ringLift ?? 0 );
		doneLoading(); // the first picture is drawn
	}

	/** The wheel from above, as the 3D wheel's picture: the game's flat wheel without its ball and what is a shape in 3D. */
	drawFace() {
		const visible = this.ballVisible;
		this.ballVisible = false; // the ball is a sphere of the 3D wheel
		super.renderCanvasWheel();
		this.ballVisible = visible;
		this.#clearShapes();
	}

	/** One spin that ends on the server's number. Resolves when the result may be shown; the wheel runs out after it. */
	async animateWheel( result ) {
		const winning = this.wheelOrder.indexOf( String( result ) );
		if ( ! this.wheel3d || winning === -1 ) {
			return super.animateWheel( result );
		}
		return this.#throwBall( ( wheelNow, seed, strength, slots, pace ) => plan( winning, wheelNow, seed, strength, slots, pace ) );
	}

	/**
	 * Free physics (the page's option): the ball is thrown harder and not planned; the number is wherever it comes to
	 * rest. Resolves with that number when the result may be shown.
	 */
	async animateFreeWheel() {
		let number = null;
		await this.#throwBall( ( wheelNow, seed, strength, slots, pace ) => {
			const thrown = simulate( seed, wheelNow, Math.min( 2.2, strength + 0.5 ), slots, pace );
			number = this.wheelOrder[ thrown.pocket ];
			return { throw: thrown, wheelStart: wheelNow };
		} );
		return number;
	}

	/** Free physics: a spin with no bet and no server; the winning number is shown, no coins are won or lost. */
	async handleSpin() {
		if ( ! this.freePhysics || ! this.wheel3d ) {
			return super.handleSpin();
		}
		if ( this.isSpinning ) {
			return;
		}
		this.setSpinning( true );
		this.winningDisplayState = 'spinning';
		this.drawRouletteCanvas();
		try {
			const number = await this.animateFreeWheel();
			[ this.lastWinningNumber, this.lastWonCredits, this.winningDisplayState ] = [ number, 0, 'result' ];
			this.winningHistory.unshift( number );
			this.winningHistory.length = Math.min( this.winningHistory.length, 20 );
			this.pushLog( `Free physics: the ball came to rest on ${ number } (no bets settled)` );
		} catch ( error ) {
			console.error( '[Roulette] the free throw failed:', error );
			this.showToast( 'Spin failed. Please try again.' );
		} finally {
			this.setSpinning( false );
		}
	}

	/**
	 * The ball thrown and the wheel turned; aim(wheelNow, seed, strength, slots, pace) gives the throw and the wheel's
	 * angle when it is thrown (plan's answer). Resolves when the result may be shown; the wheel runs out after it.
	 */
	#throwBall( aim ) {
		this.clearBall();
		this.ringLift = 0; // a spin that takes over from one whose ring was still up
		this.ballLanded = false;
		this.wheelAnimating = true;
		this.gate = null; // the last spin's trapdoor, if it is still open

		const from = this.wheelRotation || 0;
		// The wheel may still be running out of the last spin: it keeps that speed, dying away, under the new one.
		const carried = this.spin?.turning ?? 0;
		const carry = ( seconds ) => carried * CARRY * ( 1 - Math.exp( -seconds / CARRY ) );
		// Brought up to speed evenly, the wheel turns this far; the throw may ask for up to one turn more.
		const pace = this.wheelPace();
		const upToSpeed = wheelSpeed( 0, pace ) * SPIN_UP / 2;
		const { throw: thrown, wheelStart } = aim( from + carry( SPIN_UP ) + upToSpeed, Math.floor( Math.random() * 2 ** 31 ), this.throwStrength(), this.wheelOrder.length, pace );
		const spin = { winning: thrown.pocket, pace, from, upToSpeed, carry, turning: 0, drawing: true, extra: wheelStart - from - carry( SPIN_UP ) - upToSpeed, thrown, wheelStart, shown: false, stop: null, settle: settling(), stopFirst: this.hasAttribute( 'data-stop-first' ) };
		// The lifted ring needs the wheel to stand still (stop first): otherwise the ball is let out through the doors.
		spin.ring = spin.stopFirst && this.exitMode === 'ring';
		this.spin = spin; // a spin started while the last one runs out takes the wheel over
		const started = performance.now();
		return new Promise( ( resolve ) => {
			const frame = ( now ) => {
				const running = this.isConnected && this.spin === spin && this.spinFrame( spin, ( now - started ) / 1000, resolve );
				spin.drawing = running; // until its last frame the spin draws the wheel itself (see spinDraws)
				this.renderCanvasWheel();
				if ( running ) {
					requestAnimationFrame( frame );
				}
			};
			requestAnimationFrame( frame );
		} );
	}

	/**
	 * Puts the wheel, the ball and the pocket's gate where they are this long into the spin; false when it is over.
	 * Whoever keeps the time itself (the hall of roulettes, on the server's clock) calls this with a spin of its own:
	 * { winning, pace, thrown, wheelStart, settle, stopFirst, ring, turning: 0, shown: false, stop: null }, and
	 * punctual: the wheel is decided the moment it stands still, not at the frame that sees it (a page that opens late
	 * shows what the others show).
	 */
	spinFrame( spin, seconds, resolve ) {
		const { thrown, wheelStart } = spin;
		if ( seconds < SPIN_UP ) {
			const part = seconds / SPIN_UP;
			this.wheelRotation = spin.from + spin.carry( seconds ) + spin.upToSpeed * part * part + spin.extra * eased( part );
			return true;
		}
		const flying = seconds - SPIN_UP;
		const turning = wheelAngle( wheelStart, flying, spin.pace );
		const resting = flying - thrown.seconds;
		const ended = thrown.path.subarray( thrown.path.length - 3 );
		this.ballVisible = true;
		this.ballScale = 1;
		if ( resting < 0 ) {
			const at = Math.min( Math.floor( flying / thrown.step ), thrown.path.length / 3 - 1 ) * 3;
			[ this.ballAngle, this.ballRadiusRatio, this.ballHeight ] = thrown.path.subarray( at, at + 3 );
			this.wheelRotation = turning;
			return true;
		}
		// In its pocket the ball keeps its momentum: it rocks between the pocket's walls and hops a little; the
		// centrifugal force presses it out against the pocket's tilt until the wheel slows (pocketRoll, below).
		const offset = ended[ 0 ] - wheelAngle( wheelStart, thrown.seconds, spin.pace );
		const centre = pocketCentre( spin.winning, this.wheelOrder.length );
		const middle = centre + Math.round( ( offset - centre ) / ( Math.PI * 2 ) ) * Math.PI * 2;
		const { rock, hop, openAt } = spin.settle;
		const rocking = ( offset - middle ) * Math.exp( -rock.dying * resting ) * Math.cos( rock.speed * resting + rock.phase );
		this.ballLanded = true;
		this.ballAngleOffset = middle + rocking; // kept clear of the frets in #rollInPocket
		this.ballHeight = hop.height * Math.abs( Math.sin( hop.speed * resting ) ) * Math.exp( -hop.dying * resting );
		// The wheel: stop first (Roulette 4) lets it run out from the moment the ball lands and opens the trapdoor once
		// it stands still; otherwise it turns on a while, the trapdoor opens meanwhile, and it runs out after.
		let doorsAt = openAt;
		if ( spin.stopFirst ) {
			const out = wheelStop( wheelSpeed( thrown.seconds, spin.pace ), resting );
			this.wheelRotation = wheelAngle( wheelStart, thrown.seconds, spin.pace ) + out.turned;
			spin.turning = out.speed;
			if ( resting >= out.seconds ) {
				spin.decidedAt ??= spin.punctual ? out.seconds : resting; // this frame, however late it comes: the doors open after it
			}
			doorsAt = ( spin.decidedAt ?? Infinity ) + DOORS_AFTER_STOP;
		} else if ( resting < RUN_ON ) {
			this.wheelRotation = turning;
			spin.turning = wheelSpeed( flying, spin.pace );
		} else {
			spin.stop ??= { at: resting, angle: turning, speed: wheelSpeed( flying, spin.pace ) };
			const run = 1 - Math.exp( -STOPPING * ( resting - spin.stop.at ) );
			this.wheelRotation = spin.stop.angle + spin.stop.speed / STOPPING * run;
			spin.turning = spin.stop.speed * ( 1 - run );
		}
		const opening = resting - doorsAt;
		this.#rollInPocket( spin, ended[ 1 ], resting, middle );
		if ( spin.ring ) {
			return this.#ringFrame( spin, opening, resting, resolve );
		}
		// The trapdoor: the doors are let go one a moment after the other, the ball falls through between them and
		// is gone into the wheel, the doors are drawn shut.
		if ( opening > 0 ) {
			// When the doors let the ball go, and shut once it is gone, is worked out once: a slow frame must not miss it.
			spin.drop ??= this.#dropOf( spin.settle );
		}
		const open = doorsOpen( spin.settle, opening, spin.drop?.shut );
		this.ballHeight = this.#onTheDoors( spin, opening, open );
		this.ballVisible = this.ballHeight > COIN_TOP + POCKET_DEPTH; // gone into the wheel when its foot reaches the coins
		this.#decide( spin, resting, resolve, spin.drop && ! this.ballVisible );
		this.ballAngle = this.wheelRotation + this.ballAngleOffset;
		this.gate = Math.max( ...open ) > 0.001 ? { angle: this.wheelRotation + middle, open } : null;
		const going = spin.stopFirst
			? opening < ( spin.drop?.shut ?? Infinity ) + SHUTTING // until the doors are shut again (the wheel stood still before they opened)
			: ! spin.stop || this.gate || spin.stop.speed * Math.exp( -STOPPING * ( resting - spin.stop.at ) ) > 0.005;
		if ( going ) {
			return true;
		}
		[ this.highlightedPocket, spin.turning ] = [ -1, 0 ];
		this.wheelAnimating = false; // (already, but never left locked)
		return false;
	}

	/**
	 * The number is the winner (its pocket lit, the result shown): stop first, only once the ball has done bouncing and
	 * the wheel stands still. gone: the ball has gone into the wheel, Spin can be pressed again.
	 */
	#decide( spin, resting, resolve, gone ) {
		const decided = spin.stopFirst ? spin.decidedAt !== undefined : resting >= RESULT_AFTER;
		[ this.highlightedPocket, this.pocketAnimActive ] = [ decided ? spin.winning : -1, false ];
		if ( decided && ! spin.shown ) {
			spin.shown = true;
			// The table is the player's again while the wheel runs out; stop first, Spin waits for the ball to go.
			this.wheelAnimating = spin.stopFirst;
			resolve();
		}
		if ( spin.stopFirst && spin.shown && this.wheelAnimating && gone ) {
			this.wheelAnimating = false;
			this.drawRouletteCanvas();
		}
	}

	/**
	 * The ball in its pocket (pocketRoll), from where the throw left it: out or in along it as the wheel turns, and
	 * by its inertia ahead or back across it as the wheel slows or speeds up (how fast it changes: between frames).
	 */
	#rollInPocket( spin, landedAt, resting, middle ) {
		const slots = this.wheelOrder.length;
		// With the trapdoors the pocket is a flat seat (the ball rests in its middle); the lifted ring's pockets lean in.
		spin.pocket ??= { radius: landedAt, inward: 0, at: 0, speed: spin.turning, slots, cupped: ! spin.ring };
		const seconds = resting - spin.pocket.at;
		const accel = seconds > 0 ? ( spin.turning - spin.pocket.speed ) / seconds : 0;
		spin.pocket = { ...pocketRoll( spin.pocket, spin.turning, seconds, accel ), at: resting, speed: spin.turning };
		this.ballRadiusRatio = spin.pocket.radius;
		// Never into a fret: as far off the middle as there is room at this radius (the pocket narrows inwards).
		const room = pocketRoom( spin.pocket.radius, slots );
		this.ballAngleOffset = Math.min( middle + room, Math.max( middle - room, this.ballAngleOffset + spin.pocket.across ) );
	}

	/**
	 * The other way out (exitMode 'ring'): the wheel stands still, the inner ring is lifted, the tunnels under it
	 * open, and the ball (lying at the pocket's inner end, as the pocket leans in) rolls in along one, into the light
	 * at its end; the ring is let down again. No doors open. False when it is over.
	 */
	#ringFrame( spin, opening, resting, resolve ) {
		const lift = PHYSICS.ringLift;
		if ( opening > 0 && ! spin.pocket.open && opening >= RING.rising * 0.8 ) {
			spin.pocket.open = true; // the ring is high enough: the ball rolls on, in under it
		}
		const gone = spin.pocket.radius < TUNNEL.mouth - TUNNEL.depth + BALL_RADIUS; // into the light at the tunnel's end
		if ( gone ) {
			spin.goneAt ??= opening;
		}
		const lowering = spin.goneAt === undefined ? 0 : eased( ( opening - spin.goneAt - RING.pause ) / RING.rising );
		this.ringLift = opening > 0 ? lift * eased( opening / RING.rising ) * ( 1 - lowering ) : 0;
		this.ballVisible = ! gone;
		this.#decide( spin, resting, resolve, gone );
		this.ballAngle = this.wheelRotation + this.ballAngleOffset;
		this.gate = null;
		if ( lowering < 1 ) {
			return true;
		}
		[ this.highlightedPocket, spin.turning, this.ringLift ] = [ -1, 0, 0 ];
		this.wheelAnimating = false; // (already, but never left locked)
		return false;
	}

	/**
	 * The ball over the trapdoor, as its height over the pocket's floor: it lies on the doors and sinks with them as
	 * they open, and once they are far enough apart it drops between them, from where they let it go.
	 */
	#onTheDoors( spin, opening, open ) {
		if ( opening <= 0 ) {
			return this.ballHeight;
		}
		if ( opening < spin.drop.at ) {
			return Math.max( ballFloor( open, this.wheelOrder.length ), spin.drop.from );
		}
		const falling = opening - spin.drop.at;
		return spin.drop.from - DROP_GRAVITY * falling * falling / 2;
	}

	/**
	 * When (after the first door was let go) the doors are far enough apart to let the ball through, how low it lies
	 * on them then, and when they are drawn shut: once it has fallen to the coins under the pocket.
	 */
	#dropOf( settle ) {
		const step = 0.01;
		let [ at, from ] = [ DROP_LOOK, 0 ]; // (DROP_LOOK never: open doors always let the ball through; see the trapdoor's tests)
		for ( let seconds = 0; seconds < DROP_LOOK; seconds += step ) {
			const held = ballFloor( doorsOpen( settle, seconds ), this.wheelOrder.length );
			if ( held === -Infinity ) {
				at = seconds;
				break;
			}
			from = held;
		}
		const falls = Math.sqrt( 2 * Math.max( 0, from - ( COIN_TOP + POCKET_DEPTH ) ) / DROP_GRAVITY );
		return { at, from, shut: at + falls + SHUT_PAUSE };
	}

	/** The band of the numbers, over the game's own narrow one and its flat gold bar: wide cells, large numbers. */
	#drawNumbers( ctx, centre, radius ) {
		const [ inner, outer ] = NUMBERS.map( ( part ) => part * radius );
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.font = `bold ${ Math.round( radius * 0.088 ) }px Arial, sans-serif`;
		ctx.lineWidth = radius * 0.006;
		ctx.strokeStyle = '#6e4f12'; // the shade under the gold ridges of the 3D wheel (Wheel3D's ridges)
		const slice = Math.PI * 2 / this.wheelOrder.length;
		this.wheelOrder.forEach( ( number, index ) => {
			const from = index * slice - Math.PI / 2 + ( this.wheelRotation || 0 );
			ctx.beginPath();
			ctx.arc( centre, centre, outer + 2, from, from + slice );
			ctx.arc( centre, centre, inner - 2, from + slice, from, true );
			ctx.closePath();
			ctx.fillStyle = this.redNumbers.includes( number ) ? '#d1121c' : ( /^0+$/.test( number ) ? '#0b9a41' : '#0d0d0f' );
			ctx.fill();
			ctx.stroke();
			// The numbers stand in the middle of the band, their feet towards the pockets.
			ctx.save();
			ctx.translate( centre + Math.cos( from + slice / 2 ) * ( inner + outer ) / 2, centre + Math.sin( from + slice / 2 ) * ( inner + outer ) / 2 );
			ctx.rotate( from + slice / 2 + Math.PI / 2 );
			ctx.fillStyle = '#ffffff';
			// A long number (000 on the triple-zero wheel) is narrowed to fit its cell.
			const room = slice * ( inner + outer ) / 2 * 0.82;
			ctx.scale( Math.min( 1, room / ctx.measureText( number ).width ), 1 );
			ctx.fillText( number, 0, radius * 0.004 );
			ctx.restore();
		} );
	}

	/**
	 * Takes off the game's drawing what is a shape of the 3D wheel: the flat handles (the hub becomes plain wood,
	 * with the handles' shadows on it) and the flat diamonds of the ball track. The wood is the game's.
	 */
	#clearShapes() {
		const ctx = this.wheelCanvasCtx;
		const centre = this.flatSize / 2;
		const radius = centre - 4; // the wheel's edge, as the game draws it
		const wood = ctx.createConicGradient( -Math.PI / 4, centre, centre );
		[ [ 0, '#8b2520' ], [ 0.25, '#6f1d1b' ], [ 0.5, '#4a1210' ], [ 0.75, '#6f1d1b' ], [ 1, '#8b2520' ] ].forEach( ( stop ) => wood.addColorStop( ...stop ) );
		const ring = ( from, to, stroke ) => {
			ctx.beginPath();
			ctx.arc( centre, centre, radius * ( from + to ) / 2, 0, Math.PI * 2 );
			ctx.lineWidth = radius * ( to - from );
			ctx.strokeStyle = stroke;
			ctx.stroke();
		};
		ctx.save();
		this.#drawNumbers( ctx, centre, radius );
		ring( 0, HANDLE_REACH, wood );
		ctx.lineCap = 'round';
		ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
		ctx.filter = `blur(${ radius * 0.012 }px)`;
		for ( let index = 0; index < 8; index++ ) {
			const angle = index * Math.PI / 4 + ( this.wheelRotation || 0 );
			const reach = radius * ( index % 2 === 0 ? 0.3 : 0.2 );
			ctx.lineWidth = radius * ( index % 2 === 0 ? 0.042 : 0.03 );
			ctx.beginPath();
			ctx.moveTo( centre + Math.cos( angle ) * radius * 0.14, centre + Math.sin( angle ) * radius * 0.14 );
			ctx.lineTo( centre + Math.cos( angle ) * reach, centre + Math.sin( angle ) * reach );
			ctx.stroke();
		}
		ctx.restore();
	}
}

customElements.define( 'mini-roulette-3d', MiniRoulette3D );
