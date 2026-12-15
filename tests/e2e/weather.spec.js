// Vremenska prognoza (/weather/): the forecast where the visitor is, or for a place by its name. The API is
// answered here: the real one asks OpenWeatherMap with a key the tests do not have.
import { test, expect } from '@playwright/test';

const HOUR = 3600;
// Wednesday 15 November 2023, 00:00 in a place one hour east of UTC.
const START = 1700006400 - HOUR;
const forecast = {
	city: 'Gornji Milanovac',
	country: 'RS',
	timezone: HOUR,
	lat: 44.0261,
	lon: 20.4615,
	sunrise: START + ( 7 * HOUR ),
	sunset: START + ( 16 * HOUR ),
	now: { time: START, temp: 8.2, feels: 6.1, description: 'few clouds', icon: '02d', pressure: 1020, humidity: 70, wind: 4, gust: 7.5, direction: 90, clouds: 100, visibility: 9000, rain: 0 },
	air: { aqi: 2, components: { pm2_5: 1.5, pm10: 1.7, no2: 1.8, o3: 68.9, so2: 1.2, co: 149.5, no: 0, nh3: 0.5 }, hours: [ { time: START, aqi: 2 }, { time: START + ( 30 * HOUR ), aqi: 4 } ] },
	points: Array.from( { length: 40 }, ( _, index ) => ( { time: START + ( index * 3 * HOUR ), temp: 4 + ( 6 * Math.sin( index / 8 * Math.PI * 2 ) ), description: index % 8 === 4 ? 'light rain' : 'clear sky', icon: index % 8 === 4 ? '10d' : '01d', pressure: 1017, humidity: 80, feels: 3, wind: 2.5, gust: 5, direction: 225, clouds: 40, visibility: 10000, rain: index % 8 === 4 ? 60 : 0 } ) ),
};

// A 1 × 1 transparent PNG: every map tile in the tests.
const TILE = Buffer.from( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64' );

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	await page.route( 'https://tile.openstreetmap.org/**', ( route ) => route.fulfill( { contentType: 'image/png', body: TILE } ) );
	await page.route( '**/api/weather/map?*', ( route ) => route.fulfill( { contentType: 'image/png', body: TILE } ) );
} );

test( 'the forecast for where the visitor is: asked after the button, drawn as a chart and as days', async ( { page, context } ) => {
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	const asked = [];
	await page.route( '**/api/weather?*', ( route ) => {
		asked.push( new URL( route.request().url() ).search );
		return route.fulfill( { json: forecast } );
	} );
	await context.grantPermissions( [ 'geolocation' ] );
	await context.setGeolocation( { latitude: 44.02441, longitude: 20.46123 } );

	await page.goto( '/products/' );
	await page.locator( 'main' ).getByRole( 'link', { name: 'Vremenska prognoza', exact: true } ).click();
	await expect( page ).toHaveURL( /\/weather\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Weather forecast' );
	// Nothing is asked before the visitor chooses.
	await expect( page.locator( '[data-forecast]' ) ).toBeHidden();
	expect( asked ).toEqual( [] );

	await page.getByRole( 'button', { name: 'Use my location' } ).click();
	await expect( page.getByRole( 'heading', { name: 'Temperature (°C) for the next 5 days · Gornji Milanovac, RS' } ) ).toBeVisible();
	expect( asked ).toEqual( [ '?lat=44.0244&lon=20.4612&lang=en' ] );

	// The chart: a line through all 40 points, a name under each of the five days.
	const chart = page.locator( '[data-chart]' );
	expect( await chart.locator( '.weather__line' ).getAttribute( 'd' ) ).toMatch( /^M44,[\d.]+( C[\d., ]+){39}$/ ); // a smooth line through the 40 points
	await expect( chart.locator( 'text' ).filter( { hasText: /day$/ } ) ).toHaveText( [ 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' ] );
	// The days, with the same numbers as text.
	const days = page.locator( '.weather__day' );
	await expect( days ).toHaveCount( 5 );
	await expect( days.first() ).toContainText( 'Wednesday' );
	await expect( days.first() ).toContainText( '10°' );
	await expect( days.first() ).toContainText( 'rain 60%' );
	await expect( days ).toContainText( [ 'air: fair', 'air: poor', '', '', '' ] ); // each day's worst hour, for the days the air is forecast
	expect( new Set( await days.evaluateAll( ( all ) => all.map( ( day ) => Math.round( day.getBoundingClientRect().top ) ) ) ).size ).toBe( 1 );
	// The hour under the pointer is read out below the chart, without moving the page.
	const top = () => page.locator( '.weather__days' ).evaluate( ( days ) => days.getBoundingClientRect().top + window.scrollY );
	const before = await top();
	await chart.hover(); // its middle: the third day
	await expect( page.locator( '[data-readout]' ) ).toContainText( /^(Fri|Thurs)day \d\d:00 · -?\d+\.\d °C · / );
	await expect( chart.locator( '[data-dot]' ) ).toBeVisible();
	expect( await top() ).toBe( before );
	await expect( page.locator( '[data-readout]' ) ).toContainText( ' · feels like 3° · ' );
	await expect( page.locator( '[data-readout]' ) ).toContainText( ' · wind 2.5 m/s SW · clouds 40% · humidity 80% · pressure 1017 hPa' );

	// Right now, and the air.
	const now = page.getByRole( 'region', { name: 'Right now' } );
	await expect( now ).toContainText( '8.2 °C' );
	await expect( now.locator( 'dl > div' ) ).toHaveText( [ 'feels like6.1 °C', 'wind4 m/s E', 'gusts7.5 m/s', 'clouds100%', 'humidity70%', 'pressure1020 hPa', 'visibility9.0 km', 'sunrise07:00', 'sunset16:00' ] );
	const air = page.getByRole( 'region', { name: 'Air quality' } );
	await expect( air.locator( '[data-air-level]' ) ).toHaveText( 'fair (2/5)' );
	await expect( air.locator( 'dl > div' ).first() ).toHaveText( 'PM2.51.5 μg/m³' );

	// The map: the tiles around the place with a weather layer over them, which the buttons change.
	const map = page.locator( '[data-map]' );
	// As many tiles as the map's box needs; the one of the place (35/23 at zoom 6) is among them, under its layer's.
	const placeTile = map.locator( '[data-map-base] img[src="https://tile.openstreetmap.org/6/35/23.png"]' );
	await expect( placeTile ).toHaveCount( 1 );
	const layerTile = ( layer ) => map.locator( `[data-map-layer] img[src="/api/weather/map?layer=${ layer }&z=6&x=35&y=23"]` );
	await expect( layerTile( 'clouds_new' ) ).toHaveCount( 1 );
	await page.getByRole( 'button', { name: 'Wind', exact: true } ).click();
	await expect( page.getByRole( 'button', { name: 'Wind', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( page.getByRole( 'button', { name: 'Clouds', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'false' );
	await expect( layerTile( 'wind_new' ) ).toHaveCount( 1 );
	// The place is under the pin: its tile holds the middle of the map.
	expect( await placeTile.evaluate( ( image ) => {
		const box = image.closest( '[data-map]' ).getBoundingClientRect();
		const tile = image.getBoundingClientRect();
		const [ x, y ] = [ box.left + ( box.width / 2 ), box.top + ( box.height / 2 ) ];
		return x >= tile.left && x <= tile.right && y >= tile.top && y <= tile.bottom;
	} ) ).toBe( true );
	await expect( page.getByRole( 'link', { name: 'OpenWeather' } ) ).toHaveAttribute( 'href', 'https://openweathermap.org/' );

	// The sky of the site takes the clouds over the visitor: all of it covered here.
	await expect.poll( () => page.locator( '.sky--clouds' ).evaluate( ( canvas ) => canvas.width ) ).toBeGreaterThan( 300 );
	expect( await page.evaluate( () => document.documentElement.scrollWidth <= window.innerWidth ) ).toBe( true );
	expect( errors ).toEqual( [] );
} );

test( 'without the location a place is typed by its name; failures are said in the status line', async ( { page } ) => {
	const answers = [ { status: 404, json: { error: 'Place not found' } }, { status: 503, json: { error: 'Weather is not set up on this server' } }, { status: 200, json: forecast } ];
	const asked = [];
	await page.route( '**/api/weather?*', ( route ) => {
		asked.push( new URL( route.request().url() ).searchParams.get( 'city' ) );
		return route.fulfill( answers.shift() );
	} );
	await page.goto( '/weather/' );
	// The location is refused (no permission is granted here): the page asks for a name.
	await page.getByRole( 'button', { name: 'Use my location' } ).click();
	const status = page.locator( '[data-status]' );
	await expect( status ).toHaveText( 'The location was not given. Type the name of a place instead.' );
	await expect( page.getByLabel( 'Or a place by its name' ) ).toBeFocused();

	const search = async ( city ) => {
		await page.getByLabel( 'Or a place by its name' ).fill( city );
		await page.getByRole( 'button', { name: 'Show forecast' } ).click();
	};
	await search( 'Nowhereville' );
	await expect( status ).toHaveText( 'No place with that name was found.' );
	await search( 'Beograd' );
	await expect( status ).toHaveText( 'The forecast is not set up on this server.' );
	await search( 'Gornji Milanovac' );
	await expect( page.locator( '.weather__day' ) ).toHaveCount( 5 );
	await expect( status ).toHaveText( '' );
	expect( asked ).toEqual( [ 'Nowhereville', 'Beograd', 'Gornji Milanovac' ] );
} );

test( 'the name field suggests places as one types; a chosen one is asked by where it is', async ( { page } ) => {
	const searched = [];
	await page.route( 'https://geocoding-api.open-meteo.com/**', ( route ) => {
		searched.push( Object.fromEntries( new URL( route.request().url() ).searchParams ) );
		return route.fulfill( { json: { results: [ { name: 'Gornji Milanovac', country_code: 'RS', admin1: 'Central Serbia', latitude: 44.02603, longitude: 20.46152 }, { name: 'Gornji Milanovac', country_code: 'RS', admin1: 'Elsewhere', latitude: 43.1, longitude: 21.2 } ] } } );
	} );
	let asked = '';
	await page.route( '**/api/weather?*', ( route ) => {
		asked = new URL( route.request().url() ).search;
		return route.fulfill( { json: forecast } );
	} );
	await page.goto( '/weather/' );
	const field = page.getByLabel( 'Or a place by its name' );
	await field.pressSequentially( 'Gor', { delay: 30 } );
	const options = page.locator( '#weather-places option' );
	await expect( options ).toHaveCount( 2 );
	expect( await options.evaluateAll( ( all ) => all.map( ( option ) => option.value ) ) ).toEqual( [ 'Gornji Milanovac, RS', 'Gornji Milanovac, Elsewhere, RS' ] );
	// One search for the three letters typed in a row, in the page's language.
	expect( searched ).toEqual( [ { name: 'Gor', count: '6', language: 'en', format: 'json' } ] );

	await field.fill( 'Gornji Milanovac, RS' );
	await page.getByRole( 'button', { name: 'Show forecast' } ).click();
	await expect( page.locator( '.weather__day' ) ).toHaveCount( 5 );
	expect( asked ).toBe( '?lat=44.0260&lon=20.4615&lang=en' );
} );

test( 'on /sr/ the page speaks Serbian and asks for Serbian descriptions', async ( { page } ) => {
	let asked = '';
	await page.route( '**/api/weather?*', ( route ) => {
		asked = new URL( route.request().url() ).searchParams.get( 'lang' );
		return route.fulfill( { json: forecast } );
	} );
	await page.goto( '/sr/weather/' );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Vremenska prognoza' );
	await page.getByLabel( 'Ili mesto po imenu' ).fill( 'Gornji Milanovac' );
	await page.getByRole( 'button', { name: 'Prikaži prognozu' } ).click();
	await expect( page.getByRole( 'heading', { name: 'Temperatura (°C) za narednih 5 dana · Gornji Milanovac, RS' } ) ).toBeVisible();
	await expect( page.locator( '.weather__day' ).first() ).toContainText( 'Sreda' );
	expect( asked ).toBe( 'sr' );
} );
