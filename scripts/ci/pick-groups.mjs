#!/usr/bin/env node
// Decides which test groups (tests/groups.json) a CI run tests. The same file in every Blazing Sun repo.
//   Release tag (refs/tags/v*)          → all
//   Manual run (workflow_dispatch)       → the "test_groups" input (empty = all)
//   Push / PR with `[test: a,b]`         → those groups (`[test: all]` = all); in the head commit message or PR title
//   Push / PR without the flag           → all
// Env: EVENT_NAME, REF, INPUT_GROUPS, COMMIT_MESSAGE, PR_TITLE. Prints the groups ("all" or "a,b"); writes
// `groups=` to $GITHUB_OUTPUT and the reason to $GITHUB_STEP_SUMMARY when set. Unknown group → exit 1 with the valid list.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FLAG = /\[test:([^\]]*)\]/i;

/** Validates comma-separated names against `valid`; "all" (or nothing) means all. Throws on an unknown name. */
function normalize( selection, valid ) {
	const names = [ ...new Set( String( selection ?? '' ).split( ',' ).map( ( n ) => n.trim() ).filter( Boolean ) ) ];
	if ( names.length === 0 || names.includes( 'all' ) ) {
		return 'all';
	}
	const unknown = names.filter( ( n ) => ! valid.includes( n ) );
	if ( unknown.length ) {
		throw new Error( `Unknown test group(s): ${ unknown.join( ', ' ) }. Valid: all, ${ valid.join( ', ' ) }` );
	}
	return names.join( ',' );
}

/** { groups, reason } for one run; `valid` = the group names in tests/groups.json. */
export function pickGroups( { event = '', ref = '', input = '', message = '', title = '' }, valid ) {
	if ( ref.startsWith( 'refs/tags/' ) ) {
		return { groups: 'all', reason: 'release tag: always all groups' };
	}
	if ( event === 'workflow_dispatch' ) {
		return { groups: normalize( input, valid ), reason: 'manual run: the "test_groups" input' };
	}
	const where = event === 'pull_request' ? 'PR title' : 'head commit message';
	const flag = ( event === 'pull_request' ? title : message ).match( FLAG );
	if ( ! flag ) {
		return { groups: 'all', reason: `default: no \`[test: …]\` flag in the ${ where }` };
	}
	if ( ! flag[ 1 ].trim() ) {
		throw new Error( `Empty \`[test: ]\` flag in the ${ where }. Valid: all, ${ valid.join( ', ' ) }` );
	}
	return { groups: normalize( flag[ 1 ], valid ), reason: `\`${ flag[ 0 ] }\` flag in the ${ where }` };
}

function main( env ) {
	const root = join( dirname( fileURLToPath( import.meta.url ) ), '../..' );
	const valid = Object.keys( JSON.parse( readFileSync( join( root, 'tests/groups.json' ), 'utf8' ) ).groups );
	const { groups, reason } = pickGroups( {
		event: env.EVENT_NAME, ref: env.REF, input: env.INPUT_GROUPS, message: env.COMMIT_MESSAGE, title: env.PR_TITLE,
	}, valid );
	process.stdout.write( `${ groups }\n` );
	console.error( `Test groups: ${ groups } (${ reason })` );
	if ( env.GITHUB_OUTPUT ) {
		appendFileSync( env.GITHUB_OUTPUT, `groups=${ groups }\n` );
	}
	if ( env.GITHUB_STEP_SUMMARY ) {
		appendFileSync( env.GITHUB_STEP_SUMMARY, `## 🧪 Test groups: \`${ groups }\`\nWhy: ${ reason }.\n` );
	}
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) {
	try {
		main( process.env );
	} catch ( error ) {
		console.error( `::error title=Test groups::${ error.message }` );
		process.exitCode = 1;
	}
}
