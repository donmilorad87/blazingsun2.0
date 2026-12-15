import { CanvasLayer } from './CanvasLayer.js';
import { paintCloud, cloudCanvas, seededRandom, CLOUD_KINDS, BLANKET } from './cloudPicture.js';

// A new sky is covered this much (as setCover() takes it; the control on the weather page shows it as 32%), until the weather page knows the sky over the visitor.
const DEFAULT_COVER = 0.32;
// What setCover( 1 ) gives: so many clouds, one over the other and all the way down the window, that no sky is left.
const FULL_COVER = 7.9;

const FULL_SKY_CLOUDS = 14;

// A cloud wider than this is painted at this width and stretched: clouds are soft, and painting takes time.
const MAX_PAINTED_PX = 560;

// Clouds are painted by this many workers at the most, side by side: a full cover is over a hundred clouds.
const MOST_PAINTERS = 3;

// A change of theme is a time lapse: the sun or moon crosses the sky, and for that long the clouds run with it.
const RUSH_MS = 2000; // the old one sets and the other rises (_sky.scss: orb-leave, orb-arrive)
const RUSH_PEAK = 500; // times their usual pace, at the middle of it
const RUSHING = 1.5; // from this pace on the clouds are in the time lapse

// A frame after a pause (a tab that was in the background) moves the clouds no further than this.
const MAX_FRAME_MS = 100;

// No more clouds than this are taken from a remembered sky (the densest one has fewer).
const MOST_CLOUDS = 120;

// A cloud forms over this long once it is painted, instead of being there all at once.
const FORM_MS = 1800;

// Clouds drift a few px a second: the sky is drawn again this often, not for every frame of the screen (a full
// cover is over a hundred pictures a time). In the time lapse it is drawn for every frame.
const REDRAW_MS = 66;

// Clouds are soft: their canvas has at most this many of its own px to one of the page's.
const MOST_PIXEL_RATIO = 1.5;

// The blanket behind a full cover: painted this wide, drawn over the whole window, this many px a ms on its way,
// and this long in forming: the sun or moon is there first, and the clouds close over it.
const BLANKET_PX = 640;
const BLANKET_SPEED = 0.0012;
const BLANKET_FORM_MS = 4000;

// Sunbeams, when clouds are in front of the sun. The light around the sun that the clouds let through (their gaps)
// is drawn small (one px for RAYS_SHRINK of the window's), then smeared away from the sun in RAYS_PASSES steps, the
// last one RAYS_REACH times as far out: every gap throws a beam, and a cloud throws a shadow.
const RAYS_SHRINK = 6;
const RAYS_PASSES = 18;
const RAYS_REACH = 3.6;

const newSeed = () => Math.floor( Math.random() * 4294967296 );

/**
 * Gives back the pictures of clouds that are gone, now: a picture is up to a megabyte, and a browser frees a
 * canvas that is only let go of when it next collects garbage, which under a sky that keeps changing can be late.
 */
function release( clouds ) {
	for ( const cloud of clouds ) {
		if ( cloud.picture ) {
			cloud.picture.width = 0;
			cloud.picture.height = 0;
			cloud.picture = null;
		}
	}
}

/**
 * Slowly drifting clouds (both themes; dark at night, _tokens.scss). How many there are is drawn once per visit
 * (or set: setCover()). Each is painted once, by a worker (cloudWorker.js) so the page never waits for it, and
 * then only moved. A cloud that has left the window is gone for good: another one, a shape of its own, comes for
 * it. The sky can be remembered (remember()) and given back to the next page's layer: the same clouds, where
 * they were. All of a cloud follows from its seed.
 */
export class CloudLayer extends CanvasLayer {
	/**
	 * @param {HTMLCanvasElement} canvas
	 * @param {Object|null}       memory what remember() gave on an earlier page; anything else is a new sky
	 */
	constructor( canvas, memory = null ) {
		super( canvas, MOST_PIXEL_RATIO );
		const known = ( value, most ) => Number.isFinite( value ) && value >= 0 && value <= most;
		this.clouds = [];
		this.weather = known( memory?.weather, FULL_COVER ) ? memory.weather : ( DEFAULT_COVER ** 1.6 ) * FULL_COVER;
		// Each cloud as { seed, start }: `start` is the clouds' time (drift) at which it came in at the left edge.
		const entries = Array.isArray( memory?.clouds ) ? memory.clouds.slice( 0, MOST_CLOUDS ) : [];
		this.entries = entries.every( ( entry ) => Number.isInteger( entry?.seed ) && Number.isFinite( entry?.start ) ) ? entries.map( ( { seed, start } ) => ( { seed, start } ) ) : [];
		this.drift = known( memory?.drift, Number.MAX_SAFE_INTEGER ) ? memory.drift : 0; // the clouds' own time, ms: it runs faster during a rush
		this.lastTime = 0;
		this.drawn = -REDRAW_MS; // when the sky was last drawn
		this.pace = 1;
		this.rushStart = -RUSH_MS;
		this.asked = 0; // pictures asked of the workers so far: they take turns
		this.blanket = null; // the picture behind a full cover, once it is asked for ('asked') and painted
		this.blanketFormed = 0; // when it came
		this.sun = canvas.ownerDocument.querySelector( '.theme-orb[data-theme-only="light"]' ); // has no box at night
		this.gaps = canvas.ownerDocument.createElement( 'canvas' ).getContext( '2d' ); // the light the clouds let through
		this.rays = canvas.ownerDocument.createElement( 'canvas' ).getContext( '2d' ); // and its beams
		this.beaming = 0; // 0…1: how strong the sunbeams are now
		this.announce();
		this.painters = this.startPainters();
	}

	/** The workers that paint the clouds; none where they cannot run: then clouds are painted here, one a frame. */
	startPainters() {
		try {
			return Array.from( { length: Math.min( MOST_PAINTERS, Math.max( 1, ( navigator.hardwareConcurrency || 2 ) - 1 ) ) }, () => {
				const painter = new Worker( new URL( './cloudWorker.js', import.meta.url ), { type: 'module' } );
				painter.addEventListener( 'message', ( { data } ) => {
					if ( data.id === 'blanket' ) {
						this.blanket = cloudCanvas( data );
						this.blanketFormed = this.lastTime;
						return;
					}
					const cloud = this.clouds.find( ( candidate ) => candidate.seed === data.id && ! candidate.picture );
					if ( cloud ) { // else it left the sky while it was painted
						this.show( cloud, cloudCanvas( data ) );
					}
				} );
				painter.addEventListener( 'error', ( error ) => {
					console.warn( '[CloudLayer] a clouds\' worker failed; they are painted on the page instead', error.message );
					this.painters = [];
					this.clouds.forEach( ( cloud ) => {
						cloud.asked = false; // what it was asked for is painted here
					} );
					this.blanket = this.blanket === 'asked' ? null : this.blanket;
				} );
				return painter;
			} );
		} catch ( error ) {
			console.warn( '[CloudLayer] no workers for the clouds; they are painted on the page instead', error );
			return [];
		}
	}

	/**
	 * Tells the page how solid the cover is (--sky-cover on <html>, 0…1; _sky.scss): up to a cloudy sky the sun, the
	 * moon and the stars show through the clouds a little; under a full cover nothing does.
	 */
	announce() {
		const hidden = Math.min( 1, Math.max( 0, ( ( this.weather / FULL_COVER ) - 0.35 ) / 0.65 ) );
		this.canvas.ownerDocument.documentElement.style.setProperty( '--sky-cover', hidden.toFixed( 2 ) );
	}

	/** The time lapse of a change of theme: the clouds speed up and slow down again, over RUSH_MS. */
	rush() {
		this.rushStart = performance.now();
	}

	/** The sky as it is now: enough to make the same one again. */
	remember() {
		return { weather: this.weather, drift: Math.round( this.drift ), clouds: this.clouds.map( ( { seed, start } ) => ( { seed, start: Math.round( start ) } ) ) };
	}

	/** A clear sky draws nothing: its canvas stays off. */
	setActive( isActive ) {
		this.wanted = isActive;
		super.setActive( isActive && this.weather > 0 );
	}

	/**
	 * Another sky: the share of it (0…1) that is covered, 1 the whole window. Clouds form or go until there are as
	 * many as that; those that stay are not replaced (they spread down the window as the cover does).
	 */
	setCover( share ) {
		if ( ! Number.isFinite( share ) ) {
			return;
		}
		// Not in a straight line: the lower half of the way is a sky with room between its clouds.
		this.weather = ( Math.min( 1, Math.max( 0, share ) ) ** 1.6 ) * FULL_COVER;
		const wanted = Math.round( FULL_SKY_CLOUDS * this.weather );
		this.announce();
		this.entries = [];
		if ( ! this.active || wanted === 0 ) {
			release( this.clouds );
			this.clouds = []; // made when the layer is switched on (populate())
		}
		this.setActive( this.wanted === true );
		if ( ! this.active ) {
			return;
		}
		for ( let missing = wanted - this.clouds.length; missing > 0; missing-- ) {
			this.clouds.push( this.cloudOf( newSeed(), this.drift, 'anywhere' ) );
		}
		for ( let extra = this.clouds.length - wanted; extra > 0; extra-- ) {
			release( this.clouds.splice( Math.floor( Math.random() * this.clouds.length ), 1 ) );
		}
		this.sortClouds();
	}

	/**
	 * The cloud of a seed: its kind, size, height in the sky, thickness and pace; its picture comes later (draw()).
	 * `enters`: where a new one shows once it is painted: 'left' (it drifts in), 'anywhere' (it forms in the sky), or
	 * null for a cloud that already has its place (`start`).
	 */
	cloudOf( seed, start, enters = null ) {
		const random = seededRandom( seed );
		const between = ( [ least, most ] ) => least + ( random() * ( most - least ) );
		// A kind by the kinds' shares: every one has its own size, thickness and pace.
		let lot = random();
		const kind = CLOUD_KINDS.find( ( candidate ) => ( lot -= candidate.share ) < 0 ) ?? CLOUD_KINDS[ 0 ];
		// How near it is, 0 (far) to 1: a near cloud is bigger, faster and more solid, and is drawn over the far ones.
		const depth = random();
		return {
			seed,
			start,
			enters,
			kind,
			depth,
			picture: null,
			asked: false, // of the worker
			formed: 0, // when its picture came
			width: Math.round( this.widest * between( kind.size ) * ( 0.7 + ( 0.6 * depth ) ) ),
			low: random(), // how far down its part of the sky it is (place())
			alpha: between( kind.alpha ) * ( 0.72 + ( 0.28 * depth ) ), // haze over the far ones
			speed: between( kind.speed ) * ( 0.6 + ( 0.8 * depth ) ), // px per ms
		};
	}

	populate() {
		if ( this.clouds.length ) {
			return; // the same clouds after a resize
		}
		this.widest = Math.max( 240, Math.min( 560, this.width * 0.42 ) );
		if ( this.entries.length === 0 ) {
			// A new sky: clouds anywhere on their way across the window.
			this.entries = Array.from( { length: Math.round( FULL_SKY_CLOUDS * this.weather ) }, () => {
				const cloud = this.cloudOf( newSeed(), 0 );
				return { seed: cloud.seed, start: this.drift - ( Math.random() * ( this.width + cloud.width ) / cloud.speed ) };
			} );
		}
		this.clouds = this.entries.map( ( { seed, start } ) => this.cloudOf( seed, start ) );
		this.sortClouds();
	}

	/**
	 * Where a cloud is drawn. The more of the sky is covered, the further down the window the clouds reach: a few
	 * keep to the upper sky (sheets, wisps and flocks to the top third), a full cover is layer over layer of them
	 * from above the window's top to its bottom, with no sky left. Their size is always their own.
	 */
	place( cloud ) {
		const cover = Math.min( 1, this.weather / FULL_COVER ) ** 2;
		const reach = cloud.kind.veil || cloud.kind.flock ? 0.35 : 0.6;
		const { width } = cloud;
		const height = width * cloud.kind.tall;
		return {
			x: ( ( this.drift - cloud.start ) * cloud.speed ) - width,
			// At a full cover from above the window's top to its bottom.
			y: ( ( 0.02 - ( 0.1 * cover ) ) + ( cloud.low * ( reach + ( ( 1.05 - reach ) * cover ) ) ) ) * this.height - ( height * 0.3 * cover ),
			width,
			height,
		};
	}

	/** The far ones first: the near ones are drawn over them. */
	sortClouds() {
		this.clouds.sort( ( a, b ) => a.depth - b.depth );
	}

	/** A cloud's picture is ready: a new cloud takes its place in the sky now, and every one forms from now. */
	show( cloud, picture ) {
		cloud.picture = picture;
		cloud.formed = this.lastTime;
		if ( cloud.enters ) {
			// In the time lapse everything comes from the left and runs; otherwise as it was meant to.
			const fromLeft = cloud.enters === 'left' || this.pace > RUSHING;
			cloud.start = this.drift - ( fromLeft ? 0 : Math.random() * ( this.width + cloud.width ) / cloud.speed );
		}
		if ( ! this.frameId && this.active ) {
			this.render( this.lastTime ); // nothing moves (reduced motion): drawn as it comes
		}
	}

	/**
	 * Behind the clouds of a nearly full cover: a blanket of cloud from edge to edge (BLANKET, a picture of billows
	 * with no sky in it), thicker the fuller the cover, so that at the fullest there is cloud wherever the clouds
	 * in front leave a gap. It forms slowly, like a cloud, and drifts with them.
	 */
	drawDeck( time ) {
		const deck = Math.min( 1, Math.max( 0, ( ( this.weather / FULL_COVER ) - 0.5 ) / 0.5 ) );
		if ( deck === 0 ) {
			return;
		}
		if ( ! this.blanket ) {
			if ( this.painters.length ) {
				this.blanket = 'asked';
				this.painters[ 0 ].postMessage( { id: 'blanket', width: BLANKET_PX, kind: -1, seed: newSeed() } );
			} else {
				this.blanket = paintCloud( BLANKET_PX, BLANKET, seededRandom( newSeed() ) );
				this.blanketFormed = time;
			}
		}
		if ( this.blanket === 'asked' ) {
			return; // it comes in a moment
		}
		const width = Math.max( this.width, this.height / BLANKET.tall );
		const height = width * BLANKET.tall;
		// Copy after copy, each one's soft start over the end of the one before: no seam, and nothing mirrored.
		const apart = width * ( 1 - BLANKET.lap );
		const moved = ( this.drift * BLANKET_SPEED ) % apart;
		// Laid solid, and thinned as a whole afterwards (nothing else is on the canvas yet): thinned one by one, the
		// copies would be twice as thick where they overlap, and the end of each a line down the sky.
		this.ctx.globalAlpha = 1;
		for ( let copy = -2; copy < 2; copy++ ) {
			this.ctx.drawImage( this.blanket, Math.round( ( copy * apart ) + moved ), 0, width, height );
		}
		this.ctx.save();
		this.ctx.globalCompositeOperation = 'destination-in';
		this.ctx.globalAlpha = deck * ( this.frameId ? Math.min( 1, ( time - this.blanketFormed ) / BLANKET_FORM_MS ) : 1 );
		this.ctx.fillRect( 0, 0, this.width, this.height );
		this.ctx.restore();
	}

	/** Asks for the pictures that are missing: of the worker, or one a frame here (all at once when nothing moves). */
	paint() {
		let here = this.frameId ? 1 : this.clouds.length;
		for ( const cloud of this.clouds ) {
			if ( cloud.picture || cloud.asked ) {
				continue;
			}
			const width = Math.min( cloud.width, MAX_PAINTED_PX );
			if ( this.painters.length ) {
				cloud.asked = true;
				this.painters[ this.asked++ % this.painters.length ].postMessage( { id: cloud.seed, width, kind: CLOUD_KINDS.indexOf( cloud.kind ), seed: cloud.seed + 1 } );
			} else if ( here-- > 0 ) {
				this.show( cloud, paintCloud( width, cloud.kind, seededRandom( cloud.seed + 1 ) ) );
			}
		}
	}

	/** Draws the sky again only when it is time to (REDRAW_MS), or for every frame of a time lapse. */
	render( time ) {
		const rushing = time - this.rushStart < RUSH_MS;
		if ( this.frameId && ! rushing && time - this.drawn < REDRAW_MS && time >= this.drawn ) {
			return;
		}
		this.drawn = time;
		super.render( time );
	}

	draw( time ) {
		const rushed = Math.min( 1, Math.max( 0, ( time - this.rushStart ) / RUSH_MS ) );
		this.pace = 1 + ( ( RUSH_PEAK - 1 ) * ( Math.sin( Math.PI * rushed ) ** 2 ) ); // eases in and out
		this.drift += Math.min( MAX_FRAME_MS, Math.max( 0, time - this.lastTime ) ) * this.pace;
		this.lastTime = time;
		// A cloud that has crossed the window never comes back: a new one, of another kind, is made for it. In the
		// time lapse the new ones come in at the left as fast as they can be painted; what is still missing when it
		// ends forms anywhere in the sky.
		const gone = this.clouds.filter( ( cloud ) => cloud.picture && this.place( cloud ).x > this.width );
		for ( const cloud of gone ) {
			let next = this.cloudOf( newSeed(), this.drift, this.pace > RUSHING ? 'anywhere' : 'left' );
			for ( let tries = 0; tries < 4 && next.kind === cloud.kind; tries++ ) {
				next = this.cloudOf( newSeed(), this.drift, next.enters );
			}
			this.clouds[ this.clouds.indexOf( cloud ) ] = next;
		}
		release( gone );
		if ( gone.length ) {
			this.sortClouds();
		}
		this.paint();
		this.drawDeck( time );
		for ( const cloud of this.clouds ) {
			if ( cloud.picture ) {
				const formed = this.frameId ? Math.min( 1, ( time - cloud.formed ) / FORM_MS ) : 1;
				this.ctx.globalAlpha = cloud.alpha * formed;
				const { x, y, width, height } = this.place( cloud );
				this.ctx.drawImage( cloud.picture, x, y, width, height );
			}
		}
		this.drawRays( time );
	}

	/**
	 * Sunbeams. They come only through the gaps between the clouds around the sun and fan out from it, and only
	 * under heavy cloud, where the gaps are small: a sun in the open or among a few clouds has none, and through a
	 * full cover nothing comes.
	 */
	drawRays( time ) {
		const box = this.sun && this.gaps && this.rays ? this.sun.getBoundingClientRect() : null;
		if ( ! box || box.width === 0 ) {
			this.beaming = 0; // night, or a page without the sun
			return;
		}
		const sunX = box.left + ( box.width / 2 );
		const sunY = box.top + ( box.height / 2 );
		const glow = box.width * 0.6; // as far from the sun's middle its light is taken from
		const deck = Math.min( 1, Math.max( 0, ( ( this.weather / FULL_COVER ) - 0.5 ) / 0.5 ) );
		const { gaps, rays } = this;
		const width = Math.ceil( this.width / RAYS_SHRINK );
		const height = Math.ceil( this.height / RAYS_SHRINK );
		if ( gaps.canvas.width !== width || gaps.canvas.height !== height ) {
			Object.assign( gaps.canvas, { width, height } );
			Object.assign( rays.canvas, { width, height } );
		}
		// The sun's light…
		gaps.globalCompositeOperation = 'source-over';
		gaps.globalAlpha = 1;
		gaps.clearRect( 0, 0, width, height );
		const light = gaps.createRadialGradient( sunX / RAYS_SHRINK, sunY / RAYS_SHRINK, 0, sunX / RAYS_SHRINK, sunY / RAYS_SHRINK, glow / RAYS_SHRINK );
		light.addColorStop( 0, 'rgba(255, 243, 208, 1)' );
		light.addColorStop( 0.55, 'rgba(255, 243, 208, 0.8)' );
		light.addColorStop( 1, 'rgba(255, 243, 208, 0)' );
		gaps.fillStyle = light;
		gaps.fillRect( 0, 0, width, height );
		// …less what the clouds keep of it.
		gaps.globalCompositeOperation = 'destination-out';
		gaps.globalAlpha = deck;
		gaps.fillRect( 0, 0, width, height );
		for ( const cloud of this.clouds ) {
			const spot = cloud.picture ? this.place( cloud ) : null;
			if ( ! spot || spot.x > sunX + glow || spot.x + spot.width < sunX - glow || spot.y > sunY + glow || spot.y + spot.height < sunY - glow ) {
				continue; // not near the sun
			}
			gaps.globalAlpha = cloud.alpha * Math.min( 1, ( time - cloud.formed ) / FORM_MS );
			// Twice: the thin rim of a cloud stops the light too, so a beam has a clear side.
			gaps.drawImage( cloud.picture, spot.x / RAYS_SHRINK, spot.y / RAYS_SHRINK, spot.width / RAYS_SHRINK, spot.height / RAYS_SHRINK );
			gaps.drawImage( cloud.picture, spot.x / RAYS_SHRINK, spot.y / RAYS_SHRINK, spot.width / RAYS_SHRINK, spot.height / RAYS_SHRINK );
		}
		const heavy = Math.min( 1, Math.max( 0, ( ( this.weather / FULL_COVER ) - 0.4 ) / 0.25 ) );
		this.beaming += ( heavy - this.beaming ) * ( this.frameId ? 0.06 : 1 ); // they come and go slowly
		if ( this.beaming < 0.01 ) {
			return;
		}
		rays.clearRect( 0, 0, width, height );
		rays.globalCompositeOperation = 'lighter';
		for ( let pass = 0; pass < RAYS_PASSES; pass++ ) {
			const far = 1 + ( ( RAYS_REACH - 1 ) * pass / ( RAYS_PASSES - 1 ) );
			rays.globalAlpha = 0.14 * ( 1 - ( pass / RAYS_PASSES ) ); // a beam fades on its way
			rays.drawImage( gaps.canvas, ( sunX / RAYS_SHRINK ) * ( 1 - far ), ( sunY / RAYS_SHRINK ) * ( 1 - far ), width * far, height * far );
		}
		this.ctx.save();
		this.ctx.globalAlpha = this.beaming;
		this.ctx.globalCompositeOperation = 'lighter';
		this.ctx.drawImage( rays.canvas, 0, 0, this.width, this.height );
		this.ctx.restore();
	}
}
