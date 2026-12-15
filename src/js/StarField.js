import { CanvasLayer } from './CanvasLayer.js';

const STAR_COUNT = 190;

// A shooting star now and then: the wait between two, how long one lasts, how far it flies and how long its tail is.
const METEOR_WAIT_MS = [ 4000, 14000 ];
const METEOR_MS = [ 550, 1000 ];
const METEOR_FLIGHT_PX = [ 280, 620 ];
const METEOR_TAIL_PX = [ 90, 200 ];

const between = ( [ least, most ] ) => least + ( Math.random() * ( most - least ) );

/** Twinkling stars, still in the sky while the page scrolls, and a shooting star from time to time (dark theme). */
export class StarField extends CanvasLayer {
	constructor( canvas ) {
		super( canvas, 1.5 );
		this.stars = [];
		this.meteor = null; // the one in flight
		this.nextMeteor = between( METEOR_WAIT_MS );
	}

	populate() {
		if ( this.stars.length ) {
			return;
		}
		this.stars = Array.from( { length: STAR_COUNT }, () => ( {
			x: Math.random(),
			y: Math.random(),
			radius: 0.35 + ( Math.random() * 1.35 ),
			alpha: 0.3 + ( Math.random() * 0.7 ),
			twinkle: Math.random() * Math.PI * 2,
		} ) );
	}

	draw( time ) {
		const { ctx, width, height } = this;
		const seconds = time * 0.001;
		for ( const star of this.stars ) {
			const alpha = star.alpha * ( 0.72 + ( 0.28 * Math.sin( ( seconds * 1.4 ) + star.twinkle ) ) );
			ctx.beginPath();
			ctx.fillStyle = `rgba(222, 244, 255, ${ alpha })`;
			ctx.arc( star.x * width, star.y * height, star.radius, 0, Math.PI * 2 );
			ctx.fill();
		}
		this.drawMeteor( time );
	}

	/** One shooting star at a time, anywhere in the upper sky, falling to the left or to the right. */
	drawMeteor( time ) {
		if ( ! this.meteor && time >= this.nextMeteor ) {
			const angle = ( 0.85 + ( Math.random() * 0.5 ) ) * ( Math.random() < 0.5 ? 1 : -1 ); // rad off straight down: a shallow fall
			const flight = between( METEOR_FLIGHT_PX );
			this.meteor = {
				start: time,
				lasts: between( METEOR_MS ),
				x: ( 0.1 + ( Math.random() * 0.8 ) ) * this.width,
				y: Math.random() * 0.45 * this.height,
				dx: Math.sin( angle ) * flight,
				dy: Math.cos( angle ) * flight,
				tail: between( METEOR_TAIL_PX ) / flight,
			};
		}
		const meteor = this.meteor;
		if ( ! meteor ) {
			return;
		}
		const flown = ( time - meteor.start ) / meteor.lasts;
		if ( flown >= 1 || flown < 0 ) {
			this.meteor = null;
			this.nextMeteor = time + between( METEOR_WAIT_MS );
			return;
		}
		const headX = meteor.x + ( meteor.dx * flown );
		const headY = meteor.y + ( meteor.dy * flown );
		const tail = Math.min( flown, meteor.tail ); // it grows out of nothing
		const tailX = headX - ( meteor.dx * tail );
		const tailY = headY - ( meteor.dy * tail );
		const glow = Math.sin( Math.PI * flown ); // lights up and burns out
		const trail = this.ctx.createLinearGradient( tailX, tailY, headX, headY );
		trail.addColorStop( 0, 'rgba(222, 244, 255, 0)' );
		trail.addColorStop( 1, `rgba(255, 255, 255, ${ glow })` );
		this.ctx.strokeStyle = trail;
		this.ctx.lineWidth = 1.6;
		this.ctx.lineCap = 'round';
		this.ctx.beginPath();
		this.ctx.moveTo( tailX, tailY );
		this.ctx.lineTo( headX, headY );
		this.ctx.stroke();
	}
}
