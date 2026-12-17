import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateText, exportRows, fieldLabel, STATUS_TEXT, TYPE_TEXT } from '../../src/account/privacyText.js';

test( 'the export groups become plain label/value rows, every value a string', () => {
	const rows = exportRows( [
		{ key: 'account', label: 'Account', items: [ { username: 'ana', credits: 7, avatar: null } ] },
		{ key: 'consents', label: 'Cookie consents', items: [] },
	] );
	assert.deepEqual( rows, [
		{ label: 'Account', items: [ [ [ 'Username', 'ana' ], [ 'Credits', '7' ], [ 'Avatar', '' ] ] ] },
		{ label: 'Cookie consents', items: [] },
	] );
	assert.deepEqual( exportRows( null ), [] );
	assert.deepEqual( exportRows( [ { key: 'x' } ] ), [ { label: 'x', items: [] } ] );
} );

test( 'markup in a value stays text (the page sets it with textContent)', () => {
	assert.equal( exportRows( [ { label: 'P', items: [ { full_name: '<img src=x onerror=alert(1)>' } ] } ] )[ 0 ].items[ 0 ][ 0 ][ 1 ], '<img src=x onerror=alert(1)>' );
} );

test( 'field names and dates read as words', () => {
	assert.equal( fieldLabel( 'marketing_opt_in_at' ), 'Marketing opt in at' );
	assert.equal( dateText( 1_800_000_000 ), '2027-01-15' );
	assert.equal( dateText( null ), '' );
	assert.equal( dateText( 0 ), '' );
} );

test( 'every status and request type has words', () => {
	assert.deepEqual( Object.keys( STATUS_TEXT ), [ 'unverified', 'received', 'in_progress', 'extended', 'completed', 'rejected' ] );
	assert.deepEqual( Object.keys( TYPE_TEXT ), [ 'access', 'portability', 'rectification', 'erasure', 'restriction', 'objection', 'other' ] );
} );
