import { h, uid } from '../admin/dom.js';

/** The one-line texts of the profile: name => [ label, placeholder, autocomplete ]. */
const TEXTS = {
	full_name: [ 'Full name', 'As it should stand on your CV', 'name' ],
	job_title: [ 'Job title', 'e.g. Senior Full Stack Web Engineer', 'organization-title' ],
	birth_date: [ 'Date of birth', 'e.g. 25. July 1987. (leave empty to keep it off your CV)', 'off' ],
	city: [ 'City', 'Where you live', 'address-level2' ],
	country: [ 'Country', 'e.g. Serbia', 'country-name' ],
	phone: [ 'Phone', 'e.g. +381 62 123 4567', 'tel' ],
};
const MAX_SOCIALS = 12;

/**
 * "About you" on the settings page: what the account's CV says about its owner (name, job title, where and how to
 * reach them) and its socials. Saved as the whole profile (POST /api/account/profile); the CV's own settings
 * (template, published) in it are passed on unchanged.
 */
export class DetailsForm {
	/**
	 * @param {object} api          the admin portal's Api, on /api/account: its errors carry the invalid fields
	 * @param {function(string)} onStatus shows a message on the page
	 */
	constructor( api, onStatus ) {
		Object.assign( this, { api, onStatus, inputs: {}, errors: {}, rows: [], profile: {}, networks: {} } );
		this.socials = h( 'ol', { class: 'account__socials' } );
		this.add = h( 'button', { type: 'button', class: 'chat__button', onClick: () => this.#addSocial( { network: Object.keys( this.networks )[ 0 ], url: '' }, true ) }, '+ Add a social' );
		this.showEmail = h( 'input', { type: 'checkbox', name: 'show_email' } );
		const form = h( 'form', { class: 'chat__form', noValidate: true, onSubmit: ( event ) => this.#save( event ) },
			Object.entries( TEXTS ).map( ( [ name, [ label, placeholder, autocomplete ] ] ) => this.#text( name, label, placeholder, autocomplete ) ),
			h( 'label', { class: 'chat__check' }, this.showEmail, 'Show my e-mail address on my CV' ),
			h( 'fieldset', { class: 'account__fieldset' }, h( 'legend', { text: 'Socials' } ), this.socials, this.#error( 'socials' ), this.add ),
			h( 'button', { type: 'submit', class: 'chat__button chat__button--primary' }, 'Save details' ),
		);
		this.element = h( 'section', { class: 'chat__panel account__details', 'aria-labelledby': 'details-title' },
			h( 'h2', { id: 'details-title', text: 'About you' } ),
			h( 'p', { text: 'Used on your CV. Nothing here is public until you publish your CV.' } ),
			form );
	}

	async load() {
		const { profile, networks } = await this.api.request( 'GET', '/profile' );
		this.networks = networks;
		this.#show( profile );
	}

	#show( profile ) {
		this.profile = profile;
		Object.entries( this.inputs ).forEach( ( [ name, input ] ) => ( input.value = profile[ name ] ) );
		this.showEmail.checked = profile.show_email;
		this.rows = [];
		this.socials.replaceChildren();
		profile.socials.forEach( ( social ) => this.#addSocial( social, false ) );
	}

	#error( name ) {
		this.errors[ name ] = h( 'p', { class: 'account__error', id: uid( 'details-error' ) } );
		return this.errors[ name ];
	}

	#text( name, label, placeholder, autocomplete ) {
		const error = this.#error( name );
		this.inputs[ name ] = h( 'input', { name, maxlength: 120, placeholder, autocomplete, 'aria-describedby': error.id } );
		return [ h( 'label', {}, label, this.inputs[ name ] ), error ];
	}

	#addSocial( social, focus ) {
		if ( this.rows.length >= MAX_SOCIALS ) {
			return;
		}
		const network = h( 'select', { 'aria-label': 'Network' }, Object.entries( this.networks ).map( ( [ value, text ] ) => h( 'option', { value, text } ) ) );
		network.value = social.network;
		const url = h( 'input', { type: 'url', inputMode: 'url', value: social.url, maxlength: 200, placeholder: 'https://…', 'aria-label': 'Address of your profile' } );
		const row = { network, url, error: h( 'p', { class: 'account__error' } ) };
		row.element = h( 'li', { class: 'account__social' }, network, url,
			h( 'button', { type: 'button', class: 'chat__button', onClick: () => this.#removeSocial( row ) }, 'Remove' ), row.error );
		this.rows.push( row );
		this.socials.append( row.element );
		this.add.disabled = this.rows.length >= MAX_SOCIALS;
		if ( focus ) {
			url.focus();
		}
	}

	#removeSocial( row ) {
		this.rows.splice( this.rows.indexOf( row ), 1 );
		row.element.remove();
		this.add.disabled = false;
		this.add.focus();
	}

	#showErrors( fields ) {
		Object.entries( this.errors ).forEach( ( [ name, box ] ) => {
			box.textContent = fields[ name ] ?? '';
			this.inputs[ name ]?.toggleAttribute( 'aria-invalid', Boolean( fields[ name ] ) );
		} );
		this.rows.forEach( ( row, index ) => {
			const message = fields[ `socials.${ index }.url` ] ?? fields[ `socials.${ index }.network` ] ?? '';
			row.error.textContent = message;
			row.url.toggleAttribute( 'aria-invalid', Boolean( message ) );
		} );
		this.element.querySelector( '[aria-invalid]' )?.focus();
	}

	async #save( event ) {
		event.preventDefault();
		this.#showErrors( {} );
		const texts = Object.fromEntries( Object.entries( this.inputs ).map( ( [ name, input ] ) => [ name, input.value.trim() ] ) );
		const socials = this.rows.filter( ( row ) => row.url.value.trim() ).map( ( row ) => ( { network: row.network.value, url: row.url.value.trim() } ) );
		try {
			const { profile } = await this.api.request( 'POST', '/profile', { ...this.profile, ...texts, show_email: this.showEmail.checked, socials } );
			this.#show( profile );
			this.onStatus( 'Your details are saved.' );
		} catch ( error ) {
			console.warn( '[DetailsForm]', error );
			this.#showErrors( error.fields ?? {} );
			this.onStatus( error.message || 'Something went wrong' );
		}
	}
}
