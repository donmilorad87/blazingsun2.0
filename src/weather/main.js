import '../scss/chat.scss';
import '../scss/weather.scss';
import { Page } from '../js/Page.js';
import { WeatherApp } from './WeatherApp.js';

// The page's header, footer and theme are run by the main bundle (src/main.js), loaded next to this one.
Page.mount( '[data-weather]', ( root ) => new WeatherApp( root ).mount() );
