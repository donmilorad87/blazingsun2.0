// Remote Control (/remote-control/): the download links of the desktop and phone apps. The page works without a
// script; its script only marks the card of the visitor's own system.
import { test, expect } from '@playwright/test';

const BASE = 'https://github.com/donmilorad87/remote_controll/releases/latest/download/';
const FILES = { windows: 'RemoteControl-windows-x64.zip', macos: 'RemoteControl-macos.dmg', linux: 'RemoteControl-linux-x64.tar.gz', android: 'RemoteControl-android.apk', iphone: 'RemoteControl-ios-unsigned.ipa' };

test.beforeEach( async ( { page } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
} );

test( 'five download cards in two groups, each a real link to its file', async ( { page } ) => {
	await page.goto( '/remote-control/' );

	await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Remote Control' );
	await expect( page.getByRole( 'region', { name: 'Desktop' } ).locator( '.remote__card' ) ).toHaveCount( 3 );
	await expect( page.getByRole( 'region', { name: 'Phone' } ).locator( '.remote__card' ) ).toHaveCount( 2 );
	for ( const [ os, file ] of Object.entries( FILES ) ) {
		await expect( page.locator( `.remote__card[data-os="${ os }"] a.remote__download` ) ).toHaveAttribute( 'href', BASE + file );
	}
	await expect( page.getByRole( 'link', { name: /Download for Windows/ } ) ).toBeVisible();
	await expect( page.getByRole( 'link', { name: /All versions/ } ) ).toHaveAttribute( 'href', 'https://github.com/donmilorad87/remote_controll/releases' );
	// Keyboard: the download links take the focus.
	await page.locator( '.remote__card[data-os="windows"] a' ).focus();
	await expect( page.locator( '.remote__card[data-os="windows"] a' ) ).toBeFocused();
	const width = await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
	expect( width ).toBeLessThanOrEqual( 0 );
} );

for ( const [ os, userAgent ] of Object.entries( {
	linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
	android: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
} ) ) {
	test( `the card of the visitor's system is marked: ${ os }`, async ( { browser } ) => {
		const context = await browser.newContext( { userAgent } );
		const page = await context.newPage();
		await page.goto( '/remote-control/' );

		await expect( page.locator( '.remote__card.is-yours' ) ).toHaveCount( 1 );
		await expect( page.locator( `.remote__card[data-os="${ os }"]` ) ).toHaveClass( /is-yours/ );
		await expect( page.locator( `.remote__card[data-os="${ os }"] .remote__yours` ) ).toBeVisible();
		await context.close();
	} );
}

test( 'without a script every card is there and none is marked', async ( { browser } ) => {
	const context = await browser.newContext( { javaScriptEnabled: false } );
	const page = await context.newPage();
	await page.goto( '/remote-control/' );

	await expect( page.locator( 'a.remote__download' ) ).toHaveCount( 5 );
	await expect( page.locator( '.remote__card.is-yours' ) ).toHaveCount( 0 );
	await expect( page.locator( '.remote__yours' ).first() ).toBeHidden();
	await context.close();
} );

test( 'reached from the Products menu without a reload, the script still marks the card', async ( { page } ) => {
	await page.goto( '/' );
	await page.getByRole( 'button', { name: 'Products' } ).click();
	await page.locator( '#products-menu' ).getByRole( 'link', { name: 'Remote Control' } ).click();

	await expect( page ).toHaveURL( /\/remote-control\/$/ );
	await expect( page.locator( '.remote__card.is-yours' ) ).toHaveCount( 1 );
} );
