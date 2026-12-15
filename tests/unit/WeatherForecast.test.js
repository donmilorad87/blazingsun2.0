import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupDays, chartGeometry, skyOf, nearestIndex, placeSuggestions, tileAt, compassIndex, worstAirByDay, smoothLine, tilesInView } from '../../src/weather/forecast.js';
import { textsFor } from '../../src/weather/texts.js';

const HOUR = 3600;
// Wednesday 15 November 2023, 00:00 UTC.
const MIDNIGHT = 1700006400;
const point = ( hours, temp, extra = {} ) => ( { time: MIDNIGHT + ( hours * HOUR ), temp, description: 'clear sky', icon: '01d', pressure: 1017, humidity: 80, wind: 2, rain: 0, ...extra } );

test( 'points are grouped into the days of the place, not of UTC or of the visitor', () => {
	// 22:00 and 23:00 UTC are already Thursday one hour east of UTC.
	const points = [ point( 0, 5 ), point( 12, 11, { description: 'light rain', icon: '10d', rain: 60 } ), point( 22, 7 ), point( 23, 4 ), point( 36, 9 ) ];
	const days = groupDays( points, HOUR );

	assert.deepEqual( days.map( ( day ) => [ day.date, day.weekday, day.points.length ] ), [ [ '2023-11-15', 3, 3 ], [ '2023-11-16', 4, 2 ] ] );
	assert.deepEqual( [ days[ 0 ].min, days[ 0 ].max ], [ 5, 11 ] );
	assert.deepEqual( [ days[ 1 ].min, days[ 1 ].max ], [ 4, 9 ] );
	// A day is described by its point nearest to 14:00 there, and by its wettest chance of rain.
	assert.deepEqual( [ days[ 0 ].description, days[ 0 ].icon, days[ 0 ].rain ], [ 'light rain', '10d', 60 ] );
	assert.deepEqual( groupDays( points, 0 ).map( ( day ) => day.points.length ), [ 4, 1 ] );
	assert.deepEqual( groupDays( [], HOUR ), [] );
} );

test( 'the chart fits every temperature between its padded edges, the warmest on top', () => {
	const points = [ point( 0, -2 ), point( 3, 4 ), point( 6, 10 ) ];
	const chart = chartGeometry( points, { width: 800, height: 300, left: 40, right: 10, top: 20, bottom: 30 } );

	assert.deepEqual( chart.coords.map( ( { x } ) => x ), [ 40, 415, 790 ] );
	assert.equal( chart.coords[ 2 ].y < chart.coords[ 1 ].y && chart.coords[ 1 ].y < chart.coords[ 0 ].y, true );
	assert.equal( chart.coords.every( ( { y } ) => y >= 20 && y <= 270 ), true );
	// A curve from point to point: it starts at the first and every segment ends at the next real one.
	assert.equal( chart.line.startsWith( `M40,${ chart.coords[ 0 ].y } C` ), true );
	assert.deepEqual( chart.line.split( ' C' ).slice( 1 ).map( ( segment ) => segment.split( ' ' ).at( -1 ) ), [ `415,${ chart.coords[ 1 ].y }`, `790,${ chart.coords[ 2 ].y }` ] );
	assert.equal( chart.area, `${ chart.line } L790,270 L40,270 Z` );
	// Whole-degree grid lines that hold the range, with at most six of them.
	assert.equal( chart.ticks.length >= 2 && chart.ticks.length <= 6, true );
	assert.equal( chart.ticks[ 0 ].value <= -2 && chart.ticks.at( -1 ).value >= 10, true );
	assert.equal( chart.ticks.every( ( tick ) => Number.isInteger( tick.value ) ), true );
} );

test( 'a flat or a single-point forecast still draws', () => {
	const flat = chartGeometry( [ point( 0, 7 ), point( 3, 7 ) ], { width: 100, height: 100, left: 0, right: 0, top: 0, bottom: 0 } );
	assert.equal( flat.coords.every( ( { y } ) => Number.isFinite( y ) ), true );
	const single = chartGeometry( [ point( 0, 7 ) ], { width: 100, height: 100, left: 10, right: 10, top: 0, bottom: 0 } );
	assert.deepEqual( [ single.coords.length, single.coords[ 0 ].x ], [ 1, 50 ] );
	assert.deepEqual( chartGeometry( [], { width: 100, height: 100, left: 0, right: 0, top: 0, bottom: 0 } ).coords, [] );
} );

test( 'the sky of a point comes from the icon code, whatever the hour', () => {
	assert.deepEqual( [ '01d', '01n', '02d', '04n', '09d', '10n', '11d', '13d', '50n', '', 'zz' ].map( skyOf ), [ 'clear', 'clear', 'clouds', 'clouds', 'rain', 'rain', 'storm', 'snow', 'mist', 'clouds', 'clouds' ] );
} );

test( 'the pointer picks the nearest point of the chart', () => {
	const coords = [ { x: 0 }, { x: 100 }, { x: 200 } ];
	assert.deepEqual( [ -50, 49, 51, 160, 999 ].map( ( x ) => nearestIndex( coords, x ) ), [ 0, 0, 1, 2, 2 ] );
	assert.equal( nearestIndex( [], 10 ), -1 );
} );

test( 'places found by name become suggestions with a label of their own and their coordinates', () => {
	const results = [
		{ name: 'Springfield', country_code: 'US', admin1: 'Missouri', latitude: 37.21533, longitude: -93.29824 },
		{ name: 'Springfield', country_code: 'US', admin1: 'Illinois', latitude: 39.80172, longitude: -89.64371 },
		{ name: 'Springfield', country_code: 'US', admin1: 'Illinois', latitude: 39.8, longitude: -89.6 },
		{ name: 'Nowhere' },
		{ name: 42, latitude: 1, longitude: 2 },
		null,
	];
	assert.deepEqual( placeSuggestions( results ), [ { label: 'Springfield, US', lat: '37.2153', lon: '-93.2982' }, { label: 'Springfield, Illinois, US', lat: '39.8017', lon: '-89.6437' } ] );
	assert.deepEqual( placeSuggestions( undefined ), [] );
	assert.deepEqual( placeSuggestions( 'x' ), [] );
} );

test( 'a place is found on the map: its tile and where in the tile it is', () => {
	const tile = tileAt( 44.02, 20.46, 6 );
	assert.deepEqual( [ tile.x, tile.y, tile.fx.toFixed( 1 ), tile.fy.toFixed( 1 ) ], [ 35, 23, '0.6', '0.3' ] );
	assert.deepEqual( tileAt( 0, 0, 1 ), { x: 1, y: 1, fx: 0, fy: 0 } );
} );

test( 'the wind is named by the eighth of the compass it blows from', () => {
	assert.deepEqual( [ 0, 22, 23, 90, 225, 338, 360, -45, 720 ].map( compassIndex ), [ 0, 0, 1, 2, 5, 0, 0, 7, 0 ] );
} );

test( 'the air of a day is as bad as its worst hour, in the time of the place', () => {
	const HOUR = 3600;
	const midnight = 1700006400 - HOUR; // 00:00 one hour east of UTC
	const air = worstAirByDay( [ { time: midnight - HOUR, aqi: 4 }, { time: midnight, aqi: 1 }, { time: midnight + HOUR, aqi: 3 }, { time: midnight + ( 2 * HOUR ), aqi: 2 } ], HOUR );
	assert.deepEqual( [ ...air ], [ [ '2023-11-14', 4 ], [ '2023-11-15', 3 ] ] );
	assert.deepEqual( [ ...worstAirByDay( [], 0 ) ], [] );
} );

test( 'the texts follow the language of the page, English for the ones it has no texts in', () => {
	assert.equal( textsFor( 'sr' ).days[ 1 ], 'Ponedeljak' );
	assert.equal( textsFor( 'en' ).days[ 1 ], 'Monday' );
	assert.equal( textsFor( 'de' ), textsFor( 'en' ) );
	assert.deepEqual( Object.keys( textsFor( 'sr' ) ).sort(), Object.keys( textsFor( 'en' ) ).sort() );
	assert.equal( textsFor( 'sr' ).chartTitle( 'Beograd', 'RS' ), 'Temperatura (°C) za narednih 5 dana · Beograd, RS' );
} );

test( 'the smooth line never leaves the range of the two points it runs between', () => {
	// A peak in the middle: the curve is flat there, so it shows nothing warmer than the forecast.
	const line = smoothLine( [ { x: 0, y: 100 }, { x: 30, y: 40 }, { x: 60, y: 40 }, { x: 90, y: 90 } ] );
	const segments = line.split( ' C' ).slice( 1 ).map( ( segment ) => segment.split( ' ' ).map( ( pair ) => Number( pair.split( ',' )[ 1 ] ) ) );
	const ends = [ [ 100, 40 ], [ 40, 40 ], [ 40, 90 ] ];
	segments.forEach( ( ys, index ) => assert.ok( ys.every( ( y ) => y >= Math.min( ...ends[ index ] ) && y <= Math.max( ...ends[ index ] ) ), `segment ${ index }: ${ ys }` ) );
	assert.equal( smoothLine( [ { x: 5, y: 7 } ] ), 'M5,7' );
	assert.equal( smoothLine( [] ), '' );
} );

test( 'the tiles in view go round the world sideways and stop at the poles', () => {
	// Zoom 2: four tiles a side, 1024 px. A window of 512 × 512 around the top left corner of the map.
	const tiles = tilesInView( { centreX: 0, centreY: 100, zoom: 2, width: 512, height: 512 } );
	assert.deepEqual( tiles.map( ( { column, row, x, y } ) => [ column, row, x, y ] ), [ [ -1, 0, 3, 0 ], [ 0, 0, 0, 0 ], [ 1, 0, 1, 0 ], [ -1, 1, 3, 1 ], [ 0, 1, 0, 1 ], [ 1, 1, 1, 1 ] ] );
	// The whole height and more: only the four rows there are.
	assert.deepEqual( [ ...new Set( tilesInView( { centreX: 512, centreY: 512, zoom: 2, width: 100, height: 4000 } ).map( ( tile ) => tile.row ) ) ], [ 0, 1, 2, 3 ] );
} );
