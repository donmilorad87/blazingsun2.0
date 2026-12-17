import { AccountApi } from './AccountApi.js';
import { ValidatedForm } from './ValidatedForm.js';
import { Page } from '../js/Page.js';

const PASSWORD_HINT = '8 or more: capital, small letter, number, special character';

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel account__single" aria-labelledby="account-login-title" data-view="login" hidden>
		<h2 id="account-login-title">Log in</h2>
		<form class="chat__form" data-form="login">
			<label>Username or e-mail <input name="username" required maxlength="254" autocomplete="username" placeholder="Your username or e-mail address" aria-describedby="login-error-username" data-or-email></label>
			<p class="account__error" id="login-error-username" data-error="username"></p>
			<label>Password <input type="password" name="password" required maxlength="128" autocomplete="current-password" placeholder="Your password" aria-describedby="login-error-password"></label>
			<p class="account__error" id="login-error-password" data-error="password"></p>
			<button class="chat__button chat__button--primary" type="submit">Log in</button>
		</form>
		<p class="account__links"><a class="chat__button" href="/register/" data-keep-next>Create an account</a> <a class="chat__button" href="/forgot-password/">Forgot your password?</a></p>
	</section>
	<section class="chat__panel account__single" aria-labelledby="account-forgot-title" data-view="forgot-password" hidden>
		<h2 id="account-forgot-title">Forgot your password?</h2>
		<p>Enter the e-mail address of your account and we send you a link to choose a new password.</p>
		<form class="chat__form" data-form="forgot">
			<label>E-mail <input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" aria-describedby="forgot-error-email"></label>
			<p class="account__error" id="forgot-error-email" data-error="email"></p>
			<button class="chat__button chat__button--primary" type="submit">Send the link</button>
		</form>
		<p class="account__links"><a class="chat__button" href="/login/">Back to log in</a></p>
	</section>
	<section class="chat__panel account__single" aria-labelledby="account-register-title" data-view="register" hidden>
		<h2 id="account-register-title">Create an account</h2>
		<p>You get <span data-gift></span> play credits. We e-mail you a link to activate the account before you can log in.</p>
		<form class="chat__form" data-form="register">
			<label>Username <input name="username" required maxlength="32" autocomplete="username" placeholder="3 to 32: letters, digits, - and _ (at most 4 of - and _)" aria-describedby="register-error-username"></label>
			<p class="account__error" id="register-error-username" data-error="username"></p>
			<label>E-mail <input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" aria-describedby="register-error-email"></label>
			<p class="account__error" id="register-error-email" data-error="email"></p>
			<label>Password <input type="password" name="password" required maxlength="128" autocomplete="new-password" placeholder="${ PASSWORD_HINT }" aria-describedby="register-error-password"></label>
			<p class="account__error" id="register-error-password" data-error="password"></p>
			<label>Repeat password <input type="password" name="repeat" required maxlength="128" autocomplete="new-password" placeholder="The same password again" aria-describedby="register-error-repeat"></label>
			<p class="account__error" id="register-error-repeat" data-error="repeat"></p>
			<label class="account__agree"><input type="checkbox" name="agree" required aria-describedby="register-error-agree"> <span>I agree to the <a href="/terms/" target="_blank" rel="noopener">Terms and Conditions</a><span data-version="terms"></span> and the <a href="/privacy/" target="_blank" rel="noopener">Privacy Policy</a><span data-version="privacy"></span> of Blazing Sun</span></label>
			<p class="account__error" id="register-error-agree" data-error="agree"></p>
			<label class="account__agree"><input type="checkbox" name="age" required aria-describedby="register-error-age"> <span>I am at least <span data-minimum-age>16</span> years old</span></label>
			<p class="account__error" id="register-error-age" data-error="age"></p>
			<label class="account__agree"><input type="checkbox" name="marketing"> <span>Send me news about Blazing Sun (optional, you can change this any time)</span></label>
			<button class="chat__button chat__button--primary" type="submit">Register</button>
		</form>
		<p class="account__links"><a class="chat__button" href="/login/" data-keep-next>I already have an account</a></p>
	</section>
	<section class="chat__panel account__single" aria-labelledby="account-reset-title" data-view="reset" hidden>
		<h2 id="account-reset-title">Choose a new password</h2>
		<form class="chat__form" data-form="reset">
			<label>New password <input type="password" name="password" required maxlength="128" autocomplete="new-password" placeholder="${ PASSWORD_HINT }" aria-describedby="reset-error-password"></label>
			<p class="account__error" id="reset-error-password" data-error="password"></p>
			<label>Repeat new password <input type="password" name="repeat" required maxlength="128" autocomplete="new-password" placeholder="The same password again" aria-describedby="reset-error-repeat"></label>
			<p class="account__error" id="reset-error-repeat" data-error="repeat"></p>
			<button class="chat__button chat__button--primary" type="submit">Save the new password</button>
		</form>
	</section>
`;

/**
 * The account's pages for a visitor, one form each: /login/, /register/ and /forgot-password/ (the root's
 * data-account names the page). /login/ also takes the two links from e-mails: ?activate=TOKEN activates a new
 * account, ?reset=TOKEN asks for a new password.
 */
export class LoginApp {
	constructor( root, api = new AccountApi(), location = window.location ) {
		Object.assign( this, { root, api, location } );
		this.forms = {};
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		// Whoever was sent here from a page (?next=/games/bingo/) keeps that page while going between login and register.
		const next = new URLSearchParams( this.location.search ).get( 'next' );
		this.root.querySelectorAll( '[data-keep-next]' ).forEach( ( link ) => next && link.setAttribute( 'href', `${ link.getAttribute( 'href' ) }?next=${ encodeURIComponent( next ) }` ) );
		const status = ( text ) => this.#status( text );
		for ( const [ name, handler ] of Object.entries( { login: this.#login, register: this.#register, forgot: this.#forgot, reset: this.#reset } ) ) {
			this.forms[ name ] = new ValidatedForm( this.root.querySelector( `[data-form="${ name }"]` ), ( form ) => handler.call( this, form ), status );
		}
		try {
			await this.#load();
		} catch ( error ) {
			console.warn( '[LoginApp]', error );
			this.#status( error.message || 'Something went wrong' );
		}
	}

	#status( text ) {
		this.root.querySelector( '[data-status]' ).textContent = text;
	}

	#show( view ) {
		this.root.querySelectorAll( '[data-view]' ).forEach( ( section ) => ( section.hidden = section.dataset.view !== view ) );
	}

	/** Where to go after logging in: the page that sent the visitor here (?next=/games/bingo/), else the profile. */
	#next() {
		const next = new URLSearchParams( this.location.search ).get( 'next' ) || '';
		// Only a path on this site: never a full or protocol-relative address from the link.
		return /^\/[a-z0-9/-]*$/i.test( next ) && ! next.startsWith( '//' ) ? next : '/settings/';
	}

	async #load() {
		const query = new URLSearchParams( this.location.search );
		const [ activate, reset ] = [ query.get( 'activate' ), query.get( 'reset' ) ];
		this.resetToken = reset;
		if ( reset ) {
			this.#show( 'reset' );
			return;
		}
		const { user, gift } = await this.api.session();
		if ( user && ! activate ) {
			Page.visit( this.#next(), true );
			return;
		}
		this.root.querySelector( '[data-gift]' ).textContent = gift.toLocaleString( 'en-US' );
		if ( this.root.dataset.account === 'register' ) {
			await this.#showPolicies();
		}
		this.#show( this.root.dataset.account );
		if ( activate ) {
			// The link from the activation e-mail; drop the token from the address bar either way.
			window.history.replaceState( null, '', this.location.pathname );
			await this.api.activate( activate );
			this.#status( 'Your account is activated. You can log in now.' );
		}
	}

	/** The versions the registration accepts (" (v2)") and the minimum age; without them the form still works. */
	async #showPolicies() {
		try {
			const { policies, minimum_age: age } = await this.api.policies();
			this.root.querySelectorAll( '[data-version]' ).forEach( ( span ) => {
				const policy = policies[ span.dataset.version ];
				span.textContent = policy ? ` (v${ policy.version })` : '';
			} );
			this.root.querySelector( '[data-minimum-age]' ).textContent = String( age );
		} catch ( error ) {
			console.warn( '[LoginApp] could not load the policy versions', error );
		}
	}

	async #login( form ) {
		await this.api.login( form.username.value.trim(), form.password.value );
		Page.visit( this.#next() );
	}

	async #register( form ) {
		const email = form.email.value.trim();
		await this.api.register( form.username.value.trim(), email, form.password.value, form.agree.checked, form.age.checked, form.marketing.checked );
		this.forms.register.reset();
		this.#status( `Almost done: we sent an e-mail to ${ email }. Open the link in it to activate your account, then log in. If it does not arrive in a few minutes, check your spam folder.` );
	}

	async #forgot( form ) {
		const email = form.email.value.trim();
		await this.api.forgotPassword( email );
		this.forms.forgot.reset();
		this.#status( `If ${ email } belongs to an account, we sent a link to choose a new password. It works for one hour.` );
	}

	async #reset( form ) {
		await this.api.resetPassword( this.resetToken, form.password.value );
		window.history.replaceState( null, '', this.location.pathname );
		this.resetToken = null;
		this.forms.reset.reset();
		const { gift } = await this.api.session();
		this.root.querySelector( '[data-gift]' ).textContent = gift.toLocaleString( 'en-US' );
		this.#show( 'login' );
		this.#status( 'Your new password is saved. You can log in with it now.' );
	}
}
