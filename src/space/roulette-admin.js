// The roulette's admin page (/games/roulette/admin/, roulette-admin.html.twig): a login of its own, then the physics
// settings copied from the game's Options (Copy settings) are saved; every game starts from them (PhysicsSettings.js).
// The API: /api/roulette-admin/{login, session, logout, physics} (the session cookie, and the CSRF token from the
// login on every change), /api/roulette/physics (what is saved now).
import './roulette-admin.css';
import { parsePhysicsJson } from './PhysicsSettings.js';

class RouletteAdmin {
	constructor( root ) {
		this.login = root.querySelector( '[data-login]' );
		this.editor = root.querySelector( '[data-editor]' );
		this.json = root.querySelector( '[data-json]' );
		this.saved = root.querySelector( '[data-saved]' );
		this.status = root.querySelector( '[data-status]' );
		this.csrf = '';
		this.login.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#logIn( new FormData( this.login ) );
		} );
		root.querySelector( '[data-save]' ).addEventListener( 'click', ( event ) => this.#save( event.currentTarget ) );
		root.querySelector( '[data-logout]' ).addEventListener( 'click', () => this.#logOut() );
	}

	/** Shows the editor when this browser is logged in already, the login otherwise. */
	async start() {
		const { ok, body } = await this.#call( 'GET', '/api/roulette-admin/session' );
		this.#show( ok ? body.csrf : '' );
	}

	#show( csrf ) {
		this.csrf = csrf;
		this.login.hidden = csrf !== '';
		this.editor.hidden = csrf === '';
		if ( csrf ) {
			this.#loadSaved();
		} else {
			this.login.querySelector( 'input' )?.focus();
		}
	}

	async #logIn( form ) {
		const { ok, body } = await this.#call( 'POST', '/api/roulette-admin/login', { username: form.get( 'username' ), password: form.get( 'password' ) } );
		if ( ! ok ) {
			this.#say( body.error ?? 'The login failed.', true );
			return;
		}
		this.login.reset();
		this.#say( '' );
		this.#show( body.csrf );
	}

	async #logOut() {
		await this.#call( 'POST', '/api/roulette-admin/logout' );
		this.#say( 'Logged out.' );
		this.#show( '' );
	}

	async #loadSaved() {
		const { ok, body } = await this.#call( 'GET', '/api/roulette/physics' );
		this.saved.textContent = ! ok ? 'The saved settings could not be read.' : body.settings ? JSON.stringify( body.settings, null, 2 ) : 'Nothing saved yet: the game uses its own defaults.';
	}

	async #save( button ) {
		let settings;
		try {
			settings = parsePhysicsJson( this.json.value );
		} catch ( error ) {
			this.#say( error.message, true );
			this.json.focus();
			return;
		}
		button.disabled = true;
		const { ok, status, body } = await this.#call( 'POST', '/api/roulette-admin/physics', { settings } );
		button.disabled = false;
		if ( status === 401 ) {
			this.#say( 'The session has ended: log in again.', true );
			this.#show( '' );
			return;
		}
		this.#say( ok ? 'Saved: every game now starts from these settings.' : body.error ?? 'The settings could not be saved.', ! ok );
		if ( ok ) {
			this.#loadSaved();
		}
	}

	/** One call to the API: its status and its JSON (an error's body is { error }). Never throws. */
	async #call( method, url, payload ) {
		try {
			const response = await fetch( url, {
				method,
				credentials: 'same-origin',
				headers: { Accept: 'application/json', ...( payload ? { 'Content-Type': 'application/json' } : {} ), ...( method !== 'GET' && this.csrf ? { 'X-CSRF-Token': this.csrf } : {} ) },
				body: payload ? JSON.stringify( payload ) : undefined,
			} );
			const body = await response.json().catch( () => ( {} ) );
			return { ok: response.ok, status: response.status, body };
		} catch ( error ) {
			console.error( `[Roulette admin] ${ method } ${ url } failed:`, error );
			return { ok: false, status: 0, body: { error: 'The server cannot be reached.' } };
		}
	}

	#say( text, error = false ) {
		this.status.textContent = text;
		this.status.dataset.kind = error ? 'error' : '';
	}
}

const root = document.querySelector( '.roulette-admin__box' );
if ( root ) {
	new RouletteAdmin( root ).start();
}
