/**
 * What a page's own bundle (chat, bingo, account) needs from the in-page navigation (PageRouter.js). Pages change
 * without a reload, so a bundle is loaded once and mounts its app every time its page is shown.
 */
export class Page {
	/** Sent on `document` after a page's HTML was swapped in. */
	static SHOWN = 'blazing:page';

	/** Sent on `document` just before a page's HTML is taken away: apps end what is still running. */
	static LEAVING = 'blazing:leave';

	/** Asks the router to open an address; cancelled by the router when it takes over. */
	static VISIT = 'blazing:visit';

	/**
	 * Calls `mount( root )` now and after every in-page visit, whenever the page has an element matching `selector`.
	 *
	 * @param {string} selector
	 * @param {function(Element): void} mount
	 */
	static mount( selector, mount ) {
		const run = () => {
			const root = document.querySelector( selector );
			// Once per element: the bundle's first run and the router's event can both see a fresh page.
			if ( root && ! ( 'mounted' in root.dataset ) ) {
				root.dataset.mounted = '';
				mount( root );
			}
		};
		run();
		document.addEventListener( Page.SHOWN, run );
	}

	/**
	 * A page that needs the account sends a visitor to the login page, which also leads to the registration; logging
	 * in leads back to the open address.
	 */
	static toLogin() {
		Page.visit( `/login/?next=${ window.location.pathname }`, true );
	}

	/** Opens an address of this site without a reload (with one, when the router is not running). */
	static visit( url, replace = false ) {
		const unhandled = document.dispatchEvent( new CustomEvent( Page.VISIT, { detail: { url, replace }, cancelable: true } ) );
		if ( unhandled ) {
			window.location[ replace ? 'replace' : 'assign' ]( url );
		}
	}
}
