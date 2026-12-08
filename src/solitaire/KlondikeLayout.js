/**
 * How far the deepest column fans out, in steps: each card under the top one counts 1 when face up and 0.5 when face
 * down (the CSS shows face-down cards half as much). On phones the table spreads its height over this many steps.
 */
export function columnDepth( tableau ) {
	return Math.max( 0, ...tableau.map( ( column ) => column.slice( 0, -1 ).reduce( ( steps, card ) => steps + ( card.up ? 1 : 0.5 ), 0 ) ) );
}
