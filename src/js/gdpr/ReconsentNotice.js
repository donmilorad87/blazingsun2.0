import { Page } from '../Page.js';

/**
 * The blocking notice of a changed privacy policy or terms (GDPR §3.5): a logged-in account that has not accepted the
 * version that asked everybody again sees it after login, and goes on only by accepting it (or logging out).
 * Asks GET /api/account/privacy/status on load and after in-page visits while logged in, until nothing is pending.
 * Built with textContent only: the titles come from the admin.
 */
export class ReconsentNotice {
	constructor( doc = document ) {
		this.doc = doc;
		this.done = false;
		this.dialog = null;
	}

	start() {
		this.check();
		this.doc.addEventListener( Page.SHOWN, () => this.check() );
	}

	async check() {
		if ( this.done || this.dialog || ! this.doc.documentElement.classList.contains( 'logged' ) ) {
			return;
		}
		try {
			const response = await fetch( '/api/account/privacy/status', { credentials: 'same-origin', cache: 'no-store' } );
			const { reconsent = [] } = response.ok ? await response.json() : {};
			if ( reconsent.length === 0 ) {
				this.done = true;
				return;
			}
			this.show( reconsent );
		} catch ( error ) {
			console.warn( '[ReconsentNotice] the policy status could not be checked', error );
		}
	}

	show( pending ) {
		const make = ( tag, text, attributes = {} ) => Object.assign( this.doc.createElement( tag ), attributes, text === null ? {} : { textContent: text } );
		const error = make( 'p', '', { className: 'cookie-consent__intro', role: 'alert' } );
		const accept = make( 'button', 'I accept', { type: 'button', className: 'cookie-consent__btn' } );
		const logout = make( 'button', 'Log out', { type: 'button', className: 'cookie-consent__btn cookie-consent__btn--outline' } );
		const list = make( 'ul', null, { className: 'cookie-consent__list' } );
		for ( const policy of pending ) {
			const item = make( 'li', null, { className: 'cookie-consent__row cookie-consent__row--policy' } );
			const link = make( 'a', `${ policy.title } (version ${ policy.version })`, { href: policy.url || '/privacy/', target: '_blank', rel: 'noopener' } );
			item.append( link );
			if ( policy.summary ) {
				item.append( make( 'small', policy.summary, { className: 'cookie-consent__purpose' } ) );
			}
			list.append( item );
		}
		const title = make( 'h2', 'We updated our policies', { className: 'cookie-consent__title', id: 'reconsent-title', tabIndex: -1 } );
		const foot = make( 'div', null, { className: 'cookie-consent__foot' } );
		foot.append( logout, accept );
		this.dialog = make( 'dialog', null, { className: 'cookie-consent__dialog reconsent' } );
		this.dialog.setAttribute( 'aria-labelledby', 'reconsent-title' );
		this.dialog.append( title, make( 'p', 'Please read the new versions and accept them to go on using your account.', { className: 'cookie-consent__intro' } ), list, error, foot );
		// Blocking: Escape does not dismiss it.
		this.dialog.addEventListener( 'cancel', ( event ) => event.preventDefault() );
		accept.addEventListener( 'click', () => this.accept( pending, accept, error ) );
		logout.addEventListener( 'click', async () => {
			await fetch( '/api/account/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' } ).catch( ( failure ) => console.warn( '[ReconsentNotice] logout failed', failure ) );
			try {
				window.localStorage.removeItem( 'blazing-account' );
			} catch ( failure ) {
				console.warn( '[ReconsentNotice] the login marker cannot be cleared', failure );
			}
			window.location.assign( '/' );
		} );
		this.doc.body.append( this.dialog );
		this.dialog.showModal();
		title.focus();
	}

	async accept( pending, button, error ) {
		button.disabled = true;
		try {
			const response = await fetch( '/api/account/privacy/accept', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { documents: pending.map( ( policy ) => policy.document ) } ),
			} );
			if ( ! response.ok ) {
				throw new Error( ( await response.json().catch( () => ( {} ) ) ).error || `HTTP ${ response.status }` );
			}
			this.dialog.close();
			this.dialog.remove();
			this.dialog = null;
			this.done = true;
		} catch ( failure ) {
			console.warn( '[ReconsentNotice] the acceptance could not be saved', failure );
			error.textContent = failure.message;
			button.disabled = false;
		}
	}
}
