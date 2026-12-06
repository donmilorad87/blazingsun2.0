/**
 * The live hub: tells waiting pages at once that something changed, so they need not ask every two seconds.
 * It listens on a socket file, and the PHP API on the same host is its only client (server/src/Live/Hub.php):
 *
 *   GET  /listen?topic=NAME  stays open; every message of the topic arrives as a server-sent event, and a
 *                            comment line (": ping") every two seconds shows that the hub is alive
 *   POST /send?topic=NAME    hands the body (one line) to everybody who listens to the topic
 *   GET  /health             "ok"
 *
 * It keeps nothing: a page that was away asks the API for the state, as before. No dependencies.
 * Run: node hub/server.mjs <socket file>   (the deploy starts it: scripts/deploy.sh)
 */
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_LISTENERS = 500;
const MAX_MESSAGE_BYTES = 2000;
/**
 * At each ping PHP writes to the page, which is how it notices a page that left (at the second write after it
 * went). Short, so that a player who left counts as away soon (DominoRooms::ONLINE_SEC after that).
 */
export const PING_MS = 2000;
const TOPIC = /^[a-z0-9_-]{1,64}$/;

/**
 * @param {number} pingMs how often a listener gets a ping line
 * @return {http.Server} not listening yet
 */
export function createHub( pingMs = PING_MS ) {
	/** topic => Set of open responses */
	const topics = new Map();
	let listening = 0;

	const listen = ( topic, request, response ) => {
		if ( listening >= MAX_LISTENERS ) {
			response.writeHead( 503 ).end( 'full\n' );
			return;
		}
		const listeners = topics.get( topic ) ?? new Set();
		topics.set( topic, listeners.add( response ) );
		listening++;
		response.writeHead( 200, { 'content-type': 'text/event-stream' } );
		response.write( ': listening\n\n' );
		const ping = setInterval( () => response.write( ': ping\n\n' ), pingMs );
		request.on( 'close', () => {
			clearInterval( ping );
			listening--;
			listeners.delete( response );
			if ( ! listeners.size ) {
				topics.delete( topic );
			}
		} );
	};

	const send = ( topic, request, response ) => {
		const parts = [];
		let bytes = 0;
		request.on( 'data', ( part ) => {
			bytes += part.length;
			if ( bytes <= MAX_MESSAGE_BYTES ) {
				parts.push( part );
			}
		} );
		request.on( 'end', () => {
			if ( bytes > MAX_MESSAGE_BYTES ) {
				response.writeHead( 413 ).end( 'too long\n' );
				return;
			}
			// One line per message: a line break would end the event early.
			const text = Buffer.concat( parts ).toString( 'utf8' ).replace( /[\r\n]+/g, ' ' );
			const listeners = topics.get( topic ) ?? new Set();
			listeners.forEach( ( listener ) => listener.write( `data: ${ text }\n\n` ) );
			response.end( `${ listeners.size }\n` );
		} );
	};

	return http.createServer( ( request, response ) => {
		const url = new URL( request.url, 'http://hub' );
		const topic = url.searchParams.get( 'topic' ) ?? '';
		if ( request.method === 'GET' && url.pathname === '/health' ) {
			response.end( 'ok\n' );
		} else if ( ! TOPIC.test( topic ) ) {
			response.writeHead( 422 ).end( 'bad topic\n' );
		} else if ( request.method === 'GET' && url.pathname === '/listen' ) {
			listen( topic, request, response );
		} else if ( request.method === 'POST' && url.pathname === '/send' ) {
			send( topic, request, response );
		} else {
			response.writeHead( 404 ).end( 'not found\n' );
		}
	} );
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) {
	const socket = process.argv[ 2 ];
	if ( ! socket ) {
		console.error( 'usage: node hub/server.mjs <socket file>' );
		process.exit( 2 );
	}
	const hub = createHub();
	hub.on( 'error', ( error ) => {
		console.error( '[hub]', error );
		process.exit( 1 );
	} );
	// A socket file left by a hub that died would keep this one from listening.
	fs.rmSync( socket, { force: true } );
	hub.listen( socket, () => {
		// Only processes of this account (the site's PHP) may connect.
		fs.chmodSync( socket, 0o600 );
		console.warn( `[hub] listening on ${ socket }` );
	} );
}
