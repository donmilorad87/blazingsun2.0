import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createHub } from '../../hub/server.mjs';

/** A hub on a socket file of its own, with a fast ping; closed when the test ends. */
async function started( t ) {
	const socketPath = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'hub-' ) ), 'hub.sock' );
	const hub = createHub( 40 );
	await new Promise( ( resolve ) => hub.listen( socketPath, resolve ) );
	t.after( () => {
		hub.closeAllConnections();
		hub.close();
	} );
	return socketPath;
}

/** One whole answer: { status, body }. */
function ask( socketPath, method, url, body = '' ) {
	return new Promise( ( resolve, reject ) => {
		const request = http.request( { socketPath, method, path: url }, ( response ) => {
			let text = '';
			response.on( 'data', ( part ) => ( text += part ) );
			response.on( 'end', () => resolve( { status: response.statusCode, body: text } ) );
		} );
		request.on( 'error', reject );
		request.end( body );
	} );
}

/** Listens to a topic; resolves once the hub answered, to { lines: what arrived so far, close() }. */
function listening( socketPath, topic ) {
	return new Promise( ( resolve, reject ) => {
		const request = http.request( { socketPath, path: `/listen?topic=${ topic }` }, ( response ) => {
			const heard = { lines: [], close: () => request.destroy() };
			response.setEncoding( 'utf8' );
			response.on( 'data', ( part ) => heard.lines.push( ...part.split( '\n' ).filter( Boolean ) ) );
			response.once( 'data', () => resolve( heard ) );
		} );
		request.on( 'error', ( error ) => ( error.code === 'ECONNRESET' ? undefined : reject( error ) ) );
		request.end();
	} );
}

const soon = () => new Promise( ( resolve ) => setTimeout( resolve, 30 ) );

test( 'a message reaches everybody who listens to its topic, and nobody else', async ( t ) => {
	const socketPath = await started( t );
	const [ ana, boris, other ] = await Promise.all( [ listening( socketPath, 'room-a' ), listening( socketPath, 'room-a' ), listening( socketPath, 'room-b' ) ] );
	t.after( () => [ ana, boris, other ].forEach( ( heard ) => heard.close() ) );

	assert.deepEqual( await ask( socketPath, 'POST', '/send?topic=room-a', 'changed' ), { status: 200, body: '2\n' } );
	await soon();
	assert.ok( ana.lines.includes( 'data: changed' ) && boris.lines.includes( 'data: changed' ) );
	assert.ok( ! other.lines.includes( 'data: changed' ) );
	assert.deepEqual( await ask( socketPath, 'POST', '/send?topic=nobody', 'x' ), { status: 200, body: '0\n' } );
} );

test( 'a listener gets ping lines, and one who left is forgotten', async ( t ) => {
	const socketPath = await started( t );
	const ana = await listening( socketPath, 'room-a' );
	await new Promise( ( resolve ) => setTimeout( resolve, 120 ) );
	assert.ok( ana.lines.filter( ( line ) => line === ': ping' ).length >= 2 );
	ana.close();
	await soon();
	assert.equal( ( await ask( socketPath, 'POST', '/send?topic=room-a', 'x' ) ).body, '0\n' );
} );

test( 'a message is one line, and bad requests are refused', async ( t ) => {
	const socketPath = await started( t );
	const ana = await listening( socketPath, 'room-a' );
	t.after( () => ana.close() );
	await ask( socketPath, 'POST', '/send?topic=room-a', 'one\ndata: forged\n\ntwo' );
	await soon();
	assert.ok( ana.lines.includes( 'data: one data: forged two' ) );
	assert.ok( ! ana.lines.includes( 'data: forged' ) );

	assert.equal( ( await ask( socketPath, 'GET', '/health' ) ).body, 'ok\n' );
	assert.equal( ( await ask( socketPath, 'POST', '/send?topic=Bad%20Topic', 'x' ) ).status, 422 );
	assert.equal( ( await ask( socketPath, 'GET', '/listen' ) ).status, 422 );
	assert.equal( ( await ask( socketPath, 'POST', '/send?topic=room-a', 'x'.repeat( 2001 ) ) ).status, 413 );
	assert.equal( ( await ask( socketPath, 'GET', '/other?topic=room-a' ) ).status, 404 );
} );
