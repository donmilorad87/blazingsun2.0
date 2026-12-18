// BS Ticket Buddy (/ticket-buddy/): a static page that explains the Slack app and links its source, nothing else.
import { test, expect } from '@playwright/test';

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
} );

test( 'explains the app in three steps and links only its source, in a new tab', async ( { page } ) => {
	await page.goto( '/ticket-buddy/' );

	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'BS Ticket Buddy' );
	await expect( page.getByRole( 'region', { name: 'How it works' } ).locator( 'ol > li' ) ).toHaveCount( 3 );
	await expect( page.locator( 'main a[href^="http"]' ) ).toHaveCount( 1 );
	const source = page.getByRole( 'link', { name: 'Source on GitHub' } );
	await expect( source ).toHaveAttribute( 'href', 'https://github.com/donmilorad87/ticket-buddy' );
	await expect( source ).toHaveAttribute( 'target', '_blank' );
	await expect( source ).toHaveAttribute( 'rel', 'noopener' );
	await source.focus();
	await expect( source ).toBeFocused();
	const icon = page.locator( 'img.ticket__icon' );
	await expect( icon ).toHaveJSProperty( 'complete', true );
	expect( await icon.evaluate( ( image ) => image.naturalWidth ) ).toBeGreaterThan( 0 );
	const width = await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
	expect( width ).toBeLessThanOrEqual( 0 );
} );

test( 'in Serbian at /sr/ticket-buddy/', async ( { page } ) => {
	await page.goto( '/sr/ticket-buddy/' );

	await expect( page.locator( 'html' ) ).toHaveAttribute( 'lang', 'sr' );
	await expect( page.getByRole( 'link', { name: 'Izvorni kod na GitHub-u' } ) ).toHaveAttribute( 'href', 'https://github.com/donmilorad87/ticket-buddy' );
} );

test( 'reached from the Products menu without a reload', async ( { page } ) => {
	await page.goto( '/' );
	await page.getByRole( 'button', { name: 'Products' } ).click();
	await page.locator( '#products-menu' ).getByRole( 'link', { name: 'BS Ticket Buddy' } ).click();

	await expect( page ).toHaveURL( /\/ticket-buddy\/$/ );
	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'BS Ticket Buddy' );
} );
