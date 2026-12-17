import { AccountRules } from './AccountRules.js';

/**
 * An account form whose fields are checked against AccountRules. Under every input named X the form has an element
 * [data-error="X"] for its message.
 *
 * - While typing, a field with text shows what is wrong with it; an emptied field loses its message.
 * - Sending the form checks every field, also the empty ones. With a mistake the first wrong field gets the focus
 *   and nothing is sent; otherwise `onSubmit( form )` runs with the buttons disabled.
 * - Messages are not shown when a field is left: one appearing then would move the button away from under the click.
 */
export class ValidatedForm {
	/**
	 * @param {HTMLFormElement} form
	 * @param {function(HTMLFormElement): Promise<void>} onSubmit
	 * @param {function(string): void} onStatus shows a message for the whole form ('' clears it)
	 */
	constructor( form, onSubmit, onStatus ) {
		Object.assign( this, { form, onSubmit, onStatus } );
		form.noValidate = true;
		form.addEventListener( 'input', ( event ) => this.check( event.target.name ) );
		form.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#submit();
		} );
	}

	#value( name ) {
		const input = this.form.elements[ name ];
		if ( ! input ) {
			return undefined;
		}
		// Passwords are taken as typed; everything else without the spaces around it.
		return input.type === 'checkbox' ? input.checked : input.type === 'password' ? input.value : input.value.trim();
	}

	/**
	 * Shows the rule each field breaks, under that field.
	 *
	 * @param {string|null} typed name of the field being typed in; null when the form is sent (every field is checked)
	 * @return {boolean} true when the whole form is acceptable
	 */
	check( typed = null ) {
		const password = this.#value( 'password' ) ?? '';
		const all = AccountRules.errors( {
			username: this.#value( 'username' ) ?? '',
			email: this.#value( 'email' ) ?? '',
			password,
			repeat: this.#value( 'repeat' ) ?? password,
			agree: this.#value( 'agree' ) ?? true,
			age: this.#value( 'age' ) ?? true,
			current: this.#value( 'current' ) ?? 'x',
			orEmail: this.form.elements.username?.hasAttribute( 'data-or-email' ) ?? false,
		} );
		// Only this form's fields count (the login form has no e-mail, for example).
		const errors = Object.fromEntries( Object.entries( all ).filter( ( [ field ] ) => this.form.elements[ field ] ) );
		this.form.querySelectorAll( '[data-error]' ).forEach( ( message ) => {
			const input = this.form.elements[ message.dataset.error ];
			const empty = input.type === 'checkbox' ? ! input.checked : input.value === '';
			if ( typed !== null && typed !== input.name && empty ) {
				return; // an empty field not being typed in keeps what the last send said about it
			}
			const text = typed === null || ! empty ? errors[ input.name ] || '' : '';
			message.textContent = text;
			input.toggleAttribute( 'aria-invalid', text !== '' );
		} );
		return Object.keys( errors ).length === 0;
	}

	async #submit() {
		if ( ! this.check() ) {
			this.form.querySelector( '[aria-invalid]' ).focus();
			return;
		}
		const buttons = [ ...this.form.querySelectorAll( 'button' ) ];
		buttons.forEach( ( button ) => ( button.disabled = true ) );
		this.onStatus( '' );
		try {
			await this.onSubmit( this.form );
		} catch ( error ) {
			console.warn( '[ValidatedForm]', error );
			this.onStatus( error.message || 'Something went wrong' );
		} finally {
			buttons.forEach( ( button ) => ( button.disabled = false ) );
		}
	}

	/** Empties the form and its messages. */
	reset() {
		this.form.reset();
		this.form.querySelectorAll( '[data-error]' ).forEach( ( message ) => ( message.textContent = '' ) );
		this.form.querySelectorAll( '[aria-invalid]' ).forEach( ( input ) => input.removeAttribute( 'aria-invalid' ) );
	}
}
