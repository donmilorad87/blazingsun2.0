import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

// The E2E server has no SMTP: it writes each e-mail to this folder (scripts/e2e-server.sh), named by the recipient's hash.
const MAIL_DIR = 'server/storage/e2e-mail';

/** The newest link of this kind ("activate" or "reset") in the e-mails "sent" to this address, as a path. */
export function mailedLink( email, kind ) {
	const prefix = createHash( 'sha256' ).update( email.toLowerCase() ).digest( 'hex' );
	const links = readdirSync( MAIL_DIR ).filter( ( name ) => name.startsWith( prefix ) ).sort()
		.map( ( name ) => readFileSync( `${ MAIL_DIR }/${ name }`, 'utf8' ).match( new RegExp( `href="([^"]+${ kind }=[0-9a-f]{64})"` ) )?.[ 1 ] )
		.filter( Boolean );
	const link = new URL( links.at( -1 ) );
	return link.pathname + link.search;
}
