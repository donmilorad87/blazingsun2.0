import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Blazing Sun Old: the original 2019–2020 project, served unchanged under /old/ with its own backend (see old/README.md).
// The E2E server has no SMTP: the activation e-mail is written to this folder, named by the recipient's hash.
const MAIL_DIR = 'server/storage/e2e-mail';

function activationPath( email ) {
	const prefix = createHash( 'sha256' ).update( email.toLowerCase() ).digest( 'hex' );
	const file = readdirSync( MAIL_DIR ).find( ( name ) => name.startsWith( prefix ) );
	const link = new URL( readFileSync( `${ MAIL_DIR }/${ file }`, 'utf8' ).match( /href='([^']+aktivirajNalog=[^']+)'/ )[ 1 ] );
	return link.pathname + link.search;
}

test( 'the 2019 project runs under /old/ with its own design, accounts and bingo', async ( { page }, testInfo ) => {
	test.setTimeout( 60_000 );
	const username = `stari${ testInfo.project.name }${ Date.now() % 100000 }`;
	const email = `${ username }@example.test`;
	const password = 'lozinka2019';
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	const messages = page.locator( '#communicationCommDiv' );

	// Its own page: the 2019 header and footer, none of the new site's.
	await page.goto( '/old/' );
	await expect( page ).toHaveURL( /\/old\/naslovna$/ );
	await expect( page ).toHaveTitle( 'Naslovna | Blazing Sun' );
	await expect( page.locator( '#homeStranica img' ) ).toHaveAttribute( 'src', /\/old\/assets\/images\/blazingSun\.gif$/ );
	await expect( page.locator( '#center' ) ).toContainText( 'O meni' );
	await expect( page.locator( '#footer' ) ).toHaveText( 'Blazing Sun 2019. Sva prava zadržana.' );
	await expect( page.locator( '.site-header, .site-footer' ) ).toHaveCount( 0 );

	// Register with the 2019 form; the server answers that the activation e-mail was sent.
	await page.locator( '#regDiv' ).click();
	await page.locator( '#usernameReg' ).pressSequentially( username );
	await expect( page.locator( '#usernameRegLabDown' ) ).toHaveText( 'Korisnicko nije zauzeto' );
	await page.locator( '#email' ).pressSequentially( email );
	await expect( page.locator( '#emailRegLabDown' ) ).toHaveText( 'Email nije zauzet' );
	await page.locator( '#passwordReg' ).pressSequentially( password );
	await page.locator( '#confirm_password' ).pressSequentially( password );
	await expect( page.locator( '#confirm_password_downLab' ) ).toHaveText( 'Paswordi se podudaraju' );
	await page.locator( '#submitReg' ).click();
	await expect( messages ).toContainText( 'Aktivacioni email vam je poslat' );

	// Not activated yet: no login.
	const logIn = async () => {
		await page.goto( '/old/' );
		await page.locator( '#loginDiv' ).click();
		await page.locator( '#usernameLog' ).pressSequentially( username );
		await page.locator( '#passwordLog' ).pressSequentially( password );
		await page.locator( '#submitLog' ).click();
	};
	await logIn();
	await expect( messages ).toContainText( 'Vas nalog nije aktiviran, proverite email' );

	// The link from the e-mail leads back into /old/ and activates the account.
	const link = activationPath( email );
	expect( link ).toMatch( /^\/old\/\?aktivirajNalog=/ );
	await page.goto( link );
	await expect( messages ).toContainText( 'Korisnicki nalog je aktiviran' );

	await logIn();
	await expect( page.locator( '#assideRLogOut' ) ).toHaveText( 'Log out' );
	await expect( messages ).toContainText( 'Uspesno ste se logovali na vas nalog' );

	// Bingo: the 30 numbers and the 12 draw places; the app keeps its own addresses under /old/.
	await page.locator( '#bingoStranica' ).click();
	await expect( page ).toHaveURL( /\/old\/bingo$/ );
	await expect( page ).toHaveTitle( 'Bingo | Blazing Sun' );
	await expect( page.locator( '.circle', { hasText: /^30$/ } ) ).toBeVisible();
	await page.reload();
	await expect( page.locator( '#assideRLogOut' ) ).toHaveText( 'Log out' );

	await page.locator( '#assideRLogOut' ).click();
	await expect( page.locator( '#loginDiv' ) ).toBeVisible();
	expect( errors ).toEqual( [] );
} );

test( 'the old project is listed with the products and its PHP classes are not served', async ( { page, request, isMobile } ) => {
	await page.route( '**/api/visits', ( route ) => route.fulfill( { json: { total: 1 } } ) );
	// From the new site it opens in a frame (on a narrow window: as its own page), and its logo shows the new home page.
	await page.goto( '/products/' );
	await page.evaluate( () => ( window.sameDocument = true ) );
	await page.locator( '.products__card a[href="/old/"]' ).click();
	if ( isMobile ) {
		await expect( page ).toHaveURL( /\/old\/naslovna$/ );
		await expect( page.locator( '#bingoStranica' ) ).toHaveText( 'Bingo' );
	} else {
		await expect( page ).toHaveURL( /\/old\/$/ );
		const framed = page.frameLocator( 'iframe.old-frame' );
		await expect( framed.locator( '#center' ) ).toContainText( 'O meni' );
		await framed.locator( '#homeStranica' ).click();
		await expect( page.locator( '.hero h1' ) ).toBeVisible();
		await expect( page.locator( 'iframe.old-frame' ) ).toHaveCount( 0 );
		await expect( page ).toHaveURL( /^[^#?]+:\d+\/$/ );
		await page.goBack();
		await expect( page.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Products' );
		expect( await page.evaluate( () => window.sameDocument === true ) ).toBe( true );
	}

	// Opened directly: the button in the old menu, and the old logo, load the new site.
	await page.goto( '/old/' );
	await page.locator( '#noviBlazingSun' ).click();
	await expect( page.locator( '.site-header .brand' ) ).toBeVisible();
	await expect( page ).toHaveURL( /^[^#?]+:\d+\/$/ );
	await page.goto( '/old/bingo' );
	await page.locator( '#homeStranica' ).click();
	await expect( page.locator( '.hero h1' ) ).toBeVisible();
	await expect( page ).toHaveURL( /^[^#?]+:\d+\/$/ );

	expect( ( await request.get( '/old/core/config/configs.php' ) ).status() ).toBe( 404 );
	expect( ( await request.get( '/old/core/init.php' ) ).status() ).toBe( 404 );
	expect( await ( await request.post( '/old/controller.php' ) ).json() ).toEqual( { parametar: 'nemaParametara', info: 'Nema parametara' } );
} );
