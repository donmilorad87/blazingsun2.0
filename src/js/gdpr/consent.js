// Pure helpers of the cookie consent (no DOM), unit-tested in tests/unit/gdprConsent.test.js. The same rules as
// server/src/Gdpr/GdprSettings.php and ConsentCookie.php.

export const COOKIE_NAME = 'gdpr_consent';

const MAX_KEYS = 100;
const KEY = /^[a-z0-9_]{1,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The visitor's choice from document.cookie: `v{version}~{uuid}~{unix}~{key.key…}~{signature}`. Null when missing,
 * malformed or made for another consent version. The signature is the server's to check (it has the secret).
 *
 * @return {{id: string, time: number, keys: string[], signature: string}|null}
 */
export function parseConsent( cookies, version ) {
	const match = /(?:^|;\s*)gdpr_consent=([^;]*)/.exec( cookies );
	const parts = match ? decodeURIComponent( match[ 1 ] ).split( '~' ) : [];
	if ( parts.length !== 5 || parts[ 0 ] !== `v${ version }` || ! UUID.test( parts[ 1 ] ) || ! /^\d+$/.test( parts[ 2 ] ) ) {
		return null;
	}
	const keys = parts[ 3 ] === '' ? [] : parts[ 3 ].split( '.' );
	if ( keys.length > MAX_KEYS || keys.some( ( key ) => ! KEY.test( key ) ) ) {
		return null;
	}
	return { id: parts[ 1 ], time: Number( parts[ 2 ] ), keys, signature: parts[ 4 ] };
}

export function serializeConsent( version, id, time, keys, signature ) {
	return [ `v${ version }`, id, String( time ), keys.join( '.' ), signature ].join( '~' );
}

/** True when `after` allows nothing that `before` did not (a refusal or a withdrawal). */
export function isNarrowing( before, after ) {
	return after.every( ( key ) => before.includes( key ) );
}

/** Every key a visitor can allow: the optional categories, each followed by its services. */
export function consentKeys( map ) {
	return Object.entries( map ).filter( ( [ category ] ) => category !== 'necessary' ).flatMap( ( [ category, services ] ) => [ category, ...services ] );
}

/** The categories wholly allowed by `keys`: all their services, or (no services) their own key. */
export function allowedCategories( map, keys ) {
	return Object.entries( map )
		.filter( ( [ category, services ] ) => category !== 'necessary' && ( services.length > 0 ? services.every( ( service ) => keys.includes( service ) ) : keys.includes( category ) ) )
		.map( ( [ category ] ) => category );
}

/** Whether a category key or a service key is allowed. */
export function isAllowed( map, keys, key ) {
	if ( key === 'necessary' || ( map.necessary ?? [] ).includes( key ) ) {
		return true;
	}
	return key in map ? allowedCategories( map, keys ).includes( key ) : keys.includes( key );
}

/** The `domain=` parts to delete a cookie with: none, the host, and every parent domain (the browser ignores invalid ones). */
export function cookieDomains( hostname ) {
	if ( /^[\d.]+$/.test( hostname ) || hostname.includes( ':' ) ) {
		return [ '' ];
	}
	const labels = hostname.split( '.' );
	return [ '', ...labels.map( ( _label, index ) => `;domain=${ labels.slice( index ).join( '.' ) }` ) ];
}

/** A cookie name against a service's pattern: the exact name, or `prefix*`. */
export function cookieMatches( pattern, name ) {
	if ( pattern === '' ) {
		return false;
	}
	return pattern.endsWith( '*' ) ? name.startsWith( pattern.slice( 0, -1 ) ) : name === pattern;
}
