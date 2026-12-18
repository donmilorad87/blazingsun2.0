// Tests for scripts/ci/pick-groups.mjs. Run: node --test tests/ci/pick-groups.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickGroups } from '../../scripts/ci/pick-groups.mjs';

const VALID = [ 'auth', 'gdpr', 'admin' ];
const push = ( message ) => ( { event: 'push', ref: 'refs/heads/master', message } );

test( 'no flag → all', () => {
	assert.deepEqual( pickGroups( push( 'Fix the footer' ), VALID ).groups, 'all' );
	assert.match( pickGroups( push( 'Fix the footer' ), VALID ).reason, /^default/ );
} );

test( '[test: auth] → auth', () => {
	const picked = pickGroups( push( 'Login fix [test: auth]' ), VALID );
	assert.equal( picked.groups, 'auth' );
	assert.match( picked.reason, /flag in the head commit message/ );
} );

test( '[test: auth, gdpr] with spaces → auth,gdpr', () => {
	assert.equal( pickGroups( push( 'x [test:  auth , gdpr ]' ), VALID ).groups, 'auth,gdpr' );
} );

test( 'flag in a later line of the message', () => {
	assert.equal( pickGroups( push( 'Subject\n\nBody [test: gdpr]' ), VALID ).groups, 'gdpr' );
} );

test( '[test: all] → all', () => {
	assert.equal( pickGroups( push( 'x [test: all]' ), VALID ).groups, 'all' );
} );

test( 'unknown group → error listing the valid names', () => {
	assert.throws( () => pickGroups( push( 'x [test: auth,nope]' ), VALID ), /Unknown test group\(s\): nope\. Valid: all, auth, gdpr, admin/ );
} );

test( 'empty flag → error', () => {
	assert.throws( () => pickGroups( push( 'x [test: ]' ), VALID ), /Empty/ );
} );

test( 'release tag → all, even with a flag or an input', () => {
	const picked = pickGroups( { event: 'push', ref: 'refs/tags/v1.2.3', message: 'x [test: auth]' }, VALID );
	assert.equal( picked.groups, 'all' );
	assert.match( picked.reason, /^release/ );
	assert.equal( pickGroups( { event: 'workflow_dispatch', ref: 'refs/tags/v1.2.3', input: 'auth' }, VALID ).groups, 'all' );
} );

test( 'workflow_dispatch input wins over the commit message', () => {
	const picked = pickGroups( { event: 'workflow_dispatch', ref: 'refs/heads/master', input: 'gdpr', message: 'x [test: auth]' }, VALID );
	assert.equal( picked.groups, 'gdpr' );
	assert.match( picked.reason, /input/ );
	assert.equal( pickGroups( { event: 'workflow_dispatch', ref: 'refs/heads/master', input: '' }, VALID ).groups, 'all' );
	assert.throws( () => pickGroups( { event: 'workflow_dispatch', input: 'nope' }, VALID ), /Unknown/ );
} );

test( 'flag in the PR title (the commit message is ignored on a PR)', () => {
	const pr = { event: 'pull_request', ref: 'refs/pull/7/merge', title: 'GDPR export [test: gdpr]', message: '' };
	const picked = pickGroups( pr, VALID );
	assert.equal( picked.groups, 'gdpr' );
	assert.match( picked.reason, /PR title/ );
	assert.equal( pickGroups( { ...pr, title: 'No flag' }, VALID ).groups, 'all' );
} );
