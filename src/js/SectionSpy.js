/**
 * Marks the menu link of the section that is on screen (aria-current="location"; lit by _header.scss). A section
 * counts as on screen while it crosses the middle line of the window; above the first one (the banner) no link is lit.
 */
export class SectionSpy {
	constructor( doc = document ) {
		this.doc = doc;
	}

	/** Run again after every in-page visit: the menu and the sections are new elements then. */
	init() {
		this.observer?.disconnect();
		const links = new Map();
		this.doc.querySelectorAll( '.site-nav__links a[href^="#"]' ).forEach( ( link ) => {
			const section = this.doc.getElementById( link.hash.slice( 1 ) );
			if ( section ) {
				links.set( section, link );
			}
		} );
		if ( ! links.size || ! ( 'IntersectionObserver' in window ) ) {
			return;
		}
		this.observer = new IntersectionObserver( ( entries ) => {
			entries.forEach( ( entry ) => {
				const link = links.get( entry.target );
				if ( entry.isIntersecting ) {
					links.forEach( ( other ) => other.removeAttribute( 'aria-current' ) );
					link.setAttribute( 'aria-current', 'location' );
				} else {
					link.removeAttribute( 'aria-current' );
				}
			} );
		}, { rootMargin: '-50% 0px -50% 0px' } );
		links.forEach( ( link, section ) => this.observer.observe( section ) );
	}
}
