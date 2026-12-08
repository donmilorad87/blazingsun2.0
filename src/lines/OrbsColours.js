import { COLOURS } from './OrbsGame.js';

/** The orbs' default colours, 1 to 7; the player can pick others in the options. */
export const DEFAULT_COLOURS = [ '#ffb020', '#ff4f87', '#9b6bff', '#2fa8ff', '#19c98a', '#b8e03a', '#eef1f7' ];

const HEX = /^#[0-9a-f]{6}$/i;

/** The colours saved as JSON text, each one checked; anything missing or broken falls back to its default. */
export function parseColours( text ) {
	let saved = null;
	try {
		saved = text === null ? null : JSON.parse( text );
	} catch ( error ) {
		console.warn( '[Lines] the saved colours are unreadable, using the defaults', error );
	}
	const list = Array.isArray( saved ) ? saved : [];
	return Array.from( { length: COLOURS }, ( _, index ) => ( HEX.test( list[ index ] ) ? list[ index ].toLowerCase() : DEFAULT_COLOURS[ index ] ) );
}
