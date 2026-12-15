/**
 * Places a dropdown's menu: under its button from the button's left edge, or, when it would pass the right end of
 * the row of controls it is in (always so for the last one), ending at that right end. Sets --menu-left (_header.scss).
 *
 * @param {HTMLElement} container the dropdown: the button and its menu
 * @param {HTMLElement} menu      the open menu
 */
export const alignDropdown = ( container, menu ) => {
	const rowRight = container.parentElement.getBoundingClientRect().right;
	const overflow = container.getBoundingClientRect().left + menu.offsetWidth - rowRight;
	container.style.setProperty( '--menu-left', `${ Math.min( 0, -overflow ) }px` );
};

/** The room between a menu and a group's menu beside it (_header.scss: .products-menu__sub). */
const FLYOUT_GAP_PX = 8;

/**
 * A group in a menu (Legacy projects) opens its links beside the menu: on the right, or on the left when they would
 * pass the right end of the row of controls (the right edge of "Log in", the last one). On a screen too narrow for
 * either side (a phone) they open under the group's label, inside the menu.
 *
 * @param {HTMLElement} container the dropdown: the button and its menu
 * @param {HTMLElement} menu      the open menu, already in its place
 */
export const placeFlyouts = ( container, menu ) => {
	const rowRight = container.parentElement.getBoundingClientRect().right;
	const { left, right } = menu.getBoundingClientRect();
	menu.querySelectorAll( '.products-menu__sub' ).forEach( ( sub ) => {
		sub.classList.remove( 'products-menu__sub--left', 'products-menu__sub--under' ); // measured as the menu beside
		const room = FLYOUT_GAP_PX + sub.offsetWidth;
		if ( right + room > rowRight ) {
			sub.classList.add( left - room < 0 ? 'products-menu__sub--under' : 'products-menu__sub--left' );
		}
	} );
};

/**
 * A header dropdown: the flag language picker and the Products, Games and profile menus. The options are plain links rendered by PHP
 * (each language has its own URL: /, /sr/, …); this only opens and closes the menu its button names in aria-controls.
 */
export class LanguagePicker {
	/** @param {Element|null} container null where the page has no such menu (a CV with its own header, or none) */
	constructor( container ) {
		this.container = container;
		this.current = container?.querySelector( '[aria-controls]' );
	}

	/** Looked up each time: an in-page visit replaces the menu with the new page's. */
	get menu() {
		return this.container.querySelector( `#${ this.current.getAttribute( 'aria-controls' ) }` );
	}

	init() {
		if ( ! this.container ) {
			return;
		}
		// The mouse opens the menu by pointing at it; a tap or the keyboard toggles it.
		const hovers = ( event ) => event.pointerType === 'mouse';
		this.container.addEventListener( 'pointerenter', ( event ) => hovers( event ) && this.setOpen( true ) );
		this.container.addEventListener( 'pointerleave', ( event ) => hovers( event ) && this.setOpen( false ) );
		this.current.addEventListener( 'click', ( event ) => this.setOpen( event.pointerType === 'mouse' || this.menu.hidden ) );
		document.addEventListener( 'click', ( event ) => {
			if ( ! this.container.contains( event.target ) ) {
				this.setOpen( false );
			}
		} );
		// A chosen item closes the menu: an in-page visit keeps the header as it is.
		this.container.addEventListener( 'click', ( event ) => {
			if ( event.target.closest( 'a' ) ) {
				this.setOpen( false );
			}
		} );
		this.container.addEventListener( 'keydown', ( event ) => {
			if ( event.key === 'Escape' && ! this.menu.hidden ) {
				this.setOpen( false );
				this.current.focus();
			}
		} );
	}

	setOpen( isOpen ) {
		if ( ! this.container ) {
			return;
		}
		this.menu.hidden = ! isOpen;
		this.current.setAttribute( 'aria-expanded', String( isOpen ) );
		if ( isOpen ) {
			alignDropdown( this.container, this.menu );
			placeFlyouts( this.container, this.menu );
		}
	}
}
