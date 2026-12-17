// The form, panel and button styles are shared with the chat pages.
import '../scss/chat.scss';
import '../scss/account.scss';
import { Page } from '../js/Page.js';
import { LoginApp } from './LoginApp.js';
import { ProfileApp } from './ProfileApp.js';
import { WalletApp } from './WalletApp.js';
import { PrivacyApp } from './PrivacyApp.js';
import { GuestRequestApp } from './GuestRequestApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
// Not the CV editor (/settings/cv/): its own bundle (cv.js) mounts it, and LoginApp here would send a logged-in visitor to /settings/.
Page.mount( '[data-account]:not([data-account="cv"])', ( root ) => new ( { profile: ProfileApp, wallet: WalletApp, privacy: PrivacyApp, 'privacy-request': GuestRequestApp }[ root.dataset.account ] || LoginApp )( root ).start() );
