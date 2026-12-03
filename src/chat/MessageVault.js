import { ChatCrypto } from './ChatCrypto.js';

const DB_NAME = 'blazing-chat';
const CHECK_VALUE = 'blazing-chat';

/**
 * The chat history of this browser, in IndexedDB. Every message is stored encrypted with the user's personal
 * password (room name and sender included), so nothing readable is ever written to disk.
 */
export class MessageVault {
	constructor( db, key ) {
		this.db = db;
		this.key = key;
	}

	/** Wraps an IndexedDB request in a promise. */
	static #done( request ) {
		return new Promise( ( resolve, reject ) => {
			request.onsuccess = () => resolve( request.result );
			request.onerror = () => reject( request.error );
		} );
	}

	static async #openDb() {
		const request = indexedDB.open( DB_NAME, 1 );
		request.onupgradeneeded = () => {
			request.result.createObjectStore( 'meta' );
			request.result.createObjectStore( 'messages', { autoIncrement: true } );
		};
		return MessageVault.#done( request );
	}

	/** Opens the vault; the first password ever used becomes its password. Throws when the password is wrong. */
	static async unlock( password ) {
		const db = await MessageVault.#openDb();
		const meta = () => db.transaction( 'meta', 'readwrite' ).objectStore( 'meta' );
		const salt = await MessageVault.#done( meta().get( 'salt' ) );
		if ( ! salt ) {
			const newSalt = ChatCrypto.newSalt();
			const key = await ChatCrypto.localKey( password, newSalt );
			const check = await ChatCrypto.seal( key, CHECK_VALUE );
			const store = meta();
			store.put( newSalt, 'salt' );
			await MessageVault.#done( store.put( check, 'check' ) );
			return new MessageVault( db, key );
		}
		const key = await ChatCrypto.localKey( password, salt );
		try {
			await ChatCrypto.open( key, await MessageVault.#done( meta().get( 'check' ) ) );
		} catch {
			db.close();
			throw new Error( 'Wrong password' );
		}
		return new MessageVault( db, key );
	}

	/** Deletes every saved message and the vault password. */
	static async erase() {
		const db = await MessageVault.#openDb();
		const transaction = db.transaction( [ 'meta', 'messages' ], 'readwrite' );
		transaction.objectStore( 'meta' ).clear();
		await MessageVault.#done( transaction.objectStore( 'messages' ).clear() );
		db.close();
	}

	async add( message ) {
		const sealed = await ChatCrypto.seal( this.key, message );
		await MessageVault.#done( this.db.transaction( 'messages', 'readwrite' ).objectStore( 'messages' ).add( sealed ) );
	}

	/** Every saved message, oldest first. */
	async all() {
		// shortcut: decrypts the whole history on every room entry, fine for thousands of messages; add an encrypted room index if it gets slow.
		const sealed = await MessageVault.#done( this.db.transaction( 'messages' ).objectStore( 'messages' ).getAll() );
		return Promise.all( sealed.map( ( item ) => ChatCrypto.open( this.key, item ) ) );
	}

	close() {
		this.db.close();
	}
}
