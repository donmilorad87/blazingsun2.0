import { ThemeSwitcher } from './ThemeSwitcher.js';
import { LanguagePicker, alignDropdown } from './LanguagePicker.js';
import { StarField } from './StarField.js';
import { CloudLayer } from './CloudLayer.js';
import { moonPhase, moonLit, moonShadowPath } from './moonPhase.js';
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

// The sky of this visit (the clouds: CloudLayer.remember()), kept for the tab: pages that are whole documents of
// their own (the roulette, the old projects) lead back to the same sky, not to a new one.
const SKY_KEY = 'blazing-sky';

/** Wires the page components together. */
export class App {
	constructor( doc = document ) {
		this.doc = doc;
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
		this.orb = new ThemeOrb( doc.documentElement, doc.querySelector( '.hero__glow' ) );
		// Switching theme: the sun/moon rises out, the theme changes, the other one drops in.
		this.theme = new ThemeSwitcher( doc.documentElement, undefined, {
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
		// Subscribe before the theme applies its initial state, so the right sky layer starts.
		this.doc.addEventListener( 'themechange', () => this.onThemeChange() );
		// The stars fade with the sky (_sky.scss): switched on as they start to show, off once they are gone.
		[ 'transitionstart', 'transitionend' ].forEach( ( type ) => this.stars.canvas.addEventListener( type, () => this.updateSky() ) );
		this.theme.init();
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
