/**
 * The kinds of cloud. `veil`: one soft sheet instead of heaps. `humps`: how many heaps a long one has in a row.
 * `flock`: that many small puffs apart from each other instead of one body. `anvil`: a flat top spread over it. `tall`: height in parts of the width. `towers`: heaps on top of the base, at most. `puff`: how
 * big the heaps are. `noise`: how much of the shape is billows instead of heaps. `stretch`: billows drawn out sideways
 * (streaks). `edge`: the thickness where the cloud starts to show, and where it is solid: far apart is a veil the sky
 * shows through. `cut`: how sharply the base is flat. `relief`: how strong its light and shade are. `alpha`, `speed`
 * (px per ms): the least and the most, drawn for each cloud. `share`: how many of a sky's clouds are of this kind.
 */
export const CLOUD_KINDS = [
	// Fair-weather cumulus: solid white heaps on a flat base.
	{ share: 0.2, tall: 0.52, towers: 14, puff: 1, noise: 0.9, stretch: 1, edge: [ 0.2, 0.62 ], cut: 7, relief: 1, alpha: [ 0.78, 1 ], speed: [ 0.003, 0.006 ], size: [ 0.55, 1 ] },
	// A towering one: taller, heavier, slow.
	{ share: 0.07, tall: 0.72, towers: 22, puff: 1.25, noise: 1, stretch: 1, edge: [ 0.2, 0.55 ], cut: 7, relief: 1.15, alpha: [ 0.9, 1 ], speed: [ 0.0015, 0.003 ], size: [ 0.8, 1.15 ] },
	// Scraps torn off a cloud: small, ragged, half see-through, the fastest.
	{ share: 0.05, tall: 0.55, towers: 5, puff: 1.3, noise: 1.3, stretch: 1, edge: [ 0.3, 1 ], cut: 4, relief: 0.8, alpha: [ 0.5, 0.85 ], speed: [ 0.005, 0.009 ], size: [ 0.25, 0.45 ] },
	// A thin sheet: wide, no heaps, the sky shows through most of it.
	{ share: 0.08, veil: true, tall: 0.34, noise: 1.5, stretch: 2.2, edge: [ 0.4, 1.5 ], relief: 0.5, alpha: [ 0.55, 0.85 ], speed: [ 0.002, 0.004 ], size: [ 0.8, 1.3 ] },
	// A long bank: several heaps in a row on one flat base, much wider than the others.
	{ share: 0.12, tall: 0.3, humps: 3, towers: 22, puff: 1.35, noise: 1, stretch: 1.5, edge: [ 0.2, 0.62 ], cut: 7, relief: 1, alpha: [ 0.75, 1 ], speed: [ 0.002, 0.004 ], size: [ 1.5, 2.3 ] },
	// A long streak of thin cloud, across much of the sky.
	{ share: 0.08, veil: true, tall: 0.15, noise: 1.6, stretch: 5, edge: [ 0.42, 1.6 ], relief: 0.35, alpha: [ 0.5, 0.85 ], speed: [ 0.001, 0.003 ], size: [ 1.6, 2.6 ] },
	// High wisps: streaks, barely there, almost still.
	{ share: 0.07, veil: true, tall: 0.22, noise: 1.7, stretch: 6, edge: [ 0.55, 1.9 ], relief: 0.2, alpha: [ 0.5, 0.8 ], speed: [ 0.0008, 0.002 ], size: [ 0.7, 1.2 ] },
	// A flock of small puffs, apart from each other (a mackerel sky): no common base.
	{ share: 0.03, flock: 26, tall: 0.42, towers: 0, puff: 1, noise: 1.4, stretch: 1, edge: [ 0.3, 1.15 ], cut: 0, relief: 0.6, alpha: [ 0.6, 0.9 ], speed: [ 0.0015, 0.003 ], size: [ 1, 1.7 ] },
	// A storm cloud: a heavy body with a wide flat top spread over it (an anvil), dark underneath.
	{ share: 0.05, anvil: true, tall: 0.78, towers: 20, puff: 1.2, noise: 1, stretch: 1, edge: [ 0.2, 0.55 ], cut: 7, relief: 1.35, alpha: [ 0.92, 1 ], speed: [ 0.0012, 0.0025 ], size: [ 0.9, 1.3 ] },
	// A lens: one smooth, sharp-edged disc, as the wind shapes them over mountains.
	{ share: 0.05, veil: true, tall: 0.2, noise: 0.5, stretch: 3, edge: [ 0.16, 0.42 ], relief: 0.9, alpha: [ 0.7, 0.95 ], speed: [ 0.0008, 0.002 ], size: [ 0.6, 1.1 ] },
	// Two heaps grown together: a cumulus with a saddle between its tops.
	{ share: 0.12, tall: 0.46, humps: 2, towers: 18, puff: 1.2, noise: 1, stretch: 1, edge: [ 0.2, 0.6 ], cut: 7, relief: 1.05, alpha: [ 0.8, 1 ], speed: [ 0.0025, 0.005 ], size: [ 0.9, 1.4 ] },
	// A low, torn layer: long and flat, its edge all rags, half see-through.
	{ share: 0.08, tall: 0.2, humps: 5, towers: 30, puff: 0.9, noise: 1.5, stretch: 2, edge: [ 0.28, 0.95 ], cut: 3, relief: 0.7, alpha: [ 0.55, 0.9 ], speed: [ 0.003, 0.0055 ], size: [ 1.4, 2.2 ] },
];

/**
 * Not a cloud but a whole sky of them, edge to edge: the layer behind the clouds of a full cover (CloudLayer.js).
 * `blanket`: billows everywhere, nothing see-through.
 */
export const BLANKET = { blanket: true, lap: 0.2, tall: 0.56, noise: 1, stretch: 1.5, edge: [ 0, 0.01 ], relief: 0.9 };

const OCTAVES = 5;

/**
 * Random numbers, 0 to 1, that are the same again for the same seed (mulberry32): a sky that is remembered is
 * painted again as it was.
 *
 * @param {number} seed a whole number
 * @return {function(): number} the next number of the row
 */
export function seededRandom( seed ) {
	let state = seed >>> 0;
	return () => {
		state = ( state + 0x6D2B79F5 ) >>> 0;
		let mixed = Math.imul( state ^ ( state >>> 15 ), state | 1 );
		mixed ^= mixed + Math.imul( mixed ^ ( mixed >>> 7 ), mixed | 61 );
		return ( ( mixed ^ ( mixed >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

// The cloud's colours: its sunlit top and its own shadow underneath.
const LIT = [ 255, 253, 247 ]; // sunlight is a little warm
const SHADE = [ 116, 132, 168 ]; // and the shade takes the blue of the sky

// How far, in steps, a place of the cloud looks towards the sun for what shades it.
const LIGHT_STEPS = 10;

const smoothstep = ( from, to, value ) => {
	const t = Math.min( 1, Math.max( 0, ( value - from ) / ( to - from ) ) );
	return t * t * ( 3 - ( 2 * t ) );
};

/**
 * Smooth noise, 0 to 1, over a lattice of numbers of its own. Asked millions of times for one cloud: plain
 * arithmetic, nothing made on the way.
 */
function latticeNoise( random ) {
	const size = 64;
	const mask = size - 1;
	const values = Float32Array.from( { length: size * size }, random );
	return ( x, y ) => {
		const cellX = Math.floor( x );
		const cellY = Math.floor( y );
		let fx = x - cellX;
		let fy = y - cellY;
		// Quintic easing: no creases where the cells of the lattice meet.
		fx = fx * fx * fx * ( ( fx * ( ( fx * 6 ) - 15 ) ) + 10 );
		fy = fy * fy * fy * ( ( fy * ( ( fy * 6 ) - 15 ) ) + 10 );
		const left = cellX & mask;
		const right = ( cellX + 1 ) & mask;
		const upper = ( cellY & mask ) * size;
		const lower = ( ( cellY + 1 ) & mask ) * size;
		const top = values[ upper + left ] + ( ( values[ upper + right ] - values[ upper + left ] ) * fx );
		const bottom = values[ lower + left ] + ( ( values[ lower + right ] - values[ lower + left ] ) * fx );
		return top + ( ( bottom - top ) * fy );
	};
}

/** The round heaps of a cloud: [x, y, radius], in parts of its height. Higher in the middle, with towers. */
function heaps( aspect, baseY, kind, random ) {
	// Heaps along the whole base, so a cloud is one body; the rest fall anywhere and make its towers.
	const onBase = Math.ceil( aspect * 3.6 );
	const count = onBase + Math.floor( kind.towers * ( 0.35 + ( 0.65 * random() ) ) );
	const wave = random() * Math.PI;
	if ( kind.flock ) {
		// Puffs of their own, anywhere in the picture and clear of its edges.
		return Array.from( { length: kind.flock }, () => [ 0.2 + ( random() * ( aspect - 0.4 ) ), 0.2 + ( random() * 0.6 ), 0.06 + ( random() * 0.07 ) ] );
	}
	// The anvil: a row of heaps across the top, wider than the body under it.
	const top = kind.anvil ? Array.from( { length: 9 }, ( _, i ) => [ 0.24 + ( ( i / 8 ) * ( aspect - 0.48 ) ), 0.22 + ( random() * 0.05 ), 0.13 + ( random() * 0.05 ) ] ) : [];
	return top.concat( Array.from( { length: count }, ( _, i ) => {
		const along = i < onBase ? ( i + 0.5 ) / onBase : 0.12 + ( random() * 0.76 );
		// Low at both ends; a long cloud rises and falls several times on the way.
		const middle = kind.humps ? ( Math.sin( Math.PI * along ) ** 0.4 ) * ( 0.35 + ( 0.65 * Math.abs( Math.sin( ( Math.PI * along * kind.humps ) + wave ) ) ) ) : Math.sin( Math.PI * along );
		const radius = kind.puff * ( 0.1 + ( 0.2 * middle * ( 0.3 + ( 0.7 * random() ) ) ) );
		const x = ( 0.26 + ( along * ( aspect - 0.52 ) ) );
		const y = Math.max( radius + 0.12, baseY - ( radius * ( 0.35 + ( random() * 1.1 ) ) ) );
		return [ x, y, radius ];
	} ) );
}

/**
 * Paints one cloud, a shape of its own. Its thickness is worked out for every pixel: round heaps on a flat base,
 * their edge broken into billows by fractal noise. Then it is lit from the upper left: every billow has a bright
 * side and a shaded one, and the underside is in the cloud's own shadow. Where it is thin, the sky shows through.
 *
 * No canvas is needed for it: it also runs in a worker (cloudWorker.js), off the page's own thread.
 *
 * @param {number} width px
 * @param {Object} kind  one of CLOUD_KINDS
 * @param {function(): number} random the numbers its shape is drawn from (seededRandom: the same cloud again)
 * @return {{width: number, height: number, data: Uint8ClampedArray}} the picture, four bytes (RGBA) a pixel
 */
export function cloudPixels( width, kind = CLOUD_KINDS[ 0 ], random = Math.random ) {
	const height = Math.round( width * kind.tall );
	// The kind's numbers as plain variables: they are read for every pixel.
	const isVeil = kind.veil === true;
	const isBlanket = kind.blanket === true;
	const { stretch, noise: billows, relief } = kind;
	const cut = kind.cut ?? 0;
	const [ edgeFrom, edgeTo ] = kind.edge;
	const noise = latticeNoise( random );
	const soft = ( x, y ) => ( noise( x, y ) * 0.6 ) + ( noise( ( x * 2.1 ) + 5, ( y * 2.1 ) + 9 ) * 0.28 ) + ( noise( ( x * 4.3 ) + 3, ( y * 4.3 ) + 7 ) * 0.12 );
	const baseY = 0.8;
	const aspect = width / height;
	const puffs = Float32Array.from( isVeil ? [] : heaps( aspect, baseY, kind, random ).flat() ); // x, y, radius of each in a row
	const thickness = new Float32Array( width * height );
	const near = new Float32Array( puffs.length ); // the heaps a row can touch
	for ( let py = 0; py < height; py++ ) {
		const y = py / height;
		// Only the heaps at this height are asked about, pixel by pixel (0.13: as far as a place is bent, below).
		let nearCount = 0;
		for ( let puff = 0; puff < puffs.length; puff += 3 ) {
			if ( Math.abs( y - puffs[ puff + 1 ] ) <= puffs[ puff + 2 ] + 0.13 ) {
				near[ nearCount++ ] = puffs[ puff ];
				near[ nearCount++ ] = puffs[ puff + 1 ];
				near[ nearCount++ ] = puffs[ puff + 2 ];
			}
		}
		for ( let px = 0; px < width; px++ ) {
			const x = px / height;
			// A cloud that reaches the side or the top of its picture thins out to nothing there: cut off by the
			// picture's edge it would end in a straight line.
			const across = px / width;
			const inside = isBlanket ? 1 : smoothstep( 0, 0.1, across ) * smoothstep( 0, 0.1, 1 - across ) * smoothstep( 0, 0.08, y );
			// The heaps are not round: the place they are asked about is pushed around by slow noise.
			const bentX = x + ( ( soft( ( x * 1.6 ) + 11, y * 1.6 ) - 0.5 ) * 0.34 );
			const bentY = y + ( ( soft( x * 1.6, ( y * 1.6 ) + 23 ) - 0.5 ) * 0.24 );
			let open = 1; // what the heaps leave uncovered
			for ( let puff = 0; puff < nearCount; puff += 3 ) {
				const awayX = bentX - near[ puff ];
				const awayY = bentY - near[ puff + 1 ];
				const radius = near[ puff + 2 ];
				const reach = 1 - ( ( ( awayX * awayX ) + ( awayY * awayY ) ) / ( radius * radius ) );
				if ( reach > 0 ) {
					open *= 1 - reach;
				}
			}
			if ( isVeil ) {
				// A sheet thins out towards its rim, all around; the rim is pushed around too, so it is no oval.
				const rimX = ( ( ( 2 * x / aspect ) - 1 ) * 1.4 ) + ( ( soft( ( x * 0.9 ) + 3, y * 0.9 ) - 0.5 ) * 0.9 );
				const rimY = ( ( ( 2 * y ) - 1 ) * 1.4 ) + ( ( soft( x * 1.3, ( y * 1.3 ) + 31 ) - 0.5 ) * 0.9 );
				open = 1 - ( smoothstep( 0, 0.7, 1 - ( ( rimX * rimX ) + ( rimY * rimY ) ) ) ** 2 );
			}
			if ( isBlanket ) {
				open = 0.35; // cloud everywhere
			}
			if ( open === 1 ) {
				continue; // clear sky around the cloud
			}
			// Billows: noise folded at its middle is round on top, with creases between.
			let billow = 0;
			let weight = 0.5;
			let nx = bentX * 3.2 / stretch;
			let ny = bentY * 3.2;
			for ( let octave = 0; octave < OCTAVES; octave++ ) {
				const value = noise( nx, ny );
				// Creases only between the big billows (a sheet has none): fine creases all over look like wool.
				billow += weight * ( isVeil || octave > 2 ? value : Math.abs( ( 2 * value ) - 1 ) );
				weight *= 0.5;
				// Each finer layer is turned, so the lattice of the noise never lines up into a grid.
				const turned = ( ( nx * 0.8 ) - ( ny * 0.6 ) ) * 2.07;
				ny = ( ( nx * 0.6 ) + ( ny * 0.8 ) ) * 2.07;
				nx = turned;
			}
			const body = Math.sqrt( 1 - open );
			if ( isVeil ) {
				// Thick in places and gone in others: a sheet is torn, with sky in its gaps.
				thickness[ ( py * width ) + px ] = inside * body * ( 0.15 + ( billow * billows ) ) * ( 0.4 + ( 1.2 * soft( ( x * 0.8 / stretch ) + 40, y * 2.2 ) ) );
				continue;
			}
			// Every billow is a lobe of its own: thick at its top, thin in the creases between, and at the rim the
			// creases cut into the outline. Under the base nothing hangs: it is flat.
			// At the rim the cloud frays into wisps: fine noise eats into it there, and not into its body.
			const frayed = ( 1 - body ) * ( 1 - body ) * noise( bentX * 13, bentY * 13 ) * 0.5;
			thickness[ ( py * width ) + px ] = ( inside * ( ( body * ( 0.5 + ( 1.05 * billow ) ) ) + ( ( billow - 0.5 ) * 0.55 * billows * ( 1 - body ) ) ) ) - frayed - ( Math.max( 0, y - baseY ) * cut * 1.6 );
		}
	}
	const data = new Uint8ClampedArray( width * height * 4 );
	const step = height * 0.03; // towards the sun, up and to the left
	const close = Math.max( 1, Math.round( height * 0.05 ) ); // the billows
	// Beyond the picture there is no cloud. Beyond a blanket's there is more of the same (its edge again): lit as a
	// rim, its side would be a stripe down the sky.
	const sample = ( px, py ) => {
		if ( isBlanket ) {
			return Math.min( 1.3, Math.max( 0, thickness[ ( Math.max( 0, py ) * width ) + Math.max( 0, px ) ] ) );
		}
		return px < 0 || py < 0 ? 0 : Math.min( 1.3, Math.max( 0, thickness[ ( py * width ) + px ] ) );
	};
	for ( let py = 0; py < height; py++ ) {
		const low = smoothstep( 0.35, 0.95, py / ( height * baseY ) );
		for ( let px = 0; px < width; px++ ) {
			const here = sample( px, py );
			// Thin parts stay a little see-through even in a solid cloud; its core is not.
			// A blanket comes in over its first part: the next copy of it is laid over the end of the one before (CloudLayer.js).
			const alpha = isBlanket ? smoothstep( 0, BLANKET.lap, px / width ) : smoothstep( edgeFrom, edgeTo, here ) * ( 0.78 + ( 0.22 * smoothstep( 0.5, 0.95, here ) ) );
			if ( alpha === 0 ) {
				continue;
			}
			// The cloud shades itself: the more of it lies between a place and the sun, the less light gets there.
			let inTheWay = 0;
			for ( let i = 1; i <= LIGHT_STEPS; i++ ) {
				inTheWay += sample( Math.round( px - ( i * step * 0.55 ) ), Math.round( py - ( i * step ) ) );
			}
			const sunlight = Math.exp( -inTheWay * 0.13 * relief );
			// A cloud glows all through in daylight: white on top, grey only towards its base and behind its billows.
			const light = 0.74 + ( 0.3 * sunlight ) + ( relief * ( ( ( here - sample( px - close, py - close ) ) * 0.4 ) - ( low * low * 0.62 ) ) );
			const lit = Math.min( 1, Math.max( 0, light ) );
			const i = ( ( py * width ) + px ) * 4;
			data[ i ] = SHADE[ 0 ] + ( ( LIT[ 0 ] - SHADE[ 0 ] ) * lit );
			data[ i + 1 ] = SHADE[ 1 ] + ( ( LIT[ 1 ] - SHADE[ 1 ] ) * lit );
			data[ i + 2 ] = SHADE[ 2 ] + ( ( LIT[ 2 ] - SHADE[ 2 ] ) * lit );
			data[ i + 3 ] = 255 * alpha;
		}
	}
	return { width, height, data };
}

/** The pixels of a cloud as a canvas that can be drawn. */
export function cloudCanvas( { width, height, data } ) {
	const canvas = Object.assign( document.createElement( 'canvas' ), { width, height } );
	canvas.getContext( '2d' ).putImageData( new ImageData( data, width, height ), 0, 0 );
	return canvas;
}

/** Paints one cloud here and now: where there is no worker. */
export const paintCloud = ( width, kind, random ) => cloudCanvas( cloudPixels( width, kind, random ) );
