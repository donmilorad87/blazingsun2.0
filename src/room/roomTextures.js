// The pictures of the hall of roulettes, drawn once on one canvas (the atlas, see ATLAS in roomGeometry.js): for
// every table the betting layout its terminals show and the sign with its name, and the pictures of the props.
import { ATLAS, COVES } from './roomGeometry.js';
import { PROP_PICTURES } from './roomProps.js';
import { TABLES } from './roomData.js';
import { layoutCells } from './roomWheel.js';
import { ROOM_TONES } from './roomRooms.js';

const COLOURS = { red: '#b3122a', black: '#141414', green: '#0b7a2c', felt: '#0d4f1c' };
const GOLD = '#e2b64f';
const SERIF = 'Georgia, "Times New Roman", serif';

/** The betting layout of a terminal: the fields of layoutCells() on green felt in a gold frame. */
function drawLayout( context, order, [ x, y, width, height ] ) {
	const margin = Math.round( height * 0.06 );
	const [ left, top, wide, high ] = [ x + margin, y + margin, width - 2 * margin, height - 2 * margin ];
	context.fillStyle = '#062a10';
	context.fillRect( x, y, width, height );
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.lineWidth = Math.max( 2, height * 0.008 );
	context.strokeStyle = GOLD;
	for ( const cell of layoutCells( order ) ) {
		const [ cx, cy, cw, ch ] = [ left + cell.x * wide, top + cell.y * high, cell.w * wide, cell.h * high ];
		context.fillStyle = COLOURS[ cell.colour ];
		context.fillRect( cx, cy, cw, ch );
		context.strokeRect( cx, cy, cw, ch );
		context.fillStyle = '#fff';
		context.font = `700 ${ Math.round( Math.min( ch * 0.5, cw * 1.35 / cell.label.length ) ) }px ${ SERIF }`;
		context.fillText( cell.label, cx + cw / 2, cy + ch / 2 );
	}
	context.lineWidth = Math.max( 3, height * 0.014 );
	context.strokeRect( left, top, wide, high );
}

/** The sign over a table: its name in gold on dark red, in a gold frame. */
function drawSign( context, name, [ x, y, width, height ] ) {
	const ground = context.createLinearGradient( 0, y, 0, y + height );
	ground.addColorStop( 0, '#5a0d16' );
	ground.addColorStop( 1, '#2a0508' );
	context.fillStyle = ground;
	context.fillRect( x, y, width, height );
	context.strokeStyle = GOLD;
	context.lineWidth = height * 0.05;
	context.strokeRect( x + height * 0.09, y + height * 0.09, width - height * 0.18, height - height * 0.18 );
	context.fillStyle = '#ffe9a8';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	let size = height * 0.46;
	context.font = `700 ${ size }px ${ SERIF }`;
	// A long name is set smaller, to stay inside the frame.
	size *= Math.min( 1, ( width - height * 0.6 ) / context.measureText( name.toUpperCase() ).width );
	context.font = `700 ${ Math.floor( size ) }px ${ SERIF }`;
	context.fillText( name.toUpperCase(), x + width / 2, y + height / 2 + size * 0.04 );
}

/** A gold frame inside a rectangle. */
function goldFrame( context, [ x, y, width, height ], inset, line ) {
	context.strokeStyle = GOLD;
	context.lineWidth = line;
	context.strokeRect( x + inset, y + inset, width - 2 * inset, height - 2 * inset );
}

/** Text in a box, set smaller where it would not fit `width`. */
function fitted( context, text, x, y, width, size, weight = 700 ) {
	context.font = `${ weight } ${ size }px ${ SERIF }`;
	const scaled = Math.floor( size * Math.min( 1, width / context.measureText( text ).width ) );
	context.font = `${ weight } ${ scaled }px ${ SERIF }`;
	context.fillText( text, x, y );
}

/** The tombola's board: the numbers 1 to 90 in ivory on deep red, some already drawn lit in gold. */
function drawNumbers( context, [ x, y, width, height ] ) {
	const ground = context.createLinearGradient( 0, y, 0, y + height );
	ground.addColorStop( 0, '#3a0610' );
	ground.addColorStop( 1, '#180206' );
	context.fillStyle = ground;
	context.fillRect( x, y, width, height );
	goldFrame( context, [ x, y, width, height ], 5, 4 );
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.fillStyle = GOLD;
	fitted( context, 'TOMBOLA', x + width / 2, y + 26, width - 40, 30 );
	const [ left, upper, cell, row ] = [ x + 16, y + 50, ( width - 32 ) / 10, ( height - 62 ) / 9 ];
	for ( let number = 1; number <= 90; number++ ) {
		const [ column, line ] = [ ( number - 1 ) % 10, Math.floor( ( number - 1 ) / 10 ) ];
		const [ cx, cy ] = [ left + ( column + 0.5 ) * cell, upper + ( line + 0.5 ) * row ];
		const drawn = number % 7 === 3 || number % 11 === 5;
		if ( drawn ) {
			context.fillStyle = GOLD;
			context.beginPath();
			context.arc( cx, cy, row * 0.46, 0, Math.PI * 2 );
			context.fill();
		}
		context.fillStyle = drawn ? '#2a0508' : '#f4e6c4';
		context.font = `700 ${ Math.round( row * 0.6 ) }px ${ SERIF }`;
		context.fillText( String( number ), cx, cy + 1 );
	}
}

/** A match on the televisions: a striped pitch with its lines and the score over it. */
function drawScoreboard( context, [ x, y, width, height ] ) {
	for ( let stripe = 0; stripe < 10; stripe++ ) {
		context.fillStyle = stripe % 2 ? '#2f8a3a' : '#277a32';
		context.fillRect( x + stripe * width / 10, y, width / 10 + 1, height );
	}
	const [ left, upper, wide, high ] = [ x + 24, y + 58, width - 48, height - 80 ];
	context.strokeStyle = 'rgba(255,255,255,0.85)';
	context.lineWidth = 3;
	context.strokeRect( left, upper, wide, high );
	context.beginPath();
	context.moveTo( left + wide / 2, upper );
	context.lineTo( left + wide / 2, upper + high );
	context.stroke();
	context.beginPath();
	context.arc( left + wide / 2, upper + high / 2, high * 0.2, 0, Math.PI * 2 );
	context.stroke();
	for ( const side of [ 0, 1 ] ) {
		context.strokeRect( side ? left + wide - wide * 0.14 : left, upper + high * 0.22, wide * 0.14, high * 0.56 );
	}
	context.fillStyle = 'rgba(8,8,12,0.88)';
	context.fillRect( x + 70, y + 8, width - 140, 40 );
	goldFrame( context, [ x + 70, y + 8, width - 140, 40 ], 2, 2 );
	context.fillStyle = '#fff';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	fitted( context, 'HOME  2 : 1  AWAY    67\'', x + width / 2, y + 29, width - 170, 24 );
}

/** Green felt, a little lighter in its middle. */
function felt( context, [ x, y, width, height ] ) {
	const ground = context.createRadialGradient( x + width / 2, y + height / 2, 10, x + width / 2, y + height / 2, width * 0.6 );
	ground.addColorStop( 0, '#127034' );
	ground.addColorStop( 1, '#08431d' );
	context.fillStyle = ground;
	context.fillRect( x, y, width, height );
	context.textAlign = 'center';
	context.textBaseline = 'middle';
}

/** The blackjack layout: the dealer's straight edge at the top, the arcs, the words and seven betting boxes. */
function drawBlackjack( context, picture ) {
	const [ x, y, width, height ] = picture;
	felt( context, picture );
	const [ cx, rx, ry ] = [ x + width / 2, width / 2, height ];
	context.strokeStyle = GOLD;
	context.lineWidth = 3;
	for ( const scale of [ 0.42, 0.62 ] ) {
		context.beginPath();
		context.ellipse( cx, y, rx * scale, ry * scale, 0, 0, Math.PI );
		context.stroke();
	}
	context.fillStyle = GOLD;
	fitted( context, 'BLACKJACK PAYS 3 TO 2', cx, y + height * 0.2, width * 0.5, 20 );
	context.fillStyle = '#e9dfb8';
	fitted( context, 'Dealer must stand on all 17s', cx, y + height * 0.32, width * 0.55, 13, 400 );
	for ( let seat = 0; seat < 7; seat++ ) {
		const angle = Math.PI * ( 0.13 + 0.74 * seat / 6 );
		context.strokeStyle = GOLD;
		context.lineWidth = 2;
		context.strokeRect( cx + Math.cos( angle ) * rx * 0.8 - 14, y + Math.sin( angle ) * ry * 0.8 - 11, 28, 22 );
	}
}

/**
 * The poker layout, for any poker (no game's community cards): the betting line, nine numbered places where the
 * chairs are (roomProps.js pokerTable: the dealer at +z, the picture's top), the dealer's place and the casino's name.
 */
function drawPoker( context, picture ) {
	const [ x, y, width, height ] = picture;
	const [ cx, cy ] = [ x + width / 2, y + height / 2 ];
	felt( context, picture );
	context.strokeStyle = GOLD;
	context.lineWidth = 3;
	context.beginPath();
	context.ellipse( cx, cy, width * 0.3, height * 0.28, 0, 0, Math.PI * 2 );
	context.stroke();
	context.lineWidth = 2;
	for ( let seat = 0; seat < 9; seat++ ) {
		const angle = Math.PI / 2 + ( seat + 1 ) * Math.PI / 5; // as the chairs; the picture's x and y run against x and z
		const [ px, py ] = [ cx - Math.cos( angle ) * width * 0.4, cy - Math.sin( angle ) * height * 0.37 ];
		context.beginPath();
		context.arc( px, py, 14, 0, Math.PI * 2 );
		context.stroke();
		context.fillStyle = GOLD;
		fitted( context, String( seat + 1 ), px, py + 1, 16, 14 );
	}
	context.fillStyle = '#e9dfb8';
	fitted( context, 'DEALER', cx, y + height * 0.13, width * 0.2, 12, 400 );
	context.fillStyle = GOLD;
	fitted( context, 'BLAZING SUN', cx, cy - 8, width * 0.36, 26 );
	context.fillStyle = '#e9dfb8';
	fitted( context, 'POKER', cx, cy + 18, width * 0.2, 13, 400 );
}

/** The craps layout: the same at both ends (pass line, come, field), the proposition bets in the middle. */
function drawCraps( context, picture ) {
	const [ x, y, width, height ] = picture;
	felt( context, picture );
	for ( const end of [ 1, -1 ] ) {
		context.save();
		context.translate( x + width / 2, y );
		context.scale( end, 1 );
		context.strokeStyle = GOLD;
		context.lineWidth = 2;
		const half = width / 2;
		context.strokeRect( half * 0.32, height * 0.12, half * 0.58, height * 0.22 );
		context.strokeRect( half * 0.32, height * 0.36, half * 0.58, height * 0.26 );
		context.strokeRect( half * 0.32, height * 0.64, half * 0.58, height * 0.22 );
		context.scale( end, 1 ); // the words read the right way round at both ends
		context.fillStyle = '#f4e6c4';
		const middle = end * half * 0.61;
		fitted( context, 'COME', middle, height * 0.23, half * 0.5, 18 );
		fitted( context, 'FIELD  2 · 3 · 4 · 9 · 10 · 11 · 12', middle, height * 0.49, half * 0.54, 14 );
		fitted( context, 'PASS LINE', middle, height * 0.75, half * 0.5, 18 );
		context.restore();
	}
	context.fillStyle = '#7a0c18';
	context.fillRect( x + width * 0.4, y + height * 0.2, width * 0.2, height * 0.6 );
	goldFrame( context, [ x + width * 0.4, y + height * 0.2, width * 0.2, height * 0.6 ], 0, 2 );
	context.fillStyle = GOLD;
	fitted( context, 'ANY SEVEN', x + width / 2, y + height * 0.32, width * 0.17, 13 );
	fitted( context, 'HARDWAYS', x + width / 2, y + height * 0.5, width * 0.17, 13 );
	fitted( context, 'ANY CRAPS', x + width / 2, y + height * 0.68, width * 0.17, 13 );
}

/** A slot machine's reels: three ivory reels of symbols in a gold frame, the red pay line across them. */
function drawReels( context, [ x, y, width, height ] ) {
	context.fillStyle = '#12060a';
	context.fillRect( x, y, width, height );
	const symbols = [ [ '7', '#c8102e' ], [ 'BAR', '#111' ], [ '★', '#d4a017' ], [ '♦', '#1f4fbf' ], [ '♥', '#c8102e' ] ];
	const [ reel, gap, upper, high ] = [ ( width - 64 ) / 3, 16, y + 20, height - 40 ];
	for ( let column = 0; column < 3; column++ ) {
		const left = x + 16 + column * ( reel + gap );
		const shade = context.createLinearGradient( 0, upper, 0, upper + high );
		shade.addColorStop( 0, '#8f877a' );
		shade.addColorStop( 0.5, '#fbf6e8' );
		shade.addColorStop( 1, '#8f877a' );
		context.fillStyle = shade;
		context.fillRect( left, upper, reel, high );
		for ( let row = 0; row < 3; row++ ) {
			const [ text, colour ] = symbols[ ( column * 2 + row ) % symbols.length ];
			context.fillStyle = colour;
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			fitted( context, text, left + reel / 2, upper + ( row + 0.5 ) * high / 3, reel * 0.8, Math.round( high / 3 * 0.7 ) );
		}
	}
	context.fillStyle = 'rgba(220,20,40,0.85)';
	context.fillRect( x + 8, y + height / 2 - 3, width - 16, 6 );
	goldFrame( context, [ x, y, width, height ], 4, 6 );
}

/** A slot machine's topper: JACKPOT in gold on a glowing red. */
function drawTopper( context, [ x, y, width, height ] ) {
	const ground = context.createRadialGradient( x + width / 2, y + height / 2, 10, x + width / 2, y + height / 2, width / 2 );
	ground.addColorStop( 0, '#ff3a3a' );
	ground.addColorStop( 1, '#5a0010' );
	context.fillStyle = ground;
	context.fillRect( x, y, width, height );
	goldFrame( context, [ x, y, width, height ], 4, 5 );
	context.fillStyle = '#ffe9a8';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	fitted( context, '★ JACKPOT ★', x + width / 2, y + height / 2 + 3, width - 60, Math.round( height * 0.55 ) );
}

/** A leaf from its stalk (left) to its tip (right): green with a pale midrib and veins (`frond`: a palm's leaflets). */
function drawLeaf( context, [ x, y, width, height ], frond ) {
	const ground = context.createLinearGradient( 0, y, 0, y + height );
	ground.addColorStop( 0, '#1d5a1c' );
	ground.addColorStop( 0.5, '#3f8f2e' );
	ground.addColorStop( 1, '#1d5a1c' );
	context.fillStyle = ground;
	context.fillRect( x, y, width, height );
	context.strokeStyle = frond ? '#0d300e' : '#7fbf5a';
	context.lineWidth = frond ? 3 : 1.5;
	for ( let vein = 1; vein < ( frond ? 18 : 9 ); vein++ ) {
		const along = x + vein * width / ( frond ? 18 : 9 );
		for ( const side of [ -1, 1 ] ) {
			context.beginPath();
			context.moveTo( along, y + height / 2 );
			context.lineTo( along + width * 0.08, y + height / 2 + side * height * 0.5 );
			context.stroke();
		}
	}
	context.strokeStyle = '#b8d88a';
	context.lineWidth = 3;
	context.beginPath();
	context.moveTo( x, y + height / 2 );
	context.lineTo( x + width, y + height / 2 );
	context.stroke();
}

/** The pictures of the casino floor's props (roomProps.js), each in its place of the atlas. */
function drawProps( context ) {
	drawNumbers( context, PROP_PICTURES.numbers );
	drawScoreboard( context, PROP_PICTURES.scoreboard );
	drawBlackjack( context, PROP_PICTURES.blackjack );
	drawPoker( context, PROP_PICTURES.poker );
	drawCraps( context, PROP_PICTURES.craps );
	drawReels( context, PROP_PICTURES.reels );
	drawTopper( context, PROP_PICTURES.topper );
	drawLeaf( context, PROP_PICTURES.leaf, false );
	drawLeaf( context, PROP_PICTURES.frond, true );
}

/** How a ceiling's step face is divided, from its foot up: the gold lip, the mahogany, the light (parts of its height). */
const STEP_FACE = Object.freeze( { gold: 0.16, light: 0.24 } );

/** A room's ceiling paint (ROOM_TONES), as dark as `shade`, as a CSS colour. */
const ceilingShade = ( room, shade ) => `rgb(${ ROOM_TONES[ room ].ceiling.slice( 0, 3 ).map( ( value ) => Math.round( Math.min( 1, value * shade ) * 255 ) ).join( ', ' ) })`;

/**
 * The faces of the ceilings' steps, one column a room: a polished gold lip, the room's ceiling wood with a sheen, and the
 * room's light at the top glowing down into the wood. Drawn once: a step's face is one quad that is not lit.
 */
function drawSteps( context, [ x, y, width, height ] ) {
	const column = width / COVES.length;
	COVES.forEach( ( cove, index ) => {
		const [ left, foot ] = [ x + index * column, y + height ];
		const light = `rgb(${ cove.map( ( value ) => Math.round( value * 255 ) ).join( ', ' ) })`;
		const face = context.createLinearGradient( 0, foot, 0, y );
		face.addColorStop( 0, '#8a6420' );
		face.addColorStop( STEP_FACE.gold * 0.5, '#f2cf6e' );
		face.addColorStop( STEP_FACE.gold, '#9a7426' );
		face.addColorStop( STEP_FACE.gold + 0.01, ceilingShade( index, 0.32 ) );
		face.addColorStop( 0.55, ceilingShade( index, 0.56 ) );
		face.addColorStop( 1 - STEP_FACE.light - 0.12, ceilingShade( index, 0.44 ) );
		face.addColorStop( 1 - STEP_FACE.light, light );
		face.addColorStop( 1, '#fff6e0' );
		context.fillStyle = face;
		context.fillRect( left, y, column, height );
	} );
}

/** The recesses of the ceilings: a dark night with small stars, the same every time (a seeded draw). */
function drawStars( context, [ x, y, width, height ] ) {
	context.fillStyle = '#07040a';
	context.fillRect( x, y, width, height );
	let seed = 11;
	const random = () => ( seed = ( seed * 16807 ) % 2147483647 ) / 2147483647;
	for ( let star = 0; star < 420; star++ ) {
		const [ sx, sy, size ] = [ x + 6 + random() * ( width - 12 ), y + 6 + random() * ( height - 12 ), 0.8 + random() * random() * 2.2 ];
		const glow = context.createRadialGradient( sx, sy, 0, sx, sy, size * 2.2 );
		glow.addColorStop( 0, '#fff8e8' );
		glow.addColorStop( 0.35, 'rgba(255, 226, 160, 0.75)' );
		glow.addColorStop( 1, 'rgba(255, 200, 120, 0)' );
		context.fillStyle = glow;
		context.fillRect( sx - size * 2.2, sy - size * 2.2, size * 4.4, size * 4.4 );
	}
}

/**
 * The atlas: a canvas with the pictures of all four tables, of the props and the stars of the ceilings.
 *
 * @param {Object<string, string[]>} wheels wheel name (french, american, triple, mini) => its pockets in order
 * @return {HTMLCanvasElement}
 */
export function drawAtlas( wheels ) {
	const canvas = Object.assign( document.createElement( 'canvas' ), { width: ATLAS.size, height: ATLAS.size } );
	const context = canvas.getContext( '2d' );
	if ( ! context ) {
		throw new Error( 'no 2D canvas for the pictures of the hall' );
	}
	for ( const table of TABLES ) {
		const order = wheels[ table.wheel ];
		if ( ! Array.isArray( order ) || order.length === 0 ) {
			throw new Error( `no wheel for the ${ table.key } table` );
		}
		const strip = table.index * ATLAS.strip;
		const moved = ( [ x, y, width, height ] ) => [ x, y + strip, width, height ];
		drawLayout( context, order, moved( ATLAS.layout ) );
		drawSign( context, table.name, moved( ATLAS.sign ) );
	}
	drawProps( context );
	drawStars( context, ATLAS.stars );
	drawSteps( context, ATLAS.steps );
	return canvas;
}
