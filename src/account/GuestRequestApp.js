import { AccountApi } from './AccountApi.js';
import { h } from '../admin/dom.js';
import { dateText, TYPE_TEXT } from './privacyText.js';

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel account__single" aria-labelledby="privacy-request-title" data-view="form">
		<h2 id="privacy-request-title">Privacy request</h2>
		<p>Ask for a copy of your data, its correction or erasure, or object to how it is used. With an account you can do most of this yourself under Settings → Privacy.</p>
		<form class="chat__form" data-form="request" novalidate>
			<label>Kind of request <select name="type" required data-types></select></label>
			<label>E-mail <input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" aria-describedby="request-error-email"></label>
			<p class="account__error" id="request-error-email" data-error="email"></p>
			<label>Name (optional) <input name="name" maxlength="120" autocomplete="name"></label>
			<label>Details (optional) <textarea name="details" maxlength="5000" rows="4"></textarea></label>
			<label class="account__agree"><input type="checkbox" name="privacy" required aria-describedby="request-error-privacy"> <span>I read the <a href="/privacy/" target="_blank" rel="noopener">Privacy Policy</a>: the data I send here is used to answer this request.</span></label>
			<p class="account__error" id="request-error-privacy" data-error="privacy"></p>
			<p class="account__error" data-error="form"></p>
			<button class="chat__button chat__button--primary" type="submit">Send the request</button>
		</form>
		<p class="account__hint">We e-mail you a link to confirm that the address is yours. The request counts from the moment you open it; we answer within one month.</p>
	</section>
`;

/**
 * The privacy request form for anybody (/privacy-request/, GDPR §5). The request waits for its e-mailed link; that
 * link leads back here (?verify=TOKEN), which confirms it and shows its reference and due date.
 */
export class GuestRequestApp {
	constructor( root, api = new AccountApi(), location = window.location ) {
		Object.assign( this, { root, api, location } );
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.form = this.root.querySelector( '[data-form="request"]' );
		this.root.querySelector( '[data-types]' ).replaceChildren( ...Object.entries( TYPE_TEXT ).map( ( [ type, text ] ) => h( 'option', { value: type, text } ) ) );
		this.form.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#send();
		} );
		const token = new URLSearchParams( this.location.search ).get( 'verify' );
		if ( token ) {
			// The token is used once: keep it out of the address bar and the history.
			window.history.replaceState( null, '', this.location.pathname );
			await this.#verify( token );
		}
	}

	#status( text ) {
		this.root.querySelector( '[data-status]' ).textContent = text;
	}

	#error( name, text ) {
		this.form.querySelector( `[data-error="${ name }"]` ).textContent = text;
		this.form.elements[ name ]?.toggleAttribute( 'aria-invalid', text !== '' );
	}

	async #verify( token ) {
		try {
			const { reference, due_at: due } = await this.api.verifyRequest( token );
			this.#status( `Thank you: your request is confirmed. Its reference is ${ reference }; we answer by ${ dateText( due ) }. We sent you a receipt by e-mail.` );
		} catch ( error ) {
			console.warn( '[GuestRequestApp]', error );
			this.#status( error.message || 'Something went wrong' );
		}
	}

	async #send() {
		const { elements } = this.form;
		const email = elements.email.value.trim();
		this.#error( 'email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( email ) ? '' : 'Enter a valid e-mail address.' );
		this.#error( 'privacy', elements.privacy.checked ? '' : 'Please confirm that you read the privacy policy.' );
		this.#error( 'form', '' );
		const invalid = this.form.querySelector( '[aria-invalid]' );
		if ( invalid ) {
			invalid.focus();
			return;
		}
		const button = this.form.querySelector( 'button' );
		button.disabled = true;
		try {
			await this.api.guestRequest( { type: elements.type.value, email, name: elements.name.value.trim(), details: elements.details.value.trim(), privacy: true } );
			this.form.reset();
			this.#status( `Almost done: we sent an e-mail to ${ email }. Open the link in it within 48 hours to confirm your request.` );
		} catch ( error ) {
			console.warn( '[GuestRequestApp]', error );
			this.#error( 'form', error.message || 'Something went wrong' );
		} finally {
			button.disabled = false;
		}
	}
}
