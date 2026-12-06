// Where the pips of 0…9 sit on a 3 × 3 grid (cells counted row by row).
const SMALL = [ '', '4', '08', '048', '0268', '02468', '023568', '0234568', '01235678', '012345678' ];

/**
 * The grid of one half of a domino: 3 × 3 up to nine pips, 3 × 4 up to twelve, 4 × 4 up to sixteen.
 * The larger grids are full except for cells in the middle.
 *
 * @param {number} value 0…16
 * @returns {{ columns: number, cells: boolean[] }} cells row by row, true where a pip is
 */
export function pipLayout( value ) {
	if ( ! Number.isInteger( value ) || value < 0 || value > 16 ) {
		throw new RangeError( `A domino half has 0 to 16 pips, not ${ value }` );
	}
	if ( value <= 9 ) {
		return { columns: 3, cells: Array.from( { length: 9 }, ( _, cell ) => SMALL[ value ].includes( String( cell ) ) ) };
	}
	const [ columns, total, holes ] = value <= 12 ? [ 3, 12, [ 4, 7 ] ] : [ 4, 16, [ 5, 10, 6 ] ];
	const empty = holes.slice( 0, total - value );
	return { columns, cells: Array.from( { length: total }, ( _, cell ) => ! empty.includes( cell ) ) };
}

/**
 * One domino as an element; the pips are drawn by src/scss/dominoes.scss, coloured by their number.
 *
 * @param {number[]|null} tile [ first, second ] as it lies, or null for a domino seen from the back
 * @param {boolean} upright standing (in a hand) instead of lying (on the table)
 */
export function dominoElement( tile, upright = false ) {
	const domino = Object.assign( document.createElement( 'span' ), { className: 'domino' } );
	domino.classList.toggle( 'domino--upright', upright );
	if ( ! tile ) {
		domino.classList.add( 'domino--back' );
		domino.setAttribute( 'aria-hidden', 'true' );
		return domino;
	}
	domino.setAttribute( 'role', 'img' );
	domino.setAttribute( 'aria-label', `${ tile[ 0 ] }–${ tile[ 1 ] }` );
	for ( const value of tile ) {
		const { columns, cells } = pipLayout( value );
		const half = Object.assign( document.createElement( 'span' ), { className: 'domino__half' } );
		half.dataset.value = String( value );
		half.dataset.columns = String( columns );
		half.append( ...cells.map( ( on ) => Object.assign( document.createElement( 'i' ), { className: on ? 'is-on' : '' } ) ) );
		domino.append( half );
	}
	return domino;
}
