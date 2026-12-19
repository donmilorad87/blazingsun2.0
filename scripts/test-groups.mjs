#!/usr/bin/env node
// Test groups: runs the tests of one or more parts of the site (groups in tests/groups.json), locally and in CI.
//   node scripts/test-groups.mjs --list | --check | <all|group,group> [--kind=php|unit|e2e|ci] [--print=<kind>]
// The pure parts (glob, selection, file lists, the check) are exported for tests/unit/testGroups.test.js.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const ROOT = join( dirname( fileURLToPath( import.meta.url ) ), '..' );
const say = ( line ) => process.stdout.write( `${ line }\n` );

// Each kind: where its test files are, what a test file is called, and the repo's own command to run some of them.
const KINDS = {
	unit: { dir: 'tests/unit', file: /\.test\.js$/, command: ( files ) => [ 'node', '--test', ...files ] },
	// PHPUnit runs in the php container, whose working directory is server/.
	php: { dir: 'server/tests', file: /Test\.php$/, command: ( files ) => [ 'docker', 'compose', 'exec', '-T', 'php', 'vendor/bin/phpunit', ...files.map( ( f ) => f.replace( /^server\//, '' ) ) ] },
	e2e: { dir: 'tests/e2e', file: /\.spec\.js$/, command: ( files ) => [ 'npx', 'playwright', 'test', ...files ] },
	// Shell tests of the deploy and host scripts: each file on its own, all of them run even when one fails.
	ci: { dir: 'tests/ci', file: /\.test\.sh$/, command: ( files ) => [ 'bash', '-c', 's=0; for f; do bash "$f" || s=1; done; exit $s', 'ci', ...files ] },
};

/** A simple glob as a RegExp: `**` crosses folders, `*` stays inside one. */
export function globToRegExp( glob ) {
	const source = glob
		.split( '**' )
		.map( ( part ) => part.replace( /[.+?^${}()|[\]\\]/g, '\\$&' ).replace( /\*/g, '[^/]*' ) )
		.join( '.*' )
		.replace( /\.\*\//g, '(?:.*/)?' );
	return new RegExp( `^${ source }$` );
}

/** The group names in `selection` ("all", empty, or comma-separated); throws on an unknown one. */
export function selectGroups( manifest, selection ) {
	const valid = Object.keys( manifest.groups );
	const names = String( selection ?? '' ).split( ',' ).map( ( n ) => n.trim() ).filter( Boolean );
	if ( names.length === 0 || names.includes( 'all' ) ) {
		return valid;
	}
	for ( const name of names ) {
		if ( ! valid.includes( name ) ) {
			throw new Error( `Unknown test group "${ name }". Valid: all, ${ valid.join( ', ' ) }` );
		}
	}
	return [ ...new Set( names ) ];
}

function matching( patterns, files ) {
	const regexps = ( patterns ?? [] ).map( globToRegExp );
	return files.filter( ( file ) => regexps.some( ( re ) => re.test( file ) ) );
}

/** The sorted, unique files of one kind in the chosen groups. */
export function filesFor( manifest, groupNames, kind, allFiles ) {
	const found = new Set();
	for ( const name of groupNames ) {
		matching( manifest.groups[ name ][ kind ], allFiles[ kind ] ?? [] ).forEach( ( f ) => found.add( f ) );
	}
	return [ ...found ].sort();
}

/** Problems with the manifest: test files in no group, patterns that match nothing, bad names and kinds. */
export function checkManifest( manifest, allFiles ) {
	const problems = [];
	const names = Object.keys( manifest.groups );
	for ( const kind of Object.keys( KINDS ) ) {
		const grouped = new Set( filesFor( manifest, names, kind, allFiles ) );
		( allFiles[ kind ] ?? [] ).filter( ( f ) => ! grouped.has( f ) ).forEach( ( f ) => problems.push( `${ kind }: ${ f } is in no group` ) );
	}
	for ( const [ name, group ] of Object.entries( manifest.groups ) ) {
		if ( ! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test( name ) || name === 'all' ) {
			problems.push( `${ name }: the name must be lower-case kebab-case` );
		}
		for ( const [ key, patterns ] of Object.entries( group ) ) {
			if ( key === 'description' ) {
				continue;
			}
			if ( ! KINDS[ key ] ) {
				problems.push( `${ name }: unknown kind "${ key }"` );
				continue;
			}
			patterns.filter( ( p ) => matching( [ p ], allFiles[ key ] ?? [] ).length === 0 )
				.forEach( ( p ) => problems.push( `${ name }: ${ key } pattern "${ p }" matches nothing` ) );
		}
	}
	return problems;
}

function listFiles( dir, re ) {
	return readdirSync( join( ROOT, dir ), { recursive: true, withFileTypes: true } )
		.filter( ( e ) => e.isFile() && re.test( e.name ) )
		.map( ( e ) => relative( ROOT, join( e.parentPath, e.name ) ) )
		.sort();
}

function main( argv ) {
	const manifest = JSON.parse( readFileSync( join( ROOT, 'tests/groups.json' ), 'utf8' ) );
	const allFiles = Object.fromEntries( Object.entries( KINDS ).map( ( [ kind, k ] ) => [ kind, listFiles( k.dir, k.file ) ] ) );
	const option = ( name ) => argv.find( ( a ) => a.startsWith( `--${ name }=` ) )?.split( '=' )[ 1 ];
	const kindArg = option( 'kind' ) ?? option( 'print' );
	if ( kindArg && ! KINDS[ kindArg ] ) {
		throw new Error( `Unknown kind "${ kindArg }". Valid: ${ Object.keys( KINDS ).join( ', ' ) }` );
	}

	if ( argv.includes( '--list' ) ) {
		for ( const [ name, group ] of Object.entries( manifest.groups ) ) {
			const counts = Object.keys( KINDS ).map( ( kind ) => `${ kind } ${ filesFor( manifest, [ name ], kind, allFiles ).length }` );
			say( `${ name.padEnd( 18 ) } ${ counts.join( ', ' ).padEnd( 24 ) } ${ group.description }` );
		}
		return 0;
	}
	if ( argv.includes( '--check' ) ) {
		const problems = checkManifest( manifest, allFiles );
		problems.forEach( ( p ) => console.error( `tests/groups.json: ${ p }` ) );
		say( problems.length ? `${ problems.length } problem(s)` : 'tests/groups.json: every test file is in a group' );
		return problems.length ? 1 : 0;
	}

	const groups = selectGroups( manifest, argv.find( ( a ) => ! a.startsWith( '--' ) ) );
	if ( option( 'print' ) ) {
		filesFor( manifest, groups, kindArg, allFiles ).forEach( ( f ) => say( f ) );
		return 0;
	}
	let exitCode = 0;
	for ( const kind of kindArg ? [ kindArg ] : Object.keys( KINDS ) ) {
		const files = filesFor( manifest, groups, kind, allFiles );
		if ( files.length === 0 ) {
			continue;
		}
		const [ cmd, ...args ] = KINDS[ kind ].command( files );
		say( `\n▶ ${ kind } (${ files.length } files): ${ cmd } ${ args.join( ' ' ) }` );
		const status = spawnSync( cmd, args, { cwd: ROOT, stdio: 'inherit' } ).status ?? 1;
		exitCode ||= status;
	}
	return exitCode;
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) {
	try {
		process.exitCode = main( process.argv.slice( 2 ) );
	} catch ( error ) {
		console.error( error.message );
		process.exitCode = 2;
	}
}
