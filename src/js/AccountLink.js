import { AccountApi } from '../account/AccountApi.js';

/**
 * The account in the header: "Log in" for visitors; once logged in, the Games menu and, at the far right, the
 * profile's menu under the username (Settings, Wallet, Log out) — the stylesheet shows them for <html class="logged">.
 * It reads the marker the account pages keep in localStorage, so the cached page needs no request to know.
 */
export class AccountLink {
	static STORAGE_KEY = AccountApi.STORAGE_KEY;

	constructor( link, storage = window.localStorage, api = new AccountApi() ) {
		this.link = link;
		this.storage = storage;
		this.name = document.querySelector( '[data-account-name]' );
		// Logging out is a POST; afterwards the link's own address (the login page) is loaded.
		document.querySelector( '[data-logout]' )?.addEventListener( 'click', async ( event ) => {
			event.preventDefault();
			event.stopPropagation(); // not an in-page visit
			try {
				await api.logout();
			} catch ( error ) {
				console.error( '[AccountLink] logout failed', error );
			}
			window.location.assign( event.target.href );
		} );
	}

	/** Also run after every in-page visit: logging in or out happens without a reload. */
	init() {
		if ( ! this.link ) {
			return;
		}
		let username = null;
		try {
			username = this.storage.getItem( AccountLink.STORAGE_KEY );
		} catch ( error ) {
			console.warn( '[AccountLink] storage is not available', error );
		}
		document.documentElement.classList.toggle( 'logged', Boolean( username ) );
		if ( this.name && username ) {
			this.name.textContent = username;
		}
	}
}
