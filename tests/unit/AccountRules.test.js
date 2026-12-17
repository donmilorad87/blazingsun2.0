import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountRules } from '../../src/account/AccountRules.js';

const valid = { username: 'don-milorad_87', email: 'player@example.test', password: 'Correct horse 1!', repeat: 'Correct horse 1!', agree: true, current: 'old password' };
const errors = ( change ) => Object.keys( AccountRules.errors( { ...valid, ...change } ) );

test( 'a valid registration has no errors', () => {
	assert.deepEqual( AccountRules.errors( valid ), {} );
	assert.deepEqual( errors( { username: 'a-b_c-d_e' } ), [], 'four special characters are allowed' );
	assert.deepEqual( errors( { username: 'a'.repeat( 32 ) } ), [] );
} );

test( 'the username is 3 to 32 letters, digits, "-" or "_", with at most four of the last two', () => {
	for ( const username of [ '', 'ab', 'a'.repeat( 33 ), 'has space', 'dot.name', 'što', '<b>x</b>', 'a-b_c-d_e-f' ] ) {
		assert.deepEqual( errors( { username } ), [ 'username' ], username );
	}
} );

test( 'the e-mail must look like an e-mail address', () => {
	for ( const email of [ '', 'plain', 'no@dot', '@example.test', 'two words@example.test', `${ 'a'.repeat( 250 ) }@b.co` ] ) {
		assert.deepEqual( errors( { email } ), [ 'email' ], email );
	}
} );

test( 'the password needs 8 characters with an upper-case and a lower-case letter, a digit and a special character', () => {
	for ( const password of [ 'Sh0rt!', 'no capital 1!', 'NO SMALL 1!', 'No digit here!', 'NoSpecial123' ] ) {
		assert.deepEqual( errors( { password, repeat: password } ), [ 'password' ], password );
	}
} );

test( 'the terms must be agreed to and the current password given', () => {
	assert.deepEqual( errors( { agree: false } ), [ 'agree' ] );
	assert.deepEqual( errors( { age: false } ), [ 'age' ] );
	assert.deepEqual( errors( { current: '' } ), [ 'current' ] );
} );

test( 'the repeated password must be the same', () => {
	assert.deepEqual( errors( { repeat: 'Correct horse 1?' } ), [ 'repeat' ] );
	assert.deepEqual( errors( { repeat: '' } ), [ 'repeat' ] );
} );

test( 'the login form takes an e-mail address in place of the username', () => {
	assert.deepEqual( errors( { username: 'player@example.test', orEmail: true } ), [] );
	assert.deepEqual( errors( { username: 'player@example.test' } ), [ 'username' ], 'elsewhere a username is a username' );
	assert.deepEqual( errors( { username: 'no', orEmail: true } ), [ 'username' ], 'not an e-mail address: the rules of a username' );
	assert.deepEqual( errors( { username: 'not an@email', orEmail: true } ), [ 'username' ] );
} );
