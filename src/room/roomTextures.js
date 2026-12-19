// The pictures of the hall of roulettes, drawn once on one canvas (the atlas, see ATLAS in roomGeometry.js): for
// every table its wheel seen from above, the betting layout its terminals show, and the sign with its name.
import { ATLAS } from './roomGeometry.js';
import { TABLES } from './roomData.js';
import { layoutCells, pocketColour } from './roomWheel.js';

const TURN = Math.PI * 2;
const COLOURS = { red: '#b3122a', black: '#141414', green: '#0b7a2c', felt: '#0d4f1c' };
const GOLD = '#e2b64f';
const SERIF = 'Georgia, "Times New Roman", serif';

/** The wheel from above: radius 1 (half the picture) is where the game's wheel ends, as the turned shape expects. */
function drawWheel( context, order, wheel, [ x, y, size ] ) {
	const radius = size / 2;
	const step = TURN / order.length;
	context.save();
	context.translate( x + radius, y + radius );
	context.fillStyle = '#3a1c0c';
	context.fillRect( -radius, -radius, size, size );
	order.forEach( ( number, index ) => {
		// The band of the numbers and, inside it, the pocket: one colour, the pocket a little darker.
		for ( const [ outer, inner, shade ] of [ [ 0.86, 0.652, 1 ], [ 0.652, 0.5, 0.72 ] ] ) {
			context.beginPath();
			context.arc( 0, 0, outer * radius, ( index - 0.5 ) * step, ( index + 0.5 ) * step );
			context.arc( 0, 0, inner * radius, ( index + 0.5 ) * step, ( index - 0.5 ) * step, true );
			context.closePath();
			context.fillStyle = COLOURS[ pocketColour( number, wheel ) ];
			context.globalAlpha = shade;
			context.fill();
			context.globalAlpha = 1;
		}
		context.save();
		context.rotate( index * step );
		context.strokeStyle = GOLD;
		context.lineWidth = Math.max( 1, radius * 0.008 );
		context.beginPath();
		context.moveTo( Math.cos( step / 2 ) * radius * 0.5, Math.sin( step / 2 ) * radius * 0.5 );
		context.lineTo( Math.cos( step / 2 ) * radius * 0.86, Math.sin( step / 2 ) * radius * 0.86 );
		context.stroke();
		// The number reads from outside the wheel.
		context.translate( radius * 0.755, 0 );
		context.rotate( Math.PI / 2 );
		context.fillStyle = '#fff';
		context.font = `700 ${ Math.round( radius * Math.min( 0.085, 1.9 / order.length ) * ( number.length > 2 ? 0.8 : 1 ) ) }px ${ SERIF }`;
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.fillText( number, 0, 0 );
		context.restore();
	} );
	// The cone in the middle, of lighter wood, and the gold circles between the parts.
	const cone = context.createRadialGradient( 0, 0, 0, 0, 0, radius * 0.5 );
	cone.addColorStop( 0, '#a8672a' );
	cone.addColorStop( 0.6, '#8a4f1e' );
	cone.addColorStop( 1, '#5e3212' );
	context.fillStyle = cone;
	context.beginPath();
	context.arc( 0, 0, radius * 0.5, 0, TURN );
	context.fill();
	context.strokeStyle = GOLD;
	for ( const [ circle, width ] of [ [ 0.5, 0.014 ], [ 0.652, 0.008 ], [ 0.69, 0.006 ], [ 0.3, 0.008 ] ] ) {
		context.lineWidth = radius * width;
		context.beginPath();
		context.arc( 0, 0, radius * circle, 0, TURN );
		context.stroke();
	}
	context.restore();
}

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

/**
 * The atlas: a canvas with the pictures of all four tables.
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
		drawWheel( context, order, table.wheel, moved( ATLAS.wheel ) );
		drawLayout( context, order, moved( ATLAS.layout ) );
		drawSign( context, table.name, moved( ATLAS.sign ) );
	}
	return canvas;
}
