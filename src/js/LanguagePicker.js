/**
 * A header dropdown: the flag language picker and the Products, Games and profile menus. The options are plain links rendered by PHP
 * (each language has its own URL: /, /sr/, …); this only opens and closes the menu its button names in aria-controls.
 */
export class LanguagePicker {
	constructor( container ) {
		this.container = container;
		this.current = container.querySelector( '[aria-controls]' );
	}

	/** Looked up each time: an in-page visit replaces the menu with the new page's. */
	get menu() {
		return this.container.querySelector( `#${ this.current.getAttribute( 'aria-controls' ) }` );
	}

	init() {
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
		this.menu.hidden = ! isOpen;
		this.current.setAttribute( 'aria-expanded', String( isOpen ) );
	}
}
