/**
 * A header dropdown: the flag language picker and the Products menu. The options are plain links rendered by PHP
 * (each language has its own URL: /, /sr/, …); this only opens and closes the menu its button names in aria-controls.
 */
export class LanguagePicker {
	constructor( container ) {
		this.container = container;
		this.current = container.querySelector( '[aria-controls]' );
		this.menu = container.querySelector( `#${ this.current.getAttribute( 'aria-controls' ) }` );
	}

	init() {
		this.current.addEventListener( 'click', () => this.setOpen( this.menu.hidden ) );
		document.addEventListener( 'click', ( event ) => {
			if ( ! this.container.contains( event.target ) ) {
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
