// The form, panel and button styles are shared with the chat pages.
import '../scss/chat.scss';
import '../scss/account.scss';
import { Page } from '../js/Page.js';
import { LoginApp } from './LoginApp.js';
import { ProfileApp } from './ProfileApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-account]', ( root ) => new ( root.dataset.account === 'profile' ? ProfileApp : LoginApp )( root ).start() );
