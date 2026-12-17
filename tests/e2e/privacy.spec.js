import { test, expect } from '@playwright/test';
import { mailedLink } from './mail.js';

const PASSWORD = 'Correct horse battery 1!';

/** Answers the cookie banner if it shows, so it covers nothing (the banner itself is tested in its own spec). */
async function closeBanner( page ) {
	const bar = page.getByRole( 'region', { name: 'Cookie notice' } );
	if ( await bar.isVisible() ) {
		await bar.getByRole( 'button', { name: 'Reject all' } ).click();
	}
}

// One browser project only: registrations and privacy requests are limited per network (5 a minute, 3 an hour).
test( 'privacy page: the data as text, details, the download, and deleting the account', async ( { page, isMobile } ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	const username = `privacy_${ Date.now() % 100000 }`;
	const email = `${ username }@example.test`;
	const post = ( path, data ) => page.request.post( `/api/account/${ path }`, { data } );
	expect( ( await post( 'register', { username, email, password: PASSWORD, agree: true, age: true } ) ).ok() ).toBe( true );
	expect( ( await post( 'activate', { token: new URLSearchParams( mailedLink( email, 'activate' ).split( '?' )[ 1 ] ).get( 'activate' ) } ) ).ok() ).toBe( true );
	expect( ( await post( 'login', { username, password: PASSWORD } ) ).ok() ).toBe( true );

	await page.goto( '/settings/privacy/' );
	await closeBanner( page );
	await expect( page.getByRole( 'navigation', { name: 'Settings' } ).getByRole( 'link', { name: 'Privacy' } ) ).toHaveAttribute( 'aria-current', 'page' );
	// My data: every group, as text.
	await page.getByText( 'Account (1)' ).click();
	await expect( page.locator( '.account__groups dd', { hasText: email } ) ).toBeVisible();
	await expect( page.getByText( /Accepted policies \(2\)/ ) ).toBeVisible();

	// Profile details (Art. 16); markup stays text.
	await page.getByLabel( 'Full name' ).fill( 'Ana <b>Tester</b>' );
	await page.getByLabel( 'Phone' ).fill( 'call me' );
	await page.getByRole( 'button', { name: 'Save details' } ).click();
	await expect( page.locator( '[data-error="phone"]' ) ).not.toBeEmpty();
	await page.getByLabel( 'Phone' ).fill( '+381 62 123 4567' );
	await page.getByRole( 'button', { name: 'Save details' } ).click();
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'Your details are saved.' );

	// Download my data (Art. 15/20).
	const [ download ] = await Promise.all( [ page.waitForEvent( 'download' ), page.getByRole( 'link', { name: 'Download my data' } ).click() ] );
	expect( download.suggestedFilename() ).toBe( 'my-data.zip' );

	// A request for what cannot be self-edited.
	await page.getByLabel( 'Kind of request' ).selectOption( 'objection' );
	await page.getByLabel( 'What do you ask for?' ).fill( 'No newsletters, please.' );
	await page.getByRole( 'button', { name: 'Send the request' } ).click();
	await expect( page.locator( '[data-status]' ) ).toContainText( 'is received. We answer by' );
	await expect( page.locator( '[data-requests] tr' ) ).toContainText( [ 'Received' ] );

	// Delete my account (Art. 17): the password and the confirmation, then it is gone.
	await page.getByLabel( 'Current password' ).fill( PASSWORD );
	await page.getByRole( 'button', { name: 'Delete my account' } ).click();
	await expect( page.locator( '[data-error="delete"]' ) ).toContainText( 'confirm' );
	await page.getByLabel( /deleted for good/ ).check();
	await page.getByRole( 'button', { name: 'Delete my account' } ).click();
	await expect.poll( () => new URL( page.url() ).pathname ).toBe( '/' );
	expect( ( await post( 'login', { username, password: PASSWORD } ) ).status() ).toBe( 401 );
} );

test( 'a guest\'s privacy request is confirmed by the e-mailed link', async ( { page, isMobile } ) => {
	test.skip( isMobile, 'runs once, in the desktop project' );
	const email = `guest_${ Date.now() % 100000 }@example.test`;

	await page.goto( '/privacy/' );
	await closeBanner( page );
	await page.getByRole( 'link', { name: 'Make a privacy request' } ).click();
	await expect( page ).toHaveURL( /\/privacy-request\/$/ );
	const form = page.getByRole( 'region', { name: 'Privacy request' } );
	await form.getByRole( 'button', { name: 'Send the request' } ).click();
	await expect( form.locator( '[data-error="email"]' ) ).toHaveText( 'Enter a valid e-mail address.' );
	await form.getByLabel( 'Kind of request' ).selectOption( 'access' );
	await form.getByLabel( 'E-mail' ).fill( email );
	await form.getByLabel( 'Name (optional)' ).fill( 'Guest' );
	await form.getByLabel( /I read the/ ).check();
	await form.getByRole( 'button', { name: 'Send the request' } ).click();
	await expect( page.locator( '[data-status]' ) ).toContainText( `we sent an e-mail to ${ email }` );

	await page.goto( mailedLink( email, 'verify' ) );
	await expect( page.locator( '[data-status]' ) ).toContainText( 'your request is confirmed' );
	await expect( page ).toHaveURL( /\/privacy-request\/$/ );
	// The link works once.
	await page.goto( mailedLink( email, 'verify' ) );
	await expect( page.locator( '[data-status]' ) ).toHaveText( 'This link is not valid any more. Please make the request again.' );
} );
