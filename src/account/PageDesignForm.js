import { h } from '../admin/dom.js';
import { templatePicker } from './templateThumbs.js';

const MAX_LINKS = 6;
const PATTERNS = 'https://www.toptal.com/designers/subtlepatterns/';

/**
 * "Page design" in the CV editor: whether the CV's page keeps the site's header, footer and sky or has its own
 * (logo, name and links; footer line; a plain or a picture background), and which languages it is offered in.
 * Its values are the profile's `cv_page`; saving is the caller's (the whole profile is saved at once).
 */
export class PageDesignForm {
	/**
	 * @param {object} data    what GET /api/account/cv answered: profile, page_choices, languages, main
	 * @param {object} api     the account API client (uploads the pictures)
	 * @param {function(object): Promise<void>} onSave gets the new `cv_page`
	 * @param {function(Error): void} onError
	 */
	constructor( data, api, onSave, onError ) {
		Object.assign( this, { api, onSave, onError, rows: [] } );
		const page = data.profile.cv_page;
		this.pictures = { logo: page.logo, image: page.image };
		const { layout, ...selects } = data.page_choices;
		this.layout = templatePicker( 'Layout of your CV: the site’s panels, or a sheet like one of the PDF templates', 'cv_layout', layout, page.layout );
		this.selects = Object.fromEntries( Object.entries( selects ).map( ( [ name, choices ] ) => {
			const select = h( 'select', { onChange: () => this.#toggle() }, Object.entries( choices ).map( ( [ value, text ] ) => h( 'option', { value, text } ) ) );
			select.value = page[ name ];
			return [ name, select ];
		} ) );
		this.label = h( 'input', { maxlength: 60, value: page.label, placeholder: 'Empty: your name' } );
		this.footerText = h( 'input', { maxlength: 160, value: page.footer_text, placeholder: 'e.g. Senior Full Stack Web Engineer · Serbia' } );
		this.tile = h( 'input', { type: 'checkbox', checked: page.tile } );
		this.links = h( 'ol', { class: 'account__socials' } );
		this.addLink = h( 'button', { type: 'button', class: 'chat__button', onClick: () => this.#addLink( { label: '', url: '' }, true ) }, '+ Add a link' );
		page.links.forEach( ( link ) => this.#addLink( link, false ) );
		this.languages = data.languages.map( ( language ) => ( {
			iso2: language.iso2,
			// The main language is always there: every text without a translation is shown in it.
			box: h( 'input', { type: 'checkbox', checked: language.iso2 === data.main || page.languages.length === 0 || page.languages.includes( language.iso2 ), disabled: language.iso2 === data.main } ),
			name: language.name,
		} ) );

		this.own = {
			header: h( 'div', { class: 'cv-editor__own' },
				h( 'label', {}, 'Name next to the logo', this.label ),
				this.#picture( 'logo', 'Logo' ),
				h( 'fieldset', { class: 'account__fieldset' }, h( 'legend', { text: 'Header links (a part of your CV such as #experience, or an https:// address)' } ), this.links, this.addLink ) ),
			footer: h( 'div', { class: 'cv-editor__own' }, h( 'label', {}, 'Footer line, under “© year, your name”', this.footerText ) ),
			background: h( 'div', { class: 'cv-editor__own' },
				this.#picture( 'image', 'Background picture' ),
				h( 'label', { class: 'chat__check' }, this.tile, 'Repeat it as a pattern (off: one picture that fills the page)' ),
				h( 'p', {}, 'Seamless patterns to download and upload here: ', h( 'a', { href: PATTERNS, target: '_blank', rel: 'noopener', text: 'Subtle Patterns' } ), '.' ) ),
		};
		this.element = h( 'section', { class: 'chat__panel', 'aria-labelledby': 'cv-design-title' },
			h( 'h2', { id: 'cv-design-title', text: 'Page design' } ),
			h( 'p', { text: 'How your CV page looks. The PDF is not changed by this.' } ),
			h( 'form', { class: 'chat__form', onSubmit: ( event ) => this.#save( event ) },
				this.layout.element,
				h( 'label', {}, 'Header', this.selects.header ), this.own.header,
				h( 'label', {}, 'Footer', this.selects.footer ), this.own.footer,
				h( 'label', {}, 'Background', this.selects.background ), this.own.background,
				this.languages.length > 1 ? h( 'fieldset', { class: 'account__fieldset' }, h( 'legend', { text: 'Languages of your CV page' } ),
					this.languages.map( ( language ) => h( 'label', { class: 'chat__check' }, language.box, language.name ) ) ) : null,
				h( 'div', { class: 'chat__actions' }, h( 'button', { type: 'submit', class: 'chat__button chat__button--primary' }, 'Save page design' ) ),
			) );
		this.#toggle();
	}

	/** Shows the fields of a choice only while that choice is made. */
	#toggle() {
		this.own.header.hidden = this.selects.header.value !== 'own';
		this.own.footer.hidden = this.selects.footer.value !== 'own';
		this.own.background.hidden = this.selects.background.value !== 'image';
	}

	/** An upload button, a preview and "Remove" for one picture (`logo` or `image`). */
	#picture( name, label ) {
		const preview = h( 'img', { class: 'cv-editor__preview', alt: `${ label } now`, hidden: true } );
		const remove = h( 'button', { type: 'button', class: 'chat__button', hidden: true }, 'Remove' );
		const show = ( file ) => {
			this.pictures[ name ] = file;
			preview.hidden = remove.hidden = ! file;
			if ( file ) {
				preview.src = `/uploads/cv/${ file }`;
			}
		};
		const input = h( 'input', { type: 'file', class: 'account__file', id: `cv-${ name }`, accept: 'image/png,image/jpeg,image/webp,image/gif', onChange: async () => {
			const [ file ] = input.files;
			input.value = ''; // the same file can be chosen again
			if ( ! file ) {
				return;
			}
			const form = new FormData();
			form.append( 'file', file );
			try {
				show( ( await this.api.request( 'POST', '/cv/image', form ) ).name );
			} catch ( error ) {
				this.onError( error );
			}
		} } );
		remove.addEventListener( 'click', () => show( '' ) );
		show( this.pictures[ name ] );
		return h( 'div', { class: 'chat__actions cv-editor__picture' }, preview, input, h( 'label', { class: 'chat__button', for: input.id }, `Upload: ${ label.toLowerCase() }` ), remove );
	}

	#addLink( link, focus ) {
		if ( this.rows.length >= MAX_LINKS ) {
			return;
		}
		const row = {
			label: h( 'input', { value: link.label, maxlength: 40, placeholder: 'Name', 'aria-label': 'Name of the link' } ),
			url: h( 'input', { value: link.url, maxlength: 200, placeholder: '#experience or https://…', 'aria-label': 'Where the link leads' } ),
		};
		row.element = h( 'li', { class: 'account__social' }, row.label, row.url, h( 'button', { type: 'button', class: 'chat__button', onClick: () => {
			this.rows.splice( this.rows.indexOf( row ), 1 );
			row.element.remove();
			this.addLink.disabled = false;
		} }, 'Remove' ) );
		this.rows.push( row );
		this.links.append( row.element );
		this.addLink.disabled = this.rows.length >= MAX_LINKS;
		if ( focus ) {
			row.label.focus();
		}
	}

	async #save( event ) {
		event.preventDefault();
		const chosen = this.languages.filter( ( language ) => language.box.checked ).map( ( language ) => language.iso2 );
		await this.onSave( {
			header: this.selects.header.value,
			label: this.label.value.trim(),
			logo: this.pictures.logo,
			links: this.rows.filter( ( row ) => row.label.value.trim() || row.url.value.trim() ).map( ( row ) => ( { label: row.label.value.trim(), url: row.url.value.trim() } ) ),
			footer: this.selects.footer.value,
			footer_text: this.footerText.value.trim(),
			background: this.selects.background.value,
			layout: this.layout.value(),
			image: this.pictures.image,
			tile: this.tile.checked,
			// Every language chosen is "all": a language added to the site later is then offered too.
			languages: chosen.length === this.languages.length ? [] : chosen,
		} );
	}
}
