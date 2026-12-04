import '../scss/chat.scss';
import { Page } from '../js/Page.js';
import { ChatApp } from './ChatApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-kind]', ( root ) => new ChatApp( root ).start() );
