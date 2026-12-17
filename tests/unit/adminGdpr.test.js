import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breachClock, fromUnix, getPath, groupBy, lines, query, setPath, toUnix } from '../../src/admin/gdpr/model.js';

test( 'datetime-local values and Unix seconds convert both ways; empty is null', () => {
	assert.equal( fromUnix( toUnix( '2026-12-16T10:30' ) ), '2026-12-16T10:30' );
	assert.equal( toUnix( '' ), null );
	assert.equal( toUnix( 'nonsense' ), null );
	assert.equal( fromUnix( null ), '' );
} );

test( 'a breach clock counts the 72 hours down, then up, until it is reported', () => {
	assert.equal( breachClock( { authority_deadline: 1000 + ( 5 * 3600 ), authority_notified_at: null }, 1000 ), '5 hours left to report to the authority' );
	assert.equal( breachClock( { authority_deadline: 1000, authority_notified_at: null }, 1000 + ( 7 * 3600 ) ), 'Not reported: the 72 hours ended 7 hours ago' );
	assert.match( breachClock( { authority_deadline: 1000, authority_notified_at: 900 }, 5000 ), /^Reported to the authority / );
} );

test( 'filters become a query string without the empty ones', () => {
	assert.equal( query( { status: 'received', type: '', overdue: true } ), '?status=received&overdue=1' );
	assert.equal( query( { status: '', overdue: false } ), '' );
	assert.equal( query( { q: 'a&b' } ), '?q=a%26b' );
} );

test( 'dotted paths read and write nested objects and arrays', () => {
	const values = {};
	setPath( values, 'controller.email', 'a@example.test' );
	setPath( values, 'categories.1.key', 'stats' );
	assert.deepEqual( values.controller, { email: 'a@example.test' } );
	assert.ok( Array.isArray( values.categories ) );
	assert.equal( getPath( values, 'categories.1.key' ), 'stats' );
	assert.equal( getPath( values, 'missing.deep' ), undefined );
} );

test( 'lines and groups', () => {
	assert.deepEqual( lines( ' a@x.test \n\n b@x.test\r\n' ), [ 'a@x.test', 'b@x.test' ] );
	assert.deepEqual( groupBy( [ { d: 'p', v: 2 }, { d: 't', v: 1 }, { d: 'p', v: 1 } ], 'd' ), { p: [ { d: 'p', v: 2 }, { d: 'p', v: 1 } ], t: [ { d: 't', v: 1 } ] } );
} );
