import { ThemeSwitcher } from './ThemeSwitcher.js';
import { LanguagePicker, alignDropdown } from './LanguagePicker.js';
import { StarField } from './StarField.js';
import { CloudLayer } from './CloudLayer.js';
import { moonPhase, moonLit, moonShadowPath, moonTilt, isDaytime } from './moonPhase.js';
import { VisitCounter } from './VisitCounter.js';
import { ThemeOrb } from './ThemeOrb.js';
import { GlassSpotlight } from './GlassSpotlight.js';
import { Reveal } from './Reveal.js';
import { BackToTop } from './BackToTop.js';
import { SectionSpy } from './SectionSpy.js';
import { AccountLink } from './AccountLink.js';
import { Page } from './Page.js';
import { PageRouter } from './PageRouter.js';
import { PreferenceStore } from './PreferenceStore.js';
import { CookieConsent } from './gdpr/CookieConsent.js';
import { ReconsentNotice } from './gdpr/ReconsentNotice.js';

// The sky of this visit (the clouds: CloudLayer.remember()), kept for the tab: pages that are whole documents of
// their own (the roulette, the old projects) lead back to the same sky, not to a new one.
const SKY_KEY = 'blazing-sky';

// Where the visitor is, in whole degrees, once they let the weather page know (WeatherApp.js): kept in this
// browser only, for the moon to stand as it does in their sky. And how often it is turned on: it turns all night.
const PLACE_KEY = 'blazing-place';
const MOON_TURN_MS = 5 * 60 * 1000;

// Set for the rest of the visit (this tab) once the visitor switches the theme themselves: from then on the site
// no longer follows the sun (followSun()).
const OWN_THEME_KEY = 'blazing-theme-own';

/** Wires the page components together. */
export class App {
	constructor( doc = document ) {
		this.doc = doc;
		// First: window.gdprConsent answers the components below (the theme is remembered only with consent).
		this.consent = new CookieConsent( doc );
		this.consent.start();
		this.reconsent = new ReconsentNotice( doc );
		this.stars = new StarField( doc.querySelector( '.sky--stars' ) );
		// sessionStorage is reached only inside the store's try: touching it can throw.
		this.skyStore = new PreferenceStore( {
			getItem: ( key ) => window.sessionStorage.getItem( key ),
			setItem: ( key, value ) => window.sessionStorage.setItem( key, value ),
		} );
		this.sky = this.readSky();
		this.clouds = new CloudLayer( doc.querySelector( '.sky--clouds' ), this.sky );
		this.language = new LanguagePicker( doc.querySelector( '.lang-picker' ) );
		this.products = new LanguagePicker( doc.querySelector( '.products-menu:not(.games-menu, .account-menu)' ) );
		this.games = new LanguagePicker( doc.querySelector( '.games-menu' ) );
		this.profile = new LanguagePicker( doc.querySelector( '.account-menu' ) );
		this.account = new AccountLink( doc.querySelector( '[data-account-link]' ) );
		// The moon as it is in the sky tonight (_sky.scss).
		const phase = moonPhase( new Date() );
		doc.querySelectorAll( '.theme-orb__phase path, .moon__phase path' ).forEach( ( shadow ) => shadow.setAttribute( 'd', moonShadowPath( phase ) ) );
		doc.documentElement.style.setProperty( '--moon-lit', moonLit( phase ).toFixed( 2 ) );
		// Moonlight falls off faster than the lit part of the disc: a half moon gives a quarter of the full moon's glow.
		doc.documentElement.style.setProperty( '--moon-glow', ( moonLit( phase ) ** 2 ).toFixed( 2 ) );
		this.places = new PreferenceStore();
		this.turnMoon();
		window.setInterval( () => {
			this.turnMoon();
			this.followSun();
		}, MOON_TURN_MS );
		this.orb = new ThemeOrb( doc.documentElement, doc.querySelector( '.hero__glow' ) );
		// Switching theme: the sun/moon rises out, the theme changes, the other one drops in.
		this.theme = new ThemeSwitcher( doc.documentElement, new PreferenceStore( null, () => this.consent.has( 'theme' ) ), {
			beforeChange: () => {
				this.clouds.rush(); // a time lapse: the clouds run while the sun and the moon change places
				return this.orb.leave();
			},
			afterChange: () => this.orb.arrive(),
		} );
		this.spotlight = new GlassSpotlight( doc );
		this.reveal = new Reveal( doc.documentElement );
		this.backToTop = new BackToTop( doc.querySelector( '.back-to-top' ), doc.querySelector( '.brand' ) );
		this.spy = new SectionSpy( doc );
		this.router = new PageRouter( doc );
		this.visits = new VisitCounter( doc.querySelector( '[data-visit-counter]' ) );
	}

	start() {
		this.stars.init();
		this.clouds.init();
		// The sky over the visitor, once the weather page knows it (WeatherApp.js): that share of clouds from then on.
		this.doc.addEventListener( 'weather:clouds', ( event ) => this.clouds.setCover( event.detail ) );
		this.doc.addEventListener( 'weather:place', ( event ) => {
			this.places.write( PLACE_KEY, JSON.stringify( { lat: Number( event.detail?.lat ), lon: Number( event.detail?.lon ) } ) );
			this.turnMoon();
			this.followSun(); // the sun of that place, not the clock's
		} );
		// Subscribe before the theme applies its initial state, so the right sky layer starts.
		this.doc.addEventListener( 'themechange', () => this.onThemeChange() );
		// The stars fade with the sky (_sky.scss): switched on as they start to show, off once they are gone.
		[ 'transitionstart', 'transitionend' ].forEach( ( type ) => this.stars.canvas.addEventListener( type, () => this.updateSky() ) );
		// Day or night as it is where the visitor is, unless they chose themselves: saved first, so init() shows it.
		this.followSun( false );
		this.theme.init();
		this.doc.querySelectorAll( '.theme-toggle, [data-theme-switch]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.skyStore.write( OWN_THEME_KEY, '1' ) ) );
		// The theme's menu opens by hovering alone (CSS): it is placed as the mouse comes in.
		const themeMenu = this.doc.querySelector( '.theme-menu' );
		themeMenu?.addEventListener( 'pointerenter', () => alignDropdown( themeMenu, themeMenu.querySelector( '.theme-menu__list' ) ) );
		this.language.init();
		this.products.init();
		this.games.init();
		this.profile.init();
		this.account.init();
		this.orb.init( this.sky === null ); // on a later page of the visit the sun or moon is already up
		window.addEventListener( 'pagehide', () => this.skyStore.write( SKY_KEY, JSON.stringify( this.clouds.remember() ) ) );
		this.spotlight.init();
		this.reveal.init();
		this.backToTop.init();
		this.spy.init();
		this.visits.record();
		this.router.init();
		this.reconsent.start();
		this.doc.addEventListener( Page.SHOWN, () => this.onPageShown() );
		this.registerServiceWorker();
	}

	/** After an in-page visit: the header and the page effects pick up the new content. */
	onPageShown() {
		this.language.setOpen( false );
		this.products.setOpen( false );
		// The logo leads to the top of the home page: from the page itself, or back to it.
		this.doc.querySelector( '.brand' ).setAttribute( 'href', `${ this.doc.querySelector( '[data-home]' ).dataset.home }#top` );
		this.account.init();
		// Blazing Sun in Space is dark only: the dark theme while it is open, the visitor's own after it.
		this.theme.restore( this.doc.querySelector( 'main[data-own-sky="dark"]' ) !== null );
		this.orb.setSpot( this.doc.querySelector( '.hero__glow' ) );
		this.reveal.init();
		this.spy.init();
		this.backToTop.update();
		this.updateSky();
	}

	/** Where the visitor is ({ lat, lon } in degrees), or null. */
	readPlace() {
		try {
			const place = JSON.parse( this.places.read( PLACE_KEY ) );
			return place ? { lat: Number( place.lat ), lon: Number( place.lon ) } : null;
		} catch ( error ) {
			console.warn( '[App] the remembered place cannot be read; the site goes on without one', error );
			return null;
		}
	}

	/**
	 * The light theme while the sun is up where the visitor is (or, with no place known, from 6 to 18 by their
	 * clock), the dark one at night: when a page opens, and as the sun rises or sets while it is open. Not once the
	 * visitor has switched the theme themselves on this visit, and never shown on a page that is dark only.
	 *
	 * @param {boolean} isShown false before the theme is first shown: only saved, for ThemeSwitcher.init()
	 */
	followSun( isShown = true ) {
		// Not for a browser that is driven by a program (the end-to-end tests): their theme must not depend on the hour.
		if ( navigator.webdriver || this.skyStore.read( OWN_THEME_KEY ) ) {
			return;
		}
		const place = this.readPlace();
		const isDay = isDaytime( new Date(), place?.lat ?? null, place?.lon ?? null );
		if ( ! isShown || this.doc.querySelector( 'main[data-own-sky="dark"]' ) ) {
			this.theme.prefer( isDay );
		} else if ( isDay !== this.theme.isLight ) {
			this.theme.switchTheme(); // as the visitor's own switch: the sun sets, the moon rises
		}
	}

	/**
	 * Turns the moon as it stands in the visitor's sky now (--moon-tilt, _sky.scss), where their place is known;
	 * otherwise it stays north-up, as mid-northern latitudes see it high in the south.
	 */
	turnMoon() {
		const place = this.readPlace();
		// moonTilt() checks the numbers: anything else in the store gives 0.
		const tilt = place ? moonTilt( new Date(), place.lat, place.lon ) : 0;
		this.doc.documentElement.style.setProperty( '--moon-tilt', `${ tilt.toFixed( 1 ) }deg` );
	}

	/** The sky an earlier page of this visit left, or null. CloudLayer checks what is in it. */
	readSky() {
		try {
			return JSON.parse( this.skyStore.read( SKY_KEY ) );
		} catch ( error ) {
			console.warn( '[App] the remembered sky cannot be read; a new one is made', error );
			return null;
		}
	}

	onThemeChange() {
		this.updateSky();
	}

	/**
	 * Runs the sky of the open theme. Pages that bring their own sky (the snow scenes, Blazing Sun in Space) mark
	 * their <main> with data-own-sky: there the site's sky and its big sun/moon are hidden (_sky.scss) and stopped.
	 * data-own-sky="dark" (Blazing Sun in Space): only its own stars, in the dark theme; the clouds drift over it.
	 * The clouds are in both themes (dark at night, --clouds-brightness); the stars in the dark one only.
	 */
	updateSky() {
		const isLight = this.doc.documentElement.classList.contains( 'light' );
		const main = this.doc.querySelector( 'main[data-own-sky]' );
		// Into the day the stars fade out (_sky.scss): they keep twinkling until they are gone.
		const starsShow = getComputedStyle( this.stars.canvas ).visibility === 'visible';
		this.stars.setActive( main === null && ( ! isLight || starsShow ) );
		this.clouds.setActive( main === null || main.dataset.ownSky === 'dark' );
	}

	registerServiceWorker() {
		if ( ! ( 'serviceWorker' in navigator ) || ! import.meta.env.PROD ) {
			return;
		}
		window.addEventListener( 'load', () => {
			navigator.serviceWorker.register( '/sw.js', { scope: '/' } )
				.catch( ( error ) => console.error( '[App] service worker registration failed', error ) );
		} );
	}
}
