import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globToRegExp, selectGroups, filesFor, checkManifest } from '../../scripts/test-groups.mjs';

const manifest = {
	groups: {
		games: { description: 'Games', php: [ 'server/tests/Unit/*GameTest.php' ], unit: [ 'tests/unit/Game.test.js' ], e2e: [] },
		site: { description: 'Site', e2e: [ 'tests/e2e/**/*.spec.js' ], unit: [ 'tests/unit/Game.test.js' ] },
	},
};
const files = {
	php: [ 'server/tests/Unit/ChessGameTest.php', 'server/tests/Unit/RouterTest.php' ],
	unit: [ 'tests/unit/Game.test.js' ],
	e2e: [ 'tests/e2e/site.spec.js', 'tests/e2e/admin/portal.spec.js' ],
};

test( 'a glob: * stays inside one folder, ** crosses folders, dots are literal', () => {
	assert.ok( globToRegExp( 'tests/unit/*.test.js' ).test( 'tests/unit/a.test.js' ) );
	assert.ok( ! globToRegExp( 'tests/unit/*.test.js' ).test( 'tests/unit/x/a.test.js' ) );
	assert.ok( globToRegExp( 'tests/e2e/**/*.spec.js' ).test( 'tests/e2e/admin/portal.spec.js' ) );
	assert.ok( globToRegExp( 'tests/e2e/**/*.spec.js' ).test( 'tests/e2e/site.spec.js' ) );
	assert.ok( ! globToRegExp( 'a.js' ).test( 'aXjs' ) );
} );

test( 'selecting groups: comma-separated, trimmed, "all" is every group', () => {
	assert.deepEqual( selectGroups( manifest, 'games, site' ), [ 'games', 'site' ] );
	assert.deepEqual( selectGroups( manifest, 'all' ), [ 'games', 'site' ] );
	assert.deepEqual( selectGroups( manifest, '' ), [ 'games', 'site' ] );
} );

test( 'an unknown group is an error that lists the valid ones', () => {
	assert.throws( () => selectGroups( manifest, 'games,nope' ), /Unknown test group "nope".*games, site/ );
} );

test( 'the files of a kind: matched, sorted, a file in two groups only once', () => {
	assert.deepEqual( filesFor( manifest, [ 'games' ], 'php', files ), [ 'server/tests/Unit/ChessGameTest.php' ] );
	assert.deepEqual( filesFor( manifest, [ 'games', 'site' ], 'unit', files ), [ 'tests/unit/Game.test.js' ] );
	assert.deepEqual( filesFor( manifest, [ 'site' ], 'e2e', files ), [ 'tests/e2e/admin/portal.spec.js', 'tests/e2e/site.spec.js' ] );
	assert.deepEqual( filesFor( manifest, [ 'site' ], 'php', files ), [] );
} );

test( 'the check finds files in no group and patterns that match nothing', () => {
	const problems = checkManifest( { groups: { ...manifest.groups, x: { description: 'X', unit: [ 'tests/unit/Gone.test.js' ] } } }, files );
	assert.deepEqual( problems, [
		'php: server/tests/Unit/RouterTest.php is in no group',
		'x: unit pattern "tests/unit/Gone.test.js" matches nothing',
	] );
	assert.deepEqual( checkManifest( { groups: { every: { description: 'A', php: [ 'server/tests/**' ], unit: [ '**' ], e2e: [ '**' ] } } }, files ), [] );
} );

test( 'the check rejects group names that are not lower-case kebab-case, and unknown kinds', () => {
	assert.deepEqual( checkManifest( { groups: { Bad_Name: { description: 'B', php: [ '**' ], unit: [ '**' ], e2e: [ '**' ], rust: [] } } }, files ), [
		'Bad_Name: the name must be lower-case kebab-case',
		'Bad_Name: unknown kind "rust"',
	] );
} );
