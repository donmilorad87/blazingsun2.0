import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';
const NEW_PASSWORD = 'Another horse 2?';
// A 1×1 PNG.
const PICTURE = Buffer.from( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64' );

const credits = async ( page ) => Number( ( await page.locator( '[data-credits]' ).textContent() ).replaceAll( ',', '' ) );

test( 'one account for the site: register, activate, profile, wallet, bingo and a forgotten password', async ( { page }, testInfo ) => {
	test.setTimeout( 90_000 );
	// Each browser project gets its own account (they share one test database).
	const username = `player_${ testInfo.project.name }_${ Date.now() % 100000 }`;
	const renamed = `${ username }x`;
	const email = `${ username }@example.test`;
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );

	// Bingo needs the site's account: visitors are sent to the login page and come back afterwards.
	// The Games menu is in the header of a visitor too.
	await page.goto( '/' );
	await page.getByRole( 'button', { name: 'Games' } ).click();
	await page.locator( '#games-menu' ).getByRole( 'link', { name: 'Bingo' } ).click();
	await expect( page ).toHaveURL( /\/login\/\?next=\/games\/bingo\/$/ );
	// Logging in, registering and a forgotten password are three pages, without a heading above the form.
	await expect( page.getByRole( 'region' ) ).toHaveCount( 1 );
	await expect( page.locator( '.chat__lead' ) ).toHaveCount( 0 );
	await expect( page.locator( '.chat__title' ) ).toHaveCSS( 'width', '1px' );
	await page.getByRole( 'link', { name: 'Create an account' } ).click();
	await expect( page ).toHaveURL( /\/register\/\?next=%2Fgames%2Fbingo%2F$/ );
	await expect( page.locator( '.site-footer' ) ).toContainText( '©' );
	await expect( page.locator( '[data-account-link]' ) ).toHaveText( 'Log in' );
	const status = page.locator( '[data-status]' );

	// Register: the form explains what is wrong under each field and sends nothing until it is right.
	const register = page.getByRole( 'region', { name: 'Create an account' } );
	await expect( register.getByLabel( 'Password', { exact: true } ) ).toHaveAttribute( 'placeholder', /capital, small letter, number, special character/ );
	await register.getByRole( 'button', { name: 'Register' } ).click();
	await expect( register.locator( '[data-error]:not(:empty)' ) ).toHaveCount( 6 );
	// A field emptied again loses its message until the form is sent.
	await register.getByLabel( 'Username' ).fill( 'x' );
	await expect( register.locator( '[data-error="username"]' ) ).toHaveText( 'Use 3 to 32 letters, digits, "-" or "_".' );
	await register.getByLabel( 'Username' ).fill( '' );
	await expect( register.locator( '[data-error]:not(:empty)' ) ).toHaveCount( 5 );
	await expect( register.getByLabel( 'Username' ) ).not.toHaveAttribute( 'aria-invalid' );
	await register.getByLabel( 'Username' ).fill( 'a-b_c-d_e-f' );
	await expect( register.locator( '[data-error="username"]' ) ).toHaveText( 'Use at most 4 of "-" and "_" together.' );
	await register.getByLabel( 'Username' ).fill( username );
	await expect( register.locator( '[data-error="username"]' ) ).toBeEmpty();
	await register.getByLabel( 'E-mail' ).fill( 'not-an-email' );
	await expect( register.locator( '[data-error="email"]' ) ).toHaveText( 'Enter a valid e-mail address.' );
	await register.getByLabel( 'E-mail' ).fill( email );
	await register.getByLabel( 'Password', { exact: true } ).fill( 'weakpass' );
	await expect( register.locator( '[data-error="password"]' ) ).toHaveText( 'The password still needs: a capital letter, a number, a special character.' );
	await register.getByLabel( 'Password', { exact: true } ).fill( PASSWORD );
	await register.getByLabel( 'Repeat password' ).fill( 'something else' );
	await register.getByRole( 'button', { name: 'Register' } ).click();
	await expect( register.locator( '[data-error="repeat"]' ) ).toHaveText( 'The two passwords are not the same.' );
	await expect( register.getByLabel( 'Repeat password' ) ).toHaveAttribute( 'aria-invalid', '' );
	await register.getByLabel( 'Repeat password' ).fill( PASSWORD );
	// The terms must be agreed to; the links open the pages written in the admin.
	await expect( register.locator( '[data-error="agree"]' ) ).toHaveText( 'You need to agree to the Terms and Conditions and the Privacy Policy.' );
	await expect( register.getByRole( 'link', { name: 'Terms and Conditions' } ) ).toHaveAttribute( 'href', '/terms/' );
	await expect( register.getByRole( 'link', { name: 'Privacy Policy' } ) ).toHaveAttribute( 'href', '/privacy/' );
	await register.getByLabel( 'I agree to the' ).check();
	// GDPR §8: the minimum age is confirmed too; the marketing opt-in is optional and starts unticked.
	await expect( register.locator( '[data-error="age"]' ) ).toHaveText( 'You need to be old enough to register.' );
	await expect( register.getByLabel( /Send me news/ ) ).not.toBeChecked();
	await register.getByLabel( /I am at least 16 years old/ ).check();
	await expect( register.locator( '[data-error]:not(:empty)' ) ).toHaveCount( 0 );
	await register.getByRole( 'button', { name: 'Register' } ).click();
	await expect( status ).toContainText( `we sent an e-mail to ${ email }` );

	// The login form checks the same way, while typing.
	await page.getByRole( 'link', { name: 'I already have an account' } ).click();
	await expect( page ).toHaveURL( /\/login\/\?next=%2Fgames%2Fbingo%2F$/ );
	const login = page.getByRole( 'region', { name: 'Log in' } );
	const logIn = async ( name, password ) => {
		await login.getByLabel( 'Username' ).fill( name );
		await login.getByLabel( 'Password' ).fill( password );
		await login.getByRole( 'button', { name: 'Log in' } ).click();
	};
	await login.getByLabel( 'Username' ).fill( 'no' );
	await expect( login.locator( '[data-error="username"]' ) ).toHaveText( 'Use 3 to 32 letters, digits, "-" or "_".' );
	await login.getByRole( 'button', { name: 'Log in' } ).click();
	await expect( login.locator( '[data-error="password"]' ) ).toContainText( 'The password still needs' );
	await logIn( username, PASSWORD );
	await expect( status ).toContainText( 'not activated yet' );

	// The link from the e-mail activates the account (and the token leaves the address bar).
	await page.goto( mailedLink( email, 'activate' ) );
	await expect( status ).toHaveText( 'Your account is activated. You can log in now.' );
	await expect( page ).toHaveURL( /\/login\/$/ );
	await logIn( username, 'Wrong password 1!' );
	await expect( status ).toHaveText( 'Wrong username or password' );
	await logIn( username, PASSWORD );

	// Logged in: the profile, with the welcome credits in the wallet and the placeholder picture.
	await expect( page ).toHaveURL( /\/settings\/$/ );
	await expect( page.getByRole( 'heading', { name: username } ) ).toBeVisible();
	await expect( page.locator( '[data-email]' ) ).toHaveText( email );
	// The header of a logged-in user: Games instead of the sections' links, the profile's menu at the far right.
	await expect( page.locator( '[data-account-link]' ) ).toBeHidden();
	await expect( page.locator( '.site-nav__links' ) ).toBeHidden();
	await expect( page.locator( '.site-nav__controls > :last-child [data-account-name]' ) ).toHaveText( username );
	await page.getByRole( 'button', { name: 'Games' } ).click();
	await expect( page.locator( '#games-menu a' ) ).toHaveText( [ 'All games', 'Slot Machine', 'Roulette', 'Roulette Room', 'Bingo', 'Dominoes', 'Lines', 'Solitaire', 'Mines', 'FreeCell', 'Spider', 'Hearts', 'Chess', 'Jamb' ] );
	await page.locator( '#games-menu a' ).first().click();
	await expect( page ).toHaveURL( /\/games\/$/ );
	await expect( page.locator( '#games-menu' ) ).toBeHidden(); // a chosen item closes its menu
	await expect( page.locator( '.products__card a' ) ).toHaveText( [ 'Slot Machine', 'Roulette', 'Roulette Room', 'Bingo', 'Dominoes', 'Lines', 'Solitaire', 'Mines', 'FreeCell', 'Spider', 'Hearts', 'Chess', 'Jamb' ] );
	await page.locator( '[data-account-name]' ).click();
	await expect( page.locator( '#account-menu a' ) ).toHaveText( [ 'Settings', 'Log out' ] );
	await page.locator( '#account-menu a' ).first().click();
	await expect( page ).toHaveURL( /\/settings\/$/ );
	// The wallet is a tab of the settings: a page of its own, in the site's design, no frame.
	const tabs = page.getByRole( 'navigation', { name: 'Settings' } );
	await tabs.getByRole( 'link', { name: 'Wallet' } ).click();
	await expect( page ).toHaveURL( /\/settings\/wallet\/$/ );
	await expect( tabs.getByRole( 'link', { name: 'Wallet' } ) ).toHaveAttribute( 'aria-current', 'page' );
	await expect( page.locator( 'iframe' ) ).toHaveCount( 0 );
	await expect( page.locator( '[data-balance]' ) ).toHaveText( '100,000' );
	await expect( page.locator( '[data-transactions] tr' ) ).toContainText( [ 'Welcome credits' ] );
	await tabs.getByRole( 'link', { name: 'Settings' } ).click();
	await expect( page ).toHaveURL( /\/settings\/$/ );

	// A new picture replaces the placeholder and can be removed again.
	const avatar = page.locator( '[data-avatar]' );
	await expect( avatar ).toHaveAttribute( 'src', '/avatar.svg' );
	await page.locator( '[data-picture]' ).setInputFiles( { name: 'me.png', mimeType: 'image/png', buffer: PICTURE } );
	await expect( avatar ).toHaveAttribute( 'src', /^\/uploads\/avatars\/[0-9a-f]{24}\.(webp|png)$/ );
	await expect.poll( () => avatar.evaluate( ( image ) => image.complete && image.naturalWidth ) ).toBe( 256 );
	await page.getByRole( 'button', { name: 'Remove picture' } ).click();
	await expect( avatar ).toHaveAttribute( 'src', '/avatar.svg' );
	await page.locator( '[data-picture]' ).setInputFiles( { name: 'not-a-picture.png', mimeType: 'image/png', buffer: Buffer.from( 'hello' ) } );
	await expect( status ).toHaveText( 'Upload a PNG, JPEG, WebP or GIF picture' );

	// The username changes when it follows the rules; the password only with the current one.
	const name = page.getByRole( 'region', { name: 'Username' } );
	await name.getByLabel( 'New username' ).fill( 'no' );
	await expect( name.locator( '[data-error="username"]' ) ).toHaveText( 'Use 3 to 32 letters, digits, "-" or "_".' );
	await name.getByLabel( 'New username' ).fill( renamed );
	await name.getByRole( 'button', { name: 'Save username' } ).click();
	await expect( status ).toHaveText( 'Your new username is saved.' );
	await expect( page.getByRole( 'heading', { name: renamed } ) ).toBeVisible();

	const password = page.getByRole( 'region', { name: 'Password' } );
	await password.getByRole( 'button', { name: 'Save password' } ).click();
	await expect( password.locator( '[data-error]:not(:empty)' ) ).toHaveCount( 3 );
	await password.getByLabel( 'Current password' ).fill( 'Wrong password 1!' );
	await password.getByLabel( 'New password', { exact: true } ).fill( NEW_PASSWORD );
	await password.getByLabel( 'Repeat new password' ).fill( NEW_PASSWORD );
	await password.getByRole( 'button', { name: 'Save password' } ).click();
	await expect( status ).toHaveText( 'The current password is not right' );
	await password.getByLabel( 'Current password' ).fill( PASSWORD );
	await password.getByRole( 'button', { name: 'Save password' } ).click();
	await expect( status ).toHaveText( 'Your new password is saved.' );

	// Bingo plays with the same account and credits.
	await page.goto( '/settings/wallet/' );
	await page.getByRole( 'link', { name: 'Play Bingo' } ).click();
	await expect( page.getByRole( 'heading', { name: `Hello, ${ renamed }` } ) ).toBeVisible();
	await expect( page.locator( '[data-credits]' ) ).toHaveText( '100,000' );
	await expect( page.locator( '[data-odds] tr' ) ).toHaveText( [ '12.07', '25.58', '315.94', '448.83', '5161.94' ] );

	// A ticket takes at most five numbers.
	const numbers = page.getByRole( 'group', { name: 'Numbers' } );
	for ( const number of [ '3', '7', '11', '19', '23' ] ) {
		await numbers.getByRole( 'button', { name: number, exact: true } ).click();
	}
	await numbers.getByRole( 'button', { name: '30', exact: true } ).click();
	await expect( status ).toHaveText( 'A ticket has at most 5 numbers.' );
	await expect( numbers.locator( '[aria-pressed="true"]' ) ).toHaveCount( 5 );
	for ( const number of [ '11', '19', '23' ] ) {
		await numbers.getByRole( 'button', { name: number, exact: true } ).click();
	}

	// Two tickets, then the draw.
	await expect( page.getByRole( 'button', { name: 'Start the draw' } ) ).toBeDisabled();
	await page.getByLabel( 'Stake (credits)' ).fill( '1000' );
	await page.getByRole( 'button', { name: 'Add ticket' } ).click();
	await expect( page.locator( '[data-tickets] li' ) ).toHaveText( [ /Ticket 1: 3, 7 · stake 1,000 · odds 5\.58 · can win 5,580/ ] );
	await numbers.getByRole( 'button', { name: '15', exact: true } ).click();
	await page.getByLabel( 'Stake (credits)' ).fill( '500' );
	await page.getByRole( 'button', { name: 'Add ticket' } ).click();
	await page.getByRole( 'button', { name: 'Start the draw' } ).click();

	await expect( page.locator( '.bingo__ball' ) ).toHaveCount( 12 );
	const drawn = await page.locator( '.bingo__ball' ).allTextContents();
	expect( new Set( drawn ).size ).toBe( 12 );
	await expect( page.locator( '[data-results] li' ) ).toHaveCount( 2 );
	// Whatever was drawn, the books balance: the win follows from the drawn numbers, the balance from stake and win.
	const expectedWin = ( [ '3', '7' ].every( ( n ) => drawn.includes( n ) ) ? 5580 : 0 ) + ( drawn.includes( '15' ) ? 1035 : 0 );
	const balance = 100_000 - 1500 + expectedWin;
	await expect( page.locator( '[data-summary]' ) ).toHaveAttribute( 'data-won', String( expectedWin ) );
	expect( await credits( page ) ).toBe( balance );
	await expect( page.locator( '[data-tickets] li' ) ).toHaveCount( 0 );

	// The draw is in the wallet's history; the balance is the server's.
	await page.getByRole( 'link', { name: 'Add credits' } ).click();
	await expect( page ).toHaveURL( /\/settings\/wallet\/$/ );
	await expect( page.locator( '[data-balance]' ) ).toHaveText( balance.toLocaleString( 'en-US' ) );
	await expect( page.locator( '[data-transactions] tr' ) ).toHaveCount( 2 );
	await expect( page.locator( '[data-transactions] tr' ).first() ).toContainText( `Bingo: staked 1,500, won ${ expectedWin.toLocaleString( 'en-US' ) }` );
	await page.goto( '/settings/' );

	// Logged out, the profile and the game ask for the login again.
	await page.getByRole( 'button', { name: 'Log out' } ).click();
	await expect( page ).toHaveURL( /\/login\/$/ );
	await expect( page.locator( '[data-account-link]' ) ).toHaveText( 'Log in' );
	await page.goto( '/settings/' );
	await expect( page ).toHaveURL( /\/login\/\?next=\/settings\/$/ );
	await page.goto( '/settings/wallet/' );
	await expect( page ).toHaveURL( /\/login\/\?next=\/settings\/wallet\/$/ );
	// The settings' old address leads to the new one.
	expect( ( await page.request.get( '/sr/profile/', { maxRedirects: 0 } ) ).headers().location ).toBe( '/sr/settings/' );

	// Forgotten password: the mailed link sets a new one; the old ones stop working.
	await page.getByRole( 'link', { name: 'Forgot your password?' } ).click();
	await expect( page ).toHaveURL( /\/forgot-password\/$/ );
	await page.getByRole( 'region', { name: 'Forgot your password?' } ).getByLabel( 'E-mail' ).fill( email );
	await page.getByRole( 'button', { name: 'Send the link' } ).click();
	await expect( status ).toContainText( `If ${ email } belongs to an account` );
	await page.goto( mailedLink( email, 'reset' ) );
	const reset = page.getByRole( 'region', { name: 'Choose a new password' } );
	await reset.getByLabel( 'New password', { exact: true } ).fill( PASSWORD );
	await reset.getByLabel( 'Repeat new password' ).fill( PASSWORD );
	await reset.getByRole( 'button', { name: 'Save the new password' } ).click();
	await expect( status ).toHaveText( 'Your new password is saved. You can log in with it now.' );
	await expect( page ).toHaveURL( /\/login\/$/ );
	await logIn( renamed, NEW_PASSWORD );
	await expect( status ).toHaveText( 'Wrong username or password' );
	await logIn( renamed, PASSWORD );
	await expect( page.getByRole( 'heading', { name: renamed } ) ).toBeVisible();
	expect( errors ).toEqual( [] );
} );
