import { test, expect } from '@playwright/test';

// The cookie banner (GDPR §3): a new visitor, without the consent cookie every other spec starts with.
test.use( { storageState: { cookies: [], origins: [] } } );

const consentCookie = async ( page ) => ( await page.context().cookies() ).find( ( cookie ) => cookie.name === 'gdpr_consent' );
const keysOf = ( cookie ) => cookie.value.split( '~' )[ 3 ].split( '.' ).filter( Boolean );
// The consent endpoint takes 10 choices a minute per IP, and both projects share 127.0.0.1; a grant the server refuses
// is not applied (no proof, no grant). So the tests that record choices run once, on desktop.
const RECORDS = 'records choices on the server: desktop only (10 a minute per IP)';

test.beforeEach( async ( { page } ) => {
	page.errors = [];
	page.on( 'pageerror', ( error ) => page.errors.push( error.message ) );
} );

test.afterEach( async ( { page } ) => {
	expect( page.errors, 'no JavaScript errors' ).toEqual( [] );
} );

test( 'a new visitor sees the banner; nothing optional is allowed until they choose', async ( { page } ) => {
	await page.goto( '/' );
	const banner = page.getByRole( 'region', { name: 'Cookie notice' } );
	await expect( banner ).toBeVisible();
	await expect( banner.getByRole( 'link', { name: 'Privacy policy' } ) ).toHaveAttribute( 'href', '/privacy/' );
	// "Reject all" and "Accept all" look the same: no dark pattern.
	const reject = banner.getByRole( 'button', { name: 'Reject all' } );
	const accept = banner.getByRole( 'button', { name: 'Accept all' } );
	expect( await reject.evaluate( ( button ) => getComputedStyle( button ).backgroundColor ) ).toBe( await accept.evaluate( ( button ) => getComputedStyle( button ).backgroundColor ) );
	await expect( page.locator( '.cookie-consent__fab' ) ).toBeHidden();
	expect( await page.evaluate( () => window.gdprConsent.has( 'statistics' ) ) ).toBe( false );
	expect( await page.evaluate( () => window.gdprConsent.has( 'necessary' ) ) ).toBe( true );
	expect( await consentCookie( page ) ).toBeUndefined();
} );

test( 'accept all: logged on the server, a signed cookie, and the banner does not come back', async ( { page, isMobile } ) => {
	test.skip( isMobile, RECORDS );
	await page.goto( '/' );
	const logged = page.waitForRequest( ( request ) => request.url().endsWith( '/api/gdpr/consent' ) );
	await page.getByRole( 'region', { name: 'Cookie notice' } ).getByRole( 'button', { name: 'Accept all' } ).click();
	expect( ( await logged ).postDataJSON() ).toMatchObject( { action: 'accept_all', consent_version: 1, page: '/' } );
	await expect( page.getByRole( 'region', { name: 'Cookie notice' } ) ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Cookie settings' } ) ).toBeVisible();
	await expect.poll( async () => ( await consentCookie( page ) )?.value ?? '' ).toMatch( /^v1~[0-9a-f-]{36}~\d+~[a-z_.]+~[0-9a-f]{32}$/ );
	expect( keysOf( await consentCookie( page ) ) ).toEqual( expect.arrayContaining( [ 'preferences', 'theme', 'statistics', 'marketing', 'third_party' ] ) );
	expect( ( await consentCookie( page ) ).sameSite ).toBe( 'Lax' );
	expect( await page.evaluate( () => window.gdprConsent.has( 'marketing' ) ) ).toBe( true );

	await page.reload();
	await expect( page.getByRole( 'region', { name: 'Cookie notice' } ) ).toBeHidden();
	await expect( page.getByRole( 'button', { name: 'Cookie settings' } ) ).toBeVisible();
} );

test( 'reject all allows nothing, and the theme is then not remembered', async ( { page, isMobile } ) => {
	test.skip( isMobile, RECORDS );
	await page.goto( '/' );
	await page.getByRole( 'region', { name: 'Cookie notice' } ).getByRole( 'button', { name: 'Reject all' } ).click();
	await expect.poll( async () => ( await consentCookie( page ) )?.value ?? '' ).toMatch( /^v1~[0-9a-f-]{36}~\d+~~[0-9a-f]{32}$/ );
	expect( await page.evaluate( () => [ window.gdprConsent.has( 'statistics' ), window.gdprConsent.has( 'theme' ) ] ) ).toEqual( [ false, false ] );
	await page.locator( '.theme-toggle' ).click();
	expect( await page.evaluate( () => localStorage.getItem( 'blazing-theme' ) ) ).toBeNull();
} );

test( 'the options dialog: a category with its services, a choice of one, and withdrawal deletes the cookies', async ( { page, isMobile } ) => {
	test.skip( isMobile, RECORDS );
	await page.goto( '/' );
	await page.getByRole( 'region', { name: 'Cookie notice' } ).getByRole( 'button', { name: 'Options' } ).click();
	const dialog = page.getByRole( 'dialog', { name: 'Cookie options' } );
	await expect( dialog ).toBeVisible();
	await expect( dialog.getByRole( 'switch', { name: 'Necessary' } ) ).toBeChecked();
	await expect( dialog.getByRole( 'switch', { name: 'Necessary' } ) ).toBeDisabled();
	await expect( dialog.getByRole( 'switch', { name: 'Preferences' } ) ).not.toBeChecked();
	// The "?" of a category lists its services, each with a switch of its own.
	await dialog.getByRole( 'button', { name: 'About Preferences' } ).click();
	await dialog.getByRole( 'switch', { name: /Light \/ dark theme/ } ).check();
	await dialog.getByRole( 'button', { name: 'Back' } ).click();
	await expect( dialog.getByRole( 'switch', { name: 'Preferences' } ), 'one of two services is not the whole category' ).not.toBeChecked();
	const saved = page.waitForRequest( ( request ) => request.url().endsWith( '/api/gdpr/consent' ) );
	await dialog.getByRole( 'button', { name: 'Save choices' } ).click();
	expect( ( await saved ).postDataJSON() ).toMatchObject( { action: 'save', services: [ 'theme' ] } );
	await expect( dialog ).toBeHidden();
	expect( await page.evaluate( () => [ window.gdprConsent.has( 'theme' ), window.gdprConsent.has( 'preferences' ) ] ) ).toEqual( [ true, false ] );

	// The theme is remembered now; withdrawing it removes what it stored and reloads the page.
	await page.locator( '.theme-toggle' ).click();
	await expect.poll( () => page.evaluate( () => localStorage.getItem( 'blazing-theme' ) ) ).not.toBeNull();
	await page.getByRole( 'button', { name: 'Cookie settings' } ).click();
	const reloaded = page.waitForEvent( 'load' );
	await dialog.getByRole( 'button', { name: 'Reject all' } ).click();
	await reloaded;
	await expect.poll( async () => keysOf( ( await consentCookie( page ) ) ?? { value: 'v~~~x~' } ) ).toEqual( [] );
	expect( await page.evaluate( () => localStorage.getItem( 'blazing-theme' ) ) ).toBeNull();
} );

test( 'withdrawal is logged as such, and Escape closes the dialog and gives the focus back', async ( { page, isMobile } ) => {
	test.skip( isMobile, RECORDS );
	await page.goto( '/' );
	await page.getByRole( 'region', { name: 'Cookie notice' } ).getByRole( 'button', { name: 'Accept all' } ).click();
	await expect.poll( async () => ( await consentCookie( page ) )?.value ?? '' ).toMatch( /^v1~/ );

	const fab = page.getByRole( 'button', { name: 'Cookie settings' } );
	await fab.focus();
	await page.keyboard.press( 'Enter' );
	await expect( page.getByRole( 'dialog', { name: 'Cookie options' } ) ).toBeVisible();
	await page.keyboard.press( 'Escape' );
	await expect( page.getByRole( 'dialog', { name: 'Cookie options' } ) ).toBeHidden();
	await expect( fab ).toBeFocused();

	await fab.click();
	await page.getByRole( 'dialog', { name: 'Cookie options' } ).getByRole( 'switch', { name: 'Marketing' } ).uncheck();
	const withdrawn = page.waitForRequest( ( request ) => request.url().endsWith( '/api/gdpr/consent' ) );
	const reloaded = page.waitForEvent( 'load' );
	await page.getByRole( 'dialog', { name: 'Cookie options' } ).getByRole( 'button', { name: 'Save choices' } ).click();
	expect( ( await withdrawn ).postDataJSON().action ).toBe( 'withdraw' );
	await reloaded;
	await expect.poll( async () => keysOf( ( await consentCookie( page ) ) ?? { value: 'v~~~x~' } ) ).not.toContain( 'marketing' );
} );

test( 'the privacy policy lists the cookies and opens the choices again', async ( { page } ) => {
	await page.goto( '/privacy/' );
	const declaration = page.getByRole( 'region', { name: 'Cookies on this site' } );
	await expect( declaration.getByRole( 'cell', { name: 'gdpr_consent' } ) ).toBeVisible();
	await expect( page.getByRole( 'link', { name: 'Make a privacy request' } ) ).toHaveAttribute( 'href', '/privacy-request/' );
	await declaration.getByRole( 'button', { name: 'Change your cookie choices' } ).click();
	await expect( page.getByRole( 'dialog', { name: 'Cookie options' } ) ).toBeVisible();
} );

test( 'when the choice cannot be recorded, a grant waits with an error and a refusal still applies', async ( { page } ) => {
	await page.goto( '/' );
	await page.route( '**/api/gdpr/consent', ( route ) => route.fulfill( { status: 503, contentType: 'application/json', body: '{"error":"down"}' } ) );
	const banner = page.getByRole( 'region', { name: 'Cookie notice' } );
	await banner.getByRole( 'button', { name: 'Accept all' } ).click();
	await expect( banner.getByRole( 'alert' ) ).toHaveText( 'Your choice could not be saved. Please try again.' );
	await expect( banner ).toBeVisible();
	expect( await page.evaluate( () => window.gdprConsent.has( 'marketing' ) ) ).toBe( false );
	expect( await consentCookie( page ) ).toBeUndefined();

	await banner.getByRole( 'button', { name: 'Reject all' } ).click();
	await expect( banner ).toBeHidden();
	expect( await page.evaluate( () => window.gdprConsent.has( 'marketing' ) ) ).toBe( false );
	expect( await consentCookie( page ) ).toBeUndefined();
} );

test( 'allowed media, embeds, objects and source sets get their URLs back', async ( { page, isMobile } ) => {
	test.skip( isMobile, RECORDS );
	await page.goto( '/' );
	await page.evaluate( () => {
		const held = document.createElement( 'div' );
		held.id = 'held';
		held.innerHTML = '<img alt="" data-gdpr-srcset="/favicon.ico 1x" data-gdpr-src="/favicon.ico" data-gdpr-consent="third_party">'
			+ '<video><source type="video/mp4" data-gdpr-src="/held.mp4" data-gdpr-consent="third_party"></video>'
			+ '<audio data-gdpr-src="/held.mp3" data-gdpr-consent="third_party"></audio>'
			+ '<embed data-gdpr-src="/held.svg" data-gdpr-consent="third_party">'
			+ '<object data-gdpr-data="/held.svg" data-gdpr-consent="third_party"></object>';
		document.body.append( held );
		window.loads = 0;
		HTMLMediaElement.prototype.load = function () {
			window.loads++;
		};
	} );
	await page.getByRole( 'region', { name: 'Cookie notice' } ).getByRole( 'button', { name: 'Accept all' } ).click();
	await expect( page.locator( '#held img' ) ).toHaveAttribute( 'srcset', '/favicon.ico 1x' );
	await expect( page.locator( '#held img' ) ).toHaveAttribute( 'src', '/favicon.ico' );
	await expect( page.locator( '#held source' ) ).toHaveAttribute( 'src', '/held.mp4' );
	await expect( page.locator( '#held audio' ) ).toHaveAttribute( 'src', '/held.mp3' );
	await expect( page.locator( '#held embed' ) ).toHaveAttribute( 'src', '/held.svg' );
	await expect( page.locator( '#held object' ) ).toHaveAttribute( 'data', '/held.svg' );
	expect( await page.locator( '#held [data-gdpr-src], #held [data-gdpr-srcset], #held [data-gdpr-data]' ).count() ).toBe( 0 );
	expect( await page.evaluate( () => window.loads ) ).toBe( 1 );
} );
