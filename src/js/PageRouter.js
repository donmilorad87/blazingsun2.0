import { Page } from './Page.js';

const HEADER = 'X-Blazing-Visit';
// Same-origin addresses that are not pages of this app: the API, the admin portal, uploads, the old projects kept as
// they were (Blazing Sun Old under /old/, Slot Machine Old under /slotm/) and files.
// The old projects are whole documents of their own: they are shown in a frame over the open page, so opening and
// leaving them does not reload this one. Opened directly (or reloaded), they are their own page as ever.
const FRAMED = /^\/(old|slotm)(\/|$)/;
// Both were laid out for a desktop window (a phone shows them zoomed out, as they have no viewport tag): a frame as
// narrow as a phone would break that, so there they load as their own page.
const FRAME_MIN_WIDTH = '(min-width: 980px)';
const FRAME_HOME = 'blazing:home'; // posted by an old project's logo: back to the home page of this site
const NOT_A_PAGE = /^\/(api|adminportal|uploads|old|slotm)(\/|$)|\.[a-z0-9]+$/i;

/**
 * In-page navigation, in the manner of Inertia: a click on a link to another page of this site asks the server for
 * that page with the header X-Blazing-Visit and gets JSON back ({ url, lang, title, assets, regions }) instead of
 * HTML. The router swaps the HTML of every [data-region] element, loads the page's bundles and updates the
 * address, the title and the history, so Back and Forward work and nothing reloads.
 *
 * A normal page load happens instead when the answer is not such a page, the language changes (the whole header
 * is translated) or the site was deployed since this page was opened (its bundles are no longer the current ones).
 * Links to other origins (the products on their own subdomains) are never touched.
 */
export class PageRouter {
	constructor( doc = document, win = window ) {
		this.doc = doc;
		this.win = win;
		this.shown = win.location.pathname + win.location.search;
		this.visits = 0;
		this.frame = null;
		this.titleUnderFrame = '';
		this.scripts = new Set( [ ...doc.querySelectorAll( 'script[type="module"][src]' ) ].map( ( script ) => script.getAttribute( 'src' ) ) );
	}

	init() {
		// The page under an address arrives after the browser would restore the scroll position: do it here.
		this.win.history.scrollRestoration = 'manual';
		this.doc.addEventListener( 'click', ( event ) => this.#onClick( event ) );
		this.win.addEventListener( 'popstate', ( event ) => this.#onPopState( event ) );
		this.win.addEventListener( 'message', ( event ) => {
			if ( this.frame && event.origin === this.win.location.origin && event.source === this.frame.contentWindow && event.data === FRAME_HOME ) {
				this.#closeFrame();
				this.visit( new URL( '/', this.win.location.href ), { replace: true } );
			}
		} );
		this.doc.addEventListener( Page.VISIT, ( event ) => {
			event.preventDefault();
			this.visit( new URL( event.detail.url, this.win.location.href ), { replace: event.detail.replace } );
		} );
	}

	#onClick( event ) {
		const link = event.target instanceof Element ? event.target.closest( 'a[href]' ) : null;
		const modified = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
		if ( ! link || event.defaultPrevented || modified || link.hasAttribute( 'download' ) || ( link.target && link.target !== '_self' ) ) {
			return;
		}
		const url = new URL( link.href, this.win.location.href );
		if ( url.origin === this.win.location.origin && FRAMED.test( url.pathname ) && this.win.matchMedia( FRAME_MIN_WIDTH ).matches ) {
			event.preventDefault();
			this.win.history.replaceState( { ...this.win.history.state, scrollY: this.win.scrollY }, '' );
			this.win.history.pushState( {}, '', url.pathname );
			this.#openFrame( url.pathname, link.textContent.trim() );
			return;
		}
		if ( url.origin !== this.win.location.origin || NOT_A_PAGE.test( url.pathname ) ) {
			return;
		}
		if ( url.pathname + url.search === this.shown ) {
			// The open page: a #section link glides there (the browser's own jump would fire popstate, which
			// #onPopState answers instantly); a plain link scrolls up instead of reloading.
			event.preventDefault();
			const target = url.hash.length > 1 ? this.doc.getElementById( decodeURIComponent( url.hash.slice( 1 ) ) ) : null;
			if ( ! target ) {
				this.win.scrollTo( { top: 0, behavior: 'instant' } );
				return;
			}
			if ( url.hash !== this.win.location.hash ) {
				this.win.history.pushState( {}, '', url.hash );
			}
			target.scrollIntoView( { behavior: this.win.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ? 'instant' : 'smooth' } );
			return;
		}
		event.preventDefault();
		this.visit( url );
	}

	#onPopState( event ) {
		const { pathname, search, hash } = this.win.location;
		const scrollY = event.state?.scrollY ?? null;
		if ( FRAMED.test( pathname ) ) {
			this.#openFrame( pathname, pathname ); // Forward, back into the old project
			return;
		}
		this.#closeFrame();
		if ( pathname + search === this.shown ) {
			this.#scroll( hash, scrollY ); // Back or Forward between sections of the open page
			return;
		}
		this.visit( new URL( this.win.location.href ), { traversal: true, scrollY } );
	}

	/**
	 * Shows the page at `url`.
	 *
	 * @param {URL} url
	 * @param {{ replace?: boolean, traversal?: boolean, scrollY?: number|null }} options `replace` takes the place of
	 *   the current history entry; `traversal` is Back/Forward (the address already changed); `scrollY` restores a position
	 */
	async visit( url, { replace = false, traversal = false, scrollY = null } = {} ) {
		const visit = ++this.visits;
		const reload = () => ( traversal ? this.win.location.reload() : this.win.location[ replace ? 'replace' : 'assign' ]( url.href ) );
		let page;
		try {
			const response = await this.win.fetch( url.pathname + url.search, { headers: { [ HEADER ]: 'true', Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' } );
			if ( ! response.ok || ! response.headers.has( HEADER ) ) {
				throw new Error( `not a page of this app (HTTP ${ response.status })` );
			}
			page = await response.json();
		} catch ( error ) {
			console.warn( '[PageRouter] loading the page normally:', error );
			reload();
			return;
		}
		if ( visit !== this.visits ) {
			return; // a later click or Back won
		}
		if ( page.lang !== this.doc.documentElement.lang || ! page.assets.js.some( ( src ) => this.scripts.has( src ) ) ) {
			reload();
			return;
		}

		await this.#loadStyles( page.assets.css );
		if ( visit !== this.visits ) {
			return;
		}
		this.doc.dispatchEvent( new CustomEvent( Page.LEAVING ) );
		if ( ! traversal ) {
			// Remember where this page was scrolled to, for Back.
			this.win.history.replaceState( { ...this.win.history.state, scrollY: this.win.scrollY }, '' );
			this.win.history[ replace ? 'replaceState' : 'pushState' ]( {}, '', page.url + url.search + url.hash );
		}
		this.shown = this.win.location.pathname + this.win.location.search;
		await this.#transition( () => this.#swap( page ) );
		this.doc.dispatchEvent( new CustomEvent( Page.SHOWN, { detail: page } ) );
		// Bundles this document has not loaded yet (they mount their app themselves). After the event, so that a
		// bundle's first run and the event do not both mount it.
		await Promise.all( page.assets.js.filter( ( src ) => ! this.scripts.has( src ) ).map( ( src ) => {
			this.scripts.add( src );
			return import( /* @vite-ignore */ src ).catch( ( error ) => console.error( `[PageRouter] could not load ${ src }`, error ) );
		} ) );
		this.#scroll( url.hash, scrollY );
	}

	/**
	 * Changes the page inside a view transition (the browser cross-fades the old and the new picture), where the
	 * browser has them and the visitor did not ask for less motion. Resolves when the change is made.
	 */
	#transition( change ) {
		if ( ! this.doc.startViewTransition || this.win.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
			change();
			return Promise.resolve();
		}
		const transition = this.doc.startViewTransition( change );
		transition.ready.catch( () => {} ); // skipped because a newer change started: the change itself is still made
		return transition.updateCallbackDone;
	}

	/** Shows an old project over the open page, which stays loaded underneath (and out of reach of the keyboard). */
	#openFrame( path, title ) {
		this.#closeFrame();
		this.titleUnderFrame = this.doc.title;
		const frame = Object.assign( this.doc.createElement( 'iframe' ), { className: 'old-frame', src: path, title } );
		this.frame = frame;
		[ ...this.doc.body.children ].forEach( ( element ) => ( element.inert = true ) );
		this.doc.documentElement.classList.add( 'has-old-frame' );
		this.doc.title = title;
		this.#transition( () => {
			if ( this.frame === frame ) {
				this.doc.body.append( frame );
				frame.focus();
			}
		} );
	}

	#closeFrame() {
		if ( ! this.frame ) {
			return;
		}
		const frame = this.frame;
		this.frame = null;
		this.#transition( () => frame.remove() );
		[ ...this.doc.body.children ].forEach( ( element ) => ( element.inert = false ) );
		this.doc.documentElement.classList.remove( 'has-old-frame' );
		this.doc.title = this.titleUnderFrame;
	}

	/** Puts the page's regions in place of the open page's; the HTML is the server's own rendering of the page. */
	#swap( page ) {
		for ( const [ name, html ] of Object.entries( page.regions ) ) {
			const template = this.doc.createElement( 'template' );
			template.innerHTML = html;
			this.doc.querySelector( `[data-region="${ CSS.escape( name ) }"]` )?.replaceWith( template.content );
		}
		this.doc.title = page.title;
		// Keyboard and screen-reader users continue from the new content, not from a link that is gone.
		const main = this.doc.querySelector( 'main' );
		main.tabIndex = -1;
		main.focus( { preventScroll: true } );
	}

	/** Adds the stylesheets the page needs and waits for them, so it never shows unstyled. */
	#loadStyles( hrefs ) {
		return Promise.all( hrefs.filter( ( href ) => ! this.doc.querySelector( `link[rel="stylesheet"][href="${ CSS.escape( href ) }"]` ) ).map( ( href ) => new Promise( ( resolve ) => {
			const link = Object.assign( this.doc.createElement( 'link' ), { rel: 'stylesheet', href } );
			link.addEventListener( 'load', resolve );
			link.addEventListener( 'error', () => {
				console.error( `[PageRouter] could not load ${ href }` );
				resolve();
			} );
			this.doc.head.append( link );
		} ) ) );
	}

	#scroll( hash, scrollY ) {
		// Instantly: the site's smooth scrolling is for links within a page.
		if ( scrollY !== null ) {
			this.win.scrollTo( { top: scrollY, behavior: 'instant' } );
			return;
		}
		const target = hash.length > 1 ? this.doc.getElementById( decodeURIComponent( hash.slice( 1 ) ) ) : null;
		if ( target ) {
			target.scrollIntoView( { behavior: 'instant' } );
		} else {
			this.win.scrollTo( { top: 0, behavior: 'instant' } );
		}
	}
}
