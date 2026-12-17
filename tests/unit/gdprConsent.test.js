import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedCategories, consentKeys, cookieDomains, cookieMatches, isAllowed, isNarrowing, parseConsent, serializeConsent } from '../../src/js/gdpr/consent.js';

const MAP = { necessary: [ 'gdpr_consent', 'session' ], preferences: [ 'theme' ], marketing: [ 'ads', 'ads_two' ], third_party: [] };
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SIGNATURE = '0123456789abcdef0123456789abcdef';

test( 'the cookie is read back only for the current version and in its own format', () => {
	const value = serializeConsent( 3, ID, 1700000000, [ 'ads', 'theme' ], SIGNATURE );
	assert.equal( value, `v3~${ ID }~1700000000~ads.theme~${ SIGNATURE }` );
	assert.deepEqual( parseConsent( `other=1; gdpr_consent=${ value }; x=y`, 3 ), { id: ID, time: 1700000000, keys: [ 'ads', 'theme' ], signature: SIGNATURE } );
	assert.equal( parseConsent( `gdpr_consent=${ value }`, 4 ), null, 'an older version shows the banner again' );
	assert.equal( parseConsent( 'gdpr_consent=v3~not-a-uuid~1~~sig', 3 ), null );
	assert.equal( parseConsent( 'gdpr_consent=v3~x', 3 ), null );
	assert.equal( parseConsent( '', 3 ), null );
	assert.deepEqual( parseConsent( `gdpr_consent=${ serializeConsent( 3, ID, 5, [], SIGNATURE ) }`, 3 )?.keys, [], 'reject all is a choice' );
} );

test( 'a category is allowed only when every one of its services is (a category without services by its own key)', () => {
	assert.deepEqual( allowedCategories( MAP, [ 'ads' ] ), [] );
	assert.deepEqual( allowedCategories( MAP, [ 'ads', 'ads_two', 'third_party' ] ), [ 'marketing', 'third_party' ] );
	assert.equal( isAllowed( MAP, [ 'ads' ], 'ads' ), true, 'a service key needs only that service' );
	assert.equal( isAllowed( MAP, [ 'ads' ], 'marketing' ), false, 'a category key needs all of it' );
	assert.equal( isAllowed( MAP, [], 'necessary' ), true );
	assert.equal( isAllowed( MAP, [], 'session' ), true, 'necessary services are always on' );
	assert.equal( isAllowed( MAP, [], 'unknown' ), false );
} );

test( 'accept all is every optional category and service', () => {
	assert.deepEqual( consentKeys( MAP ), [ 'preferences', 'theme', 'marketing', 'ads', 'ads_two', 'third_party' ] );
} );

test( 'a withdrawn cookie is deleted on the host and every parent domain (co.uk too)', () => {
	assert.deepEqual( cookieDomains( 'www.shop.example.co.uk' ), [ '', ';domain=www.shop.example.co.uk', ';domain=shop.example.co.uk', ';domain=example.co.uk', ';domain=co.uk', ';domain=uk' ] );
	assert.deepEqual( cookieDomains( 'localhost' ), [ '', ';domain=localhost' ] );
	assert.deepEqual( cookieDomains( '127.0.0.1' ), [ '' ], 'an IP address has no parent domains' );
} );

test( 'cookie names match exactly or by prefix*', () => {
	assert.equal( cookieMatches( '_ga', '_ga' ), true );
	assert.equal( cookieMatches( '_ga', '_gat' ), false );
	assert.equal( cookieMatches( '_ga_*', '_ga_ABC123' ), true );
	assert.equal( cookieMatches( '', 'x' ), false );
} );

test( 'a choice that allows nothing new is a refusal or withdrawal: it may apply without the server\'s proof', () => {
	assert.equal( isNarrowing( [ 'ads', 'theme' ], [ 'theme' ] ), true, 'a withdrawal' );
	assert.equal( isNarrowing( [ 'ads' ], [] ), true, 'reject all' );
	assert.equal( isNarrowing( [], [] ), true );
	assert.equal( isNarrowing( [ 'theme' ], [ 'theme', 'ads' ] ), false, 'a grant needs the signed proof' );
	assert.equal( isNarrowing( [], [ 'ads' ] ), false );
} );
