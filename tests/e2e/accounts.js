import { expect } from '@playwright/test';
import { mailedLink } from './mail.js';

/** Registrations are limited to Accounts::MAX_REGISTRATIONS per network and minute; this waits out the minute once. */
const REGISTRATION_WINDOW_MS = 61_000;

/**
 * A new, activated, logged-in account in this browser context. The two-player specs register six accounts at once
 * when their group runs alone, one more than a minute allows from one address: the last one waits for the next minute.
 */
export async function registered( context, username, password ) {
	const email = `${ username }@example.test`;
	const post = ( path, data ) => context.request.post( `/api/account/${ path }`, { data } );
	let answer = await post( 'register', { username, email, password, agree: true, age: true } );
	if ( answer.status() === 429 ) {
		await new Promise( ( resolve ) => setTimeout( resolve, REGISTRATION_WINDOW_MS ) );
		answer = await post( 'register', { username, email, password, agree: true, age: true } );
	}
	expect( answer.ok(), 'register' ).toBe( true );
	const token = new URLSearchParams( mailedLink( email, 'activate' ).split( '?' )[ 1 ] ).get( 'activate' );
	expect( ( await post( 'activate', { token } ) ).ok(), 'activate' ).toBe( true );
	expect( ( await post( 'login', { username, password } ) ).ok(), 'login' ).toBe( true );
}
