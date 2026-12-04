// Roulette 2 (/games/roulette-2/): the roulette (roulette.js, the page's own script) with its wheel in 3D and a
// ball that is thrown, not drawn along a line (BallPhysics.js). The game fills the window.
/* global MiniRouletteGame */
import './roulette.css';
import './roulette-2.css';
import './frame.js';
import { POCKET_INNER, REST_RADIUS, SLICE, plan, pocketCentre, wheelAngle, wheelSpeed } from './BallPhysics.js';
import { GATE, HANDLE_REACH, NUMBERS, Wheel3D } from './Wheel3D.js';

const RED = new Set( [ 1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36 ].map( String ) );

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

// One spin, in seconds. The wheel is brought up to speed, the ball is thrown and comes to rest (as long as the
// throw takes), the result is shown, then the pocket's floor drops away by the cone, the ball rolls there and falls into the wheel, and the wheel stops.
const SPIN_UP = 1.4;
const RESULT_AFTER = 1.2; // after the ball came to rest
const OPEN_AFTER = 2.6;
const OPENING = 0.4;
const ROLLING = 0.9;
const SUNK = 0.11; // how far under the pocket's floor the ball is gone
const STOPPING = 2; // how fast the wheel stops at the end

const eased = ( part ) => Math.min( 1, Math.max( 0, part ) ) ** 2 * ( 3 - 2 * Math.min( 1, Math.max( 0, part ) ) );

/** The game as it is, except the wheel: what the game draws from above becomes the texture of the 3D wheel. */
export class MiniRoulette3D extends MiniRouletteGame {
	cacheElements() {
		super.cacheElements();
		const flat = this.wheelCanvas;
		if ( ! flat ) {
			return;
		}
		// The game's canvas (it has its 2D context by now) leaves the page and stays the game's drawing surface;
		// its twin, with the same id and class, takes its place and shows the wheel in 3D.
		const canvas = Object.assign( flat.cloneNode(), { height: 338 } );
		// Off the page the game's canvas has no size of its own; the game asks for it on every frame. About 1200
		// real pixels keep the drawing sharp on the wide view without drawing more than the screen can show.
		this.flatSize = Math.max( 600, Math.round( 1200 / ( window.devicePixelRatio || 1 ) ) );
		Object.defineProperties( flat, { clientWidth: { value: this.flatSize }, clientHeight: { value: this.flatSize } } );
		try {
			this.wheel3d = new Wheel3D( canvas, this.flatSize, this.wheelOptions() );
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

	/** The table as the game draws it; its info panel is copied to the panel at the bottom of the window. */
	drawRouletteCanvas() {
		super.drawRouletteCanvas();
		const table = this.rouletteCanvas;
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
		return 1;
	}

	/** The shape of the wheel: Wheel3D's own. Another page of the game may have another. */
	wheelOptions() {
		return {};
	}

	renderCanvasWheel() {
		if ( ! this.wheel3d ) {
			super.renderCanvasWheel();
			return;
		}
		// The game draws the wheel without its flat ball; the ball is a sphere of the 3D wheel.
		const visible = this.ballVisible;
		this.ballVisible = false;
		super.renderCanvasWheel();
		this.ballVisible = visible;
		this.#clearShapes();
		const ball = visible ? { angle: this.ballAngle, radius: this.ballRadiusRatio || 0, height: this.ballHeight || 0, scale: this.ballScale ?? 1 } : null;
		this.wheel3d.render( this.wheelCanvas, this.wheelRotation || 0, ball, this.gate ?? null );
	}

	/** One spin that ends on the server's number. Resolves when the result may be shown; the wheel runs out after it. */
	async animateWheel( result ) {
		const winning = this.wheelOrder.indexOf( String( result ) );
		if ( ! this.wheel3d || winning === -1 ) {
			return super.animateWheel( result );
		}
		this.clearBall();
		this.ballLanded = false;
		this.wheelAnimating = true;
		const from = this.wheelRotation || 0;
		// Brought up to speed evenly, the wheel turns this far; the throw may ask for up to one turn more.
		const upToSpeed = wheelSpeed( 0 ) * SPIN_UP / 2;
		const { throw: thrown, wheelStart } = plan( winning, from + upToSpeed, Math.floor( Math.random() * 2 ** 31 ), this.throwStrength() );
		const spin = { winning, from, upToSpeed, extra: wheelStart - from - upToSpeed, thrown, wheelStart, shown: false, stop: null };
		const started = performance.now();
		return new Promise( ( resolve ) => {
			const frame = ( now ) => {
				const running = this.isConnected && this.#spinFrame( spin, ( now - started ) / 1000, resolve );
				this.renderCanvasWheel();
				if ( running ) {
					requestAnimationFrame( frame );
				}
			};
			requestAnimationFrame( frame );
		} );
	}

	/** Puts the wheel, the ball and the pocket's gate where they are this long into the spin; false when it is over. */
	#spinFrame( spin, seconds, resolve ) {
		const { thrown, wheelStart } = spin;
		if ( seconds < SPIN_UP ) {
			const part = seconds / SPIN_UP;
			this.wheelRotation = spin.from + spin.upToSpeed * part * part + spin.extra * eased( part );
			return true;
		}
		const flying = seconds - SPIN_UP;
		const turning = wheelAngle( wheelStart, flying );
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
		// At rest the ball turns with the wheel and settles in the middle of its pocket.
		const offset = ended[ 0 ] - wheelAngle( wheelStart, thrown.seconds );
		const middle = pocketCentre( spin.winning ) + Math.round( ( offset - pocketCentre( spin.winning ) ) / ( Math.PI * 2 ) ) * Math.PI * 2;
		this.ballLanded = true;
		this.ballAngleOffset = offset + ( middle - offset ) * eased( resting / 0.4 );
		this.ballHeight = 0;
		if ( resting >= RESULT_AFTER && ! spin.shown ) {
			spin.shown = true;
			resolve();
		}
		const rolled = eased( ( resting - OPEN_AFTER - OPENING ) / ROLLING );
		const gone = OPEN_AFTER + OPENING + ROLLING;
		// It rolls to the middle of the hole and falls through it.
		const overHole = Math.min( 1, rolled / 0.6 );
		this.ballRadiusRatio = ended[ 1 ] + ( REST_RADIUS - ended[ 1 ] ) * eased( resting / 0.4 ) - ( REST_RADIUS - POCKET_INNER - GATE.length / 2 ) * overHole;
		this.ballHeight = -SUNK * ( Math.max( 0, rolled - 0.45 ) / 0.55 ) ** 2;
		this.ballVisible = resting < gone;
		// The pocket opens before the ball rolls and shuts behind it. The game's own drawing opens it on the floor.
		const open = eased( ( resting - OPEN_AFTER ) / OPENING ) - eased( ( resting - gone ) / OPENING );
		this.gate = { angle: 0, open };
		[ this.highlightedPocket, this.pocketAnimActive, this.pocketOpenProgress ] = [ spin.winning, open > 0, open ];
		if ( resting < gone + OPENING ) {
			this.wheelRotation = turning;
			this.ballAngle = this.gate.angle = turning + this.ballAngleOffset;
			return true;
		}
		// The wheel runs out.
		spin.stop ??= { at: resting, angle: turning, speed: wheelSpeed( flying ) };
		const run = 1 - Math.exp( -STOPPING * ( resting - spin.stop.at ) );
		this.wheelRotation = spin.stop.angle + spin.stop.speed / STOPPING * run;
		if ( spin.stop.speed * ( 1 - run ) > 0.01 ) {
			return true;
		}
		[ this.gate, this.highlightedPocket, this.pocketAnimActive, this.wheelAnimating ] = [ null, -1, false, false ];
		return false;
	}

	/** The band of the numbers, over the game's own narrow one and its flat gold bar: wide cells, large numbers. */
	#drawNumbers( ctx, centre, radius ) {
		const [ inner, outer ] = NUMBERS.map( ( part ) => part * radius );
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.font = `bold ${ Math.round( radius * 0.088 ) }px Arial, sans-serif`;
		ctx.lineWidth = radius * 0.006;
		ctx.strokeStyle = '#e8b530';
		this.wheelOrder.forEach( ( number, index ) => {
			const from = index * SLICE - Math.PI / 2 + ( this.wheelRotation || 0 );
			ctx.beginPath();
			ctx.arc( centre, centre, outer + 2, from, from + SLICE );
			ctx.arc( centre, centre, inner - 2, from + SLICE, from, true );
			ctx.closePath();
			ctx.fillStyle = RED.has( number ) ? '#d1121c' : ( number === '0' || number === '00' ? '#0b9a41' : '#0d0d0f' );
			ctx.fill();
			ctx.stroke();
			// The numbers stand in the middle of the band, their feet towards the pockets.
			ctx.save();
			ctx.translate( centre + Math.cos( from + SLICE / 2 ) * ( inner + outer ) / 2, centre + Math.sin( from + SLICE / 2 ) * ( inner + outer ) / 2 );
			ctx.rotate( from + SLICE / 2 + Math.PI / 2 );
			ctx.fillStyle = '#ffffff';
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
