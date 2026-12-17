// Pure helpers for the admin portal's GDPR screens (no DOM), unit-tested in tests/unit/adminGdpr.test.js.

const pad = ( number ) => String( number ).padStart( 2, '0' );

/** A datetime-local value ("2026-12-16T10:30", the browser's time zone) as Unix seconds; null when empty. */
export function toUnix( value ) {
	if ( ! value ) {
		return null;
	}
	const time = new Date( value ).getTime();
	return Number.isNaN( time ) ? null : Math.floor( time / 1000 );
}

/** Unix seconds as a datetime-local value; '' for null. */
export function fromUnix( unix ) {
	if ( unix === null || unix === undefined || unix === '' ) {
		return '';
	}
	const date = new Date( Number( unix ) * 1000 );
	return `${ date.getFullYear() }-${ pad( date.getMonth() + 1 ) }-${ pad( date.getDate() ) }T${ pad( date.getHours() ) }:${ pad( date.getMinutes() ) }`;
}

/** Unix seconds as a readable local date and time; '—' for none. */
export function formatTime( unix ) {
	return unix ? new Date( Number( unix ) * 1000 ).toLocaleString() : '—';
}

/** The 72-hour clock of a breach (Art. 33), as words: reported, hours left, or hours late. */
export function breachClock( breach, now ) {
	if ( breach.authority_notified_at ) {
		return `Reported to the authority ${ formatTime( breach.authority_notified_at ) }`;
	}
	const hours = Math.floor( ( Number( breach.authority_deadline ) - now ) / 3600 );
	return hours >= 0 ? `${ hours } hours left to report to the authority` : `Not reported: the 72 hours ended ${ -hours } hours ago`;
}

/** A query string of the filled-in filters ('' when none), e.g. "?status=received&overdue=1". */
export function query( filters ) {
	const params = new URLSearchParams( Object.entries( filters ).filter( ( [ , value ] ) => value !== '' && value !== false && value !== null && value !== undefined ).map( ( [ name, value ] ) => [ name, value === true ? '1' : String( value ) ] ) );
	const text = params.toString();
	return text ? `?${ text }` : '';
}

/** The value at a dotted path ("controller.email", "categories.2.key"). */
export function getPath( object, path ) {
	return path.split( '.' ).reduce( ( value, key ) => ( value === null || value === undefined ? undefined : value[ key ] ), object );
}

/** Sets the value at a dotted path, making objects (and arrays for numeric keys) on the way. */
export function setPath( object, path, value ) {
	const keys = path.split( '.' );
	let target = object;
	keys.slice( 0, -1 ).forEach( ( key, index ) => {
		target[ key ] ??= /^\d+$/.test( keys[ index + 1 ] ) ? [] : {};
		target = target[ key ];
	} );
	target[ keys.at( -1 ) ] = value;
	return object;
}

/** The non-empty lines of a text, trimmed (one e-mail address per line). */
export function lines( text ) {
	return String( text ?? '' ).split( /\r?\n/ ).map( ( line ) => line.trim() ).filter( Boolean );
}

/** The items grouped by one of their fields, in the order they come: { privacy: [ … ], terms: [ … ] }. */
export function groupBy( items, field ) {
	return items.reduce( ( groups, item ) => {
		( groups[ item[ field ] ] ??= [] ).push( item );
		return groups;
	}, {} );
}
