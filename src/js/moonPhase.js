// The moon's phase from the date alone: its cycle is steady enough (within about half a day) that no service has
// to be asked. Counted from a known new moon, in mean synodic months.
const NEW_MOON_MS = Date.UTC( 2000, 0, 6, 18, 14 );
const SYNODIC_MONTH_MS = 29.530588853 * 24 * 60 * 60 * 1000;

/**
 * @param {Date} date
 * @return {number} 0 new moon, 0.25 first quarter, 0.5 full moon, 0.75 last quarter (up to 1)
 */
export function moonPhase( date ) {
	const months = ( date.getTime() - NEW_MOON_MS ) / SYNODIC_MONTH_MS;
	return months - Math.floor( months );
}

/** The lit share of the disc, 0 to 1. */
export function moonLit( phase ) {
	return ( 1 - Math.cos( 2 * Math.PI * phase ) ) / 2;
}

/**
 * The moon's dark part as an SVG path on a disc of radius 1 around 0,0, as seen from the northern hemisphere: half
 * the rim, and back along the edge of the light (half an ellipse).
 *
 * shortcut: the southern hemisphere sees it mirrored, upgrade if the visitor's latitude is ever known.
 */
export function moonShadowPath( phase ) {
	const waxing = phase <= 0.5;
	const gibbous = Math.cos( 2 * Math.PI * phase ) < 0;
	const edge = Math.abs( Math.cos( 2 * Math.PI * phase ) ).toFixed( 3 );
	return `M0 -1A1 1 0 0 ${ waxing ? 0 : 1 } 0 1A${ edge } 1 0 0 ${ gibbous === waxing ? 1 : 0 } 0 -1Z`;
}
