// The forecast as the page shows it: the points of /api/weather grouped into days, and the geometry of the chart.
// No DOM here: tested in tests/unit/WeatherForecast.test.js.

const DESCRIBING_HOUR = 14; // a day is described by its early afternoon
const MAX_TICKS = 6;

/** A point's time in the place itself: a Date whose UTC fields are the local ones there. */
const localDate = ( point, timezoneSeconds ) => new Date( ( point.time + timezoneSeconds ) * 1000 );

/**
 * The days of a forecast, in the time of its place.
 *
 * @param {Array<{time: number, temp: number, description: string, icon: string, rain: number}>} points
 * @param {number} timezoneSeconds the place's offset from UTC
 * @return {Array<{date: string, weekday: number, min: number, max: number, description: string, icon: string, rain: number, points: Array}>}
 */
export function groupDays( points, timezoneSeconds ) {
	const days = new Map();
	for ( const point of points ) {
		const local = localDate( point, timezoneSeconds );
		const date = local.toISOString().slice( 0, 10 );
		const day = days.get( date ) ?? { date, weekday: local.getUTCDay(), points: [] };
		day.points.push( point );
		days.set( date, day );
	}
	return [ ...days.values() ].map( ( day ) => {
		const temps = day.points.map( ( point ) => point.temp );
		const fromAfternoon = ( point ) => Math.abs( localDate( point, timezoneSeconds ).getUTCHours() - DESCRIBING_HOUR );
		const typical = day.points.reduce( ( best, point ) => ( fromAfternoon( point ) < fromAfternoon( best ) ? point : best ) );
		return { ...day, min: Math.min( ...temps ), max: Math.max( ...temps ), description: typical.description, icon: typical.icon, rain: Math.max( ...day.points.map( ( point ) => point.rain ) ) };
	} );
}

/** Whole-degree grid values that hold min…max, at most MAX_TICKS of them. */
function tickValues( min, max ) {
	const low = Math.floor( min );
	const high = Math.max( Math.ceil( max ), low + 1 );
	const step = Math.ceil( ( high - low ) / ( MAX_TICKS - 1 ) );
	const values = [];
	for ( let value = low; value < high + step && values.length < MAX_TICKS; value += step ) {
		values.push( value );
	}
	return values;
}

/**
 * A smooth line through the points, as an SVG path: between two points a curve that never goes above or below both
 * (monotone cubic, Fritsch–Carlson), so it shows no temperature the forecast does not have.
 *
 * @param {Array<{x: number, y: number}>} coords from left to right
 * @return {string} the path's `d`
 */
export function smoothLine( coords ) {
	const round = ( number ) => Math.round( number * 10 ) / 10;
	const slopes = coords.slice( 1 ).map( ( to, index ) => ( to.y - coords[ index ].y ) / ( ( to.x - coords[ index ].x ) || 1 ) );
	// The slope of the line at each point: flat at a peak or a dip, else between the slopes on both sides.
	const tangents = coords.map( ( _, index ) => {
		const [ before, after ] = [ slopes[ index - 1 ], slopes[ index ] ];
		if ( before === undefined || after === undefined ) {
			return before ?? after ?? 0;
		}
		return before * after <= 0 ? 0 : 2 * before * after / ( before + after );
	} );
	return coords.map( ( { x, y }, index ) => {
		if ( index === 0 ) {
			return `M${ x },${ y }`;
		}
		const from = coords[ index - 1 ];
		const third = ( x - from.x ) / 3;
		return `C${ round( from.x + third ) },${ round( from.y + ( tangents[ index - 1 ] * third ) ) } ${ round( x - third ) },${ round( y - ( tangents[ index ] * third ) ) } ${ x },${ y }`;
	} ).join( ' ' );
}

/**
 * Where the temperature line runs in a chart of the given size.
 *
 * @param {Array<{temp: number}>} points
 * @param {{width: number, height: number, left: number, right: number, top: number, bottom: number}} box the size and its paddings
 * @return {{coords: Array<{x: number, y: number}>, line: string, area: string, ticks: Array<{value: number, y: number}>}}
 */
export function chartGeometry( points, { width, height, left, right, top, bottom } ) {
	if ( points.length === 0 ) {
		return { coords: [], line: '', area: '', ticks: [] };
	}
	const values = tickValues( Math.min( ...points.map( ( point ) => point.temp ) ), Math.max( ...points.map( ( point ) => point.temp ) ) );
	const [ low, high ] = [ values[ 0 ], values.at( -1 ) ];
	const floor = height - bottom;
	const round = ( number ) => Math.round( number * 10 ) / 10;
	const yOf = ( temp ) => round( floor - ( ( temp - low ) / ( high - low ) * ( floor - top ) ) );
	const span = width - left - right;
	// A single point stands in the middle.
	const xOf = ( index ) => round( points.length === 1 ? left + ( span / 2 ) : left + ( index / ( points.length - 1 ) * span ) );
	const coords = points.map( ( point, index ) => ( { x: xOf( index ), y: yOf( point.temp ) } ) );
	const line = smoothLine( coords ); // curved between the forecast's points; the points themselves stay `coords`
	return {
		coords,
		line,
		area: `${ line } L${ coords.at( -1 ).x },${ floor } L${ coords[ 0 ].x },${ floor } Z`,
		ticks: values.map( ( value ) => ( { value, y: yOf( value ) } ) ),
	};
}

/**
 * The places a name search found (Open-Meteo's geocoding results), as suggestions: a label to show, unique in the
 * list ("Springfield, US" twice becomes "Springfield, Illinois, US" for the later one), and where the place is.
 *
 * @param {unknown} results
 * @return {Array<{label: string, lat: string, lon: string}>}
 */
export function placeSuggestions( results ) {
	const places = [];
	for ( const result of Array.isArray( results ) ? results : [] ) {
		if ( typeof result?.name !== 'string' || ! Number.isFinite( result.latitude ) || ! Number.isFinite( result.longitude ) ) {
			continue;
		}
		const short = [ result.name, result.country_code ].filter( Boolean ).join( ', ' );
		const taken = places.some( ( place ) => place.label === short );
		const label = taken ? [ result.name, result.admin1, result.country_code ].filter( Boolean ).join( ', ' ) : short;
		if ( ! places.some( ( place ) => place.label === label ) ) {
			places.push( { label, lat: result.latitude.toFixed( 4 ), lon: result.longitude.toFixed( 4 ) } );
		}
	}
	return places;
}

/**
 * The map tile (256 px, Web Mercator) that holds a place, and where in the tile the place is (0…1 from its left
 * and top).
 *
 * @return {{x: number, y: number, fx: number, fy: number}}
 */
export function tileAt( latitude, longitude, zoom ) {
	const count = 2 ** zoom;
	const x = ( longitude + 180 ) / 360 * count;
	const y = ( 1 - ( Math.asinh( Math.tan( latitude * Math.PI / 180 ) ) / Math.PI ) ) / 2 * count;
	return { x: Math.floor( x ), y: Math.floor( y ), fx: x - Math.floor( x ), fy: y - Math.floor( y ) };
}

/**
 * The tiles (256 px) of a map that show in a window around a point of it. `column` and `row` say where a tile
 * lies on the map; `x` and `y` are the tile to ask for: the world goes round sideways (column 64 of 64 is tile 0),
 * and past the poles there is nothing.
 *
 * @param {{centreX: number, centreY: number, zoom: number, width: number, height: number}} view px of the zoom's map
 * @return {Array<{column: number, row: number, x: number, y: number}>}
 */
export function tilesInView( { centreX, centreY, zoom, width, height } ) {
	const TILE = 256;
	const count = 2 ** zoom;
	const tiles = [];
	const lastRow = Math.min( count - 1, Math.floor( ( centreY + ( height / 2 ) ) / TILE ) );
	const lastColumn = Math.floor( ( centreX + ( width / 2 ) ) / TILE );
	for ( let row = Math.max( 0, Math.floor( ( centreY - ( height / 2 ) ) / TILE ) ); row <= lastRow; row++ ) {
		for ( let column = Math.floor( ( centreX - ( width / 2 ) ) / TILE ); column <= lastColumn; column++ ) {
			tiles.push( { column, row, x: ( ( column % count ) + count ) % count, y: row } );
		}
	}
	return tiles;
}

/** Which of the eight winds (0 north, 1 north-east … 7 north-west) blows from a direction in degrees. */
export const compassIndex = ( degrees ) => Math.round( ( ( ( degrees % 360 ) + 360 ) % 360 ) / 45 ) % 8;

/**
 * The worst air index of each day, in the time of the place.
 *
 * @param {Array<{time: number, aqi: number}>} hours
 * @return {Map<string, number>} date (YYYY-MM-DD) => index
 */
export function worstAirByDay( hours, timezoneSeconds ) {
	const days = new Map();
	for ( const hour of hours ) {
		const date = localDate( hour, timezoneSeconds ).toISOString().slice( 0, 10 );
		days.set( date, Math.max( days.get( date ) ?? 0, hour.aqi ) );
	}
	return days;
}

const SKIES = { '01': 'clear', '09': 'rain', 10: 'rain', 11: 'storm', 13: 'snow', 50: 'mist' };

/** The kind of sky of an OpenWeatherMap icon code ("10d"): clear, clouds, rain, storm, snow or mist. */
export const skyOf = ( icon ) => SKIES[ String( icon ).slice( 0, 2 ) ] ?? 'clouds';

/** The index of the point whose x is nearest to the pointer's, or -1 without points. */
export function nearestIndex( coords, x ) {
	let nearest = -1;
	coords.forEach( ( coord, index ) => {
		if ( nearest === -1 || Math.abs( coord.x - x ) < Math.abs( coords[ nearest ].x - x ) ) {
			nearest = index;
		}
	} );
	return nearest;
}
