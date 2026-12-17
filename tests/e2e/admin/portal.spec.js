import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Runs after the public page tests (see playwright.config.js) and in order: each test changes the content.
test.describe.configure( { mode: 'serial' } );

const FLAG = fileURLToPath( new URL( '../../../images-src/flags/fr.svg', import.meta.url ) );
const LOGO = fileURLToPath( new URL( '../../../images-src/moon.png', import.meta.url ) );

async function login( page, password = 'e2e-password' ) {
	await page.goto( '/adminportal/' );
	await page.getByLabel( 'Username' ).fill( 'e2e-admin' );
	await page.getByLabel( 'Password' ).fill( password );
	await page.getByRole( 'button', { name: 'Log in' } ).click();
}

async function open( page, screen ) {
	await page.getByRole( 'navigation', { name: 'Sections' } ).getByRole( 'link', { name: screen, exact: true } ).click();
}

const saved = ( page ) => expect( page.locator( '.toast' ) ).toHaveText( 'Saved. The site is updated.' );

test( 'the API refuses anonymous and cross-site requests', async ( { request } ) => {
	expect( ( await request.get( '/api/admin/content' ) ).status() ).toBe( 401 );
	const loginResponse = await request.post( '/api/admin/login', { data: { username: 'e2e-admin', password: 'e2e-password' } } );
	expect( loginResponse.ok() ).toBe( true );
	expect( ( await request.post( '/api/admin/settings', { data: { scope: 'footer', values: {} } } ) ).status() ).toBe( 403 );
} );

test( 'login: a wrong password is rejected, the right one opens the portal', async ( { page } ) => {
	await login( page, 'wrong' );
	await expect( page.getByRole( 'alert' ) ).toHaveText( 'Wrong username or password' );
	await page.getByLabel( 'Password' ).fill( 'e2e-password' );
	await page.getByRole( 'button', { name: 'Log in' } ).click();
	await expect( page.getByRole( 'heading', { name: 'Header', exact: true } ) ).toBeVisible();
	await expect( page.locator( 'meta[name="robots"]' ) ).toHaveAttribute( 'content', 'noindex, nofollow' );
} );

test( 'editing the home banner in two languages updates both pages', async ( { page } ) => {
	await login( page );
	await open( page, 'Home banner' );
	await page.getByRole( 'textbox', { name: 'Title · English (main)', exact: true } ).fill( 'Shipping <em>fast</em> systems' );
	await page.getByRole( 'tab', { name: /Srpski/ } ).click();
	await page.getByRole( 'textbox', { name: 'Title · Srpski', exact: true } ).fill( 'Brzi sistemi' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );

	await page.goto( '/' );
	await expect( page.locator( 'h1' ) ).toHaveText( 'Shipping fast systems' );
	await expect( page.locator( 'h1 em' ) ).toHaveText( 'fast' );
	await page.goto( '/sr/' );
	await expect( page.locator( 'h1' ) ).toHaveText( 'Brzi sistemi' );
} );

test( 'the terms and the privacy policy are written in the portal and linked from the footer', async ( { page } ) => {
	await page.goto( '/' );
	await page.locator( '.site-footer' ).getByRole( 'link', { name: 'Privacy Policy' } ).click();
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Privacy Policy' );
	await expect( page.getByRole( 'heading', { name: 'What we store' } ) ).toBeVisible();

	await login( page );
	await open( page, 'Terms & privacy' );
	await page.getByRole( 'textbox', { name: 'Terms and Conditions: title · English (main)', exact: true } ).fill( 'House rules' );
	await page.getByRole( 'textbox', { name: 'Terms and Conditions: text · English (main)', exact: true } ).fill( 'Be kind.\n\n## Playing\n\n- Credits are **free**\n- <script>no</script>' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );

	await page.goto( '/' );
	await page.locator( '.site-footer' ).getByRole( 'link', { name: 'House rules' } ).click();
	await expect( page ).toHaveURL( /\/terms\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'House rules' );
	await expect( page.getByRole( 'heading', { level: 2, name: 'Playing' } ) ).toBeVisible();
	await expect( page.locator( '.legal li' ) ).toHaveText( [ 'Credits are free', '<script>no</script>' ] );
	await expect( page.locator( '.legal li b' ) ).toHaveText( 'free' );
} );

test( 'required fields are checked and marked', async ( { page } ) => {
	await login( page );
	await open( page, 'Contact' );
	await page.getByRole( 'textbox', { name: 'Title · English (main)', exact: true } ).fill( '' );
	await page.getByRole( 'button', { name: 'Save' } ).click();

	const title = page.getByRole( 'textbox', { name: 'Title · English (main)', exact: true } );
	await expect( title ).toHaveAttribute( 'aria-invalid', '' );
	await expect( page.locator( '.field__error:visible' ).first() ).toHaveText( 'Required in the main language' );
	await page.goto( '/' );
	await expect( page.locator( '#contact h2' ) ).toHaveText( 'Let’s build something sharp.' );
} );

test( 'items can be added, reordered and removed', async ( { page } ) => {
	await login( page );
	await open( page, 'Contact' );
	await expect( page ).toHaveURL( /\/adminportal\/contact\/$/ );
	const links = page.locator( '#contact .contact__link' );
	await page.goto( '/' );
	const before = await links.count();

	await page.goto( '/adminportal/contact/' ); // a screen has an address of its own: opened directly, it is that screen
	await page.getByRole( 'button', { name: '+ Add to Contact links' } ).click();
	const card = page.locator( '.item' ).last();
	await card.getByLabel( 'Type' ).selectOption( 'link' );
	await card.getByRole( 'textbox', { name: 'Phone, e-mail or URL', exact: true } ).fill( 'https://example.com/testing' );
	await card.getByRole( 'textbox', { name: 'Shown text (empty: the value) · English (main)', exact: true } ).fill( 'Testing' );
	await card.getByRole( 'button', { name: 'Move up' } ).click();
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );

	await page.goto( '/' );
	await expect( links ).toHaveCount( before + 1 );
	await expect( links.nth( before - 1 ) ).toHaveText( 'Testing' );
	await expect( links.nth( before - 1 ) ).toHaveAttribute( 'href', 'https://example.com/testing' );

	await page.goto( '/adminportal/contact/' );
	await page.locator( '.item', { hasText: 'Testing' } ).getByRole( 'button', { name: 'Remove' } ).click();
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );
	await page.goto( '/' );
	await expect( links ).toHaveCount( before );
} );

test( 'the portal has no screens for the CV the home page was, and an old #address opens the same screen', async ( { page } ) => {
	await login( page );
	await expect( page.getByRole( 'navigation', { name: 'Sections' } ).getByRole( 'link' ) ).toHaveText( [ 'Header', 'Home banner', 'Contact', 'Footer', 'Terms & privacy', 'Languages & labels', 'Schema graph', 'Users', 'GDPR: Dashboard', 'GDPR: Requests', 'GDPR: Consent log', 'GDPR: Cookie banner', 'GDPR: Compliance', 'GDPR: Policies', 'GDPR: Processing register', 'GDPR: Breaches', 'GDPR: Contacts', 'GDPR: Retention' ] );
	await expect( page.getByRole( 'heading', { name: 'Main menu' } ) ).toHaveCount( 0 );
	await page.goto( '/adminportal/#languages' );
	await expect( page ).toHaveURL( /\/adminportal\/languages\/$/ );
	await expect( page.getByLabel( 'ISO 639-1 code' ) ).toBeVisible();
	await open( page, 'Footer' );
	await expect( page ).toHaveURL( /\/adminportal\/footer\/$/ );
	await page.goBack();
	await expect( page.getByLabel( 'ISO 639-1 code' ) ).toBeVisible();
} );

test( 'the footer shows what is written for it, and one line when nothing is', async ( { page } ) => {
	await login( page );
	await open( page, 'Footer' );
	const owner = page.locator( '.site-footer__owner span' );
	for ( const name of [ 'Name (empty: the site\'s name)', 'Company (after the name)', 'Second line: position · English (main)', 'Second line: country · English (main)' ] ) {
		await page.getByRole( 'textbox', { name, exact: true } ).fill( '' );
	}
	for ( const tab of [ 'Srpski', 'Français' ] ) {
		await page.getByRole( 'tab', { name: new RegExp( tab ) } ).click();
		await page.getByRole( 'textbox', { name: `Second line: position · ${ tab }`, exact: true } ).fill( '' );
		await page.getByRole( 'textbox', { name: `Second line: country · ${ tab }`, exact: true } ).fill( '' );
	}
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );
	await page.goto( '/' );
	await expect( owner ).toHaveText( [ `© 2015 - ${ new Date().getFullYear() } Blazing Sun` ] );

	await page.goto( '/adminportal/footer/' );
	await page.getByRole( 'textbox', { name: 'Company (after the name)', exact: true } ).fill( 'Acme' );
	await page.getByRole( 'textbox', { name: 'Second line: position · English (main)', exact: true } ).fill( 'Made by hand' );
	await page.getByRole( 'button', { name: 'Save' } ).click();
	await saved( page );
	await page.goto( '/' );
	await expect( owner ).toHaveText( [ `© 2015 - ${ new Date().getFullYear() } Blazing Sun · Acme`, 'Made by hand' ] );
} );

test( 'an uploaded logo replaces the dark-theme logo', async ( { page } ) => {
	await login( page );
	await page.locator( '[data-field="logo_dark"] input[type="file"]' ).setInputFiles( LOGO );
	await expect( page.locator( '.toast' ) ).toHaveText( 'Image uploaded. Save to use it on the site.' );
	await page.getByRole( 'button', { name: 'Save', exact: true } ).click();
	await saved( page );

	await page.goto( '/' );
	const logo = page.locator( '.brand__logo[data-theme-only="dark"]' );
	await expect( logo ).toHaveAttribute( 'src', /^\/uploads\/media\/[0-9a-f]{24}-426\.png$/ );
	const response = await page.request.get( await logo.getAttribute( 'src' ) );
	expect( response.ok() ).toBe( true );
} );

test( 'a new language gets its own page and disappears when deleted', async ( { page, request } ) => {
	await login( page );
	await open( page, 'Languages & labels' );
	await page.getByLabel( 'ISO 639-1 code' ).fill( 'de' );
	await page.getByLabel( 'ISO 639-2 code' ).fill( 'deu' );
	await page.getByLabel( 'Name' ).fill( 'Deutsch' );
	await page.getByLabel( 'Flag (SVG)' ).setInputFiles( FLAG );
	await expect( page.locator( '.form__status', { hasText: 'Flag uploaded.' } ) ).toBeVisible();
	await page.getByRole( 'button', { name: 'Save language' } ).click();
	await saved( page );

	const german = page.locator( '.language', { hasText: 'Deutsch' } );
	await expect( german ).toContainText( 'required texts not translated' );
	await page.goto( '/de/' );
	await expect( page.locator( 'html' ) ).toHaveAttribute( 'lang', 'de' );
	await expect( page.locator( 'link[hreflang="de"]' ) ).toHaveCount( 1 );
	await expect( page.locator( '#contact h2' ) ).toHaveText( 'Let’s build something sharp.' );

	await page.goto( '/adminportal/languages/' );
	page.once( 'dialog', ( dialog ) => dialog.accept() );
	await page.locator( '.language', { hasText: 'Deutsch' } ).getByRole( 'button', { name: 'Delete' } ).click();
	await saved( page );
	expect( ( await request.get( '/de/' ) ).status() ).toBe( 404 );
} );

test( 'the schema graph shows the linked nodes', async ( { page } ) => {
	await login( page );
	await open( page, 'Schema graph' );
	await expect( page.locator( '#schema-desc' ) ).toContainText( 'ProfessionalService founder Person' );
	await expect( page.locator( '.schema__node' ) ).toHaveCount( 4 );
} );
