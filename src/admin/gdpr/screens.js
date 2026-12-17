import { h } from '../dom.js';
import { settingsScreen } from '../screens.js';
import { RecordForm } from './RecordForm.js';
import { breachClock, formatTime, groupBy, query } from './model.js';

/** The GDPR zone's sidebar entries (spec §6); each is its own address, /adminportal/{id}/. */
export const GDPR_SCREENS = [
	{ id: 'gdpr', label: 'GDPR: Dashboard' },
	{ id: 'gdpr-requests', label: 'GDPR: Requests' },
	{ id: 'gdpr-consents', label: 'GDPR: Consent log' },
	{ id: 'gdpr-banner', label: 'GDPR: Cookie banner' },
	{ id: 'gdpr-compliance', label: 'GDPR: Compliance' },
	{ id: 'gdpr-policies', label: 'GDPR: Policies' },
	{ id: 'gdpr-register', label: 'GDPR: Processing register' },
	{ id: 'gdpr-breaches', label: 'GDPR: Breaches' },
	{ id: 'gdpr-contacts', label: 'GDPR: Contacts' },
	{ id: 'gdpr-retention', label: 'GDPR: Retention' },
];

const TEXT = ( name, label, extra = {} ) => ( { name, label, ...extra } );
const AREA = ( name, label, extra = {} ) => ( { name, label, type: 'textarea', ...extra } );

const ACTIVITY_FIELDS = [
	TEXT( 'name', 'Name', { required: true } ), AREA( 'purpose', 'Purpose', { required: true } ),
	{ name: 'legal_basis', label: 'Legal basis (Art. 6)', type: 'select' }, AREA( 'legitimate_interest', 'Legitimate interest (when that is the basis)' ),
	AREA( 'data_subjects', 'Data subjects', { required: true } ), AREA( 'data_categories', 'Categories of personal data', { required: true } ),
	{ name: 'special_categories', label: 'Special categories of data (Art. 9)', type: 'checkbox' }, AREA( 'special_categories_note', 'Special categories: note' ),
	AREA( 'recipients', 'Recipients' ), AREA( 'third_country_transfers', 'Transfers to third countries' ), AREA( 'transfer_safeguards', 'Safeguards for the transfers' ),
	AREA( 'retention', 'Retention', { required: true } ), AREA( 'security_measures', 'Security measures' ),
	{ name: 'role', label: 'Role', type: 'select', options: [ [ 'controller', 'Controller' ], [ 'processor', 'Processor' ] ] },
];

/**
 * One screen of the GDPR zone: loads GET /api/admin/gdpr (dashboard, settings, records) and builds the screen from
 * it. Every save answers the same overview, so the screen is rebuilt from the answer.
 */
export function gdprScreen( app, id ) {
	const root = h( 'div', { class: 'stack' }, h( 'p', { class: 'form__status', role: 'status', text: 'Loading…' } ) );
	const show = ( overview ) => root.replaceChildren( ...[].concat( BUILDERS[ id ]( { app, overview, reload } ) ) );
	const reload = async ( call ) => {
		const overview = await call();
		app.dirty = false;
		app.notify( 'Saved.' );
		show( overview );
	};
	app.api.gdpr( 'GET' ).then( show ).catch( ( error ) => {
		console.warn( '[admin] could not load the GDPR zone', error );
		root.replaceChildren( h( 'p', { class: 'form__status is-error', role: 'alert', text: error.message } ) );
	} );
	return root;
}

function section( title, intro, ...children ) {
	const heading = h( 'h2', { class: 'form__title', text: title } );
	heading.id = `gdpr-${ title.toLowerCase().replace( /[^a-z]+/g, '-' ) }`;
	return h( 'section', { class: 'form', 'aria-labelledby': heading.id }, heading, intro ? h( 'p', { class: 'form__intro', text: intro } ) : null, ...children );
}

function table( headers, rows, empty = 'Nothing yet.' ) {
	if ( rows.length === 0 ) {
		return h( 'p', { class: 'form__status', text: empty } );
	}
	return h( 'div', { class: 'users' }, h( 'table', { class: 'users__table' },
		h( 'thead', {}, h( 'tr', {}, headers.map( ( text ) => h( 'th', { scope: 'col', text } ) ) ) ),
		h( 'tbody', {}, rows ) ) );
}

function facts( entries ) {
	return h( 'dl', { class: 'gdpr-facts' }, entries.flatMap( ( [ term, value ] ) => [ h( 'dt', { text: term } ), h( 'dd', { text: String( value ?? '—' ) || '—' } ) ] ) );
}

const save = ( app, section, values ) => app.api.gdpr( 'POST', '/settings', { section, values } );

const BUILDERS = {
	gdpr: ( { overview } ) => {
		const { dashboard, settings, now } = overview;
		return [
			section( 'GDPR: Dashboard', 'What needs attention now. Requests must be answered within a month (Art. 12(3)); a breach must be reported within 72 hours (Art. 33).',
				facts( [
					[ 'Open requests', dashboard.open ],
					[ 'Overdue requests', dashboard.overdue ],
					[ 'Due within 7 days', dashboard.due_soon ],
					[ 'Cookie mode', settings.mode === 'optin' ? 'Opt-in (privacy by default)' : 'Opt-out' ],
					[ 'Last retention run', dashboard.last_run ? formatTime( dashboard.last_run.at ) : 'Never' ],
				] ),
			),
			section( 'Warnings', '', dashboard.warnings.length
				? h( 'ul', { class: 'gdpr-list' }, dashboard.warnings.map( ( text ) => h( 'li', {}, h( 'span', { class: 'badge badge--warn', text: 'Warning' } ), ' ', text ) ) )
				: h( 'p', { class: 'form__status', text: 'No warnings.' } ) ),
			section( 'Breaches inside the 72 hours', '', dashboard.breaches.length
				? h( 'ul', { class: 'gdpr-list' }, dashboard.breaches.map( ( breach ) => h( 'li', {}, h( 'strong', { text: breach.title } ), ` · ${ breachClock( breach, now ) }` ) ) )
				: h( 'p', { class: 'form__status', text: 'No breach waits to be reported.' } ) ),
		];
	},

	'gdpr-requests': ( { app, overview } ) => {
		const detail = h( 'div', { class: 'stack' } );
		const list = h( 'div', {} );
		const filters = new RecordForm( {
			title: 'GDPR: Requests',
			intro: 'Data-subject requests (Art. 15–22). A guest\'s request shows up once its e-mail address is confirmed.',
			submit: 'Filter',
			done: '',
			fields: [
				{ name: 'status', label: 'Status', type: 'select', options: [ [ '', 'Any' ], ...overview.choices.statuses.map( ( status ) => [ status, status.replace( '_', ' ' ) ] ) ] },
				{ name: 'type', label: 'Type', type: 'select', options: [ [ '', 'Any' ], ...overview.choices.types ] },
				{ name: 'overdue', label: 'Overdue only', type: 'checkbox' },
			],
			onSubmit: ( values ) => load( values ),
		} );
		const open = async ( id ) => {
			const data = await app.api.gdpr( 'GET', `/request?id=${ id }` );
			detail.replaceChildren( requestDetail( app, data, () => open( id ), () => load( filters.read() ) ) );
			detail.querySelector( 'h2' )?.focus();
		};
		const load = async ( values ) => {
			app.dirty = false;
			const { requests } = await app.api.gdpr( 'GET', `/requests${ query( values ) }` );
			list.replaceChildren( table( [ 'Reference', 'Type', 'Status', 'E-mail', 'Received', 'Deadline' ], requests.map( ( row ) => h( 'tr', {},
				h( 'th', { scope: 'row' }, h( 'button', { type: 'button', class: 'btn btn--small', text: row.uuid.slice( 0, 8 ), 'aria-label': `Open request ${ row.uuid }`, onClick: () => open( row.id ) } ) ),
				h( 'td', { text: row.type } ),
				h( 'td', { text: row.status.replace( '_', ' ' ) } ),
				h( 'td', { text: row.email } ),
				h( 'td', { text: formatTime( row.received_at ) } ),
				h( 'td', {}, formatTime( row.deadline ), row.overdue ? [ ' ', h( 'span', { class: 'badge badge--warn', text: 'Overdue' } ) ] : null ),
			) ), 'No requests match.' ) );
		};
		load( {} ).catch( ( error ) => list.replaceChildren( h( 'p', { class: 'form__status is-error', role: 'alert', text: error.message } ) ) );
		return [ filters.element, h( 'section', { class: 'form', 'aria-label': 'Requests' }, list ), detail ];
	},

	'gdpr-consents': ( { app } ) => {
		const results = h( 'div', {} );
		const csv = h( 'a', { class: 'btn', href: '/api/admin/gdpr/consents/csv', download: '', text: 'Download CSV' } );
		const search = new RecordForm( {
			title: 'GDPR: Consent log',
			intro: 'Every cookie choice, kept as proof (Art. 7(1)). Search by consent id, account (id, username or e-mail) and date.',
			submit: 'Search',
			done: '',
			extra: h( 'p', {}, csv ),
			fields: [ TEXT( 'q', 'Consent id or account' ), { name: 'from', label: 'From', type: 'date' }, { name: 'to', label: 'To', type: 'date' } ],
			onSubmit: ( values ) => load( values ),
		} );
		const load = async ( values ) => {
			app.dirty = false;
			csv.href = `/api/admin/gdpr/consents/csv${ query( values ) }`;
			const { consents } = await app.api.gdpr( 'GET', `/consents${ query( values ) }` );
			results.replaceChildren( consents.length ? h( 'ul', { class: 'gdpr-list' }, consents.map( ( row ) => h( 'li', {}, h( 'details', {},
				h( 'summary', { text: `${ formatTime( row.created_at ) } · ${ row.action } · ${ row.email || ( row.user_id ? `account ${ row.user_id }` : 'visitor' ) } · ${ row.consent_id }` } ),
				facts( [
					[ 'Consent id', row.consent_id ], [ 'Account', row.user_id ? `${ row.user_id } ${ row.email }` : 'none' ], [ 'Action', row.action ],
					[ 'Services', row.services.join( ', ' ) || 'none' ], [ 'Categories fully allowed', row.categories.join( ', ' ) || 'none' ],
					[ 'Consent version', row.consent_version ], [ 'Privacy policy version', row.policy_version ], [ 'Banner text hash (sha256)', row.banner_hash ],
					[ 'Language', row.locale ], [ 'Page', row.page ], [ 'IP address (anonymised)', row.ip ], [ 'Browser', row.user_agent ], [ 'Time', formatTime( row.created_at ) ],
				] ),
			) ) ) ) : h( 'p', { class: 'form__status', text: 'No consent records match.' } ) );
		};
		load( {} ).catch( ( error ) => results.replaceChildren( h( 'p', { class: 'form__status is-error', role: 'alert', text: error.message } ) ) );
		return [ search.element, h( 'section', { class: 'form', 'aria-label': 'Consent records' }, results ) ];
	},

	'gdpr-banner': ( { app, overview, reload } ) => {
		const { settings, built_in: builtIn } = overview;
		const form = new RecordForm( {
			title: 'GDPR: Cookie banner',
			intro: 'Categories and the services in each. Changing them asks every visitor again (a new consent version). A category counts as allowed only when all its services are.',
			values: settings,
			fields: [
				{ name: 'position', label: 'Position', type: 'select', options: [ [ 'bottom', 'Bar at the bottom' ], [ 'center', 'Box in the middle' ], [ 'corner', 'Box in the corner' ] ] },
				{ name: 'categories', label: 'Categories', type: 'rows', item: 'category', max: 20, locked: ( row ) => row.key === 'necessary', hint: 'Key: small letters, digits and _. Leave the name of a built-in category empty to use its translated label.', fields: [ TEXT( 'key', 'Key' ), TEXT( 'label', 'Name' ), AREA( 'description', 'Description' ) ] },
				{ name: 'services', label: 'Services', type: 'rows', item: 'service', max: 50, hint: 'Cookies: names, prefix* wildcards, comma-separated. Block: URL fragments of the scripts, frames and fonts it loads. Script: HTML run once the service is allowed. Save a new category before choosing it here.', fields: [
					TEXT( 'key', 'Key' ), TEXT( 'name', 'Name' ),
					{ name: 'category', label: 'Category', type: 'select', options: settings.categories.map( ( category ) => category.key ) },
					TEXT( 'provider', 'Provider' ), AREA( 'purpose', 'Purpose' ), TEXT( 'duration', 'Kept for' ), TEXT( 'cookies', 'Cookies' ), TEXT( 'block', 'Block (URL fragments)' ), AREA( 'script', 'Script (HTML)' ),
				] },
			],
			onSubmit: ( values ) => reload( () => save( app, 'banner', values ) ),
		} );
		const preview = h( 'div', { class: 'gdpr-preview', 'aria-hidden': 'true' },
			h( 'p', { text: app.data.settings.gdpr?.banner_text?.[ app.context().main ] || 'We use cookies to make this site work and, with your permission, to remember your preferences and measure how the site is used.' } ),
			h( 'div', { class: 'gdpr-preview__actions' }, h( 'span', { class: 'btn btn--small', text: 'Options' } ), h( 'span', { class: 'btn btn--small btn--primary', text: settings.mode === 'optout' ? 'Do not sell or share my personal information' : 'Reject all' } ), h( 'span', { class: 'btn btn--small btn--primary', text: 'Accept all' } ) ) );
		return [
			form.element,
			section( 'Built-in services', 'The site\'s own cookies and storage, always listed; their texts are among the banner texts below.',
				table( [ 'Key', 'Category', 'Cookies' ], builtIn.map( ( service ) => h( 'tr', {}, h( 'th', { scope: 'row', text: service.key } ), h( 'td', { text: service.category } ), h( 'td', { text: service.cookies || '—' } ) ) ) ) ),
			section( 'Preview', `How the banner looks (${ settings.position }); “Reject all” and “Accept all” are equally prominent.`, preview, h( 'p', {}, h( 'a', { href: '/', target: '_blank', rel: 'noopener', text: 'Open the site ↗' } ) ) ),
			settingsScreen( app, 'gdpr', 'Banner texts', 'Every text of the banner, its dialog and the cookie declaration, per language. Empty: the English default.' ),
		];
	},

	'gdpr-compliance': ( { app, overview, reload } ) => {
		const { settings } = overview;
		const again = h( 'button', { type: 'button', class: 'btn btn--danger', text: 'Ask every visitor again', onClick: () => {
			if ( window.confirm( 'Every visitor sees the cookie banner again and chooses anew. Go on?' ) ) {
				const { enabled, mode, respect_gpc: gpc, consent_mode: consentMode, block_external: external, block_fail_open: failOpen, cookie_days: days, minimum_age: age } = settings;
				reload( () => save( app, 'compliance', { enabled, mode, respect_gpc: gpc, consent_mode: consentMode, block_external: external, block_fail_open: failOpen, cookie_days: days, minimum_age: age, reconsent: true } ) ).catch( ( error ) => app.notify( error.message, true ) );
			}
		} } );
		return [
			new RecordForm( {
				title: 'GDPR: Compliance',
				intro: `Consent version ${ settings.consent_version }. Opt-in is the GDPR's default: nothing optional runs before a visitor allows it.`,
				values: settings,
				fields: [
					{ name: 'enabled', label: 'Cookie banner and blocking switched on', type: 'checkbox' },
					{ name: 'mode', label: 'Mode', type: 'select', options: [ [ 'optin', 'Opt-in (GDPR, UK)' ], [ 'optout', 'Opt-out (CCPA / CPRA)' ] ] },
					{ name: 'respect_gpc', label: 'Treat Global Privacy Control as a refusal (opt-out mode)', type: 'checkbox' },
					{ name: 'consent_mode', label: 'Google Consent Mode v2', type: 'checkbox' },
					{ name: 'block_external', label: 'Block every script and frame from other sites until allowed', type: 'checkbox' },
					{ name: 'block_fail_open', label: 'If the blocker fails, serve the page unblocked (off: other sites\u2019 scripts and frames stay held back)', type: 'checkbox' },
					{ name: 'cookie_days', label: 'Days the choice is kept (1–395, at most 30 × the months consent records are kept)', type: 'number' },
					{ name: 'minimum_age', label: 'Minimum age to register (13–18, Art. 8)', type: 'number' },
				],
				onSubmit: ( values ) => reload( () => save( app, 'compliance', values ) ),
			} ).element,
			section( 'Ask again', 'A new consent version: every stored choice stops counting.', h( 'p', {}, again ) ),
		];
	},

	'gdpr-policies': ( { app, overview, reload } ) => {
		const groups = groupBy( overview.policies, 'document' );
		return [
			section( 'GDPR: Policies', 'Every published version. Accounts accept the newest version that asked everybody again.',
				...Object.entries( groups ).map( ( [ document, versions ] ) => h( 'div', {}, h( 'h3', { text: document } ), table( [ 'Version', 'Title', 'Published', 'Changes', 'Asks again', 'Address' ], versions.map( ( policy ) => h( 'tr', {},
					h( 'th', { scope: 'row', text: `v${ policy.version }` } ), h( 'td', { text: policy.title } ), h( 'td', { text: formatTime( policy.published_at ) } ),
					h( 'td', { text: policy.summary_of_changes } ), h( 'td', { text: policy.requires_reconsent ? 'Yes' : 'No' } ), h( 'td', { text: policy.url || '(text)' } ),
				) ) ) ) ) ),
			new RecordForm( {
				title: 'Publish a new version',
				intro: '“Ask everybody again” makes accounts accept it at their next visit and asks visitors about cookies again.',
				submit: 'Publish',
				values: { document: 'privacy', url: '/privacy/' },
				fields: [
					{ name: 'document', label: 'Document', type: 'select', options: overview.choices.documents },
					TEXT( 'title', 'Title', { required: true } ), AREA( 'summary_of_changes', 'Summary of changes' ),
					TEXT( 'url', 'Address (/privacy/ or https://…)' ), AREA( 'body', 'Text (when there is no address)' ),
					{ name: 'requires_reconsent', label: 'Ask everybody again', type: 'checkbox' },
				],
				onSubmit: ( values ) => reload( () => app.api.gdpr( 'POST', '/policies', values ) ),
			} ).element,
		];
	},

	'gdpr-register': ( { app, overview, reload } ) => {
		const editor = h( 'div', {} );
		const fields = ACTIVITY_FIELDS.map( ( field ) => ( field.name === 'legal_basis' ? { ...field, options: overview.choices.legal_bases.map( ( basis ) => [ basis, basis.replace( '_', ' ' ) ] ) } : field ) );
		const edit = ( activity ) => {
			const form = new RecordForm( {
				title: activity.id ? `Edit: ${ activity.name }` : 'Add an activity',
				values: activity,
				fields,
				onSubmit: ( values ) => reload( () => app.api.gdpr( 'POST', '/activities', activity.id ? { ...values, id: activity.id } : values ) ),
			} );
			editor.replaceChildren( form.element );
			form.element.querySelector( 'input' )?.focus();
		};
		edit( { legal_basis: 'contract', role: 'controller' } );
		return [
			section( 'GDPR: Processing register', 'Records of processing activities (Art. 30).',
				h( 'p', {}, h( 'a', { class: 'btn', href: '/api/admin/gdpr/activities/csv', download: '', text: 'Download CSV' } ) ),
				table( [ 'Name', 'Legal basis', 'Retention', '' ], overview.activities.map( ( activity ) => h( 'tr', {},
					h( 'th', { scope: 'row', text: activity.name } ), h( 'td', { text: activity.legal_basis.replace( '_', ' ' ) } ), h( 'td', { text: activity.retention } ),
					h( 'td', { class: 'gdpr-actions' },
						h( 'button', { type: 'button', class: 'btn btn--small', text: 'Edit', 'aria-label': `Edit ${ activity.name }`, onClick: () => edit( activity ) } ),
						h( 'button', { type: 'button', class: 'btn btn--small btn--danger', text: 'Delete', 'aria-label': `Delete ${ activity.name }`, onClick: () => window.confirm( `Delete “${ activity.name }”?` ) && reload( () => app.api.gdpr( 'POST', '/activities/delete', { id: activity.id } ) ).catch( ( error ) => app.notify( error.message, true ) ) } ) ),
				) ) ) ),
			editor,
		];
	},

	'gdpr-breaches': ( { app, overview, reload } ) => {
		const editor = h( 'div', { class: 'stack' } );
		const edit = ( breach ) => {
			const form = new RecordForm( {
				title: breach.id ? `Edit: ${ breach.title }` : 'Record a breach',
				intro: breach.id ? breachClock( breach, overview.now ) : 'The 72 hours to report it to the supervisory authority start when it is detected.',
				values: breach,
				fields: [
					TEXT( 'title', 'Title', { required: true } ), { name: 'detected_at', label: 'Detected', type: 'datetime', required: true }, { name: 'occurred_at', label: 'Occurred', type: 'datetime' },
					AREA( 'description', 'What happened', { required: true } ), AREA( 'data_categories', 'Categories of data' ),
					{ name: 'subjects_count', label: 'People affected (about)', type: 'number' }, { name: 'records_count', label: 'Records affected (about)', type: 'number' },
					AREA( 'consequences', 'Likely consequences' ), AREA( 'measures', 'Measures taken' ),
					{ name: 'risk', label: 'Risk to people', type: 'select', options: overview.choices.risks },
					{ name: 'authority_notified_at', label: 'Reported to the authority', type: 'datetime' }, TEXT( 'authority_reference', 'Authority reference' ),
					AREA( 'delay_reason', 'Reason for a late report (required after 72 hours)' ),
					{ name: 'subjects_notified_at', label: 'People told (required for a high risk, Art. 34)', type: 'datetime' },
					{ name: 'status', label: 'Status', type: 'select', options: overview.choices.breach_statuses },
				],
				onSubmit: ( values ) => reload( () => app.api.gdpr( 'POST', '/breaches', breach.id ? { ...values, id: breach.id } : values ) ),
			} );
			editor.replaceChildren( form.element, breach.id ? notifyForm( app, breach ) : '' );
			form.element.querySelector( 'input' )?.focus();
		};
		edit( { detected_at: overview.now, risk: 'low', status: 'open', subjects_count: 0, records_count: 0 } );
		return [
			section( 'GDPR: Breaches', 'Personal data breaches (Art. 33/34).',
				table( [ 'Title', 'Detected', 'Risk', 'Status', '72 hours', '' ], overview.breaches.map( ( breach ) => h( 'tr', {},
					h( 'th', { scope: 'row', text: breach.title } ), h( 'td', { text: formatTime( breach.detected_at ) } ), h( 'td', { text: breach.risk } ), h( 'td', { text: breach.status } ),
					h( 'td', { text: breachClock( breach, overview.now ) } ),
					h( 'td', { class: 'gdpr-actions' },
						h( 'button', { type: 'button', class: 'btn btn--small', text: 'Edit', 'aria-label': `Edit ${ breach.title }`, onClick: () => edit( breach ) } ),
						h( 'button', { type: 'button', class: 'btn btn--small btn--danger', text: 'Delete', 'aria-label': `Delete ${ breach.title }`, onClick: () => window.confirm( `Delete “${ breach.title }”?` ) && reload( () => app.api.gdpr( 'POST', '/breaches/delete', { id: breach.id } ) ).catch( ( error ) => app.notify( error.message, true ) ) } ) ),
				) ), 'No breaches recorded.' ) ),
			editor,
		];
	},

	'gdpr-contacts': ( { app, overview, reload } ) => [ new RecordForm( {
		title: 'GDPR: Contacts',
		intro: 'Shown to people who ask, and used for the e-mails: new and overdue requests go to the notification addresses, else to the DPO and the controller.',
		values: overview.settings,
		fields: [
			TEXT( 'controller.name', 'Controller: name' ), AREA( 'controller.address', 'Controller: address' ), { name: 'controller.email', label: 'Controller: e-mail', type: 'email' }, TEXT( 'controller.phone', 'Controller: phone' ),
			TEXT( 'dpo.name', 'Data protection officer: name' ), { name: 'dpo.email', label: 'Data protection officer: e-mail', type: 'email' }, TEXT( 'dpo.phone', 'Data protection officer: phone' ),
			TEXT( 'authority.name', 'Supervisory authority: name' ), { name: 'authority.url', label: 'Supervisory authority: website (https://…)', type: 'url' },
			{ name: 'notify_emails', label: 'Notification e-mails (one per line, up to 5)', type: 'lines' },
		],
		onSubmit: ( values ) => reload( () => save( app, 'contacts', values ) ),
	} ).element ],

	'gdpr-retention': ( { app, overview, reload } ) => {
		const last = overview.dashboard.last_run;
		const summary = h( 'div', {}, last ? summaryFacts( last ) : h( 'p', { class: 'form__status', text: 'The task has not run yet.' } ) );
		const run = h( 'button', { type: 'button', class: 'btn', text: 'Run now', onClick: async () => {
			run.disabled = true;
			try {
				summary.replaceChildren( summaryFacts( ( await app.api.gdpr( 'POST', '/retention' ) ).summary ) );
				app.notify( 'The retention task ran.' );
			} catch ( error ) {
				app.notify( error.message, true );
			} finally {
				run.disabled = false;
			}
		} } );
		return [
			new RecordForm( {
				title: 'GDPR: Retention',
				intro: 'Storage limitation (Art. 5(1)(e)). The task runs daily from cron: php api/bin/gdpr-retention.php.',
				values: overview.settings,
				fields: [
					{ name: 'consent_months', label: 'Keep consent records (months)', type: 'number' },
					{ name: 'closed_request_months', label: 'Keep answered requests (months)', type: 'number' },
					{ name: 'inactive_account_months', label: 'Delete accounts inactive for (months; empty: never)', type: 'number' },
					{ name: 'inactive_warning_days', label: 'Warn inactive accounts (days before)', type: 'number' },
				],
				onSubmit: ( values ) => reload( () => save( app, 'retention', values ) ),
			} ).element,
			section( 'Last run', '', summary, h( 'p', {}, run ) ),
		];
	},
};

function summaryFacts( run ) {
	return facts( [
		[ 'Ran', formatTime( run.at ) ], [ 'Consent records deleted', run.consents_deleted ], [ 'Answered requests deleted', run.requests_deleted ],
		[ 'Unconfirmed requests deleted', run.unverified_deleted ], [ 'Inactive accounts warned', run.accounts_warned ], [ 'Inactive accounts erased', run.accounts_erased ],
		[ 'Items in the admin digest', run.digest_items ],
	] );
}

/** One request: its facts, timeline and the admin's actions. `refresh` reopens it, `relist` reloads the list. */
function requestDetail( app, { request, events }, refresh, relist ) {
	const isOpen = [ 'received', 'in_progress', 'extended' ].includes( request.status );
	const act = ( action, extra ) => async () => {
		await app.api.gdpr( 'POST', '/request', { id: request.id, action, ...extra } );
		app.notify( 'Saved.' );
		await Promise.all( [ refresh(), relist() ] );
	};
	const action = ( title, submit, fields, call ) => new RecordForm( { title, submit, fields, onSubmit: ( values ) => call( values )() } ).element;
	const erase = h( 'button', { type: 'button', class: 'btn btn--danger', text: 'Erase the account', onClick: async () => {
		if ( ! window.confirm( 'Erase the account of this person and all its data? This cannot be undone.' ) ) {
			return;
		}
		try {
			await app.api.gdpr( 'POST', '/request/erase', { id: request.id, confirm: true } );
			app.notify( 'The account was erased.' );
			await Promise.all( [ refresh(), relist() ] );
		} catch ( error ) {
			app.notify( error.message, true );
		}
	} } );
	const heading = h( 'h2', { class: 'form__title', tabindex: '-1', text: `Request ${ request.uuid }` } );
	return h( 'div', { class: 'stack' },
		h( 'section', { class: 'form', 'aria-label': `Request ${ request.uuid }` }, heading,
			request.overdue ? h( 'p', {}, h( 'span', { class: 'badge badge--warn', text: 'Overdue' } ) ) : null,
			facts( [
				[ 'Type', request.type ], [ 'Status', request.status.replace( '_', ' ' ) ], [ 'E-mail', request.email ], [ 'Name', request.name ], [ 'Account', request.user_id ],
				[ 'Details', request.details ], [ 'Received', formatTime( request.received_at ) ], [ 'Due', formatTime( request.due_at ) ], [ 'Deadline', formatTime( request.deadline ) ],
				[ 'Extension reason', request.extension_reason ], [ 'Answer', request.response ], [ 'Handled by', request.handled_by ],
			] ),
			h( 'h3', { text: 'Timeline' } ),
			h( 'ol', { class: 'gdpr-list' }, events.map( ( event ) => h( 'li', { text: `${ formatTime( event.created_at ) } · ${ event.actor } · ${ event.event }${ event.note ? `: ${ event.note }` : '' }` } ) ) ),
			h( 'p', { class: 'gdpr-actions' },
				request.status === 'received' ? h( 'button', { type: 'button', class: 'btn', text: 'Start', onClick: () => act( 'start' )().catch( ( error ) => app.notify( error.message, true ) ) } ) : null,
				h( 'a', { class: 'btn', href: `/api/admin/gdpr/request/export?id=${ request.id }`, download: '', text: 'Export the subject\'s data' } ),
				isOpen ? erase : null,
			),
		),
		action( 'Add a note', 'Add note', [ AREA( 'note', 'Note' ) ], ( values ) => act( 'note', values ) ),
		isOpen ? action( 'Extend the deadline', 'Extend', [ { name: 'days', label: 'Days (at most 60; never past 90 days from receipt)', type: 'number' }, AREA( 'reason', 'Reason (e-mailed to the person)' ) ], ( values ) => act( 'extend', values ) ) : null,
		isOpen ? action( 'Complete', 'Complete', [ AREA( 'response', 'Answer (e-mailed to the person)' ) ], ( values ) => act( 'complete', values ) ) : null,
		isOpen ? action( 'Reject', 'Reject', [ AREA( 'response', 'Reasons (e-mailed to the person)' ) ], ( values ) => act( 'reject', values ) ) : null,
	);
}

/** The manual "notify subjects" e-mail of a breach (Art. 34). */
function notifyForm( app, breach ) {
	return new RecordForm( {
		title: 'Notify the people affected',
		intro: 'Sent one by one, now. Recipients: account ids or e-mail addresses, separated by commas, spaces or lines.',
		submit: 'Send',
		values: { subject: `About your data: ${ breach.title }` },
		fields: [ AREA( 'recipients', 'Recipients', { required: true } ), TEXT( 'subject', 'Subject', { required: true } ), AREA( 'message', 'Message', { required: true } ) ],
		onSubmit: async ( values ) => {
			const { sent, skipped } = await app.api.gdpr( 'POST', '/breaches/notify', { id: breach.id, ...values } );
			app.notify( `Sent ${ sent } e-mail${ sent === 1 ? '' : 's' }${ skipped ? `, skipped ${ skipped }` : '' }.` );
		},
	} ).element;
}
