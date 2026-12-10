import '../scss/space.scss';
import { Page } from '../js/Page.js';

// Blazing Sun in Space keeps the design of the project it came from: its pages are whole documents of their own
// (server/templates/space), shown in a frame that fills the window, behind this site's header and footer.
const PAGES = { '/space/': 'home', '/games/slot/': 'slot-machine', '/games/roulette/': 'roulette' };
// The roulette's tables have addresses of their own: /games/roulette/mini/ shows /api/space/page/roulette/mini; its
// admin page (/games/roulette/admin/) is shown the same way.
const TABLE = /^\/games\/roulette\/(american|french|triple-zero|mini|admin)\/$/;
// A page shown in the frame: [page, the roulette's table or undefined].
const SHOWN = /^\/api\/space\/page\/([a-z0-9-]+)(?:\/([a-z-]+))?$/;
// The roulette is a table that takes the whole window: the site's header and footer step aside, as for a full screen.
const BARE = [ 'roulette' ];
// The slot machine is laid out for a 1024px window (its page sets that viewport): on a narrower one it is its own page.
const SLOT_MIN_WIDTH = 980; // the same test as in frame.js

Page.mount( '[data-space]', ( root ) => {
	const path = window.location.pathname.replace( /^\/[a-z]{2}(?=\/(space|games)\/)/, '' );
	const table = path.match( TABLE )?.[ 1 ];
	const page = table ? 'roulette' : PAGES[ path ] ?? 'home';
	const source = `/api/space/page/${ page }${ table ? `/${ table }` : '' }${ window.location.search }`;
	if ( page === 'slot-machine' && Math.min( window.screen.width, window.innerWidth ) < SLOT_MIN_WIDTH ) {
		window.location.replace( source );
		return;
	}
	const frame = Object.assign( document.createElement( 'iframe' ), { className: 'space__frame', src: source, title: 'Blazing Sun in Space' } );
	// Links inside the frame change only the frame: the address bar follows, so a reload opens the same page.
	frame.addEventListener( 'load', () => {
		const [ , shown, shownTable ] = frame.contentWindow.location.pathname.match( SHOWN ) ?? [];
		const address = Object.keys( PAGES ).find( ( at ) => PAGES[ at ] === shown );
		if ( address && root.isConnected ) {
			window.history.replaceState( window.history.state, '', address + ( shownTable ? `${ shownTable }/` : '' ) );
		}
	} );
	// The frame fills the window behind the site's header and footer, so the sky is seen through them; its page
	// keeps its content between them (--site-top and --site-bottom in main.css).
	const inset = () => {
		const page = frame.contentDocument?.documentElement;
		page?.style.setProperty( '--site-top', `${ document.querySelector( '.site-header' )?.offsetHeight ?? 0 }px` );
		page?.style.setProperty( '--site-bottom', `${ document.querySelector( '.site-footer' )?.offsetHeight ?? 0 }px` );
	};
	// The slot machine's full-screen mode takes the whole window: the header and footer step aside.
	const aside = () => {
		const shown = frame.contentWindow.location.pathname.match( SHOWN )?.[ 1 ];
		document.documentElement.classList.toggle( 'space-fullscreen', BARE.includes( shown ) || frame.contentDocument.body.classList.contains( 'slot-canvas-fullscreen' ) );
	};
	const fullscreen = new MutationObserver( aside );
	frame.addEventListener( 'load', () => {
		aside();
		inset();
		fullscreen.disconnect();
		fullscreen.observe( frame.contentDocument.body, { attributes: true, attributeFilter: [ 'class' ] } );
	} );
	window.addEventListener( 'resize', inset );
	document.addEventListener( Page.LEAVING, () => {
		window.removeEventListener( 'resize', inset );
		fullscreen.disconnect();
		document.documentElement.classList.remove( 'space-fullscreen' );
	}, { once: true } );
	root.append( frame );
} );
