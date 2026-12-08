/**
 * The chess pieces, drawn for this site: Staunton-like silhouettes on a 100 × 100 grid, the base at the bottom.
 * Each piece is a few filled parts drawn in order (a later part over an earlier one, so their outlines show as
 * the rings of a turned piece) and a few detail lines. The page adds the sprite once and every piece is a <use> of
 * it, filled with the gradient of its side and outlined in the CSS colour of its side (currentColor).
 */

const SVG = 'http://www.w3.org/2000/svg';
// Cropped to the drawings (the grid is 100 × 100), so a piece fills its square.
export const VIEWBOX = '5 3 90 90';

/** The plinth all pieces stand on, and the ring between the plinth and the stem. */
const BASE = 'M17 91 C17 85 20 82 27 81 L73 81 C80 82 83 85 83 91 Z';
const FOOT = 'M25 81 C25 76 30 74 36 74 L64 74 C70 74 75 76 75 81 Z';

function ellipse( cx, cy, rx, ry ) {
	return `M${ cx - rx } ${ cy } A${ rx } ${ ry } 0 1 0 ${ cx + rx } ${ cy } A${ rx } ${ ry } 0 1 0 ${ cx - rx } ${ cy } Z`;
}

/** kind => { parts: filled outlines, back to front; lines: details, stroked only; dots: filled with the outline colour }. */
export const PIECES = {
	p: {
		parts: [
			BASE,
			'M31 81 C34 72 41 64 43 55 L57 55 C59 64 66 72 69 81 Z',
			ellipse( 50, 55, 15, 4.5 ),
			ellipse( 50, 37, 13.5, 13.5 ),
		],
		lines: [],
		dots: [],
	},
	r: {
		parts: [
			BASE,
			FOOT,
			'M32 75 L68 75 L65 40 L35 40 Z',
			'M29 41 L71 41 L71 35 L29 35 Z',
			'M27 36 L73 36 L73 15 L64 15 L64 22 L56 22 L56 15 L44 15 L44 22 L36 22 L36 15 L27 15 Z',
		],
		lines: [ 'M34 50 L66 50', 'M33 63 L67 63' ],
		dots: [],
	},
	n: {
		parts: [
			BASE,
			FOOT,
			// The head, looking left: the back of the neck and the mane, the ears, the brow, the long face, the
			// muzzle and the lip, up under the jaw, then the throat down to the chest.
			'M72 75 C78 60 79 44 73 32 C70 26 67 22 63 19 L62 8 L55 16 L50 9 L47 18 ' +
				'C38 20 31 27 27 35 C24 41 19 48 16 54 C14 59 16 64 21 65 C24 66 27 64 30 62 ' +
				'C33 61 36 61 39 62 C43 60 47 57 50 54 C49 62 38 66 29 75 Z',
		],
		lines: [
			// The mane, along the back of the neck.
			'M63 20 C70 28 73 38 73 48 C73 58 71 66 68 73',
			'M63 27 C66 29 69 29 71 27 M66 36 C69 38 72 38 74 36 M67 45 C70 47 73 47 75 45 M67 54 C70 56 72 56 74 55 M66 63 C68 65 70 65 72 64',
			// The cheek, the nostril's flare and the mouth.
			'M50 54 C53 48 52 41 46 37',
			'M18 60 L25 59',
		],
		dots: [ ellipse( 41, 31, 3, 2.2 ), ellipse( 21, 53, 1.6, 1.6 ) ],
	},
	b: {
		parts: [
			BASE,
			'M32 81 C36 72 41 66 43 59 L57 59 C59 66 64 72 68 81 Z',
			ellipse( 50, 59, 16, 4.5 ),
			'M50 16 C41 24 34 33 34 42 C34 50 41 55 50 55 C59 55 66 50 66 42 C66 33 59 24 50 16 Z',
			ellipse( 50, 12, 5, 5 ),
		],
		lines: [ 'M57 27 L47 41', 'M38 50 C45 52 55 52 62 50' ],
		dots: [],
	},
	q: {
		parts: [
			BASE,
			FOOT,
			'M33 75 C36 64 40 56 41 49 L59 49 C60 56 64 64 67 75 Z',
			'M32 48 L21 25 L36 37 L35 17 L45 34 L50 13 L55 34 L65 17 L64 37 L79 25 L68 48 C60 51 40 51 32 48 Z',
			ellipse( 50, 49, 17, 4.5 ),
			ellipse( 21, 24, 4, 4 ),
			ellipse( 35, 16, 4, 4 ),
			ellipse( 50, 11, 4.5, 4.5 ),
			ellipse( 65, 16, 4, 4 ),
			ellipse( 79, 24, 4, 4 ),
		],
		lines: [ 'M38 62 L62 62' ],
		dots: [],
	},
	k: {
		parts: [
			BASE,
			FOOT,
			'M33 75 C36 64 40 56 41 49 L59 49 C60 56 64 64 67 75 Z',
			'M32 48 C25 40 25 29 35 27 C41 26 46 29 50 35 C54 29 59 26 65 27 C75 29 75 40 68 48 C60 51 40 51 32 48 Z',
			ellipse( 50, 49, 17, 4.5 ),
			'M47 6 L53 6 L53 13 L60 13 L60 19 L53 19 L53 33 L47 33 L47 19 L40 19 L40 13 L47 13 Z',
		],
		lines: [ 'M38 62 L62 62', 'M50 37 L50 46' ],
		dots: [],
	},
};

/** The gradient fill of each side: lit from the upper left, as a turned piece under a lamp. */
const FILLS = {
	w: [ [ 0, '#fffdf6' ], [ 0.45, '#f3e9d2' ], [ 1, '#c4b089' ] ],
	b: [ [ 0, '#646a7c' ], [ 0.4, '#30343f' ], [ 1, '#0d0f14' ] ],
};

export function fillId( colour ) {
	return `chess-fill-${ colour }`;
}

export function symbolId( kind ) {
	return `chess-piece-${ kind }`;
}

function gradient( colour ) {
	const stops = FILLS[ colour ].map( ( [ offset, color ] ) => `<stop offset="${ offset }" stop-color="${ color }"/>` ).join( '' );
	return `<linearGradient id="${ fillId( colour ) }" x1="0" y1="0" x2="1" y2="0.35">${ stops }</linearGradient>`;
}

function symbol( kind ) {
	const { parts, lines, dots } = PIECES[ kind ];
	const paths = ( list ) => list.map( ( d ) => `<path d="${ d }"/>` ).join( '' );
	return `<symbol id="${ symbolId( kind ) }" viewBox="${ VIEWBOX }">` +
		`<g stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">${ paths( parts ) }` +
		`<g fill="none" stroke-width="1.8">${ paths( lines ) }</g></g>` +
		`<g fill="currentColor">${ paths( dots ) }</g></symbol>`;
}

/** The sprite: static markup made from the constants above only, added to the page once. */
export const SPRITE = `<svg class="chess__sprite" xmlns="${ SVG }" aria-hidden="true" focusable="false"><defs>` +
	`${ Object.keys( FILLS ).map( gradient ).join( '' ) }${ Object.keys( PIECES ).map( symbol ).join( '' ) }</defs></svg>`;

/** The drawing of a piece ('N', 'q'), hidden from screen readers: the square's label names it. */
export function pieceSvg( piece ) {
	const kind = piece.toLowerCase();
	const colour = piece === kind ? 'b' : 'w';
	const svg = document.createElementNS( SVG, 'svg' );
	svg.setAttribute( 'viewBox', VIEWBOX );
	svg.setAttribute( 'class', `chess__piece chess__piece--${ colour }` );
	svg.setAttribute( 'aria-hidden', 'true' );
	svg.setAttribute( 'focusable', 'false' );
	const use = document.createElementNS( SVG, 'use' );
	use.setAttribute( 'href', `#${ symbolId( kind ) }` );
	use.setAttribute( 'fill', `url(#${ fillId( colour ) })` );
	svg.append( use );
	return svg;
}
