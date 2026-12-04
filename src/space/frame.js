// What every page of Blazing Sun in Space does besides its own script: the game's messages, and where the page
// belongs (in the frame of /space/…, see shell.js; the wallet in the frame of /profile/).

// The slot machine is laid out for a 1024px window: on a narrower one it is shown as its own page, without the frame.
const { spacePage, spaceAddress } = document.body.dataset;
// The screen counts too: on a phone this page's own 1024px viewport makes the window look wide.
const standaloneSlot = spacePage === 'slot-machine' && Math.min( window.screen.width, window.innerWidth ) < 980;
if ( window.top === window && ! standaloneSlot ) {
	window.location.replace( Object.assign( new URL( spaceAddress, window.location.origin ), { search: window.location.search } ) );
} else if ( window.top !== window && standaloneSlot ) {
	window.top.location.replace( window.location.href );
}

// Visitors see the games; playing needs the account. When the API refuses an action (401: not logged in, or the
// session ended), the whole window goes to the login page, which leads to the registration and back to the game.
const send = window.fetch;
window.fetch = async ( ...request ) => {
	const response = await send( ...request );
	if ( response.status === 401 && request[ 1 ]?.method === 'POST' ) {
		window.top.location.assign( `/login/?next=${ spaceAddress }` );
	}
	return response;
};

window.showToast = ( message, type = 'info' ) => {
	const toast = Object.assign( document.createElement( 'div' ), { className: `toast toast--${ type }`, textContent: message } );
	document.body.append( toast );
	setTimeout( () => toast.remove(), 3200 );
};
