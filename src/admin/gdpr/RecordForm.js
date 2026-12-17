import { h, uid } from '../dom.js';
import { fromUnix, getPath, lines, setPath, toUnix } from './model.js';

/**
 * A form of the GDPR screens, built from a list of fields. Every input carries its value's dotted path
 * (data-path), which is also how the server names an invalid field (422 { fields: { "controller.email": "…" } }),
 * so errors land next to their input. Field types: text, email, url, number, date, textarea, select, checkbox,
 * datetime (Unix seconds ↔ datetime-local), lines (a list, one per line) and rows (a repeatable group of fields).
 *
 *   new RecordForm( { title, intro, fields: [ { name, label, type, options, required, hint, readonly } ], values, submit, onSubmit } )
 *
 * onSubmit( values ) returns a promise (`done` is the status shown after it; '' for a search); its rejection (an ApiError) is shown on the form.
 */
export class RecordForm {
	constructor( { title = '', intro = '', fields, values = {}, submit = 'Save', done = 'Saved.', onSubmit, extra = null } ) {
		Object.assign( this, { fields, values, onSubmit, done } );
		this.status = h( 'p', { class: 'form__status', role: 'status', 'aria-live': 'polite' } );
		this.body = h( 'div', { class: 'form__fields' } );
		const titleId = uid( 'title' );
		this.element = h( 'form', { class: 'form', noValidate: true, 'aria-labelledby': title ? titleId : null, 'aria-label': title ? null : submit, onSubmit: ( event ) => this.#submit( event ) },
			title ? h( 'h2', { id: titleId, class: 'form__title', text: title } ) : null,
			intro ? h( 'p', { class: 'form__intro', text: intro } ) : null,
			this.body,
			extra,
			h( 'div', { class: 'form__actions' }, h( 'button', { type: 'submit', class: 'btn btn--primary', text: submit } ), this.status ),
		);
		this.#render();
	}

	/** The form's values, as the API wants them. */
	read() {
		const values = {};
		for ( const input of this.element.querySelectorAll( '[data-path]' ) ) {
			setPath( values, input.dataset.path, RecordForm.#value( input ) );
		}
		// Rows removed from the middle leave no holes.
		for ( const field of this.fields.filter( ( entry ) => entry.type === 'rows' ) ) {
			values[ field.name ] = ( values[ field.name ] ?? [] ).filter( Boolean );
		}
		return values;
	}

	/** Shows the server's field errors next to their inputs; the rest in the status line. */
	showErrors( error ) {
		this.element.querySelectorAll( '.field__error[data-error-for]' ).forEach( ( node ) => node.remove() );
		this.element.querySelectorAll( '[aria-invalid]' ).forEach( ( node ) => node.removeAttribute( 'aria-invalid' ) );
		const unplaced = [];
		for ( const [ path, message ] of Object.entries( error.fields ?? {} ) ) {
			const input = this.element.querySelector( `[data-path="${ CSS.escape( path ) }"]` );
			if ( ! input ) {
				unplaced.push( message );
				continue;
			}
			const note = h( 'p', { class: 'field__error', id: uid( 'err' ), text: message, data: { errorFor: path } } );
			input.setAttribute( 'aria-invalid', 'true' );
			input.setAttribute( 'aria-describedby', note.id );
			( input.closest( '.field, .check' ) ?? input ).after( note );
		}
		this.status.textContent = unplaced.length ? unplaced.join( ' ' ) : error.message;
		this.status.classList.add( 'is-error' );
		this.element.querySelector( '[aria-invalid]' )?.focus();
	}

	async #submit( event ) {
		event.preventDefault();
		this.status.textContent = this.done ? 'Saving…' : '';
		this.status.classList.remove( 'is-error' );
		try {
			await this.onSubmit( this.read() );
			this.status.textContent = this.done;
		} catch ( error ) {
			console.warn( '[admin] GDPR form', error );
			this.showErrors( error );
		}
	}

	#render() {
		this.body.replaceChildren( ...this.fields.map( ( field ) => this.#field( field, field.name ) ) );
	}

	#field( field, path ) {
		const value = getPath( this.values, path );
		if ( field.type === 'rows' ) {
			return this.#rows( field, value ?? [] );
		}
		const id = uid();
		const attrs = { id, class: 'field__input', data: { path, type: field.type ?? 'text' }, required: field.required, readOnly: field.readonly };
		if ( field.type === 'checkbox' ) {
			return h( 'label', { class: 'check' }, h( 'input', { ...attrs, class: null, type: 'checkbox', checked: value === true, disabled: field.readonly } ), field.label );
		}
		let input;
		if ( field.type === 'select' ) {
			input = h( 'select', attrs, ( field.options ?? [] ).map( ( option ) => {
				const [ optionValue, optionLabel ] = Array.isArray( option ) ? option : [ option, option ];
				return h( 'option', { value: optionValue, selected: optionValue === value, text: optionLabel } );
			} ) );
		} else if ( field.type === 'textarea' || field.type === 'lines' ) {
			input = h( 'textarea', { ...attrs, value: field.type === 'lines' ? ( value ?? [] ).join( '\n' ) : ( value ?? '' ) } );
		} else {
			const type = { datetime: 'datetime-local', number: 'number', email: 'email', url: 'url', date: 'date' }[ field.type ] ?? 'text';
			input = h( 'input', { ...attrs, type, min: field.type === 'number' ? '0' : null, value: field.type === 'datetime' ? fromUnix( value ) : ( value ?? '' ) } );
		}
		return h( 'div', { class: 'field' },
			h( 'label', { class: 'field__label', for: id }, field.label, field.required ? h( 'span', { class: 'field__required', 'aria-hidden': 'true', text: ' *' } ) : null ),
			field.hint ? h( 'p', { class: 'field__hint', text: field.hint } ) : null,
			input );
	}

	/** A repeatable group: each row its fields, a Remove button (unless locked) and "+ Add" at the end. */
	#rows( field, rows ) {
		const list = h( 'ol', { class: 'gdpr-rows' } );
		const add = h( 'button', { type: 'button', class: 'btn btn--small', text: `+ Add ${ field.item ?? 'a row' }` } );
		const redraw = ( next ) => {
			list.replaceChildren( ...next.map( ( row, index ) => {
				const locked = field.locked?.( row ) ?? false;
				return h( 'li', { class: 'gdpr-rows__row' },
					h( 'div', { class: 'gdpr-rows__fields' }, field.fields.map( ( child ) => this.#fieldIn( { ...child, readonly: child.readonly || ( locked && child.name === 'key' ) }, `${ field.name }.${ index }.${ child.name }`, row ) ) ),
					locked ? null : h( 'button', { type: 'button', class: 'btn btn--small btn--danger', text: 'Remove', 'aria-label': `Remove ${ field.item ?? 'row' } ${ index + 1 }`, onClick: () => redraw( this.read()[ field.name ].filter( ( _, other ) => other !== index ) ) } ),
				);
			} ) );
			add.disabled = next.length >= ( field.max ?? Infinity );
		};
		add.addEventListener( 'click', () => redraw( [ ...( this.read()[ field.name ] ?? [] ), Object.fromEntries( field.fields.map( ( child ) => [ child.name, '' ] ) ) ] ) );
		redraw( rows );
		return h( 'fieldset', { class: 'gdpr-rows__set' }, h( 'legend', { class: 'field__label', text: field.label } ), field.hint ? h( 'p', { class: 'field__hint', text: field.hint } ) : null, list, add );
	}

	/** A field of one row: its value comes from the row, its path names the row. */
	#fieldIn( field, path, row ) {
		const saved = this.values;
		this.values = setPath( {}, path, row[ field.name ] );
		const element = this.#field( field, path );
		this.values = saved;
		return element;
	}

	static #value( input ) {
		switch ( input.dataset.type ) {
			case 'checkbox':
				return input.checked;
			case 'number':
				return input.value === '' ? null : Number( input.value );
			case 'datetime':
				return toUnix( input.value );
			case 'lines':
				return lines( input.value );
			default:
				return input.value;
		}
	}
}
