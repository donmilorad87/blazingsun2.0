const PBKDF2_ITERATIONS = 600_000; // OWASP's minimum for PBKDF2-HMAC-SHA256
const IV_LEN_BYTES = 12;

/**
 * Password-based encryption with the browser's Web Crypto: PBKDF2 turns a password into an AES-256-GCM key.
 * Passwords and keys never leave the browser.
 */
export class ChatCrypto {
	static #toBase64( bytes ) {
		return btoa( String.fromCharCode( ...new Uint8Array( bytes ) ) );
	}

	static #fromBase64( text ) {
		return Uint8Array.from( atob( text ), ( char ) => char.charCodeAt( 0 ) );
	}

	static newSalt() {
		return crypto.getRandomValues( new Uint8Array( 16 ) );
	}

	static async #bits( password, salt, lengthBits ) {
		const material = await crypto.subtle.importKey( 'raw', new TextEncoder().encode( password ), 'PBKDF2', false, [ 'deriveBits' ] );
		return crypto.subtle.deriveBits( { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, material, lengthBits );
	}

	static #aesKey( bytes ) {
		return crypto.subtle.importKey( 'raw', bytes, 'AES-GCM', false, [ 'encrypt', 'decrypt' ] );
	}

	/** The key that encrypts this browser's saved messages; `salt` is random and stored next to them. */
	static async localKey( password, salt ) {
		return ChatCrypto.#aesKey( await ChatCrypto.#bits( password, salt, 256 ) );
	}

	/**
	 * What a room password gives everyone who knows it: the key that encrypts the connection setup, and a verifier
	 * the server uses to admit people (it cannot be turned back into the key or the password).
	 * The salt is the room itself, so every member derives the same values. No password: no key, empty verifier.
	 */
	static async roomKeys( kind, room, password ) {
		if ( password === '' ) {
			return { key: null, verifier: '' };
		}
		const bits = new Uint8Array( await ChatCrypto.#bits( password, new TextEncoder().encode( `blazing-sun:${ kind }:${ room }` ), 512 ) );
		return {
			key: await ChatCrypto.#aesKey( bits.slice( 0, 32 ) ),
			verifier: Array.from( bits.slice( 32 ), ( byte ) => byte.toString( 16 ).padStart( 2, '0' ) ).join( '' ),
		};
	}

	/** Encrypts any JSON value into the text "iv.ciphertext" (base64). */
	static async seal( key, value ) {
		const iv = crypto.getRandomValues( new Uint8Array( IV_LEN_BYTES ) );
		const data = await crypto.subtle.encrypt( { name: 'AES-GCM', iv }, key, new TextEncoder().encode( JSON.stringify( value ) ) );
		return `${ ChatCrypto.#toBase64( iv ) }.${ ChatCrypto.#toBase64( data ) }`;
	}

	/** Reverses seal(); rejects when the key is wrong or the text was changed. */
	static async open( key, sealed ) {
		const [ iv, data ] = String( sealed ).split( '.' ).map( ( part ) => ChatCrypto.#fromBase64( part ) );
		return JSON.parse( new TextDecoder().decode( await crypto.subtle.decrypt( { name: 'AES-GCM', iv }, key, data ) ) );
	}
}
