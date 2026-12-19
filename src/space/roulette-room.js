// The hall of roulettes (/games/roulette-room/, server/templates/space/roulette-room.html.twig): a 3D hall with four
// electronic roulettes (src/room). The server hands over the four wheels' pockets (data-wheels, from RouletteGame).
import '../scss/roulette-room.scss';
import './frame.js';
import { doneLoading } from './loading.js';
import { RoomApp } from '../room/RoomApp.js';

const root = document.querySelector( '[data-roulette-room]' );
try {
	new RoomApp( root, { wheels: JSON.parse( root.dataset.wheels ), onFirstFrame: doneLoading } );
} catch ( error ) {
	console.error( '[Roulette room] the hall did not open:', error );
	doneLoading();
}
