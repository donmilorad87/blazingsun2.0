// Takes away the loading screen of the 3D roulette (space/roulette-loading.html.twig) once there is something to see.
export function doneLoading() {
	const screen = document.querySelector( '.roulette-loading' );
	if ( ! screen || screen.classList.contains( 'roulette-loading--done' ) ) {
		return;
	}
	screen.classList.add( 'roulette-loading--done' );
	screen.setAttribute( 'aria-hidden', 'true' );
	screen.addEventListener( 'transitionend', () => screen.remove(), { once: true } );
}
