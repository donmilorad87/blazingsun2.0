// The form, panel and button styles are shared with the chat pages.
import '../scss/chat.scss';
import '../scss/solitaire.scss';
import { Page } from '../js/Page.js';
import { KlondikeApp } from './KlondikeApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-solitaire]', ( root ) => new KlondikeApp( root ).start() );
