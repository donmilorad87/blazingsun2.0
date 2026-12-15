import { Api } from '../admin/Api.js';
import { ContentForm } from '../admin/ContentForm.js';
import { h } from '../admin/dom.js';
import { Page } from '../js/Page.js';
import { settingsTabs } from './settingsTabs.js';
import { templatePicker } from './templateThumbs.js';
import { PageDesignForm } from './PageDesignForm.js';

/**
 * The CV page of the settings (/settings/cv/): the account's CV in the sections of the home page (and the ones only
 * a CV has: skills, education), in every language of the site, with its PDF template and whether everybody may see
 * it. The forms are the admin portal's (ContentForm), fed by /api/account/cv, which only ever reads and writes the
 * logged-in account's own content. Visitors who are not logged in go to /login/.
 */
export class CvApp {
	constructor( root, api = new Api( '/api/account' ) ) {
		Object.assign( this, { root, api, data: null, open: null } );
		this.status = h( 'p', { class: 'chat__status', role: 'status', 'aria-live': 'polite' } );
		this.view = h( 'div', { class: 'cv-editor' } );
	}

	async start() {
		this.root.append( this.status );
		this.root.insertAdjacentHTML( 'beforeend', settingsTabs( 'cv' ) );
		this.root.append( this.view );
		try {
			this.data = await this.api.request( 'GET', '/cv' );
			this.#render();
		} catch ( error ) {
			this.#failed( error );
		}
	}

	#failed( error ) {
		console.warn( '[CvApp]', error );
		if ( error.status === 401 ) {
			Page.toLogin();
			return;
		}
		this.status.textContent = error.message || 'Something went wrong';
	}

	#render() {
		const { definitions } = this.data;
		this.open ??= 'experience';
		// The download of a cover letter that is not written yet leads here (CvController::pdf).
		if ( location.hash === '#letter' && definitions.letter ) {
			this.open = 'letter';
			history.replaceState( null, '', location.pathname );
			this.status.textContent = 'Your cover letter is not written yet. Write it in the “Cover letter” section below and save it; then you can download it.';
		}
		this.formBox = h( 'div', { class: 'chat__panel cv-editor__form' } );
		const sections = h( 'nav', { class: 'chat__actions cv-editor__sections', 'aria-label': 'Sections of your CV' },
			Object.entries( definitions ).map( ( [ slug, section ] ) => h( 'button', {
				type: 'button', class: 'chat__button', data: { section: slug }, onClick: () => this.#openSection( slug ),
			}, `${ section.label }${ this.#count( slug ) }` ) ) );
		this.view.replaceChildren( ...[ this.#page(), this.#design(), this.#copy(), sections, this.formBox ].filter( Boolean ) );
		this.#openSection( this.open );
	}

	/** " (8)" after a section's name: how many items it has. */
	#count( slug ) {
		const items = Object.values( this.data.sections[ slug ].groups ).reduce( ( sum, group ) => sum + group.length, 0 );
		return items ? ` (${ items })` : '';
	}

	/** The panel about the CV as a whole: its address, who sees it, the PDF and its template. */
	#page() {
		const { username, profile, templates } = this.data;
		const address = `/cv/${ username }/`;
		const published = h( 'input', { type: 'checkbox', checked: profile.cv_published } );
		const template = templatePicker( 'Template of the CV as PDF', 'cv_template', templates, profile.cv_template );
		const letter = templatePicker( 'Template of the cover letter', 'letter_template', templates, profile.letter_template );
		const save = async ( event ) => {
			event.preventDefault();
			try {
				// The profile as it is now: the page design may have been saved since this panel was drawn.
				const saved = await this.api.request( 'POST', '/profile', { ...this.data.profile, cv_published: published.checked, cv_template: template.value(), letter_template: letter.value() } );
				this.data.profile = saved.profile;
				this.status.textContent = published.checked ? 'Saved. Your CV is public.' : 'Saved. Only you can see your CV.';
			} catch ( error ) {
				this.#failed( error );
			}
		};
		return h( 'section', { class: 'chat__panel', 'aria-labelledby': 'cv-page-title' },
			h( 'h2', { id: 'cv-page-title', text: 'Your CV page' } ),
			h( 'p', {}, 'Your name, job title, phone and socials come from ', h( 'a', { href: '/settings/', text: 'Settings' } ), '; everything else is written here.' ),
			h( 'form', { class: 'chat__form', onSubmit: save },
				h( 'label', { class: 'chat__check' }, published, 'Everybody may see my CV (otherwise only I can)' ),
				template.element,
				letter.element,
				h( 'div', { class: 'chat__actions' },
					h( 'button', { type: 'submit', class: 'chat__button chat__button--primary' }, 'Save page settings' ),
					h( 'a', { class: 'chat__button', href: address, text: 'Open my CV' } ),
					h( 'a', { class: 'chat__button', href: `/api/cv/pdf?user=${ encodeURIComponent( username ) }`, target: '_blank', rel: 'noopener', text: 'Download PDF' } ),
					h( 'a', { class: 'chat__button', href: `/api/cv/pdf?user=${ encodeURIComponent( username ) }&doc=letter`, target: '_blank', rel: 'noopener', text: 'Download cover letter' } ),
				),
			),
		);
	}

	/** The panel about the look of the CV's page: header, footer, background and languages. */
	#design() {
		return new PageDesignForm( this.data, this.api, async ( page ) => {
			try {
				const saved = await this.api.request( 'POST', '/profile', { ...this.data.profile, cv_page: page } );
				this.data.profile = saved.profile;
				this.status.textContent = 'Your page design is saved.';
			} catch ( error ) {
				// The first field that was refused says what to change.
				this.#failed( Object.assign( error, { message: Object.values( error.fields ?? {} )[ 0 ] ?? error.message } ) );
			}
		}, ( error ) => this.#failed( error ) ).element;
	}

	/** Another language starts as a copy: every text the other language does not have yet. */
	#copy() {
		const { languages, main } = this.data;
		if ( languages.length < 2 ) {
			return null;
		}
		const options = () => languages.map( ( language ) => h( 'option', { value: language.iso2, text: language.name } ) );
		const from = h( 'select', { 'aria-label': 'Copy from' }, options() );
		const to = h( 'select', { 'aria-label': 'Copy to' }, options() );
		from.value = main;
		to.value = languages.find( ( language ) => language.iso2 !== main ).iso2;
		const copy = async ( event ) => {
			event.preventDefault();
			try {
				this.data = await this.api.request( 'POST', '/cv/copy', { from: from.value, to: to.value } );
				this.#render();
				this.status.textContent = `Copied ${ this.data.copied } texts. Now translate them in the "${ to.selectedOptions[ 0 ].textContent }" tab of each section.`;
			} catch ( error ) {
				this.#failed( error );
			}
		};
		return h( 'section', { class: 'chat__panel', 'aria-labelledby': 'cv-copy-title' },
			h( 'h2', { id: 'cv-copy-title', text: 'Another language' } ),
			h( 'p', { text: 'Copies every text of one language into another where it is still empty, so you can translate it there. Without a translation a text is shown in the main language.' } ),
			h( 'form', { class: 'chat__form cv-editor__copy', onSubmit: copy },
				h( 'label', {}, 'From', from ), h( 'label', {}, 'To', to ),
				h( 'button', { type: 'submit', class: 'chat__button' }, 'Copy texts' ) ),
		);
	}

	#openSection( slug ) {
		this.open = slug;
		const { definitions, sections, languages, main } = this.data;
		const section = definitions[ slug ];
		this.view.querySelectorAll( '[data-section]' ).forEach( ( button ) => {
			button.classList.toggle( 'chat__button--primary', button.dataset.section === slug );
			button.setAttribute( 'aria-pressed', String( button.dataset.section === slug ) );
		} );
		const form = new ContentForm( {
			title: section.label,
			fields: section.fields,
			values: sections[ slug ].values,
			groups: Object.entries( section.groups ).map( ( [ name, group ] ) => ( { name, ...group, items: sections[ slug ].groups[ name ] } ) ),
			context: { languages, main, media: this.data.media, api: this.api, onMedia: ( media ) => ( this.data.media[ media.id ] = media ), onStatus: ( message ) => ( this.status.textContent = message ) },
			onSubmit: async ( payload ) => {
				this.data = { ...this.data, ...( await this.api.request( 'POST', '/cv/section', { section: slug, ...payload } ) ) };
				this.#render();
				this.status.textContent = `${ section.label } is saved.`;
			},
		} );
		this.formBox.replaceChildren( form.element );
	}
}
