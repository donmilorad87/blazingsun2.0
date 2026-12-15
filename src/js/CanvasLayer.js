const reducedMotion = window.matchMedia( '(prefers-reduced-motion: reduce)' );

/**
 * Full-viewport animated canvas that only renders, and only holds its bitmap, while active.
 * Subclasses implement populate() (on resize) and draw(time).
 */
export class CanvasLayer {
	constructor( canvas, maxPixelRatio ) {
		this.canvas = canvas;
		this.ctx = canvas.getContext( '2d' );
		this.maxPixelRatio = maxPixelRatio;
		this.width = 0;
		this.height = 0;
		this.frameId = 0;
		this.active = false;
		this.tick = ( time ) => {
			this.render( time );
			this.frameId = window.requestAnimationFrame( this.tick );
		};
	}

	init() {
		this.release();
		window.addEventListener( 'resize', () => this.resize(), { passive: true } );
	}

	/** Frees the bitmap: a hidden full-window canvas would still hold width × height × 4 bytes. */
	release() {
		this.canvas.width = 0;
		this.canvas.height = 0;
	}

	resize() {
		if ( ! this.active ) {
			return; // sized when it is switched on
		}
		const ratio = Math.min( window.devicePixelRatio || 1, this.maxPixelRatio );
		this.width = window.innerWidth;
		this.height = window.innerHeight;
		this.canvas.width = Math.floor( this.width * ratio );
		this.canvas.height = Math.floor( this.height * ratio );
		this.ctx.setTransform( ratio, 0, 0, ratio, 0, 0 );
		this.populate();
		if ( ! this.frameId ) {
			this.render( performance.now() );
		}
	}

	setActive( isActive ) {
		if ( isActive === this.active ) {
			return; // also asked after every in-page visit
		}
		this.active = isActive;
		window.cancelAnimationFrame( this.frameId );
		this.frameId = 0;
		if ( ! isActive ) {
			this.release();
			return;
		}
		this.resize();
		if ( reducedMotion.matches ) {
			this.render( 0 );
			return;
		}
		this.frameId = window.requestAnimationFrame( this.tick );
	}

	render( time ) {
		this.ctx.clearRect( 0, 0, this.width, this.height );
		this.draw( time );
	}

	populate() {}

	draw() {}
}
