// Vite entry for the CV page of the settings (/settings/cv/).
import '../scss/chat.scss';
import '../scss/account.scss';
import '../scss/cv-editor.scss';
import { Page } from '../js/Page.js';
import { CvApp } from './CvApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-account="cv"]', ( root ) => new CvApp( root ).start() );
