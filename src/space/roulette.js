// The roulette (/games/roulette/): the 3D table (roulette-3.js) with a choice of tables. The page first shows a menu
// (roulette-menu.html.twig): American (0 and 00), French (a single 0, with the racetrack zones Voisins du zéro, Jeu 0,
// Tiers and Orphelins), triple zero (0, 00 and 000) or mini (0 to 12, a smaller table and racetrack). The server hands
// the game the chosen wheel (/games/roulette/{table}/, data-wheel); the game's own script (roulette-script.html) lays
// its table and racetrack out for it.
import './roulette.css';
import './roulette-2.css';
import './roulette-menu.css';
import './frame.js';
import { doneLoading } from './loading.js';

// The menu has no game (nor the game's own script, which the table builds on): the table loads with the table only.
const table = document.querySelector( 'mini-roulette-table' );
if ( table ) {
	// Here the wheel stops first (roulette-2.js): once the ball has done bouncing the wheel runs out, the number is
	// the winner when it stands still, and only then the trapdoor opens and the ball drops.
	table.setAttribute( 'data-stop-first', '' );
	import( './roulette-3.js' ).catch( ( error ) => {
		console.error( '[Roulette] the table did not load:', error );
		doneLoading();
	} );
} else {
	doneLoading(); // the menu is all there
}
