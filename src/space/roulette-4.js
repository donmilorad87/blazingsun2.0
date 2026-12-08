// Roulette 4 (/games/roulette-4/): Roulette 3's table (roulette-3.js) with a choice of tables. The page first shows a
// menu (roulette-4-menu.html.twig): American (0 and 00), French (a single 0, with the racetrack zones Voisins du zéro,
// Jeu 0, Tiers and Orphelins), triple zero (0, 00 and 000) or mini (0 to 12, a smaller table and racetrack). The
// server hands the game the chosen wheel (/games/roulette-4/{table}/, data-wheel); the game's own script (roulette-script.html) lays
// its table and racetrack out for it.
import './roulette.css';
import './roulette-2.css';
import './roulette-4.css';
import './frame.js';
import { doneLoading } from './loading.js';

// The menu has no game (nor the game's own script, which the table builds on): the table loads with the table only.
if ( document.querySelector( 'mini-roulette-table' ) ) {
	import( './roulette-3.js' ).catch( ( error ) => {
		console.error( '[Roulette 4] the table did not load:', error );
		doneLoading();
	} );
} else {
	doneLoading(); // the menu is all there
}
