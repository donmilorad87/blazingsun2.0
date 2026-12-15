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
 * The moon's dark part as an SVG path on a disc of radius 1 around 0,0, with the moon's north up: half the rim,
 * and back along the edge of the light (half an ellipse). How it is turned in the sky of a place: moonTilt().
 */
export function moonShadowPath( phase ) {
	const waxing = phase <= 0.5;
	const gibbous = Math.cos( 2 * Math.PI * phase ) < 0;
	const edge = Math.abs( Math.cos( 2 * Math.PI * phase ) ).toFixed( 3 );
	return `M0 -1A1 1 0 0 ${ waxing ? 0 : 1 } 0 1A${ edge } 1 0 0 ${ gibbous === waxing ? 1 : 0 } 0 -1Z`;
}

const RAD = Math.PI / 180;
const J2000_MS = Date.UTC( 2000, 0, 1, 12 );

/** Ecliptic longitude and latitude (rad) to right ascension and declination, `days` after J2000. */
function equatorial( days, longitude, latitude ) {
	const tilted = ( 23.439 - ( 0.0000004 * days ) ) * RAD; // the ecliptic against the equator
	return {
		ra: Math.atan2( ( Math.sin( longitude ) * Math.cos( tilted ) ) - ( Math.tan( latitude ) * Math.sin( tilted ) ), Math.cos( longitude ) ),
		dec: Math.asin( ( Math.sin( latitude ) * Math.cos( tilted ) ) + ( Math.cos( latitude ) * Math.sin( tilted ) * Math.sin( longitude ) ) ),
	};
}

/** Where the sun is, `days` after J2000 (Astronomical Almanac, low precision: a hundredth of a degree). */
function sunPlace( days ) {
	const anomaly = ( 357.528 + ( 0.9856003 * days ) ) * RAD;
	return equatorial( days, ( 280.46 + ( 0.9856474 * days ) + ( 1.915 * Math.sin( anomaly ) ) + ( 0.02 * Math.sin( 2 * anomaly ) ) ) * RAD, 0 );
}

/** The sidereal time of a place (rad): which part of the sky is over its meridian. */
const siderealTime = ( days, lon ) => ( 280.46061837 + ( 360.98564736629 * days ) + lon ) * RAD;

const isPlace = ( lat, lon ) => Number.isFinite( lat ) && Number.isFinite( lon ) && Math.abs( lat ) <= 90 && Math.abs( lon ) <= 180;

/**
 * Whether it is day: at a known place, the sun is up there (its upper rim over the horizon, with the air's
 * bending of light: -0.83°); without one, by the clock of the visitor's own device, from 6 to 18 o'clock.
 *
 * @param {Date}        date
 * @param {number|null} lat  degrees north, or anything else for "no place"
 * @param {number|null} lon  degrees east
 */
export function isDaytime( date, lat = null, lon = null ) {
	if ( lat === null || lon === null || ! isPlace( lat, lon ) ) {
		return date.getHours() >= 6 && date.getHours() < 18;
	}
	const days = ( date.getTime() - J2000_MS ) / 86400000;
	const sun = sunPlace( days );
	const hour = siderealTime( days, lon ) - sun.ra;
	const height = Math.asin( ( Math.sin( lat * RAD ) * Math.sin( sun.dec ) ) + ( Math.cos( lat * RAD ) * Math.cos( sun.dec ) * Math.cos( hour ) ) );
	return height > -0.83 * RAD;
}

/**
 * How the moon stands in the sky of a place: the angle, in degrees clockwise (-180…180], by which the north-up
 * picture of moonShadowPath() is turned so that its lit side is where it is seen from there now. Near the equator
 * the moon lies on its back, in the southern hemisphere it is upside down, and everywhere it turns through the night.
 *
 * The moon's place comes from a short series (Astronomical Almanac, low precision: about a degree),
 * the angles from Meeus, Astronomical Algorithms, ch. 14 (parallactic angle) and 48 (bright limb).
 *
 * @param {Date}   date
 * @param {number} lat  degrees north
 * @param {number} lon  degrees east
 * @return {number} 0 for a place that is none
 */
export function moonTilt( date, lat, lon ) {
	if ( ! isPlace( lat, lon ) ) {
		return 0;
	}
	const days = ( date.getTime() - J2000_MS ) / 86400000;
	const sun = sunPlace( days );
	const moon = equatorial(
		days,
		( 218.316 + ( 13.176396 * days ) + ( 6.289 * Math.sin( ( 134.963 + ( 13.064993 * days ) ) * RAD ) ) ) * RAD,
		5.128 * Math.sin( ( 93.272 + ( 13.22935 * days ) ) * RAD ) * RAD,
	);
	// Where the lit side points, from celestial north through east…
	const limb = Math.atan2( Math.cos( sun.dec ) * Math.sin( sun.ra - moon.ra ), ( Math.sin( sun.dec ) * Math.cos( moon.dec ) ) - ( Math.cos( sun.dec ) * Math.sin( moon.dec ) * Math.cos( sun.ra - moon.ra ) ) );
	// …and where celestial north is from straight up, at the moon, for this place and hour.
	const latitude = Math.min( 89.9, Math.max( -89.9, lat ) ) * RAD; // at a pole itself there is no "up" to turn against
	const hour = siderealTime( days, lon ) - moon.ra;
	const north = Math.atan2( Math.sin( hour ), ( Math.tan( latitude ) * Math.cos( moon.dec ) ) - ( Math.sin( moon.dec ) * Math.cos( hour ) ) );
	// In the picture the lit side is on the right while the moon grows (270° from up, counter-clockwise) and on the
	// left while it shrinks (90°); in the sky it is at limb - north.
	const drawn = moonPhase( date ) <= 0.5 ? 270 : 90;
	const turn = ( ( ( drawn - ( ( limb - north ) / RAD ) ) % 360 ) + 360 ) % 360;
	return turn > 180 ? turn - 360 : turn;
}
