import { PreferenceStore } from './PreferenceStore.js';

const STORAGE_KEY = 'blazing-theme';

/** Runs around a theme change; the default does nothing (instant switch). */
const NO_TRANSITION = {
	beforeChange: async () => {},
	afterChange: async () => {},
};

/**
 * Toggles the dark "White Moon" / light "Blazing Sun" theme via the `light` class on <html>
 * (both themes' logo, name and orb are in the HTML; CSS shows the right ones) and announces changes
 * with a `themechange` event ({ detail: { isLight } }). A transition (e.g. the orb rising out and
 * dropping back in) can wrap the switch; clicks during a running switch are ignored.
 */
export class ThemeSwitcher {
	constructor( root = document.documentElement, preferences = new PreferenceStore(), transition = NO_TRANSITION ) {
		this.root = root;
		this.preferences = preferences;
		this.transition = transition;
		this.toggle = root.querySelector( '.theme-toggle' );
		this.switching = false;
	}

	init() {
		this.restore( this.root.querySelector( 'main[data-own-sky="dark"]' ) !== null );
		// The button, and the item of its hover menu that names the other theme.
		this.root.querySelectorAll( '.theme-toggle, [data-theme-switch]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.switchTheme() ) );
	}

	/**
	 * The visitor's saved theme; `darkOnly`: the page has only a dark design (Blazing Sun in Space), so it is dark
	 * while that page is open. The saved theme is kept, and comes back on the next page.
	 */
	restore( darkOnly = false ) {
		this.apply( ! darkOnly && this.preferences.read( STORAGE_KEY ) === 'light' );
	}

	/** Saves a theme as the visitor's without showing it: the next restore() does. */
	prefer( isLight ) {
		this.preferences.write( STORAGE_KEY, isLight ? 'light' : 'dark' );
	}

	get isLight() {
		return this.root.classList.contains( 'light' );
	}

	async switchTheme() {
		if ( this.switching ) {
			return;
		}
		this.switching = true;
		// For as long as the switch takes, every colour of the page turns slowly instead of jumping (_base.scss).
		this.root.classList.add( 'theme-switching' );
		try {
			const isLight = ! this.isLight;
			// The sky and the page's colours turn from now on, while the old sun or moon sets: it is still shown
			// until it is gone (html.orb-leaving, _sky.scss), though the theme is already the new one.
			this.root.dataset.themeTo = isLight ? 'light' : 'dark';
			const set = this.transition.beforeChange();
			this.preferences.write( STORAGE_KEY, isLight ? 'light' : 'dark' );
			this.apply( isLight );
			await set;
			await this.transition.afterChange();
		} finally {
			this.root.classList.remove( 'theme-switching' );
			this.switching = false;
		}
	}

	apply( isLight ) {
		this.root.classList.toggle( 'light', isLight );
		// No button on a page without a header (a CV can turn it off): the saved theme still applies.
		this.toggle?.setAttribute( 'aria-pressed', String( isLight ) );
		document.dispatchEvent( new CustomEvent( 'themechange', { detail: { isLight } } ) );
	}
}
