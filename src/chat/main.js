import '../scss/chat.scss';
import { ChatApp } from './ChatApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
new ChatApp( document.querySelector( '[data-kind]' ) ).start();
