import '../scss/space.scss';
import { Page } from '../js/Page.js';

// Blazing Sun in Space keeps the design of the project it came from: its home page is a whole document of its own
// (server/templates/space/home.html.twig), shown in a frame that fills the window, behind this site's header and
// footer. Its games (/games/slot/, /games/roulette/) are not framed: they are the whole page, without this site.
Page.mount( '[data-space]', ( root ) => {
	const frame = Object.assign( document.createElement( 'iframe' ), { className: 'space__frame', src: `/api/space/page/home${ window.location.search }`, title: 'Blazing Sun in Space' } );
	// The frame fills the window behind the site's header and footer, so the sky is seen through them; its page
	// keeps its content between them (--site-top and --site-bottom in main.css).
	const inset = () => {
		const page = frame.contentDocument?.documentElement;
		page?.style.setProperty( '--site-top', `${ document.querySelector( '.site-header' )?.offsetHeight ?? 0 }px` );
		page?.style.setProperty( '--site-bottom', `${ document.querySelector( '.site-footer' )?.offsetHeight ?? 0 }px` );
	};
	// The frame's page follows the site's theme (frame.js reads it at the start): stars in the dark, clear in the light.
	const theme = ( event ) => frame.contentDocument?.documentElement.classList.toggle( 'light', event.detail.isLight );
	frame.addEventListener( 'load', inset );
	window.addEventListener( 'resize', inset );
	document.addEventListener( 'themechange', theme );
	document.addEventListener( Page.LEAVING, () => {
		window.removeEventListener( 'resize', inset );
		document.removeEventListener( 'themechange', theme );
	}, { once: true } );
	root.append( frame );
} );
