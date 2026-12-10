// The disco ball drawn with the 2D canvas, for browsers without WebGL (DiscoBall.js draws it with a shader when it
// can). The same picture, simpler: the mirrors as flat tiles lit as the shader lights them, the chain, the anchor,
// the glow, and the light it throws while the music plays.

const R = 0.155; // the ball's radius, in the widths the ball and chain are measured in (as in DiscoBall.js)
const LINK = 0.0119; // one link of the chain
const TILE = 0.42; // a mirror's half size, of its place: the rest is the gap between mirrors
const KEY_LIGHT = normalize( [ -0.45, 0.6, 0.66 ] );
// The three coloured lamps that shine on the ball: top, lower left, lower right (as in the shader).
const LAMPS = [ [ 0, 0.866, 0.5 ], [ -0.75, -0.433, 0.5 ], [ 0.75, -0.433, 0.5 ] ].map( normalize );
// The thin beams of the "classic" lighting: [how many around, how fast they turn, where they start, which lamp].
const BEAMS = [ [ 3, 0.9, 0, 0 ], [ 3, -0.6, 0.9, 1 ], [ 2, 0.5, 2.1, 2 ], [ 4, -1.1, 4, 0 ], [ 5, 0.4, 1.3, 1 ] ];

function normalize( [ x, y, z ] ) {
	const length = Math.hypot( x, y, z ) || 1;
	return [ x / length, y / length, z / length ];
}

const dot = ( a, b ) => a[ 0 ] * b[ 0 ] + a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ];
const clamp01 = ( value ) => Math.min( 1, Math.max( 0, value ) );
const rgb = ( [ r, g, b ], alpha = 1 ) => `rgba(${ Math.round( r * 255 ) }, ${ Math.round( g * 255 ) }, ${ Math.round( b * 255 ) }, ${ alpha })`;

/** '#rrggbb' as [red, green, blue], each 0 to 1. */
export function hexColour( hex ) {
	const value = parseInt( hex.slice( 1 ), 16 );
	return [ ( value >> 16 ) / 255, ( value >> 8 & 255 ) / 255, ( value & 255 ) / 255 ];
}

/** A point of the ball's surface seen from the front: [right, down, towards us], in radii. */
function onBall( latitude, longitude ) {
	return [ Math.cos( latitude ) * Math.sin( longitude ), -Math.sin( latitude ), Math.cos( latitude ) * Math.cos( longitude ) ];
}

/** How a flat mirror facing this way shows: the white light, its own colour, a little noise, the lamps' glints. */
function mirrorColour( facing, noise, colours ) {
	const lit = Math.max( dot( facing, KEY_LIGHT ), 0 );
	// reflect((0, 0, -1), facing): what the mirror shows of the room in front of the ball.
	const shown = [ 2 * facing[ 2 ] * facing[ 0 ], 2 * facing[ 2 ] * facing[ 1 ], -1 + 2 * facing[ 2 ] * facing[ 2 ] ];
	const colour = colours.mirror.map( ( part ) => part + lit * 0.6 + noise * 0.14 );
	LAMPS.forEach( ( lamp, index ) => {
		const glint = Math.max( dot( shown, lamp ), 0 ) ** 50 * 2;
		colours.lamps[ index ].forEach( ( part, channel ) => {
			colour[ channel ] += glint * part;
		} );
	} );
	return colour;
}

/**
 * The mirrors on the front of the ball, back to front: rows from pole to pole, as many around each row as fit, turned
 * by turn. Corners in radii from the ball's middle ([right, down]); depth: how much the mirror faces us (0 to 1).
 *
 * @param {{lamps: number[][], mirror: number[]}} colours as hexColour gives them
 * @return {{corners: number[][], colour: number[], depth: number}[]}
 */
export function mirrorTiles( rows, turn, colours ) {
	const count = Math.max( 4, Math.round( rows ) );
	const latitudeStep = Math.PI / count;
	const tiles = [];
	for ( let row = -count / 2; row < count / 2; row++ ) {
		const latitude = ( Math.floor( row ) + 0.5 ) * latitudeStep;
		const columns = Math.max( 4, Math.floor( 2 * count * Math.cos( latitude ) ) );
		const longitudeStep = Math.PI * 2 / columns;
		for ( let column = 0; column < columns; column++ ) {
			// Where the mirror is now, seen from the front: -PI to PI, 0 facing us.
			const longitude = ( ( ( column + 0.5 ) * longitudeStep - turn ) % ( Math.PI * 2 ) + Math.PI * 3 ) % ( Math.PI * 2 ) - Math.PI;
			if ( Math.abs( longitude ) > Math.PI / 2 ) {
				continue; // on the back of the ball
			}
			const edge = ( value ) => Math.min( Math.PI / 2, Math.max( -Math.PI / 2, value ) );
			const [ south, north ] = [ latitude - TILE * latitudeStep, latitude + TILE * latitudeStep ];
			const [ west, east ] = [ edge( longitude - TILE * longitudeStep ), edge( longitude + TILE * longitudeStep ) ];
			const corners = [ [ south, west ], [ south, east ], [ north, east ], [ north, west ] ].map( ( [ lat, lon ] ) => onBall( lat, lon ).slice( 0, 2 ) );
			const facing = onBall( latitude, longitude );
			facing[ 1 ] = -facing[ 1 ]; // up, for the lighting
			const noise = Math.abs( Math.sin( Math.floor( row ) * 57 + column * 13.1 ) * 437.585 ) % 1;
			const depth = facing[ 2 ];
			const colour = mirrorColour( facing, noise, colours ).map( ( part ) => clamp01( part * ( 0.5 + 0.5 * depth ) ) );
			tiles.push( { corners, colour, depth } );
		}
	}
	return tiles.sort( ( a, b ) => a.depth - b.depth );
}

/** The ball itself, at the origin of ctx (turned with it): the gaps, the mirrors, a dark rim. */
function drawMirrors( ctx, radius, scene ) {
	const { colours } = scene;
	const shade = ctx.createRadialGradient( 0, 0, 0, 0, 0, radius );
	shade.addColorStop( 0, rgb( colours.gap ) );
	shade.addColorStop( 1, rgb( colours.gap.map( ( part ) => part * 0.5 ) ) );
	ctx.fillStyle = shade;
	ctx.beginPath();
	ctx.arc( 0, 0, radius, 0, Math.PI * 2 );
	ctx.fill();
	for ( const { corners, colour } of mirrorTiles( scene.rows, scene.turn, colours ) ) {
		ctx.fillStyle = rgb( colour );
		ctx.beginPath();
		corners.forEach( ( [ x, y ], index ) => ( index === 0 ? ctx.moveTo( x * radius, y * radius ) : ctx.lineTo( x * radius, y * radius ) ) );
		ctx.fill();
	}
}

/** The anchor on top of the ball: a small steel cylinder with a dark ring round its middle. */
function drawAnchor( ctx, scale, colours ) {
	const [ half, top, height ] = [ 0.0136 * scale, -( R + 0.02 ) * scale, 0.026 * scale ];
	const steel = ctx.createLinearGradient( -half, 0, half, 0 );
	steel.addColorStop( 0, rgb( colours.anchor.map( ( part ) => part * 0.3 ) ) );
	steel.addColorStop( 0.35, rgb( colours.anchor ) );
	steel.addColorStop( 1, rgb( colours.anchor.map( ( part ) => part * 0.35 ) ) );
	ctx.fillStyle = steel;
	ctx.fillRect( -half, top, half * 2, height );
	ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
	ctx.fillRect( -half, top + height / 2 - 1.2, half * 2, 2.4 );
}

/** The chain, link by link along its curve: rings seen from the front over bars seen from the side. */
function drawChain( ctx, points, scale, colours ) {
	const pieces = [];
	let total = 0;
	for ( let index = 1; index < points.length; index++ ) {
		const length = Math.hypot( points[ index ][ 0 ] - points[ index - 1 ][ 0 ], points[ index ][ 1 ] - points[ index - 1 ][ 1 ] );
		pieces.push( { from: points[ index - 1 ], to: points[ index ], start: total, length } );
		total += length;
	}
	const link = LINK * scale;
	const at = ( distance ) => {
		const piece = pieces.find( ( one ) => distance <= one.start + one.length ) ?? pieces.at( -1 );
		const part = piece.length > 0 ? ( distance - piece.start ) / piece.length : 0;
		const [ x, y ] = [ 0, 1 ].map( ( axis ) => piece.from[ axis ] + ( piece.to[ axis ] - piece.from[ axis ] ) * part );
		return { x, y, angle: Math.atan2( piece.to[ 0 ] - piece.from[ 0 ], piece.to[ 1 ] - piece.from[ 1 ] ) };
	};
	const count = Math.floor( total / link );
	for ( const ring of [ false, true ] ) {
		for ( let index = ring ? 0 : 1; index < count; index += 2 ) {
			const { x, y, angle } = at( ( index + 0.5 ) * link );
			ctx.save();
			ctx.translate( x, y );
			ctx.rotate( -angle );
			if ( ring ) {
				ctx.strokeStyle = rgb( colours.chain.map( ( part ) => part * 0.85 ) );
				ctx.lineWidth = 0.0024 * scale;
				ctx.beginPath();
				ctx.ellipse( 0, 0, 0.0029 * scale, 0.008 * scale, 0, 0, Math.PI * 2 );
				ctx.stroke();
			} else {
				ctx.fillStyle = rgb( colours.chain.map( ( part ) => part * 0.6 ) );
				ctx.fillRect( -0.0012 * scale, -0.0068 * scale, 0.0024 * scale, 0.0136 * scale );
			}
			ctx.restore();
		}
	}
}

/** The soft glow round the ball. */
function drawGlow( ctx, radius, scale, scene ) {
	const glow = ctx.createRadialGradient( 0, 0, radius * 0.9, 0, 0, radius + 0.25 * scale );
	glow.addColorStop( 0, rgb( scene.colours.glow, 0.45 * scene.light.glow ) );
	glow.addColorStop( 0.15, rgb( scene.colours.glow, 0.14 * scene.light.glow ) );
	glow.addColorStop( 1, rgb( scene.colours.glow, 0 ) );
	ctx.fillStyle = glow;
	ctx.fillRect( -radius - 0.25 * scale, -radius - 0.25 * scale, ( radius + 0.25 * scale ) * 2, ( radius + 0.25 * scale ) * 2 );
}

/** A thin ray of coloured light from one point outwards, fading. */
function ray( ctx, from, angle, length, colour, alpha, width ) {
	const to = [ from[ 0 ] + Math.cos( angle ) * length, from[ 1 ] + Math.sin( angle ) * length ];
	const fade = ctx.createLinearGradient( from[ 0 ], from[ 1 ], to[ 0 ], to[ 1 ] );
	fade.addColorStop( 0, rgb( colour, alpha ) );
	fade.addColorStop( 1, rgb( colour, 0 ) );
	ctx.strokeStyle = fade;
	ctx.lineWidth = width;
	ctx.beginPath();
	ctx.moveTo( ...from );
	ctx.lineTo( ...to );
	ctx.stroke();
}

/** The light the turning ball throws while the music plays: thin beams ("classic"), or fans of rays from the lamps' glints and faint spots ("party"). */
function drawLight( ctx, radius, scale, scene ) {
	const { colours, light, shine, turn } = scene;
	if ( shine <= 0.01 ) {
		return;
	}
	ctx.globalCompositeOperation = 'lighter';
	if ( ! scene.party ) {
		for ( const [ around, speed, start, lamp ] of BEAMS ) {
			for ( let index = 0; index < around * 2; index++ ) {
				const angle = ( index * Math.PI - turn * speed - start ) / around + scene.tilt * 1.5;
				ray( ctx, [ Math.cos( angle ) * radius, Math.sin( angle ) * radius ], angle, 0.62 * scale, colours.lamps[ lamp ], 0.35 * light.beams * shine, 2 );
			}
		}
	} else {
		LAMPS.forEach( ( lamp, index ) => {
			const facing = normalize( [ lamp[ 0 ], lamp[ 1 ], lamp[ 2 ] + 1 ] );
			const spot = [ facing[ 0 ] * radius, -facing[ 1 ] * radius ];
			const outwards = Math.atan2( spot[ 1 ], spot[ 0 ] );
			for ( let one = 0; one < 3 + index; one++ ) {
				const angle = outwards + ( one - ( 2 + index ) / 2 ) * 0.35 + Math.sin( turn * ( 0.5 + 0.13 * index ) + one ) * 0.12;
				ray( ctx, spot, angle, 0.55 * scale, colours.lamps[ index ], 0.4 * light.beams * shine, 1.5 );
			}
			const star = ctx.createRadialGradient( ...spot, 0, ...spot, 0.03 * scale );
			star.addColorStop( 0, rgb( colours.lamps[ index ], 0.6 * shine ) );
			star.addColorStop( 1, rgb( colours.lamps[ index ], 0 ) );
			ctx.fillStyle = star;
			ctx.fillRect( spot[ 0 ] - 0.03 * scale, spot[ 1 ] - 0.03 * scale, 0.06 * scale, 0.06 * scale );
		} );
		// Faint spots of light round the ball, wandering as it turns.
		for ( let index = 0; index < 36; index++ ) {
			const angle = index * 2.39996 + turn * 0.6;
			const distance = radius + ( 0.06 + ( index * 0.618 % 1 ) * 0.5 ) * scale;
			ctx.fillStyle = rgb( colours.lamps[ index % 3 ], 0.12 * light.spots * shine );
			ctx.beginPath();
			ctx.arc( Math.cos( angle ) * distance, Math.sin( angle ) * distance, 0.006 * scale * ( 1 + distance / scale ), 0, Math.PI * 2 );
			ctx.fill();
		}
	}
	ctx.globalCompositeOperation = 'source-over';
}

/**
 * The whole picture on a 2D canvas: the chain from the top middle, the ball on its end tipped by tilt, its glow and light.
 *
 * @param {CanvasRenderingContext2D} ctx the ball's own canvas
 * @param {object} scene width, height (px), zoom, chainX and chainY (the chain's points, as DiscoBall.js has them),
 *   tilt, turn, shine (0 to 1), rows, party, light {glow, beams, spots}, colours {lamps, mirror, gap, glow, chain, anchor}
 */
export function drawFlatBall( ctx, scene ) {
	const { width, height, zoom, chainX, chainY, tilt } = scene;
	const scale = width / zoom; // px per width the ball and chain are measured in
	const toPx = ( x, y ) => [ ( ( x - 0.5 ) / zoom + 0.5 ) * width, y / zoom * width ];
	ctx.clearRect( 0, 0, width, height );
	const points = Array.from( chainY, ( y, index ) => toPx( 0.5 + chainX[ index ], y ) );
	const anchor = points.at( -1 );
	const radius = R * scale;
	ctx.save();
	ctx.translate( anchor[ 0 ] + Math.sin( tilt ) * radius, anchor[ 1 ] + Math.cos( tilt ) * radius );
	ctx.rotate( -tilt );
	drawGlow( ctx, radius, scale, scene );
	if ( ! scene.party ) {
		drawLight( ctx, radius, scale, scene ); // the beams behind the chain and the ball
	}
	ctx.restore();
	drawChain( ctx, points, scale, scene.colours );
	ctx.save();
	ctx.translate( anchor[ 0 ] + Math.sin( tilt ) * radius, anchor[ 1 ] + Math.cos( tilt ) * radius );
	ctx.rotate( -tilt );
	drawAnchor( ctx, scale, scene.colours );
	drawMirrors( ctx, radius, scene );
	if ( scene.party ) {
		drawLight( ctx, radius, scale, scene ); // the rays start on the ball, over it
	}
	ctx.restore();
}
