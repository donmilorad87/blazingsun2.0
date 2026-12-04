// Blazing Sun in Space: /space/ (the crawl and the sky, for fun) and the slot machine (/games/slot/), the product's
// own pages in a frame behind the site's header and footer, played with the site's account and its credits.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test, expect as baseExpect } from '@playwright/test';

// The WebGL sky is drawn in software here: with other tests running beside it a page can take well over 5s.
const expect = baseExpect.configure( { timeout: 30_000 } );

// The E2E server has no SMTP: it writes each e-mail to this folder (scripts/e2e-server.sh), named by the recipient's hash.
const MAIL_DIR = 'server/storage/e2e-mail';
const PASSWORD = 'Correct horse battery 1!';
const GIFT = 100_000;

/** Registers, activates and logs in a new account through the API; the page shares its session cookie. */
async function logIn( page, username ) {
	const email = `${ username }@example.test`;
	const post = async ( action, data ) => expect( ( await page.request.post( `/api/account/${ action }`, { data } ) ).ok(), action ).toBe( true );
	await post( 'register', { username, email, password: PASSWORD, agree: true } );
	const prefix = createHash( 'sha256' ).update( email ).digest( 'hex' );
	const mail = readdirSync( MAIL_DIR ).filter( ( name ) => name.startsWith( prefix ) ).sort().at( -1 );
	const token = readFileSync( `${ MAIL_DIR }/${ mail }`, 'utf8' ).match( /activate=([0-9a-f]{64})/ )[ 1 ];
	await post( 'activate', { token } );
	await post( 'login', { username, password: PASSWORD } );
}

test( 'visitors are sent to the login page and come back to the product', async ( { page } ) => {
	await page.goto( '/games/slot/' );
	await expect( page ).toHaveURL( /\/login\/\?next=\/games\/slot\/$/ );
	expect( ( await page.request.post( '/api/space/games/slot-machine', { data: { action: 'slot_spin' } } ) ).status() ).toBe( 401 );
	expect( ( await page.request.get( '/api/space/wallet/balance' ) ).status() ).toBe( 401 );
} );

test( 'the product keeps its own pages inside the site: home, games, slot machine with its mini game, and the wallet', async ( { page, isMobile }, testInfo ) => {
	test.setTimeout( 240_000 );
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	const username = `space_${ testInfo.project.name }_${ Date.now() % 100000 }`;
	await logIn( page, username );
	// The login form leaves this marker for the header; here the login went through the API.
	await page.addInitScript( ( name ) => window.localStorage.setItem( 'blazing-account', name ), username );

	// Home: the opening crawl first, then the product's page between the site's header and footer; the product has
	// no header, account menu or footer of its own, and its controls stand on the side.
	await page.goto( '/space/' );
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
	await expect( page.locator( '.site-footer' ) ).toContainText( `© 2015 - ${ new Date().getFullYear() }` );
	const frame = page.frameLocator( 'iframe.space__frame' );
	await frame.locator( '#swSkip' ).click();
	await expect( frame.locator( '.org-header__title' ) ).toHaveText( 'BLAZING SUN' );
	await expect( frame.locator( '.space-side > button' ) ).toHaveText( [ 'Space Controlls', 'Opening Crawl' ] );
	await expect( frame.locator( '.footer, .topbar__avatar, .blazing-sun-logo' ) ).toHaveCount( 0 );

	// The sky fills the window, behind the site's header and footer.
	expect( await page.locator( 'iframe.space__frame' ).evaluate( ( element ) => [ element.offsetTop, element.offsetHeight === window.innerHeight ] ) ).toEqual( [ 0, true ] );
	// Logged in, the header has the Games menu (the same control as Products) in place of the sections' links.
	await expect( page.locator( '.site-nav__links' ) ).toBeHidden();
	await page.getByRole( 'button', { name: 'Games' } ).click();
	await expect( page.locator( '#games-menu a' ) ).toHaveText( [ 'All games', 'Slot Machine', 'Bingo' ] );
	await expect( page.locator( '#games-menu a' ).nth( 1 ) ).toHaveAttribute( 'href', '/games/slot/' );
	await page.keyboard.press( 'Escape' );
	// The slot machine is a game of the site (/games/slot/); /space/ is this one page.
	await page.locator( '#games-menu a' ).nth( 1 ).evaluate( ( link ) => link.click() );
	if ( isMobile ) {
		// The machine is laid out for a 1024px window: on a phone it is its own page.
		await expect( page ).toHaveURL( /\/api\/space\/page\/slot-machine$/ );
		await expect( page.locator( '#slotMachineRoot #credits' ) ).toHaveText( String( GIFT ) );
	} else {
		await expect( page ).toHaveURL( /\/games\/slot\/$/ );
		await expect( frame.locator( '#slotMachineRoot #credits' ) ).toHaveText( String( GIFT ) );
		await expect( frame.locator( '.space-side > button' ) ).toHaveText( [ 'Space Controlls', 'Win Animation' ] );
	}

	// A spin on the middle row: the answer is the game's own eleven values, the stake is taken, a win is paid.
	const play = async ( data ) => ( await page.request.post( '/api/space/games/slot-machine', { data } ) ).json();
	const spin = await play( { action: 'slot_spin', ulog: 5, nacin: 2, igra: 1, brojLinija: [ 1, 0, 0, 0, 0, 0, 0 ], dzoker: 0, vrednostDzokera: 0, kvote: [ 999999 ] } );
	expect( spin.success ).toBe( true );
	expect( spin.data.result ).toHaveLength( 11 );
	const [ win, balance ] = spin.data.result.slice( 7, 9 );
	expect( balance ).toBe( GIFT - 5 + win );
	expect( await play( { action: 'slot_spin', ulog: 5, nacin: 1, dzoker: 7, vrednostDzokera: 0 } ) ).toEqual( { success: false, message: 'Invalid joker state for current bet' } );
	expect( await play( { action: 'slot_spin', ulog: 1_000_000, nacin: 2 } ) ).toEqual( { success: false, message: 'Insufficient balance' } );
	expect( ( await play( { action: 'slot_stats' } ) ).data ).toMatchObject( { total_spins: 1, total_wagered: 5, total_won: win } );
	expect( ( await play( { action: 'slot_history', page: 1 } ) ).data ).toMatchObject( { total: 1, page: 1, history: [ { total_bet: 5, total_payout: win, reward_mode: 'single', game_mode: 'numbers' } ] } );

	// The mini game: two tickets, twelve numbers drawn, the balance follows.
	const mini = await play( { action: 'slot_minigame', tickets: [ [ 1, 2, 3 ], [ 4 ] ], coin_value: 10 } );
	expect( mini.success ).toBe( true );
	expect( mini.data.drawn_numbers ).toHaveLength( 12 );
	expect( mini.data ).toMatchObject( { total_bet: 40, new_balance: balance - 40 + mini.data.total_payout } );
	expect( ( await play( { action: 'slot_minigame', tickets: [ [ 1 ], [ 1 ] ], coin_value: 10 } ) ).message ).toContain( 'used multiple times' );

	// The wallet is a tab of the site's profile: the shared balance, the history of the credits, and no payments
	// without Stripe keys.
	await page.goto( '/profile/' );
	await page.getByRole( 'tab', { name: 'Wallet' } ).click();
	const wallet = page.frameLocator( 'iframe.account__wallet' );
	await expect( wallet.locator( '.space-side, #space' ) ).toHaveCount( 0 );
	await expect( wallet.locator( '#walletBalance' ) ).toHaveText( String( mini.data.new_balance ) );
	await expect( wallet.locator( '.wallet-muted' ) ).toHaveText( 'Stripe configured: no' );
	await expect( wallet.locator( '#walletHistoryStatus' ) ).toHaveText( 'Showing 1-3 of 3 transactions' );
	await expect( wallet.locator( '#walletTransactionsBody tr' ).first() ).toContainText( 'Mini game: staked 40' );
	await expect( wallet.locator( '#walletTransactionsBody tr' ).last() ).toContainText( 'Welcome credits' );
	await wallet.locator( '.wallet-topup-btn' ).first().click();
	await expect( wallet.locator( '#walletFlash' ) ).toHaveText( 'Stripe is not configured. Check STRIPE_SECRET.' );
	const hook = await page.request.post( '/api/space/wallet/stripe/webhook', { data: { type: 'checkout.session.completed' } } );
	expect( hook.status() ).toBe( 503 );

	// The same credits everywhere on the site; the wallet's links leave the frame.
	expect( ( await ( await page.request.get( '/api/account/session' ) ).json() ).user.credits ).toBe( mini.data.new_balance );
	await wallet.getByRole( 'link', { name: 'Play Bingo' } ).click();
	await expect( page ).toHaveURL( /\/games\/bingo\/$/ );
	// The profile's menu in the header logs the account out.
	await page.locator( '[data-account-name]' ).click();
	await page.locator( '#account-menu' ).getByRole( 'link', { name: 'Log out' } ).click();
	await expect( page ).toHaveURL( /\/login\/$/ );
	expect( ( await ( await page.request.get( '/api/account/session' ) ).json() ).user ).toBeNull();
	expect( errors ).toEqual( [] );
} );
