import { groupDays, chartGeometry, skyOf, nearestIndex, placeSuggestions, compassIndex, worstAirByDay } from './forecast.js';
import { TileMap } from './TileMap.js';
import { textsFor } from './texts.js';
import { Page } from '../js/Page.js';

const SVG = 'http://www.w3.org/2000/svg';
const CHART = { width: 800, height: 320, left: 44, right: 14, top: 16, bottom: 34 };
const LOCATION_TIMEOUT_MS = 15000;

// Places for the name field: Open-Meteo's geocoding (free, no key, open to any site). Only what is typed goes there.
const PLACES_API = 'https://geocoding-api.open-meteo.com/v1/search';
const PLACES_MIN_LETTERS = 2;
const PLACES_COUNT = 6;
const PLACES_DELAY_MS = 250;

// The map: OpenStreetMap's tiles with a weather layer of OpenWeather (through /api/weather/map) over them. It opens
// on the place at the nearest zoom the server gives, and goes out to the furthest (OpenWeather::MAP_ZOOM, MIN_ZOOM).
const MAP_MAX_ZOOM = 6;
const MAP_MIN_ZOOM = 3;
const MAP_BASE = 'https://tile.openstreetmap.org';
const MAP_LAYERS = [ 'clouds_new', 'precipitation_new', 'pressure_new', 'wind_new', 'temp_new' ];

// What is in the air, in the order it is listed (μg/m³). Constant labels.
const AIR_PARTS = { pm2_5: 'PM2.5', pm10: 'PM10', no2: 'NO₂', o3: 'O₃', so2: 'SO₂', co: 'CO', no: 'NO', nh3: 'NH₃' };

/** Line icons of the sky (own drawings, 48 × 48, in currentColor). Constant markup. */
const SKY_ICONS = {
	clear: '<circle cx="24" cy="24" r="8"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M36.7 11.3l-3.5 3.5M14.8 33.2l-3.5 3.5"/>',
	clouds: '<path d="M15 35a8 8 0 0 1-.9-15.9A11 11 0 0 1 35.5 22 6.5 6.5 0 0 1 35 35z"/>',
	rain: '<path d="M15 30a8 8 0 0 1-.9-15.9A11 11 0 0 1 35.5 17 6.5 6.5 0 0 1 35 30z"/><path d="M17 35l-2 6M25 35l-2 6M33 35l-2 6"/>',
	storm: '<path d="M15 28a8 8 0 0 1-.9-15.9A11 11 0 0 1 35.5 15 6.5 6.5 0 0 1 35 28z"/><path d="M26 28l-5 8h6l-4 8"/>',
	snow: '<path d="M15 28a8 8 0 0 1-.9-15.9A11 11 0 0 1 35.5 15 6.5 6.5 0 0 1 35 28z"/><path d="M16 35v.1M24 35v.1M32 35v.1M20 41v.1M28 41v.1" stroke-width="3.4"/>',
	mist: '<path d="M8 16h32M12 24h28M8 32h30M14 40h22"/>',
};

// Static markup only: every value from the visitor or the server is added later with textContent.
const template = ( text ) => `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel" aria-labelledby="weather-where">
		<h2 id="weather-where">${ text.whereTitle }</h2>
		<p>${ text.consent }</p>
		<div class="chat__actions">
			<button class="chat__button chat__button--primary" type="button" data-locate>${ text.useLocation }</button>
		</div>
		<form class="chat__form chat__form--send" data-city>
			<label>${ text.cityLabel } <input type="text" name="city" maxlength="80" autocomplete="off" list="weather-places" placeholder="${ text.cityPlaceholder }" required></label>
			<datalist id="weather-places" data-places></datalist>
			<button class="chat__button" type="submit">${ text.search }</button>
		</form>
	</section>
	<section class="chat__panel weather__watch" aria-labelledby="weather-sky-title">
		<h2 id="weather-sky-title">${ text.skyTitle }</h2>
		<div class="weather__sky-bar">
			<label class="weather__sky-control">${ text.skyLabel } <input type="range" name="sky" min="0" max="100" step="2" value="32" data-sky> <output data-sky-value>32%</output></label>
			<button class="chat__button" type="button" aria-pressed="false" data-watch>${ text.skyWatch }</button>
		</div>
		<p class="weather__readout">${ text.skyHint }</p>
	</section>
	<div class="weather__forecast" data-forecast hidden>
		<section class="chat__panel" aria-labelledby="weather-now-title" data-now hidden>
			<h2 id="weather-now-title">${ text.nowTitle }</h2>
			<div class="weather__now">
				<svg class="weather__icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false" data-now-icon></svg>
				<p class="weather__now-temp" data-now-temp></p>
				<p class="weather__sky" data-now-sky></p>
			</div>
			<dl class="weather__facts" data-now-facts></dl>
		</section>
		<section class="chat__panel" aria-labelledby="weather-chart-title">
			<h2 id="weather-chart-title" data-chart-title></h2>
			<svg class="weather__chart" viewBox="0 0 ${ CHART.width } ${ CHART.height }" role="img" aria-label="${ text.chartLabel }" data-chart></svg>
			<p class="weather__readout" data-readout>${ text.hint }</p>
		</section>
		<section class="chat__panel" aria-labelledby="weather-days-title">
			<h2 id="weather-days-title">${ text.daysTitle }</h2>
			<ul class="weather__days" data-days></ul>
		</section>
		<section class="chat__panel" aria-labelledby="weather-air-title" data-air hidden>
			<h2 id="weather-air-title">${ text.airTitle }</h2>
			<p class="weather__air-level" data-air-level></p>
			<dl class="weather__facts weather__facts--cards" data-air-facts></dl>
		</section>
		<section class="chat__panel" aria-labelledby="weather-map-title" data-map-panel hidden>
			<h2 id="weather-map-title">${ text.mapTitle }</h2>
			<div class="chat__actions weather__layers" role="group" aria-label="${ text.mapLayers }">
				${ MAP_LAYERS.map( ( layer ) => `<button class="chat__button" type="button" aria-pressed="false" data-layer="${ layer }">${ text.layers[ layer ] }</button>` ).join( '' ) }
			</div>
			<!-- OpenWeather's layers are faint: this makes what is thin in them solid, and nothing so solid that it hides the map (weather.scss). -->
			<svg class="weather__boost" width="0" height="0" aria-hidden="true" focusable="false"><filter id="weather-boost" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncA type="table" tableValues="0 0.5 0.62 0.7"/></feComponentTransfer></filter></svg>
			<div class="weather__map" role="group" aria-label="${ text.mapLabel }" tabindex="0" data-map>
				<div class="weather__world" data-map-world>
					<div class="weather__tiles" data-map-base></div>
					<div class="weather__tiles weather__tiles--weather" data-map-layer></div>
					<span class="weather__pin" data-map-pin></span>
				</div>
				<div class="weather__map-controls">
					<button class="chat__button" type="button" aria-label="${ text.zoomIn }" data-zoom="1">+</button>
					<button class="chat__button" type="button" aria-label="${ text.zoomOut }" data-zoom="-1">−</button>
					<button class="chat__button" type="button" aria-label="${ text.fullscreen }" aria-pressed="false" data-fullscreen hidden>⛶</button>
				</div>
			</div>
			<p class="weather__readout">${ text.mapHint }</p>
		</section>
		<p class="weather__credit">${ text.creditWeather } <a href="https://openweathermap.org/" rel="noopener">OpenWeather</a> · ${ text.creditMap } © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> · ${ text.creditPlaces } <a href="https://open-meteo.com/" rel="noopener">Open-Meteo</a></p>
	</div>
`;

/** An SVG element with attributes and, optionally, a text. */
function svg( name, attributes = {}, text = '' ) {
	const element = document.createElementNS( SVG, name );
	Object.entries( attributes ).forEach( ( [ key, value ] ) => element.setAttribute( key, value ) );
	element.textContent = text;
	return element;
}

/** An element with a class and a text. */
function el( name, className, text = '' ) {
	return Object.assign( document.createElement( name ), { className, textContent: text } );
}

const degrees = ( temp ) => `${ Math.round( temp ) }°`;

/**
 * Vremenska prognoza (/weather/): the forecast for the next five days where the visitor is (the browser asks for
 * the location only after the button is pressed) or for a place typed by its name. The forecast comes from
 * /api/weather (the server asks OpenWeatherMap and keeps the key); it is drawn as a temperature chart and as days,
 * with the weather right now, the air quality and a weather map of the region.
 */
export class WeatherApp {
	constructor( root, { language = document.documentElement.lang, geolocation = navigator.geolocation, fetcher = window.fetch.bind( window ) } = {} ) {
		Object.assign( this, { root, language, geolocation, fetcher, text: textsFor( language ), coords: [], points: [], places: new Map(), placesTimer: 0, placesRequest: null, layer: MAP_LAYERS[ 0 ], map: null, air: new Map() } );
	}

	mount() {
		this.root.insertAdjacentHTML( 'beforeend', template( this.text ) );
		this.status = this.root.querySelector( '[data-status]' );
		this.root.querySelector( '[data-locate]' ).addEventListener( 'click', () => this.locate() );
		this.root.querySelector( '[data-city]' ).addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			const city = new FormData( event.target ).get( 'city' ).trim();
			if ( city !== '' ) {
				// A suggested place is asked by where it is; a name typed freely, by the name.
				this.load( this.places.get( city ) ?? { city } );
			}
		} );
		this.root.querySelector( 'input[name="city"]' ).addEventListener( 'input', ( event ) => {
			window.clearTimeout( this.placesTimer );
			this.placesTimer = window.setTimeout( () => this.suggest( event.target.value.trim() ), PLACES_DELAY_MS );
		} );
		this.root.querySelectorAll( '[data-layer]' ).forEach( ( button ) => button.addEventListener( 'click', () => {
			this.layer = button.dataset.layer;
			this.drawLayer();
		} ) );
		this.mountMap();
		// The clouds of the site's own sky (CloudLayer.js listens): from a clear sky to the densest cover.
		this.root.querySelector( '[data-sky]' ).addEventListener( 'input', ( event ) => this.setSky( Number( event.target.value ) ) );
		this.mountWatch();
		const chart = this.root.querySelector( '[data-chart]' );
		chart.addEventListener( 'pointermove', ( event ) => this.read( event ) );
		chart.addEventListener( 'pointerdown', ( event ) => this.read( event ) );
	}

	/** Fills the name field's suggestions with the places that match what is typed. Without them the field still works. */
	async suggest( typed ) {
		if ( typed.length < PLACES_MIN_LETTERS || this.places.has( typed ) ) {
			return;
		}
		this.placesRequest?.abort();
		this.placesRequest = new AbortController();
		try {
			const query = new URLSearchParams( { name: typed, count: PLACES_COUNT, language: this.language, format: 'json' } );
			const response = await this.fetcher( `${ PLACES_API }?${ query }`, { signal: this.placesRequest.signal } );
			const found = placeSuggestions( response.ok ? ( await response.json() ).results : [] );
			this.places = new Map( found.map( ( { label, ...place } ) => [ label, place ] ) );
			this.root.querySelector( '[data-places]' ).replaceChildren( ...found.map( ( { label } ) => Object.assign( document.createElement( 'option' ), { value: label } ) ) );
		} catch ( error ) {
			if ( error.name !== 'AbortError' ) {
				console.warn( '[WeatherApp] no place suggestions', error );
			}
		}
	}

	/** Asks the browser where the visitor is, then loads the forecast for there. */
	locate() {
		if ( ! this.geolocation ) {
			this.say( this.text.noLocation );
			return;
		}
		this.say( this.text.locating );
		this.geolocation.getCurrentPosition(
			( position ) => {
				// The site's moon is turned as it stands in the sky there (App.js). Whole degrees are plenty for that.
				document.dispatchEvent( new CustomEvent( 'weather:place', { detail: { lat: Math.round( position.coords.latitude ), lon: Math.round( position.coords.longitude ) } } ) );
				this.load( { lat: position.coords.latitude.toFixed( 4 ), lon: position.coords.longitude.toFixed( 4 ) }, true );
			},
			( error ) => {
				console.warn( '[WeatherApp] no location', error.message );
				this.say( this.text.denied );
				this.root.querySelector( 'input[name="city"]' ).focus();
			},
			{ timeout: LOCATION_TIMEOUT_MS, maximumAge: 600000 },
		);
	}

	/**
	 * @param {{lat: string, lon: string}|{city: string}} place
	 * @param {boolean} isHere the place is where the visitor is: the site's sky takes its clouds (App.js)
	 */
	async load( place, isHere = false ) {
		this.say( this.text.loading );
		try {
			const response = await this.fetcher( `/api/weather?${ new URLSearchParams( { ...place, lang: this.language } ) }`, { credentials: 'same-origin' } );
			if ( ! response.ok ) {
				this.say( { 404: this.text.notFound, 503: this.text.notSetUp }[ response.status ] ?? this.text.failed );
				return;
			}
			const forecast = await response.json();
			this.show( forecast );
			this.say( '' );
			if ( isHere && forecast.now ) {
				this.setSky( forecast.now.clouds ); // the sky over the visitor
			}
		} catch ( error ) {
			console.error( '[WeatherApp] the forecast could not be loaded', error );
			this.say( this.text.failed );
		}
	}

	say( message ) {
		this.status.textContent = message;
	}

	/** @param {{city: string, country: string, timezone: number, points: Array, now: ?Object, air: ?Object, lat: ?number, lon: ?number}} forecast */
	show( forecast ) {
		this.points = forecast.points;
		this.timezone = forecast.timezone;
		this.air = worstAirByDay( forecast.air?.hours ?? [], forecast.timezone );
		this.showNow( forecast );
		this.showAir( forecast.air );
		this.showMap( forecast );
		this.root.querySelector( '[data-chart-title]' ).textContent = this.text.chartTitle( forecast.city, forecast.country );
		this.drawChart();
		this.root.querySelector( '[data-days]' ).replaceChildren( ...groupDays( forecast.points, forecast.timezone ).map( ( day ) => this.dayCard( day ) ) );
		this.root.querySelector( '[data-readout]' ).textContent = this.text.hint;
		this.root.querySelector( '[data-forecast]' ).hidden = false;
	}

	/** A time of the place as its clock shows it there. */
	clock( time ) {
		return new Date( ( time + this.timezone ) * 1000 ).toISOString().slice( 11, 16 );
	}

	/** "3.5 m/s NE": how hard the wind blows and where from. */
	windOf( point ) {
		return `${ point.wind } m/s ${ this.text.compass[ compassIndex( point.direction ) ] }`;
	}

	/** Fills a <dl> with name => value pairs. */
	static facts( list, pairs ) {
		list.replaceChildren( ...pairs.map( ( [ name, value ] ) => {
			const fact = document.createElement( 'div' );
			fact.append( el( 'dt', '', name ), el( 'dd', '', value ) );
			return fact;
		} ) );
	}

	/** The weather at this moment, when the server has it. */
	showNow( { now, sunrise, sunset } ) {
		const panel = this.root.querySelector( '[data-now]' );
		panel.hidden = ! now;
		if ( ! now ) {
			return;
		}
		const { text } = this;
		panel.querySelector( '[data-now-icon]' ).innerHTML = SKY_ICONS[ skyOf( now.icon ) ]; // constant markup, chosen by a key of SKY_ICONS
		panel.querySelector( '[data-now-temp]' ).textContent = `${ now.temp.toFixed( 1 ) } °C`;
		panel.querySelector( '[data-now-sky]' ).textContent = now.description;
		WeatherApp.facts( panel.querySelector( '[data-now-facts]' ), [
			[ text.feels, `${ now.feels.toFixed( 1 ) } °C` ],
			[ text.wind, this.windOf( now ) ],
			[ text.gusts, `${ now.gust } m/s` ],
			[ text.clouds, `${ now.clouds }%` ],
			[ text.humidity, `${ now.humidity }%` ],
			[ text.pressure, `${ now.pressure } hPa` ],
			[ text.visibility, now.visibility >= 1000 ? `${ ( now.visibility / 1000 ).toFixed( 1 ) } km` : `${ now.visibility } m` ],
			[ text.sunrise, this.clock( sunrise ) ],
			[ text.sunset, this.clock( sunset ) ],
		] );
	}

	/** The air at this moment: its level in a word, and what is in it. */
	showAir( air ) {
		const panel = this.root.querySelector( '[data-air]' );
		panel.hidden = ! air;
		if ( ! air ) {
			return;
		}
		panel.querySelector( '[data-air-level]' ).textContent = `${ this.text.airLevels[ air.aqi - 1 ] ?? '' } (${ air.aqi }/5)`;
		WeatherApp.facts( panel.querySelector( '[data-air-facts]' ), Object.entries( AIR_PARTS ).map( ( [ part, label ] ) => [ label, `${ air.components[ part ] ?? 0 } μg/m³` ] ) );
	}

	/**
	 * "Watch the sky": nothing but the sky and the clouds' control (weather.scss, :root.sky-watch), over the whole
	 * screen where the browser can. The button, Escape or leaving the page ends it.
	 */
	mountWatch() {
		const button = this.root.querySelector( '[data-watch]' );
		const page = document.documentElement;
		const watch = ( isOn ) => {
			page.classList.toggle( 'sky-watch', isOn );
			button.setAttribute( 'aria-pressed', String( isOn ) );
			if ( document.fullscreenEnabled && isOn !== ( document.fullscreenElement === page ) ) {
				( isOn ? page.requestFullscreen() : document.exitFullscreen() ).catch( ( error ) => console.warn( '[WeatherApp] the sky could not change to or from the full screen', error ) );
			}
		};
		button.addEventListener( 'click', () => watch( ! page.classList.contains( 'sky-watch' ) ) );
		// Escape leaves the full screen by itself; where there is none, it is listened for here.
		// On the document, so taken off again with the page: it would keep this page's HTML in memory, visit after visit.
		const leaving = new AbortController();
		document.addEventListener( 'fullscreenchange', () => document.fullscreenElement === null && watch( false ), { signal: leaving.signal } );
		this.root.addEventListener( 'keydown', ( event ) => event.key === 'Escape' && watch( false ) );
		document.addEventListener( Page.LEAVING, () => {
			watch( false );
			leaving.abort();
		}, { once: true } );
	}

	/** That many percent of the densest sky as the site's clouds, shown on the control too. */
	setSky( percent ) {
		if ( ! Number.isFinite( percent ) ) {
			return;
		}
		const cover = Math.min( 100, Math.max( 0, Math.round( percent ) ) );
		this.root.querySelector( '[data-sky]' ).value = cover;
		this.root.querySelector( '[data-sky-value]' ).textContent = `${ cover }%`;
		document.dispatchEvent( new CustomEvent( 'weather:clouds', { detail: cover / 100 } ) );
	}

	/** The map: its tiles, the two zoom buttons and, where the browser can, the one that fills the screen with it. */
	mountMap() {
		const element = this.root.querySelector( '[data-map]' );
		const zooms = [ ...element.querySelectorAll( '[data-zoom]' ) ];
		this.map = new TileMap( element, {
			minZoom: MAP_MIN_ZOOM,
			maxZoom: MAP_MAX_ZOOM,
			base: ( zoom, x, y ) => `${ MAP_BASE }/${ zoom }/${ x }/${ y }.png`,
			layer: this.layerAddress(),
			onZoom: ( zoom ) => zooms.forEach( ( button ) => {
				button.disabled = zoom === ( button.dataset.zoom === '1' ? MAP_MAX_ZOOM : MAP_MIN_ZOOM );
			} ),
		} );
		this.map.init();
		zooms.forEach( ( button ) => button.addEventListener( 'click', () => this.map.zoomBy( Number( button.dataset.zoom ) ) ) );
		const full = element.querySelector( '[data-fullscreen]' );
		full.hidden = ! document.fullscreenEnabled;
		full.addEventListener( 'click', () => {
			const change = document.fullscreenElement === element ? document.exitFullscreen() : element.requestFullscreen();
			change.catch( ( error ) => console.warn( '[WeatherApp] the map could not change to or from the full screen', error ) );
		} );
		element.addEventListener( 'fullscreenchange', () => full.setAttribute( 'aria-pressed', String( document.fullscreenElement === element ) ) );
	}

	/** Where the tiles of the chosen weather layer are asked. */
	layerAddress() {
		const { layer } = this;
		return ( zoom, x, y ) => `/api/weather/map?${ new URLSearchParams( { layer, z: zoom, x, y } ) }`;
	}

	/** The map around the place, when the server says where the place is. */
	showMap( { lat, lon } ) {
		const panel = this.root.querySelector( '[data-map-panel]' );
		const known = Number.isFinite( lat ) && Number.isFinite( lon );
		panel.hidden = ! known;
		if ( known ) {
			this.drawLayer();
			this.map.setPlace( lat, lon );
		}
	}

	/** The chosen weather layer over the map. */
	drawLayer() {
		this.root.querySelectorAll( '[data-layer]' ).forEach( ( button ) => button.setAttribute( 'aria-pressed', String( button.dataset.layer === this.layer ) ) );
		this.map.setLayer( this.layerAddress() );
	}

	/** The hour of a point in its place, and its weekday there. */
	when( point ) {
		const local = new Date( ( point.time + this.timezone ) * 1000 );
		return { weekday: local.getUTCDay(), hour: local.getUTCHours(), label: `${ String( local.getUTCHours() ).padStart( 2, '0' ) }:00` };
	}

	drawChart() {
		const { coords, line, area, ticks } = chartGeometry( this.points, CHART );
		const floor = CHART.height - CHART.bottom;
		const parts = [];
		for ( const tick of ticks ) {
			parts.push( svg( 'line', { class: 'weather__grid', x1: CHART.left, x2: CHART.width - CHART.right, y1: tick.y, y2: tick.y } ) );
			parts.push( svg( 'text', { class: 'weather__axis', x: CHART.left - 8, y: tick.y + 4, 'text-anchor': 'end' }, `${ tick.value }°` ) );
		}
		// A day starts at the first point of its date: its line and its name stand there.
		let weekday = -1;
		this.points.forEach( ( point, index ) => {
			const time = this.when( point );
			if ( time.weekday !== weekday && ( index === 0 || time.hour < 3 ) ) {
				weekday = time.weekday;
				parts.push( svg( 'line', { class: 'weather__grid', x1: coords[ index ].x, x2: coords[ index ].x, y1: CHART.top, y2: floor } ) );
				parts.push( svg( 'text', { class: 'weather__axis', x: coords[ index ].x + 6, y: CHART.height - 10 }, this.text.days[ weekday ] ) );
			}
		} );
		parts.push( svg( 'path', { class: 'weather__area', d: area } ), svg( 'path', { class: 'weather__line', d: line } ) );
		parts.push( svg( 'circle', { class: 'weather__dot', r: 6, 'data-dot': '', hidden: '' } ) );
		this.coords = coords;
		this.root.querySelector( '[data-chart]' ).replaceChildren( ...parts );
	}

	/** Under the pointer: the nearest point is marked and read out below the chart. */
	read( event ) {
		const chart = event.currentTarget;
		const box = chart.getBoundingClientRect();
		const index = nearestIndex( this.coords, ( event.clientX - box.left ) / box.width * CHART.width );
		if ( index === -1 ) {
			return;
		}
		const point = this.points[ index ];
		const time = this.when( point );
		const dot = chart.querySelector( '[data-dot]' );
		dot.setAttribute( 'cx', this.coords[ index ].x );
		dot.setAttribute( 'cy', this.coords[ index ].y );
		dot.removeAttribute( 'hidden' );
		const { text } = this;
		this.root.querySelector( '[data-readout]' ).textContent = [
			`${ text.days[ time.weekday ] } ${ time.label }`,
			`${ point.temp.toFixed( 1 ) } °C`,
			point.description,
			`${ text.feels } ${ degrees( point.feels ) }`,
			`${ text.rain } ${ point.rain }%`,
			`${ text.wind } ${ this.windOf( point ) }`,
			`${ text.clouds } ${ point.clouds }%`,
			`${ text.humidity } ${ point.humidity }%`,
			`${ text.pressure } ${ point.pressure } hPa`,
		].join( ' · ' );
	}

	dayCard( day ) {
		const card = el( 'li', 'weather__day' );
		const icon = svg( 'svg', { class: 'weather__icon', viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' } );
		icon.innerHTML = SKY_ICONS[ skyOf( day.icon ) ]; // constant markup, chosen by a key of SKY_ICONS
		const temps = el( 'p', 'weather__temps' );
		temps.append( el( 'strong', '', degrees( day.max ) ), ' ', el( 'span', '', degrees( day.min ) ) );
		card.append( el( 'h3', 'weather__day-name', this.text.days[ day.weekday ] ), icon, temps, el( 'p', 'weather__sky', day.description ), el( 'p', 'weather__rain', `${ this.text.rain } ${ day.rain }%` ) );
		const air = this.text.airLevels[ this.air.get( day.date ) - 1 ]; // the air is forecast for four days
		if ( air ) {
			card.append( el( 'p', 'weather__rain', `${ this.text.air }: ${ air }` ) );
		}
		return card;
	}
}
