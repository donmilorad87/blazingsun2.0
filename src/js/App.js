import { ThemeSwitcher } from './ThemeSwitcher.js';
import { LanguagePicker } from './LanguagePicker.js';
import { StarField } from './StarField.js';
import { CloudLayer } from './CloudLayer.js';
import { VisitCounter } from './VisitCounter.js';
import { ThemeOrb } from './ThemeOrb.js';
import { GlassSpotlight } from './GlassSpotlight.js';
import { Reveal } from './Reveal.js';
import { BackToTop } from './BackToTop.js';
import { AccountLink } from './AccountLink.js';
import { Page } from './Page.js';
import { PageRouter } from './PageRouter.js';

/** Wires the page components together. */
export class App {
	constructor( doc = document ) {
		this.doc = doc;
		this.stars = new StarField( doc.querySelector( '.sky--stars' ) );
		this.clouds = new CloudLayer( doc.querySelector( '.sky--clouds' ) );
		this.language = new LanguagePicker( doc.querySelector( '.lang-picker' ) );
		this.products = new LanguagePicker( doc.querySelector( '.products-menu:not(.games-menu, .account-menu)' ) );
		this.games = new LanguagePicker( doc.querySelector( '.games-menu' ) );
		this.profile = new LanguagePicker( doc.querySelector( '.account-menu' ) );
		this.account = new AccountLink( doc.querySelector( '[data-account-link]' ) );
		this.orb = new ThemeOrb( doc.documentElement, doc.querySelector( '.hero__glow' ) );
		// Switching theme: the sun/moon rises out, the theme changes, the other one drops in.
		this.theme = new ThemeSwitcher( doc.documentElement, undefined, {
			beforeChange: () => this.orb.leave(),
			afterChange: () => this.orb.arrive(),
		} );
		this.spotlight = new GlassSpotlight( doc );
		this.reveal = new Reveal( doc.documentElement );
		this.backToTop = new BackToTop( doc.querySelector( '.back-to-top' ), doc.querySelector( '.brand' ) );
		this.router = new PageRouter( doc );
		this.visits = new VisitCounter( doc.querySelector( '[data-visit-counter]' ) );
	}

	start() {
		this.stars.init();
		this.clouds.init();
		// Subscribe before the theme applies its initial state, so the right sky layer starts.
		this.doc.addEventListener( 'themechange', () => this.onThemeChange() );
		this.theme.init();
		this.language.init();
		this.products.init();
		this.games.init();
		this.profile.init();
		this.account.init();
		this.orb.init();
		this.spotlight.init();
		this.reveal.init();
		this.backToTop.init();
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
		this.orb.setSpot( this.doc.querySelector( '.hero__glow' ) );
		this.reveal.init();
		this.backToTop.update();
		this.updateSky();
	}

	onThemeChange() {
		this.updateSky();
	}

	/**
	 * Runs the sky of the open theme. Pages that bring their own sky (the snow scenes, Blazing Sun in Space) mark
	 * their <main> with data-own-sky: there the site's sky and its big sun/moon are hidden (_sky.scss) and stopped.
	 */
	updateSky() {
		const ownSky = this.doc.querySelector( 'main[data-own-sky]' ) !== null;
		const isLight = this.doc.documentElement.classList.contains( 'light' );
		this.stars.setActive( ! ownSky && ! isLight );
		this.clouds.setActive( ! ownSky && isLight );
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
