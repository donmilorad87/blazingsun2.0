import { test, expect } from '@playwright/test';
import { mailedLink } from '../mail.js';

// The admin portal's GDPR zone (spec §6). Runs with the admin tests, in order. Nothing here changes the cookie
// categories or asks visitors again: the consent version the other tests' browsers carry stays valid.
test.describe.configure( { mode: 'serial' } );

async function login( page ) {
	await page.goto( '/adminportal/gdpr/' );
	await page.getByLabel( 'Username' ).fill( 'e2e-admin' );
	await page.getByLabel( 'Password' ).fill( 'e2e-password' );
	await page.getByRole( 'button', { name: 'Log in' } ).click();
}

async function open( page, screen ) {
	await page.getByRole( 'navigation', { name: 'Sections' } ).getByRole( 'link', { name: screen, exact: true } ).click();
	await expect( page.getByRole( 'heading', { name: screen, exact: true } ) ).toBeVisible();
}

const toast = ( page, text ) => expect( page.locator( '.toast' ) ).toHaveText( text );

test( 'the GDPR API refuses anonymous requests', async ( { request } ) => {
	expect( ( await request.get( '/api/admin/gdpr' ) ).status() ).toBe( 401 );
	expect( ( await request.post( '/api/admin/gdpr/retention' ) ).status() ).toBe( 401 );
} );

test( 'the dashboard shows the open requests, the mode and the warnings', async ( { page } ) => {
	await login( page );
	await expect( page.getByRole( 'heading', { name: 'GDPR: Dashboard', exact: true } ) ).toBeVisible();
	await expect( page.locator( '.gdpr-facts' ) ).toContainText( 'Open requests' );
	await expect( page.locator( '.gdpr-facts' ) ).toContainText( 'Opt-in (privacy by default)' );
	await expect( page.getByRole( 'heading', { name: 'Warnings' } ) ).toBeVisible();
} );

test( 'a confirmed guest request is started, noted, extended and completed', async ( { page, request } ) => {
	const email = `admin-gdpr-${ Date.now() }@example.test`;
	expect( ( await request.post( '/api/gdpr/requests', { data: { type: 'access', email, name: 'Guest', details: 'A copy of my data', privacy: true } } ) ).status() ).toBe( 201 );
	const token = new URL( mailedLink( email, 'verify' ), 'http://localhost' ).searchParams.get( 'verify' );
	const verified = await request.post( '/api/gdpr/requests/verify', { data: { token } } );
	expect( verified.ok() ).toBe( true );
	const { reference } = await verified.json();

	await login( page );
	await open( page, 'GDPR: Requests' );
	await page.getByRole( 'button', { name: `Open request ${ reference }` } ).click();
	const detail = page.getByRole( 'region', { name: `Request ${ reference }` } );
	await expect( detail ).toContainText( 'received' );
	await expect( detail.getByRole( 'link', { name: 'Export the subject\'s data' } ) ).toHaveAttribute( 'href', /\/api\/admin\/gdpr\/request\/export\?id=\d+$/ );

	await detail.getByRole( 'button', { name: 'Start' } ).click();
	await expect( detail ).toContainText( 'in progress' );
	await page.getByRole( 'textbox', { name: 'Note', exact: true } ).fill( 'Checked the account' );
	await page.getByRole( 'button', { name: 'Add note' } ).click();
	await expect( detail.getByRole( 'listitem' ).filter( { hasText: 'note: Checked the account' } ) ).toBeVisible();

	await page.getByRole( 'spinbutton', { name: /^Days/ } ).fill( '10' );
	await page.getByRole( 'button', { name: 'Extend', exact: true } ).click();
	await expect( page.locator( '.form__status.is-error' ).first() ).toContainText( 'reason' );
	await page.getByRole( 'textbox', { name: 'Reason (e-mailed to the person)' } ).fill( 'Several systems to search' );
	await page.getByRole( 'button', { name: 'Extend', exact: true } ).click();
	await expect( detail ).toContainText( 'extended' );

	await page.getByRole( 'textbox', { name: 'Answer (e-mailed to the person)' } ).fill( 'Your data is attached.' );
	await page.getByRole( 'button', { name: 'Complete', exact: true } ).click();
	await expect( detail ).toContainText( 'completed' );
	await expect( page.getByRole( 'button', { name: 'Complete', exact: true } ) ).toHaveCount( 0 );
	await expect( detail.getByRole( 'listitem' ) ).toHaveText( [ /submitted/, /verified/, /start/, /note: Checked the account/, /extend: Several systems/, /complete: Your data is attached/ ] );
} );

test( 'the consent log is searched and exported as CSV', async ( { page } ) => {
	await login( page );
	await open( page, 'GDPR: Consent log' );
	await page.getByRole( 'textbox', { name: 'Consent id or account' } ).fill( 'nobody-at-all' );
	await page.getByRole( 'button', { name: 'Search' } ).click();
	await expect( page.getByText( 'No consent records match.' ) ).toBeVisible();
	await expect( page.getByRole( 'link', { name: 'Download CSV' } ) ).toHaveAttribute( 'href', '/api/admin/gdpr/consents/csv?q=nobody-at-all' );
} );

test( 'the processing register lists the site\'s activities and takes a new one', async ( { page } ) => {
	await login( page );
	await open( page, 'GDPR: Processing register' );
	await expect( page.getByRole( 'rowheader', { name: 'Cookie consent log' } ) ).toBeVisible();
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await expect( page.getByRole( 'textbox', { name: 'Name', exact: true } ) ).toHaveAttribute( 'aria-invalid', 'true' );
	await page.getByRole( 'textbox', { name: 'Name', exact: true } ).fill( 'Newsletter' );
	await page.getByRole( 'textbox', { name: 'Purpose', exact: true } ).fill( 'Sending the newsletter' );
	await page.getByRole( 'textbox', { name: 'Data subjects', exact: true } ).fill( 'Subscribers' );
	await page.getByRole( 'textbox', { name: 'Categories of personal data', exact: true } ).fill( 'E-mail address' );
	await page.getByRole( 'textbox', { name: 'Retention', exact: true } ).fill( 'Until unsubscribed' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await toast( page, 'Saved.' );
	await expect( page.getByRole( 'rowheader', { name: 'Newsletter' } ) ).toBeVisible();
} );

test( 'a breach is recorded with its 72-hour clock', async ( { page } ) => {
	await login( page );
	await open( page, 'GDPR: Breaches' );
	await page.getByRole( 'textbox', { name: 'Title', exact: true } ).fill( 'E2E test breach' );
	await page.getByRole( 'textbox', { name: 'What happened', exact: true } ).fill( 'A test' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await toast( page, 'Saved.' );
	const row = page.getByRole( 'row' ).filter( { hasText: 'E2E test breach' } );
	await expect( row ).toContainText( /7[12] hours left to report to the authority/ );
	await row.getByRole( 'button', { name: 'Edit E2E test breach' } ).click();
	await expect( page.getByRole( 'heading', { name: 'Notify the people affected' } ) ).toBeVisible();
} );

test( 'contacts and retention are saved, and the retention task runs on demand', async ( { page } ) => {
	await login( page );
	await open( page, 'GDPR: Contacts' );
	await page.getByRole( 'textbox', { name: 'Controller: name' } ).fill( 'Blazing Sun' );
	await page.getByRole( 'textbox', { name: 'Controller: e-mail' } ).fill( 'not-an-address' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await expect( page.getByRole( 'textbox', { name: 'Controller: e-mail' } ) ).toHaveAttribute( 'aria-invalid', 'true' );
	await page.getByRole( 'textbox', { name: 'Controller: e-mail' } ).fill( 'owner@example.test' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await toast( page, 'Saved.' );

	await open( page, 'GDPR: Retention' );
	await page.getByRole( 'button', { name: 'Run now' } ).click();
	await toast( page, 'The retention task ran.' );
	await expect( page.locator( '.gdpr-facts' ) ).toContainText( 'Consent records deleted' );
} );
