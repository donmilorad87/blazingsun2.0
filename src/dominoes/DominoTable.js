/**
 * The table of the dominoes game as a grid of cells, as the server keeps it (server/src/Dominoes/DominoGame.php):
 * a domino lies with its low number on (x, y) and its high number one cell further in direction `dir`.
 */

/** dir => the step from a domino's low number to its high one: right, down, left, up. */
export const STEPS = [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ] ];

/** The line of dominoes may turn only after this many dominoes in a row lie straight; DominoGame.php has the same. */
export const STRAIGHT_BEFORE_TURN = 3;

/** The two cells of a domino: [ cell of the low number, cell of the high number ]. */
export function cellsOf( x, y, dir ) {
	return [ [ x, y ], [ x + STEPS[ dir ][ 0 ], y + STEPS[ dir ][ 1 ] ] ];
}

/**
 * How to draw a domino that lies on the table: its top left cell, whether it stands, and its numbers from the
 * left (or from the top).
 *
 * @param {{ tile: number[], x: number, y: number, dir: number }} placed
 */
export function lying( { tile, x, y, dir } ) {
	const [ , high ] = cellsOf( x, y, dir );
	return { x: Math.min( x, high[ 0 ] ), y: Math.min( y, high[ 1 ] ), upright: dir % 2 === 1, values: dir < 2 ? tile : [ tile[ 1 ], tile[ 0 ] ] };
}

/**
 * The cell of the low number of a domino held with its middle at (px, py), in cells (fractions allowed).
 *
 * @return {number[]} [ x, y ]
 */
export function cellUnder( px, py, dir ) {
	const upright = dir % 2 === 1;
	const left = upright ? Math.floor( px ) : Math.round( px - 1 );
	const top = upright ? Math.round( py - 1 ) : Math.floor( py );
	// Turned left or up, the low number is the second cell of the domino.
	return dir < 2 ? [ left, top ] : [ left + ( upright ? 0 : 1 ), top + ( upright ? 1 : 0 ) ];
}

/**
 * How a domino may lie at an open end, as the server has it (DominoGame::ways): dominoes lie in two rows, never one
 * after another. The matching number goes beside the end, in the other row (sx, sy; either side while 0, 0), and
 * the domino goes on in the direction of the line (dx, dy), half a domino further. After STRAIGHT_BEFORE_TURN
 * dominoes in a row (`run`), once the side of the second row is known, it may also stand just after the end, across
 * into that row: that turns the line towards that side, and the line stays two rows wide.
 *
 * @return {number[][][]} [ step from the end's cell to the matching number, step from there to the other number ]
 */
function ways( end ) {
	const sides = end.sx || end.sy ? [ [ end.sx, end.sy ] ] : [ [ -end.dy, end.dx ], [ end.dy, -end.dx ] ];
	const turn = end.run >= STRAIGHT_BEFORE_TURN && ( end.sx || end.sy ) ? [ [ [ end.dx, end.dy ], [ end.sx, end.sy ] ] ] : [];
	return [ ...sides.map( ( side ) => [ side, [ end.dx, end.dy ] ] ), ...turn ];
}

/**
 * Whether a domino may be laid there: on free cells of the table and, unless it is the first one, with one of its
 * numbers at an open end that shows the same number, in one of the ways a domino may lie there. The server checks
 * this again (and that room is left).
 *
 * @param {{ table: object[], ends: { value: number, x: number, y: number, dx: number, dy: number, sx: number, sy: number, run: number }[], cols: number, rows: number }} round
 * @param {number[]} tile [ low, high ]
 */
export function fits( round, tile, x, y, dir ) {
	const cells = cellsOf( x, y, dir );
	const taken = new Set( round.table.flatMap( ( placed ) => cellsOf( placed.x, placed.y, placed.dir ) ).map( String ) );
	if ( cells.some( ( [ cx, cy ] ) => cx < 0 || cy < 0 || cx >= round.cols || cy >= round.rows || taken.has( `${ cx },${ cy }` ) ) ) {
		return false;
	}
	return round.table.length === 0 || round.ends.some( ( end ) => cells.some( ( [ cx, cy ], half ) => {
		const way = String( [ cx - end.x, cy - end.y, cells[ 1 - half ][ 0 ] - cx, cells[ 1 - half ][ 1 ] - cy ] );
		return tile[ half ] === end.value && ways( end ).some( ( allowed ) => String( allowed ) === way );
	} ) );
}

/** How near (in cells) a dragged domino must come to a place where it fits to be drawn to it. */
export const SNAP_CELLS = 3.5;

/**
 * Every place where this domino may be laid on a table that already has dominoes.
 *
 * @param {object} round as for fits()
 * @param {number[]} tile [ low, high ]
 * @return {{ x: number, y: number, dir: number, end: number, straight: boolean }[]} end: the open end it joins;
 *   straight: it goes on in the direction of the line (the others turn it)
 */
export function placements( round, tile ) {
	const found = new Map();
	round.ends.forEach( ( end, index ) => {
		for ( const [ mx, my ] of STEPS.map( ( [ dx, dy ] ) => [ end.x + dx, end.y + dy ] ) ) {
			for ( const [ dx, dy ] of STEPS ) {
				for ( const half of [ 0, 1 ].filter( ( side ) => tile[ side ] === end.value ) ) {
					// The matching number lies next to the end; the low number is the one the domino is placed by.
					const [ x, y ] = half === 0 ? [ mx, my ] : [ mx + dx, my + dy ];
					const dir = STEPS.findIndex( ( step ) => step[ 0 ] === ( half === 0 ? dx : -dx ) && step[ 1 ] === ( half === 0 ? dy : -dy ) );
					const cells = cellsOf( x, y, dir ).map( String ).sort().join( ' ' );
					// A double lies on the same two cells either way round: once is enough.
					if ( ! found.has( cells ) && fits( round, tile, x, y, dir ) ) {
						found.set( cells, { x, y, dir, end: index, straight: dx === end.dx && dy === end.dy } );
					}
				}
			}
		}
	} );
	return [ ...found.values() ];
}

/**
 * Where a domino held with its middle at (px, py) is drawn to: the nearest of its places, with the other places
 * at the same end. Turning the domino in the air (`turns` times) steps through the places of that end instead,
 * the straight ones first.
 *
 * @param {{ x: number, y: number, dir: number, end: number, straight: boolean }[]} places from placements()
 * @return {{ place: object, others: object[] }|null} null: too far from every place
 */
export function snap( places, px, py, turns = 0 ) {
	const distance = ( place ) => {
		const drawn = lying( { tile: [ 0, 0 ], ...place } );
		return Math.hypot( drawn.x + ( drawn.upright ? 0.5 : 1 ) - px, drawn.y + ( drawn.upright ? 1 : 0.5 ) - py );
	};
	const near = places.map( ( place ) => ( { place, far: distance( place ) } ) ).sort( ( a, b ) => a.far - b.far );
	if ( ! near.length || near[ 0 ].far > SNAP_CELLS ) {
		return null;
	}
	const atEnd = near.filter( ( { place } ) => place.end === near[ 0 ].place.end ).map( ( { place } ) => place );
	const stepped = [ ...atEnd ].sort( ( a, b ) => Number( b.straight ) - Number( a.straight ) );
	const place = turns ? stepped[ turns % stepped.length ] : atEnd[ 0 ];
	return { place, others: atEnd.filter( ( other ) => other !== place ) };
}

/**
 * The table is shown tilted back in perspective (CSS: perspective on its parent, rotateX on the table, both around
 * the table's middle). This is the way back: from a point on the screen to the point of the flat table that is
 * drawn there. Both points are measured from the middle of the table, in pixels.
 *
 * @param {number} tilt how far the table leans back, in radians
 * @param {number} distance of the viewer (the CSS perspective), in pixels
 * @return {number[]} [ x, y ] on the table
 */
export function untilt( screenX, screenY, tilt, distance ) {
	// Forward: a point (x, y) of the table is drawn at (x, y · cos) · distance / ( distance − y · sin ).
	const y = screenY * distance / ( distance * Math.cos( tilt ) + screenY * Math.sin( tilt ) );
	return [ screenX * ( distance - y * Math.sin( tilt ) ) / distance, y ];
}
