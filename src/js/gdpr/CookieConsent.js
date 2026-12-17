import { COOKIE_NAME, allowedCategories, consentKeys, cookieDomains, cookieMatches, isAllowed, isNarrowing, parseConsent, serializeConsent } from './consent.js';
import { Page } from '../Page.js';

const MAX_NODES = 300;
const SWITCHES = '[data-gdpr-category], [data-gdpr-service]';
const HELD = 'template[data-gdpr-consent], script[type="text/plain"][data-gdpr-consent], [data-gdpr-src][data-gdpr-consent], [data-gdpr-srcset][data-gdpr-consent], object[data-gdpr-data][data-gdpr-consent], link[data-gdpr-href][data-gdpr-consent]';
// srcset before src: an <img> then fetches only the picture it shows.
const URL_ATTRIBUTES = [ 'srcset', 'src', 'data' ];

/**
 * The cookie banner, its options dialog and the button that opens it again (GDPR §3; markup: templates/gdpr/banner.html.twig,
 * the same for every visitor). Shows the banner while there is no choice for the current consent version, records
 * every choice on the server (POST /api/gdpr/consent, which returns the signed consent id and the time the cookie
 * carries; when that fails a refusal or withdrawal still applies to this page, a grant does not: the banner or dialog
 * stays open with an error), and switches on what was allowed (what server/src/Gdpr/ScriptBlocker.php held back, and the admin's <template> snippets).
 *
 *   window.gdprConsent.open() · .has( key ) · .services()     document event `gdpr:consent` { services, categories }
 *
 * Opt-out mode: everything counts as allowed until the visitor chooses, unless the browser sends Global Privacy
 * Control, which is recorded as a refusal (action "gpc"). Withdrawing a service deletes its cookies and reloads.
 */
export class CookieConsent {
	constructor( doc = document, fetchImpl = ( ...args ) => window.fetch( ...args ) ) {
		this.doc = doc;
		this.fetch = fetchImpl;
		this.root = doc.getElementById( 'cookie-consent' );
		this.dialog = this.root?.querySelector( 'dialog' ) ?? null;
		this.version = Number( this.root?.dataset.version ?? 1 );
		this.map = this.#readMap();
		this.consent = parseConsent( doc.cookie, this.version );
		this.gpc = this.root?.dataset.gpc === '1' && window.navigator.globalPrivacyControl === true;
		// Opt-out law and no choice yet: allowed until refused (but never against the browser's GPC signal).
		this.implied = this.consent === null && this.root?.dataset.mode === 'optout' && ! this.gpc;
		this.opener = null;
	}

	start() {
		window.gdprConsent = {
			open: () => this.open(),
			has: ( key ) => this.has( key ),
			services: () => this.allowedKeys(),
		};
		if ( ! this.root ) {
			return; // the module is switched off: nothing is held back, everything is allowed
		}
		this.#bind();
		this.#setBanner( this.consent === null && ! this.#gpcRefusal() );
		this.activate();
		// After an in-page visit the new content may hold back embeds of its own.
		this.doc.addEventListener( Page.SHOWN, () => this.activate() );
	}

	/** Whether a category key or a service key is allowed now. */
	has( key ) {
		if ( ! this.root ) {
			return true;
		}
		return this.implied ? true : isAllowed( this.map, this.consent?.keys ?? [], key );
	}

	/** Every key allowed now. */
	allowedKeys() {
		if ( this.implied ) {
			return consentKeys( this.map );
		}
		return this.consent?.keys ?? [];
	}

	open() {
		if ( ! this.dialog ) {
			return;
		}
		this.#syncSwitches();
		this.#showPanel( '' );
		if ( ! this.dialog.open ) {
			this.opener = this.doc.activeElement;
			this.dialog.showModal();
		}
	}

	/** Switches on every held-back element whose key is allowed; blocked frames get an "Allow" placeholder. */
	activate() {
		for ( const node of Array.from( this.doc.querySelectorAll( HELD ) ).slice( 0, MAX_NODES ) ) {
			const key = node.dataset.gdprConsent ?? '';
			if ( ! this.has( key ) ) {
				if ( node.tagName === 'IFRAME' ) {
					this.#placeholder( node, key );
				}
				continue;
			}
			if ( node instanceof HTMLTemplateElement ) {
				const content = node.content.cloneNode( true );
				content.querySelectorAll( 'script' ).forEach( ( script ) => script.replaceWith( CookieConsent.#runnable( script ) ) );
				node.replaceWith( content );
			} else if ( node.tagName === 'SCRIPT' ) {
				node.replaceWith( CookieConsent.#runnable( node ) );
			} else if ( node.tagName === 'LINK' ) {
				node.href = node.dataset.gdprHref;
				node.removeAttribute( 'data-gdpr-href' );
			} else {
				for ( const name of URL_ATTRIBUTES ) {
					const value = node.getAttribute( `data-gdpr-${ name }` );
					if ( value !== null ) {
						node.setAttribute( name, value );
						node.removeAttribute( `data-gdpr-${ name }` );
					}
				}
				node.hidden = false;
				if ( node.previousElementSibling?.matches( '.cookie-consent__embed' ) ) {
					node.previousElementSibling.remove();
				}
				if ( node.tagName === 'SOURCE' && node.parentElement instanceof HTMLMediaElement ) {
					node.parentElement.load(); // a <video>/<audio> picks its source only when (re)loaded
				}
			}
		}
		const services = this.allowedKeys();
		this.#updateConsentMode();
		this.doc.dispatchEvent( new CustomEvent( 'gdpr:consent', { detail: { services, categories: this.implied ? Object.keys( this.map ).filter( ( key ) => key !== 'necessary' ) : allowedCategories( this.map, services ) } } ) );
	}

	/** Records a choice, writes the signed cookie and applies it. */
	async store( action, keys ) {
		const before = this.consent === null ? ( this.implied ? consentKeys( this.map ) : [] ) : this.consent.keys;
		const revoked = before.filter( ( key ) => ! keys.includes( key ) );
		// Taking back what was given before is a withdrawal (Art. 7(3)); a first choice keeps its own name.
		const logged = this.consent !== null && revoked.length > 0 ? 'withdraw' : action;
		try {
			const response = await this.fetch( '/api/gdpr/consent', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'same-origin',
				body: JSON.stringify( { action: logged, services: keys, consent_version: this.version, banner_hash: this.root.dataset.hash, page: window.location.pathname, locale: this.doc.documentElement.lang } ),
			} );
			const data = await response.json().catch( () => ( {} ) );
			if ( ! response.ok ) {
				throw new Error( data.error || `HTTP ${ response.status }` );
			}
			const time = Number( data.issued_at );
			const secure = window.location.protocol === 'https:' ? ';Secure' : '';
			this.doc.cookie = `${ COOKIE_NAME }=${ serializeConsent( this.version, data.consent_id, time, keys, data.signature ) };path=/;max-age=${ Number( this.root.dataset.days ) * 86400 };SameSite=Lax${ secure }`;
			this.consent = { id: data.consent_id, time, keys, signature: data.signature };
		} catch ( error ) {
			console.warn( '[CookieConsent] the choice could not be recorded', error );
			if ( ! isNarrowing( before, keys ) ) {
				// No proof, no grant (Art. 7(1)): the choice stays open, with a short error.
				this.#showError( true );
				return;
			}
			// A refusal still applies to this page; without the server's signed id it is asked again on the next one.
			this.consent = { id: '', time: 0, keys, signature: '' };
		}
		this.#showError( false );
		if ( this.dialog?.open ) {
			this.dialog.close();
		}
		this.implied = false;
		this.#setBanner( false );
		if ( revoked.length > 0 ) {
			// A script that already ran cannot be unloaded: its cookies go and the page starts clean.
			this.#removeCookies( revoked );
			window.location.reload();
			return;
		}
		this.activate();
	}

	/** The error under the banner and the dialog; a grant from an embed's button (neither on screen) opens the dialog to show it. */
	#showError( visible ) {
		this.root.querySelectorAll( '[data-gdpr-error]' ).forEach( ( node ) => ( node.hidden = ! visible ) );
		if ( visible && this.dialog && ! this.dialog.open && this.root.querySelector( '.cookie-consent__bar' ).hidden ) {
			this.open();
		}
	}

	#readMap() {
		try {
			const map = JSON.parse( this.root?.dataset.map ?? '{}' );
			return map && typeof map === 'object' ? map : {};
		} catch ( error ) {
			console.error( '[CookieConsent] the category map is not JSON; nothing optional is allowed', error );
			return {};
		}
	}

	/** Opt-out mode with Global Privacy Control and no choice yet: recorded once as a refusal. */
	#gpcRefusal() {
		if ( this.consent !== null || this.root.dataset.mode !== 'optout' || ! this.gpc ) {
			return false;
		}
		this.store( 'gpc', [] );
		return true;
	}

	#bind() {
		// On document: [data-gdpr-consent-open] buttons live outside the banner too (privacy pages, the footer of a text).
		this.doc.addEventListener( 'click', ( event ) => {
			const target = event.target instanceof Element ? event.target : null;
			if ( target?.closest( '[data-gdpr-consent-open]' ) ) {
				event.preventDefault();
				this.open();
				return;
			}
			const grant = target?.closest( '[data-gdpr-grant]' );
			if ( grant ) {
				const key = grant.dataset.gdprGrant;
				this.store( 'save', [ ...new Set( [ ...this.allowedKeys(), key, ...( this.map[ key ] ?? [] ) ] ) ] );
				return;
			}
			const panel = target?.closest( '[data-gdpr-panel]' );
			if ( panel ) {
				this.#showPanel( panel.dataset.gdprPanel );
				return;
			}
			const action = target?.closest( '[data-gdpr-action]' )?.dataset.gdprAction;
			if ( action ) {
				this.#onAction( action );
			}
		} );
		this.root.addEventListener( 'change', ( event ) => {
			if ( event.target instanceof HTMLInputElement ) {
				this.#onSwitch( event.target );
			}
		} );
		// Escape closes the dialog (the browser does); focus goes back to what opened it.
		this.dialog?.addEventListener( 'close', () => {
			this.opener?.focus?.();
			this.opener = null;
		} );
	}

	#onAction( action ) {
		switch ( action ) {
			case 'accept':
				this.store( 'accept_all', consentKeys( this.map ) );
				break;
			case 'reject':
				this.store( 'reject_all', [] );
				break;
			case 'save':
				this.store( 'save', this.#switches( SWITCHES ).filter( ( input ) => input.checked ).map( CookieConsent.#keyOf ) );
				break;
			case 'back':
				this.#showPanel( '' );
				break;
			case 'close':
				this.dialog?.close();
				break;
		}
	}

	/** One category's services, or the list of categories for ''. */
	#showPanel( category ) {
		const main = this.root.querySelector( '[data-gdpr-main]' );
		main.hidden = category !== '';
		for ( const panel of this.root.querySelectorAll( '[data-gdpr-sub]' ) ) {
			panel.hidden = panel.dataset.gdprSub !== category;
		}
		const shown = category === '' ? main : this.root.querySelector( `[data-gdpr-sub="${ CSS.escape( category ) }"]` );
		if ( this.dialog?.open ) {
			shown?.querySelector( '.cookie-consent__title' )?.focus();
		}
	}

	/** The optional switches (necessary ones are disabled). */
	#switches( selector ) {
		return Array.from( this.root.querySelectorAll( selector ) ).filter( ( input ) => ! input.disabled ).slice( 0, MAX_NODES );
	}

	/** A category switch drives its services; a service switch makes its category whole or not. */
	#onSwitch( input ) {
		const category = input.dataset.gdprCategory;
		if ( category !== undefined ) {
			this.#switches( `[data-gdpr-parent="${ CSS.escape( category ) }"]` ).forEach( ( child ) => ( child.checked = input.checked ) );
			return;
		}
		const parent = input.dataset.gdprParent ?? '';
		const parentSwitch = this.#switches( `[data-gdpr-category="${ CSS.escape( parent ) }"]` )[ 0 ];
		if ( parentSwitch ) {
			parentSwitch.checked = this.#switches( `[data-gdpr-parent="${ CSS.escape( parent ) }"]` ).every( ( child ) => child.checked );
		}
	}

	#syncSwitches() {
		this.#switches( SWITCHES ).forEach( ( input ) => ( input.checked = this.has( CookieConsent.#keyOf( input ) ) ) );
	}

	#setBanner( visible ) {
		this.root.querySelector( '.cookie-consent__bar' ).hidden = ! visible;
		const fab = this.doc.querySelector( '.cookie-consent__fab' );
		if ( fab ) {
			fab.hidden = visible;
		}
	}

	/** Google Consent Mode v2 "update" (§3.6), when the page has gtag (the default was printed first in <head>). */
	#updateConsentMode() {
		if ( typeof window.gtag !== 'function' ) {
			return;
		}
		const state = ( key ) => ( this.has( key ) ? 'granted' : 'denied' );
		window.gtag( 'consent', 'update', {
			ad_storage: state( 'marketing' ),
			ad_user_data: state( 'marketing' ),
			ad_personalization: state( 'marketing' ),
			analytics_storage: state( 'statistics' ),
			functionality_storage: state( 'preferences' ),
			personalization_storage: state( 'preferences' ),
			security_storage: 'granted',
		} );
	}

	/** An embed that waits for consent: a short text and a button that allows its service. */
	#placeholder( frame, key ) {
		if ( frame.previousElementSibling?.matches( '.cookie-consent__embed' ) ) {
			return;
		}
		const name = this.root.querySelector( `label[for="cookie-consent-svc-${ CSS.escape( key ) }"], label[for="cookie-consent-cat-${ CSS.escape( key ) }"]` )?.firstChild?.textContent?.trim() || key;
		const box = this.doc.createElement( 'div' );
		box.className = 'cookie-consent__embed';
		const text = this.doc.createElement( 'p' );
		text.textContent = this.root.dataset.embed ?? '';
		const button = this.doc.createElement( 'button' );
		button.type = 'button';
		button.className = 'cookie-consent__btn';
		button.dataset.gdprGrant = key;
		button.textContent = `${ this.root.dataset.allow ?? 'Allow' } ${ name }`;
		box.append( text, button );
		frame.hidden = true;
		frame.before( box );
	}

	/** Expires the cookies (and same-named browser storage) of the revoked keys, on this host and every parent domain. */
	#removeCookies( revoked ) {
		const patterns = this.#switches( '[data-gdpr-service]' )
			.filter( ( input ) => revoked.includes( input.dataset.gdprService ) || revoked.includes( input.dataset.gdprParent ) )
			.flatMap( ( input ) => ( input.dataset.gdprCookies ?? '' ).split( ',' ) )
			.filter( Boolean );
		const present = this.doc.cookie.split( ';' ).map( ( pair ) => pair.split( '=' )[ 0 ].trim() ).filter( Boolean );
		for ( const name of present.filter( ( cookie ) => patterns.some( ( pattern ) => cookieMatches( pattern, cookie ) ) ).slice( 0, MAX_NODES ) ) {
			for ( const domain of cookieDomains( window.location.hostname ) ) {
				this.doc.cookie = `${ name }=;path=/;max-age=0${ domain }`;
			}
		}
		for ( const pattern of patterns.filter( ( name ) => ! name.endsWith( '*' ) ) ) {
			try {
				window.localStorage.removeItem( pattern );
			} catch ( error ) {
				console.warn( '[CookieConsent] browser storage cannot be cleared', error );
			}
		}
	}

	static #keyOf( input ) {
		return input.dataset.gdprCategory ?? input.dataset.gdprService ?? '';
	}

	/** A script that was parsed inert runs only when created anew. */
	static #runnable( source ) {
		const script = document.createElement( 'script' );
		for ( const attribute of Array.from( source.attributes ) ) {
			if ( ! attribute.name.startsWith( 'data-gdpr-' ) && ! ( attribute.name === 'type' && attribute.value === 'text/plain' ) ) {
				script.setAttribute( attribute.name, attribute.value );
			}
		}
		if ( source.dataset.gdprType ) {
			script.type = source.dataset.gdprType;
		}
		if ( source.dataset.gdprSrc ) {
			script.src = source.dataset.gdprSrc;
		} else {
			script.textContent = source.textContent;
		}
		return script;
	}
}
