// Pure helpers of the privacy pages (PrivacyApp, GuestRequestApp), unit-tested in tests/unit/privacyExport.test.js.

/** What each request status means to its subject: words, never a colour alone. */
export const STATUS_TEXT = {
	unverified: 'Waiting for your e-mail confirmation',
	received: 'Received',
	in_progress: 'In progress',
	extended: 'Extended',
	completed: 'Completed',
	rejected: 'Rejected',
};

/** The kinds of request, as the forms offer them. */
export const TYPE_TEXT = {
	access: 'A copy of my data (access)',
	portability: 'My data in a machine-readable file (portability)',
	rectification: 'Correct my data (rectification)',
	erasure: 'Delete my data (erasure)',
	restriction: 'Limit how my data is used (restriction)',
	objection: 'Stop a use of my data (objection)',
	other: 'Something else',
};

/** A Unix time as a date (UTC, like the e-mails); '' for none. */
export function dateText( seconds ) {
	return Number.isFinite( seconds ) && seconds > 0 ? new Date( seconds * 1000 ).toISOString().slice( 0, 10 ) : '';
}

/** A field name of the export ("marketing_opt_in") as a label ("Marketing opt in"). */
export function fieldLabel( name ) {
	const words = String( name ).replaceAll( '_', ' ' ).trim();
	return words.charAt( 0 ).toUpperCase() + words.slice( 1 );
}

/** The export's groups as plain rows of [ label, value ] pairs, every value a string (rendered with textContent). */
export function exportRows( groups ) {
	return ( Array.isArray( groups ) ? groups : [] ).map( ( group ) => ( {
		label: String( group.label ?? group.key ?? '' ),
		items: ( Array.isArray( group.items ) ? group.items : [] ).map( ( item ) => Object.entries( item ?? {} ).map( ( [ field, value ] ) => [ fieldLabel( field ), value === null || value === undefined ? '' : String( value ) ] ) ),
	} ) );
}
