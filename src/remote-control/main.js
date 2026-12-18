import '../scss/remote-control.scss';
import { Page } from '../js/Page.js';
import { platformOf } from './platform.js';

// Progressive enhancement only: the page is complete without this. It marks the download card of the visitor's system.
Page.mount( '[data-remote-control]', ( root ) => {
	const card = root.querySelector( `.remote__card[data-os="${ platformOf( navigator ) }"]` );
	if ( ! card ) {
		return;
	}
	card.classList.add( 'is-yours' );
	card.querySelector( '.remote__yours' )?.removeAttribute( 'hidden' );
} );
