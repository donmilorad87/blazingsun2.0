import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatCrypto } from '../../src/chat/ChatCrypto.js';

test( 'a sealed value opens only with the same key', async () => {
	const salt = ChatCrypto.newSalt();
	const key = await ChatCrypto.localKey( 'correct horse', salt );
	const sealed = await ChatCrypto.seal( key, { text: 'Zdravo, svete ☀', at: 5 } );

	assert.match( sealed, /^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/ );
	assert.ok( ! sealed.includes( 'Zdravo' ) );
	assert.deepEqual( await ChatCrypto.open( key, sealed ), { text: 'Zdravo, svete ☀', at: 5 } );
	assert.deepEqual( await ChatCrypto.open( await ChatCrypto.localKey( 'correct horse', salt ), sealed ), { text: 'Zdravo, svete ☀', at: 5 } );

	await assert.rejects( async () => ChatCrypto.open( await ChatCrypto.localKey( 'wrong horse', salt ), sealed ) );
	await assert.rejects( async () => ChatCrypto.open( await ChatCrypto.localKey( 'correct horse', ChatCrypto.newSalt() ), sealed ) );
} );

test( 'sealing the same value twice gives different ciphertext', async () => {
	const key = await ChatCrypto.localKey( 'pw', ChatCrypto.newSalt() );

	assert.notEqual( await ChatCrypto.seal( key, 'same' ), await ChatCrypto.seal( key, 'same' ) );
} );

test( 'tampered or malformed sealed values are rejected', async () => {
	const key = await ChatCrypto.localKey( 'pw', ChatCrypto.newSalt() );
	const sealed = await ChatCrypto.seal( key, 'hello' );
	const flipped = sealed.slice( 0, -4 ) + ( sealed.at( -4 ) === 'A' ? 'B' : 'A' ) + sealed.slice( -3 );

	await assert.rejects( () => ChatCrypto.open( key, flipped ) );
	await assert.rejects( () => ChatCrypto.open( key, 'not sealed' ) );
} );

test( 'everyone with the room password derives the same key and verifier', async () => {
	const ana = await ChatCrypto.roomKeys( 'chat', 'Lobby', 'secret' );
	const bob = await ChatCrypto.roomKeys( 'chat', 'Lobby', 'secret' );

	assert.match( ana.verifier, /^[0-9a-f]{64}$/ );
	assert.equal( ana.verifier, bob.verifier );
	assert.equal( await ChatCrypto.open( bob.key, await ChatCrypto.seal( ana.key, 'offer' ) ), 'offer' );
} );

test( 'another password, room or kind gives another verifier', async () => {
	const { verifier } = await ChatCrypto.roomKeys( 'chat', 'Lobby', 'secret' );

	assert.notEqual( ( await ChatCrypto.roomKeys( 'chat', 'Lobby', 'Secret' ) ).verifier, verifier );
	assert.notEqual( ( await ChatCrypto.roomKeys( 'chat', 'Lobby2', 'secret' ) ).verifier, verifier );
	assert.notEqual( ( await ChatCrypto.roomKeys( 'video', 'Lobby', 'secret' ) ).verifier, verifier );
} );

test( 'a room without a password has no key and an empty verifier', async () => {
	assert.deepEqual( await ChatCrypto.roomKeys( 'chat', 'Lobby', '' ), { key: null, verifier: '' } );
} );
