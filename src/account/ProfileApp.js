import { AccountApi } from './AccountApi.js';
import { ValidatedForm } from './ValidatedForm.js';
import { Page } from '../js/Page.js';

/** Shown until the account has its own picture. */
const PLACEHOLDER = '/avatar.svg';

/** The wallet of Blazing Sun in Space (Stripe top-ups, cards, history): one wallet for every game of the site. */
const WALLET = '/api/space/page/wallet';

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<div data-view="profile" hidden>
	<div class="chat__actions account__tabs" role="tablist" aria-label="Profile">
		<button class="chat__button" type="button" role="tab" id="tab-profile" aria-controls="settings" data-tab="profile">Settings</button>
		<button class="chat__button" type="button" role="tab" id="tab-wallet" aria-controls="wallet" data-tab="wallet">Wallet</button>
	</div>
	<div class="account__profile" role="tabpanel" id="settings" aria-labelledby="tab-profile" data-panel="profile">
		<section class="chat__panel account__card" aria-labelledby="profile-title">
			<img class="account__avatar" src="${ PLACEHOLDER }" alt="Your profile picture" width="128" height="128" data-avatar>
			<div>
				<h2 id="profile-title" data-username></h2>
				<p data-email></p>
				<div class="chat__actions">
					<input class="account__file" type="file" id="profile-picture" accept="image/png,image/jpeg,image/webp,image/gif" data-picture>
					<label class="chat__button" for="profile-picture">Change picture</label>
					<button class="chat__button" type="button" data-remove-picture hidden>Remove picture</button>
					<button class="chat__button" type="button" data-logout>Log out</button>
				</div>
			</div>
		</section>
		<section class="chat__panel" aria-labelledby="username-title">
			<h2 id="username-title">Username</h2>
			<form class="chat__form" data-form="username">
				<label>New username <input name="username" required maxlength="32" autocomplete="username" placeholder="3 to 32: letters, digits, - and _ (at most 4 of - and _)" aria-describedby="profile-error-username"></label>
				<p class="account__error" id="profile-error-username" data-error="username"></p>
				<button class="chat__button" type="submit">Save username</button>
			</form>
		</section>
		<section class="chat__panel" aria-labelledby="password-title">
			<h2 id="password-title">Password</h2>
			<form class="chat__form" data-form="password">
				<label>Current password <input type="password" name="current" required maxlength="128" autocomplete="current-password" placeholder="Your password now" aria-describedby="profile-error-current"></label>
				<p class="account__error" id="profile-error-current" data-error="current"></p>
				<label>New password <input type="password" name="password" required maxlength="128" autocomplete="new-password" placeholder="8 or more: capital, small letter, number, special character" aria-describedby="profile-error-password"></label>
				<p class="account__error" id="profile-error-password" data-error="password"></p>
				<label>Repeat new password <input type="password" name="repeat" required maxlength="128" autocomplete="new-password" placeholder="The same password again" aria-describedby="profile-error-repeat"></label>
				<p class="account__error" id="profile-error-repeat" data-error="repeat"></p>
				<button class="chat__button" type="submit">Save password</button>
			</form>
		</section>
	</div>
	<div role="tabpanel" id="wallet" aria-labelledby="tab-wallet" data-panel="wallet" hidden></div>
	</div>
`;

/**
 * The profile page (/profile/), in two tabs: the account's picture, username and password, and the wallet (credits
 * bought through Stripe, the saved cards and the history of every change). Visitors who are not logged in go to /login/.
 */
export class ProfileApp {
	constructor( root, api = new AccountApi(), location = window.location ) {
		Object.assign( this, { root, api, location } );
		this.forms = {};
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		const status = ( text ) => this.#status( text );
		this.forms.username = new ValidatedForm( this.root.querySelector( '[data-form="username"]' ), ( form ) => this.#rename( form ), status );
		this.forms.password = new ValidatedForm( this.root.querySelector( '[data-form="password"]' ), ( form ) => this.#changePassword( form ), status );
		this.#find( 'picture' ).addEventListener( 'change', ( event ) => this.#guard( () => this.#upload( event.target ) ) );
		this.#find( 'remove-picture' ).addEventListener( 'click', () => this.#guard( async () => this.#showUser( await this.api.removeAvatar() ) ) );
		this.root.querySelectorAll( '[data-tab]' ).forEach( ( tab ) => tab.addEventListener( 'click', () => this.#show( tab.dataset.tab ) ) );
		this.#find( 'logout' ).addEventListener( 'click', () => this.#guard( () => this.#logout() ) );
		await this.#guard( () => this.#load() );
	}

	#find( name ) {
		return this.root.querySelector( `[data-${ name }]` );
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	/** Runs one user action and shows any error as the status line; an expired session leads back to the login page. */
	async #guard( action ) {
		this.#status( '' );
		try {
			await action();
		} catch ( error ) {
			console.warn( '[ProfileApp]', error );
			if ( error.status === 401 ) {
				this.#toLogin();
				return;
			}
			this.#status( error.message || 'Something went wrong' );
		}
	}

	#toLogin() {
		Page.visit( '/login/?next=/profile/', true );
	}

	async #load() {
		const { user } = await this.api.session();
		if ( ! user ) {
			this.#toLogin();
			return;
		}
		this.#showUser( user );
		this.#find( 'view' ).hidden = false;
		// /profile/#wallet, and the way back from Stripe Checkout (?topup=… or ?setup=…), open the wallet.
		this.#show( this.location.hash === '#wallet' || /[?&](topup|setup)=/.test( this.location.search ) ? 'wallet' : 'profile' );
		// The header's Settings and Wallet links, used on this page, change only the address.
		const follow = () => this.#show( this.location.hash === '#wallet' ? 'wallet' : 'profile' );
		window.addEventListener( 'hashchange', follow );
		document.addEventListener( Page.LEAVING, () => window.removeEventListener( 'hashchange', follow ), { once: true } );
	}

	#show( name ) {
		this.root.querySelectorAll( '[data-tab]' ).forEach( ( tab ) => {
			tab.setAttribute( 'aria-selected', String( tab.dataset.tab === name ) );
			tab.classList.toggle( 'chat__button--primary', tab.dataset.tab === name );
		} );
		this.root.querySelectorAll( '[data-panel]' ).forEach( ( panel ) => {
			panel.hidden = panel.dataset.panel !== name;
		} );
		const wallet = this.root.querySelector( '[data-panel="wallet"]' );
		if ( name === 'wallet' && ! wallet.firstChild ) {
			wallet.append( this.#walletFrame() );
		}
	}

	/** The wallet's own page in a frame as tall as its content. */
	#walletFrame() {
		const frame = Object.assign( document.createElement( 'iframe' ), { className: 'account__wallet', src: WALLET + this.location.search, title: 'Wallet' } );
		frame.addEventListener( 'load', () => {
			const page = frame.contentDocument;
			new ResizeObserver( () => {
				frame.style.height = `${ page.body.scrollHeight }px`;
			} ).observe( page.body );
		} );
		return frame;
	}

	#showUser( { username, email, avatar } ) {
		this.#find( 'username' ).textContent = username;
		this.#find( 'email' ).textContent = email;
		this.#find( 'avatar' ).src = avatar || PLACEHOLDER;
		this.#find( 'remove-picture' ).hidden = ! avatar;
	}

	async #upload( input ) {
		const [ file ] = input.files;
		input.value = ''; // the same file can be chosen again
		if ( ! file ) {
			return;
		}
		this.#showUser( await this.api.uploadAvatar( file ) );
		this.#status( 'Your new picture is saved.' );
	}

	async #rename( form ) {
		this.#showUser( await this.api.rename( form.username.value.trim() ) );
		this.forms.username.reset();
		this.#status( 'Your new username is saved.' );
	}

	async #changePassword( form ) {
		await this.api.changePassword( form.current.value, form.password.value );
		this.forms.password.reset();
		this.#status( 'Your new password is saved.' );
	}

	async #logout() {
		await this.api.logout();
		Page.visit( '/login/' );
	}
}
