import '../scss/snow.scss';
import { Page } from '../js/Page.js';
import { startSnow } from './SnowScene.js';
import { startSnowSound } from './SnowSound.js';
import { startDiscoBall } from './DiscoBall.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-snow]', ( root ) => {
	const footerHeight = document.querySelector( '.site-footer' )?.offsetHeight ?? 0;
	const stopSnow = startSnow( root.querySelector( '#snow' ), footerHeight );
	const disco = startDiscoBall();
	const stopSound = startSnowSound( root.querySelector( '.snow__sound' ), disco.setPlaying, footerHeight );
	document.addEventListener( Page.LEAVING, () => {
		stopSnow();
		stopSound();
		disco.stop();
	}, { once: true } );
} );
