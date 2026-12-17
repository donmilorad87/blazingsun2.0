import { AccountApi } from './AccountApi.js';
import { Page } from '../js/Page.js';
import { settingsTabs } from './settingsTabs.js';
import { h } from '../admin/dom.js';
import { dateText, exportRows, STATUS_TEXT, TYPE_TEXT } from './privacyText.js';

/** The profile fields the account edits itself (Art. 16): name => [ label, autocomplete ]. */
const DETAILS = {
	full_name: [ 'Full name', 'name' ],
	phone: [ 'Phone', 'tel' ],
	address: [ 'Address (for prize delivery)', 'street-address' ],
	info: [ 'Other information (e.g. for prize delivery)', 'off' ],
};

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	${ settingsTabs( 'privacy' ) }
	<div class="account__privacy" data-view hidden>
		<section class="chat__panel" aria-labelledby="privacy-data-title">
			<h2 id="privacy-data-title">My data</h2>
			<p>Everything this site keeps about you. Open a group to read it.</p>
			<div class="account__groups" data-groups></div>
			<p><a class="chat__button chat__button--primary" href="/api/account/privacy/export" download="my-data.zip" data-download>Download my data</a></p>
			<p class="account__hint">A ZIP file with your data as JSON (for other services) and as a page to read.</p>
		</section>
		<section class="chat__panel" aria-labelledby="privacy-details-title">
			<h2 id="privacy-details-title">Profile details</h2>
			<p>Correct or complete what we know about you. Your username, e-mail and password are on the Settings tab.</p>
			<form class="chat__form" data-form="details" novalidate>
				<label>Full name <input name="full_name" maxlength="80" autocomplete="name" aria-describedby="privacy-error-full_name"></label>
				<p class="account__error" id="privacy-error-full_name" data-error="full_name"></p>
				<label>Phone <input name="phone" type="tel" maxlength="40" autocomplete="tel" aria-describedby="privacy-error-phone"></label>
				<p class="account__error" id="privacy-error-phone" data-error="phone"></p>
				<label>Address (for prize delivery) <textarea name="address" maxlength="255" rows="2" autocomplete="street-address" aria-describedby="privacy-error-address"></textarea></label>
				<p class="account__error" id="privacy-error-address" data-error="address"></p>
				<label>Other information (e.g. for prize delivery) <textarea name="info" maxlength="2000" rows="3" aria-describedby="privacy-error-info"></textarea></label>
				<p class="account__error" id="privacy-error-info" data-error="info"></p>
				<label class="account__agree"><input type="checkbox" name="marketing_opt_in" aria-describedby="privacy-marketing-since"> <span>Send me news about Blazing Sun by e-mail</span></label>
				<p class="account__hint" id="privacy-marketing-since" data-marketing-since></p>
				<button class="chat__button chat__button--primary" type="submit">Save details</button>
			</form>
		</section>
		<section class="chat__panel" aria-labelledby="privacy-consents-title">
			<h2 id="privacy-consents-title">Consents</h2>
			<p data-cookie></p>
			<p><button class="chat__button" type="button" data-gdpr-consent-open>Change cookie choices</button></p>
			<h3>Cookie choices you made</h3>
			<div class="account__scroll"><table class="account__table">
				<thead><tr><th scope="col">Date</th><th scope="col">Choice</th><th scope="col">Allowed</th><th scope="col">Consent id</th></tr></thead>
				<tbody data-consents></tbody>
			</table></div>
			<h3>Policies you accepted</h3>
			<ul class="account__plain-list" data-acceptances></ul>
		</section>
		<section class="chat__panel" aria-labelledby="privacy-requests-title">
			<h2 id="privacy-requests-title">Requests</h2>
			<p>Ask us to correct what you cannot edit here, to limit how your data is used, or to stop a use of it. We answer within one month.</p>
			<form class="chat__form" data-form="request" novalidate>
				<label>Kind of request <select name="type" data-types></select></label>
				<label>What do you ask for? <textarea name="details" required maxlength="5000" rows="4" aria-describedby="privacy-error-details"></textarea></label>
				<p class="account__error" id="privacy-error-details" data-error="details"></p>
				<button class="chat__button chat__button--primary" type="submit">Send the request</button>
			</form>
			<h3>Your requests</h3>
			<div class="account__scroll"><table class="account__table">
				<thead><tr><th scope="col">Reference</th><th scope="col">Kind</th><th scope="col">Status</th><th scope="col">Received</th><th scope="col">Answer due</th></tr></thead>
				<tbody data-requests></tbody>
			</table></div>
		</section>
		<section class="chat__panel account__danger" aria-labelledby="privacy-delete-title">
			<h2 id="privacy-delete-title">Delete my account</h2>
			<p>Your account, your CV, your credits and everything else we keep about you are deleted for good. We e-mail you a confirmation.</p>
			<form class="chat__form" data-form="delete" novalidate>
				<label>Current password <input type="password" name="password" required maxlength="128" autocomplete="current-password" aria-describedby="privacy-error-delete"></label>
				<label class="account__agree"><input type="checkbox" name="confirm" required aria-describedby="privacy-error-delete"> <span>I understand that my account and its data are deleted for good</span></label>
				<p class="account__error" id="privacy-error-delete" data-error="delete"></p>
				<button class="chat__button" type="submit">Delete my account</button>
			</form>
		</section>
	</div>
`;

/**
 * The account's privacy page (/settings/privacy/, GDPR §4): its data as text, its profile details, the download of
 * its data, its consents and policy acceptances, its requests, and the deletion of the account. Visitors who are not
 * logged in go to /login/.
 */
export class PrivacyApp {
	constructor( root, api = new AccountApi() ) {
		Object.assign( this, { root, api } );
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.#form( 'details' ).addEventListener( 'submit', ( event ) => this.#submit( event, () => this.#saveDetails() ) );
		this.#form( 'request' ).addEventListener( 'submit', ( event ) => this.#submit( event, () => this.#sendRequest() ) );
		this.#form( 'delete' ).addEventListener( 'submit', ( event ) => this.#submit( event, () => this.#delete() ) );
		try {
			await this.#load();
		} catch ( error ) {
			this.#fail( error );
		}
	}

	#find( name ) {
		return this.root.querySelector( `[data-${ name }]` );
	}

	#form( name ) {
		return this.root.querySelector( `[data-form="${ name }"]` );
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	#fail( error ) {
		console.warn( '[PrivacyApp]', error );
		if ( error.status === 401 ) {
			Page.visit( '/login/?next=/settings/privacy/', true );
			return;
		}
		this.#status( error.message || 'Something went wrong' );
	}

	/** Runs a form's action with its buttons disabled; errors go under the form's fields or to the status line. */
	async #submit( event, action ) {
		event.preventDefault();
		const form = event.target;
		const buttons = [ ...form.querySelectorAll( 'button' ) ];
		form.querySelectorAll( '[data-error]' ).forEach( ( message ) => ( message.textContent = '' ) );
		form.querySelectorAll( '[aria-invalid]' ).forEach( ( input ) => input.removeAttribute( 'aria-invalid' ) );
		this.#status( '' );
		buttons.forEach( ( button ) => ( button.disabled = true ) );
		try {
			await action();
		} catch ( error ) {
			this.#showErrors( form, error );
		} finally {
			buttons.forEach( ( button ) => ( button.disabled = false ) );
		}
	}

	#showErrors( form, error ) {
		const fields = Object.entries( error.fields ?? {} ).filter( ( [ name ] ) => form.elements[ name ] );
		if ( fields.length === 0 ) {
			const general = [ ...form.querySelectorAll( '[data-error]' ) ].at( -1 );
			if ( general && error.status !== 401 ) {
				general.textContent = error.message || 'Something went wrong';
				return;
			}
			this.#fail( error );
			return;
		}
		for ( const [ name, message ] of fields ) {
			form.querySelector( `[data-error="${ name }"]` ).textContent = message;
			form.elements[ name ].setAttribute( 'aria-invalid', 'true' );
		}
		form.querySelector( '[aria-invalid]' ).focus();
	}

	async #load() {
		const privacy = await this.api.privacy();
		this.#showData( privacy.data.groups );
		this.#showDetails( privacy.details );
		this.#showConsents( privacy );
		this.#find( 'types' ).replaceChildren( ...privacy.request_types.map( ( type ) => h( 'option', { value: type, text: TYPE_TEXT[ type ] ?? type } ) ) );
		this.#showRequests( privacy.requests );
		this.#find( 'view' ).hidden = false;
	}

	/** Every group of the export, as text: one <details> per group, one <dl> per item. */
	#showData( groups ) {
		this.#find( 'groups' ).replaceChildren( ...exportRows( groups ).map( ( group ) => h( 'details', { class: 'account__group' },
			h( 'summary', { text: `${ group.label } (${ group.items.length })` } ),
			group.items.length === 0 ? h( 'p', { text: 'Nothing kept.' } ) : group.items.map( ( item ) => h( 'dl', { class: 'account__item' },
				item.flatMap( ( [ label, value ] ) => [ h( 'dt', { text: label } ), h( 'dd', { text: value } ) ] ) ) ),
		) ) );
	}

	#showDetails( details ) {
		const form = this.#form( 'details' );
		Object.keys( DETAILS ).forEach( ( name ) => ( form.elements[ name ].value = details[ name ] ?? '' ) );
		form.elements.marketing_opt_in.checked = details.marketing_opt_in;
		const since = dateText( details.marketing_opt_in_at );
		this.#find( 'marketing-since' ).textContent = since === '' ? '' : `${ details.marketing_opt_in ? 'Chosen' : 'Turned off' } on ${ since }.`;
	}

	#showConsents( { cookie, consents, acceptances, policies } ) {
		this.#find( 'cookie' ).textContent = cookie
			? `Your current cookie choice (${ dateText( cookie.time ) }) allows: ${ cookie.keys.length ? cookie.keys.join( ', ' ) : 'only the necessary cookies' }.`
			: 'This browser has no valid cookie choice yet.';
		this.#find( 'consents' ).replaceChildren( ...( consents.length === 0
			? [ h( 'tr', {}, h( 'td', { colspan: 4, text: 'No choices recorded while you were logged in.' } ) ) ]
			: consents.map( ( consent ) => h( 'tr', {},
				h( 'td', { text: dateText( consent.created_at ) } ),
				h( 'td', { text: consent.action.replaceAll( '_', ' ' ) } ),
				h( 'td', { text: consent.services.join( ', ' ) || 'Necessary only' } ),
				h( 'td', {}, h( 'code', { text: consent.consent_id } ) ),
			) ) ) );
		this.#find( 'acceptances' ).replaceChildren( ...( acceptances.length === 0
			? [ h( 'li', { text: 'None recorded.' } ) ]
			: acceptances.map( ( acceptance ) => h( 'li', { text: `${ policies[ acceptance.document ]?.title ?? acceptance.document }, version ${ acceptance.version }, accepted on ${ dateText( acceptance.accepted_at ) }` } ) ) ) );
	}

	#showRequests( requests ) {
		this.#find( 'requests' ).replaceChildren( ...( requests.length === 0
			? [ h( 'tr', {}, h( 'td', { colspan: 5, text: 'No requests yet.' } ) ) ]
			: requests.map( ( request ) => h( 'tr', {},
				h( 'td', {}, h( 'code', { text: request.reference } ) ),
				h( 'td', { text: TYPE_TEXT[ request.type ] ?? request.type } ),
				h( 'td', { text: STATUS_TEXT[ request.status ] ?? request.status } ),
				h( 'td', { text: dateText( request.received_at ) } ),
				h( 'td', { text: request.completed_at ? `Answered ${ dateText( request.completed_at ) }` : dateText( request.due_at ) } ),
			) ) ) );
	}

	async #saveDetails() {
		const form = this.#form( 'details' );
		const values = Object.fromEntries( Object.keys( DETAILS ).map( ( name ) => [ name, form.elements[ name ].value.trim() ] ) );
		const { details } = await this.api.saveDetails( { ...values, marketing_opt_in: form.elements.marketing_opt_in.checked } );
		this.#showDetails( details );
		this.#status( 'Your details are saved.' );
	}

	async #sendRequest() {
		const form = this.#form( 'request' );
		if ( form.elements.details.value.trim() === '' ) {
			throw Object.assign( new Error( 'Please describe what you ask for.' ), { fields: { details: 'Please describe what you ask for.' } } );
		}
		const { request } = await this.api.accountRequest( form.elements.type.value, form.elements.details.value.trim() );
		form.reset();
		const { requests } = await this.api.privacy();
		this.#showRequests( requests );
		this.#status( `Your request ${ request.reference } is received. We answer by ${ dateText( request.due_at ) }.` );
	}

	async #delete() {
		const form = this.#form( 'delete' );
		if ( form.elements.password.value === '' || ! form.elements.confirm.checked ) {
			throw new Error( 'Enter your password and confirm that the account is deleted for good.' );
		}
		await this.api.deleteAccount( form.elements.password.value );
		Page.visit( '/' );
	}
}
