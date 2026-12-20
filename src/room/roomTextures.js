// The pictures of the hall of roulettes, drawn once on one canvas (the atlas, see ATLAS in roomGeometry.js): for
// every table the betting layout its terminals show and the sign with its name.
import { ATLAS } from './roomGeometry.js';
import { TABLES } from './roomData.js';
import { layoutCells } from './roomWheel.js';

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
		drawLayout( context, order, moved( ATLAS.layout ) );
		drawSign( context, table.name, moved( ATLAS.sign ) );
	}
	return canvas;
}
