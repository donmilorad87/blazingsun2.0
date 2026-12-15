// What every page of Blazing Sun in Space does besides its own script: the game's messages, and where the page
// belongs: the home page in the frame of /space/ (shell.js), and the games
// (slot machine, roulette) as the whole page at their own address (/games/slot/, /games/roulette/…).

const { spaceAddress } = document.body.dataset;
// In the site's frame the page takes the site's theme; shell.js follows the changes. On its own it stays dark.
if ( window.top !== window ) {
	document.documentElement.classList.toggle( 'light', window.parent.document.documentElement.classList.contains( 'light' ) );
}
// Under its API address the document was opened on its own: it goes to the address it belongs at.
const atApiAddress = window.location.pathname.startsWith( '/api/' );
if ( window.top === window && atApiAddress ) {
	window.location.replace( Object.assign( new URL( spaceAddress, window.location.origin ), { search: window.location.search } ) );
}
// A game is at its own address, which may start with a language (/sr/games/slot/): the login leads back there.
const loginNext = atApiAddress ? spaceAddress : window.location.pathname;

// Visitors see the games; playing needs the account. When the API refuses an action (401: not logged in, or the
// session ended), the whole window goes to the login page, which leads to the registration and back to the game.
const send = window.fetch;
window.fetch = async ( ...request ) => {
	const response = await send( ...request );
	if ( response.status === 401 && request[ 1 ]?.method === 'POST' ) {
		window.top.location.assign( `/login/?next=${ loginNext }` );
	}
	return response;
};

window.showToast = ( message, type = 'info' ) => {
	const toast = Object.assign( document.createElement( 'div' ), { className: `toast toast--${ type }`, textContent: message } );
	document.body.append( toast );
	setTimeout( () => toast.remove(), 3200 );
};
