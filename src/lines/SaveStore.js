/**
 * The player's saved Lines games in IndexedDB (database "blazing-lines", store "saves"). IndexedDB data has no expiry;
 * persist() asks the browser not to evict it when space runs low, so saves stay until the player deletes them.
 * A record: {id, name, savedAt (ms), score, seconds, game (OrbsGame.save())}.
 */
const DATABASE = 'blazing-lines';
const STORE = 'saves';
const VERSION = 1;

/** An IDBRequest or transaction as a promise. */
function settle( request ) {
	return new Promise( ( resolve, reject ) => {
		request.onsuccess = () => resolve( request.result );
		request.onerror = () => reject( request.error );
	} );
}

export class SaveStore {
	/** @param {IDBFactory | undefined} factory injectable; missing in very old or locked-down browsers */
	constructor( factory = globalThis.indexedDB ) {
		this.factory = factory;
		this.database = null;
	}

	get available() {
		return Boolean( this.factory );
	}

	async open() {
		if ( ! this.factory ) {
			throw new Error( 'IndexedDB is not available in this browser' );
		}
		if ( ! this.database ) {
			const request = this.factory.open( DATABASE, VERSION );
			request.onupgradeneeded = () => request.result.createObjectStore( STORE, { keyPath: 'id', autoIncrement: true } );
			this.database = await settle( request );
		}
		return this.database;
	}

	async store( mode ) {
		return ( await this.open() ).transaction( STORE, mode ).objectStore( STORE );
	}

	/** Every save, newest first. */
	async list() {
		const records = await settle( ( await this.store( 'readonly' ) ).getAll() );
		return records.sort( ( a, b ) => b.savedAt - a.savedAt );
	}

	/** Stores a new save and returns its id. */
	async add( record ) {
		if ( typeof record?.name !== 'string' || ! record.game ) {
			throw new TypeError( 'A save needs a name and a game' );
		}
		// Best effort: a refusal only means the browser may evict the data under storage pressure.
		globalThis.navigator?.storage?.persist?.().catch( ( error ) => console.warn( '[Lines] persistent storage refused', error ) );
		return settle( ( await this.store( 'readwrite' ) ).add( record ) );
	}

	async get( id ) {
		return settle( ( await this.store( 'readonly' ) ).get( id ) );
	}

	async remove( id ) {
		return settle( ( await this.store( 'readwrite' ) ).delete( id ) );
	}
}
