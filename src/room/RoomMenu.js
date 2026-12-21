// The hall's menu: while one plays, only the credits (and, seated, the betting terminal) are on the screen; Escape,
// or the Menu button of touch screens, opens the menu with every option of the page. It is a modal <dialog>: the hall
// behind it is inert, so the camera no longer follows the mouse, and the keyboard's focus is in the menu. Escape again
// or Resume closes it; Resume also takes the mouse back (a pointer lock needs a click). When the browser ends the
// pointer lock itself (its own Escape), the menu opens too.

const LATE_ESCAPE_MS = 300; // an Escape that ended the pointer lock may reach the page just after the menu opened

export class RoomMenu {
	/**
	 * @param {HTMLElement} root the page's [data-roulette-room], with the [data-room-menu] dialog in it
	 * @param {HTMLCanvasElement} canvas the hall, which takes the mouse
	 * @param {AbortSignal} signal ends the listening
	 */
	constructor( root, canvas, signal ) {
		this.root = root;
		this.canvas = canvas;
		this.dialog = root.querySelector( '[data-room-menu]' );
		this.opener = root.querySelector( '[data-room-menu-open]' );
		if ( ! this.dialog || ! canvas ) {
			throw new Error( 'the hall\'s page is missing its menu or canvas' );
		}
		this.unlockedMs = -Infinity; // when the end of a pointer lock opened the menu
		this.letGo = false; // the page ends the pointer lock itself (seated, or opening the menu): no menu for that
		this.#listen( signal );
	}

	/** Opens the menu (gives the mouse back first). */
	show() {
		if ( this.dialog.open ) {
			return;
		}
		this.release();
		this.dialog.showModal();
		this.opener?.setAttribute( 'aria-expanded', 'true' );
	}

	/** Closes the menu; with `takeMouse` (Resume) the mouse looks round again at once, where it can. */
	hide( takeMouse = false ) {
		if ( this.dialog.open ) {
			this.dialog.close();
		}
		const seated = this.root.hasAttribute( 'data-seated' ); // seated, the mouse is for the betting table
		if ( takeMouse && ! seated && window.matchMedia( '(pointer: fine)' ).matches ) {
			Promise.resolve( this.canvas.requestPointerLock?.() ).catch( ( error ) => console.warn( '[Roulette room] the mouse stays free:', error ) );
		}
	}

	/** Ends the pointer lock without opening the menu for it. */
	release() {
		if ( document.pointerLockElement === this.canvas ) {
			this.letGo = true;
			document.exitPointerLock();
		}
	}

	#listen( signal ) {
		const { dialog } = this;
		// Capture: before anything in the page (the betting board) sees it.
		document.addEventListener( 'keydown', ( event ) => {
			if ( event.key !== 'Escape' || event.repeat ) {
				return;
			}
			if ( ! dialog.open ) {
				event.preventDefault();
				this.show();
			} else if ( performance.now() - this.unlockedMs < LATE_ESCAPE_MS ) {
				event.preventDefault(); // the pointer lock's own Escape, arriving after it opened the menu: kept open
			}
		}, { signal, capture: true } );
		document.addEventListener( 'pointerlockchange', () => {
			if ( document.pointerLockElement === this.canvas ) {
				return;
			}
			if ( this.letGo ) {
				this.letGo = false;
			} else if ( ! this.dialog.open ) {
				this.unlockedMs = performance.now();
				this.show();
			}
		}, { signal } );
		// Closed by Escape (the dialog's own) or by a button: the focus goes back to where it was, or to the hall.
		dialog.addEventListener( 'close', () => {
			this.opener?.setAttribute( 'aria-expanded', 'false' );
			if ( ! this.root.contains( document.activeElement ) ) {
				this.canvas.focus();
			}
		}, { signal } );
		this.opener?.addEventListener( 'click', () => this.show(), { signal } );
		// Resume, a view, sitting down or standing up: what was asked is done, and the game goes on.
		dialog.addEventListener( 'click', ( event ) => {
			const button = event.target.closest( '[data-room-resume], [data-view], [data-room-sit], [data-room-stand]' );
			if ( button ) {
				this.hide( button.hasAttribute( 'data-room-resume' ) );
			}
		}, { signal } );
	}
}
