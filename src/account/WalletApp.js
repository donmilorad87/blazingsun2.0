import { Page } from '../js/Page.js';
import { settingsTabs } from './settingsTabs.js';

/** The wallet's API (server/src/Controllers/SpaceController.php): it answers { success, data } or { success: false, message }. */
const API = '/api/space/wallet';

/** Credits of the quick top-up buttons. */
const QUICK_TOPUPS = [ 500, 1000, 2500, 5000 ];

const MAX_TOPUP = 100000;

// Static markup only: every value from the user or the server is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	${ settingsTabs( 'wallet' ) }
	<div class="account__wallet" data-view hidden>
		<section class="chat__panel" aria-labelledby="wallet-title">
			<h2 id="wallet-title">Wallet</h2>
			<p class="account__balance"><strong data-balance></strong> credits</p>
			<p data-no-stripe hidden>Payments are not set up on this server.</p>
		</section>
		<section class="chat__panel account__note" aria-labelledby="wallet-sandbox-title" data-sandbox hidden>
			<h2 id="wallet-sandbox-title">Test payments only</h2>
			<p>This wallet uses Stripe's sandbox: no real money is charged. To add credits, pay with one of Stripe's test cards, for example <strong>4242 4242 4242 4242</strong> with any future expiry date, any three-digit CVC and any postcode.</p>
			<p>Real credit cards are refused by Stripe here. <a href="https://docs.stripe.com/testing#cards" target="_blank" rel="noopener noreferrer">More test cards (opens in a new tab)</a></p>
		</section>
		<section class="chat__panel" aria-labelledby="wallet-add-title">
			<h2 id="wallet-add-title">Add credits</h2>
			<div class="chat__actions" data-quick></div>
			<form class="chat__form chat__form--send" data-form="topup">
				<label>Custom credits <input type="number" name="credits" min="1" max="${ MAX_TOPUP }" step="1" value="1000" required></label>
				<button class="chat__button chat__button--primary" type="submit">Pay with Stripe</button>
			</form>
			<div class="chat__actions">
				<button class="chat__button" type="button" data-add-card>Add / update card</button>
				<a class="chat__button" href="/games/slot/">Play Slot Machine</a>
				<a class="chat__button" href="/games/bingo/">Play Bingo</a>
			</div>
		</section>
		<section class="chat__panel" aria-labelledby="wallet-cards-title">
			<h2 id="wallet-cards-title">Saved cards</h2>
			<div class="account__scroll">
				<table class="account__table">
					<thead><tr><th scope="col">Brand</th><th scope="col">Card</th><th scope="col">Expiry</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
					<tbody data-cards></tbody>
				</table>
			</div>
		</section>
		<section class="chat__panel" aria-labelledby="wallet-history-title">
			<h2 id="wallet-history-title">Transaction history</h2>
			<div class="account__scroll">
				<table class="account__table">
					<thead><tr><th scope="col">When</th><th scope="col">Type</th><th scope="col">Amount</th><th scope="col">Description</th></tr></thead>
					<tbody data-transactions></tbody>
				</table>
			</div>
			<p aria-live="polite" data-history-status></p>
			<nav class="chat__actions" aria-label="Pages of the history">
				<button class="chat__button" type="button" data-page="-1">Newer</button>
				<button class="chat__button" type="button" data-page="1">Older</button>
			</nav>
		</section>
	</div>
`;

/** One table row; `cells` are texts or elements. */
function row( cells ) {
	const tr = document.createElement( 'tr' );
	tr.append( ...cells.map( ( cell ) => {
		const td = document.createElement( 'td' );
		td.append( cell );
		return td;
	} ) );
	return tr;
}

/** A row that says the table is empty. */
function emptyRow( text, columns ) {
	const tr = row( [ text ] );
	tr.firstChild.colSpan = columns;
	return tr;
}

/**
 * The wallet page (/settings/wallet/, a tab of the settings): the account's credits, top-ups through Stripe Checkout, the saved cards and the history
 * of every change of the credits. One wallet for every game of the site. Visitors who are not logged in go to /login/.
 */
export class WalletApp {
	constructor( root, location = window.location ) {
		Object.assign( this, { root, location, page: 1, pages: 1 } );
	}

	async start() {
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.#find( 'quick' ).append( ...QUICK_TOPUPS.map( ( credits ) => {
			const button = Object.assign( document.createElement( 'button' ), { className: 'chat__button chat__button--primary', type: 'button', textContent: `+${ credits.toLocaleString( 'en-US' ) }` } );
			button.addEventListener( 'click', () => this.#guard( () => this.#checkout( 'create-checkout-session', { amountCoins: credits } ) ) );
			return button;
		} ) );
		this.root.querySelector( '[data-form="topup"]' ).addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#guard( () => this.#checkout( 'create-checkout-session', { amountCoins: Number.parseInt( event.target.credits.value, 10 ) } ) );
		} );
		this.#find( 'add-card' ).addEventListener( 'click', () => this.#guard( () => this.#checkout( 'create-setup-session', {} ) ) );
		this.root.querySelectorAll( '[data-page]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.#guard( () => this.#history( this.page + Number( button.dataset.page ) ) ) ) );
		await this.#guard( () => this.#load( this.location.search ) );
	}

	#find( name ) {
		return this.root.querySelector( `[data-${ name }]` );
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	/** Runs one user action and shows any error as the status line; without a session the login page leads back here. */
	async #guard( action ) {
		this.#status( '' );
		try {
			await action();
		} catch ( error ) {
			console.warn( '[WalletApp]', error );
			if ( error.status === 401 ) {
				Page.visit( '/login/?next=/settings/wallet/', true );
				return;
			}
			this.#status( error.message || 'Something went wrong' );
		}
	}

	async #call( method, path, body ) {
		const response = await fetch( API + path, {
			method,
			credentials: 'same-origin',
			cache: 'no-store',
			...( body && { body: JSON.stringify( body ), headers: { 'Content-Type': 'application/json' } } ),
		} );
		const payload = await response.json().catch( () => ( {} ) );
		if ( ! response.ok || ! payload.success ) {
			throw Object.assign( new Error( payload.message || `Request failed (${ response.status })` ), { status: response.status } );
		}
		return payload.data;
	}

	/** `search`: the query Stripe Checkout came back with (?topup=success&session_id=…), which the server finishes. */
	async #load( search = '' ) {
		const wallet = await this.#call( 'GET', search );
		if ( search ) {
			// Finished once: a reload of the page does not ask again.
			window.history.replaceState( window.history.state, '', this.location.pathname );
		}
		this.#find( 'balance' ).textContent = Number( wallet.balance_coins ).toLocaleString( 'en-US' );
		this.#find( 'no-stripe' ).hidden = wallet.stripe_configured;
		this.#find( 'sandbox' ).hidden = ! wallet.stripe_sandbox;
		this.#showCards( wallet.cards );
		this.#find( 'view' ).hidden = false;
		await this.#history( 1 );
		this.#status( wallet.flash ); // last: nothing above clears it
	}

	#showCards( cards ) {
		const rows = cards.map( ( card ) => {
			const remove = Object.assign( document.createElement( 'button' ), { className: 'chat__button', type: 'button', textContent: 'Remove' } );
			remove.setAttribute( 'aria-label', `Remove the card ending in ${ card.last4 }` );
			remove.addEventListener( 'click', () => this.#guard( () => this.#removeCard( card.id, remove ) ) );
			return row( [ card.brand, `**** **** **** ${ card.last4 }`, card.expiry, card.default ? 'Default' : '', remove ] );
		} );
		this.#find( 'cards' ).replaceChildren( ...( rows.length ? rows : [ emptyRow( 'No saved cards yet.', 5 ) ] ) );
	}

	async #history( page ) {
		const history = await this.#call( 'GET', `/transactions?page=${ Math.max( 1, page ) }` );
		Object.assign( this, { page: history.page, pages: history.total_pages } );
		const rows = history.transactions.map( ( item ) => {
			const amount = Object.assign( document.createElement( 'span' ), {
				className: `account__amount account__amount--${ item.signed_amount_coins < 0 ? 'debit' : 'credit' }`,
				textContent: `${ item.signed_amount_coins < 0 ? '−' : '+' }${ item.amount_coins.toLocaleString( 'en-US' ) }`,
			} );
			return row( [ new Date( item.created_at ).toLocaleString(), item.type, amount, item.description ] );
		} );
		this.#find( 'transactions' ).replaceChildren( ...( rows.length ? rows : [ emptyRow( 'No transactions yet.', 4 ) ] ) );
		const first = ( history.page - 1 ) * 20 + 1; // 20 rows a page (SpaceController::PAGE_ROWS)
		this.#find( 'history-status' ).textContent = rows.length ? `Showing ${ first }-${ first + rows.length - 1 } of ${ history.total } transactions` : '';
		this.root.querySelector( '[data-page="-1"]' ).disabled = this.page <= 1;
		this.root.querySelector( '[data-page="1"]' ).disabled = this.page >= this.pages;
	}

	/** Opens Stripe Checkout: to pay for credits, or to save a card. */
	async #checkout( action, body ) {
		const { url } = await this.#call( 'POST', `/${ action }`, body );
		this.location.assign( url );
	}

	async #removeCard( id, button ) {
		button.disabled = true;
		try {
			await this.#call( 'POST', '/remove-card', { paymentMethodId: id } );
		} finally {
			button.disabled = false;
		}
		await this.#load();
		this.#status( 'The card is removed.' );
	}
}
