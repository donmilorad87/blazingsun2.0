import { h } from '../admin/dom.js';

/**
 * A small drawing of each template of a CV (Definitions::CV_TEMPLATES), for the template pickers of the CV editor:
 * a page with its picture, name, headings and lines where the template puts them. Static markup.
 */
const lines = ( x, y, width, count, gap = 3 ) => Array.from( { length: count }, ( _, index ) => `<rect x="${ x }" y="${ y + ( index * gap ) }" width="${ index === count - 1 ? width * 0.6 : width }" height="1"/>` ).join( '' );
const heading = ( x, y, width ) => `<rect class="cv-template__accent" x="${ x }" y="${ y }" width="${ width }" height="2"/>`;
const page = ( body ) => `<svg class="cv-template__thumb" viewBox="0 0 60 84" aria-hidden="true" focusable="false"><rect class="cv-template__paper" width="60" height="84" rx="2"/>${ body }</svg>`;

export const TEMPLATE_THUMBS = {
	// Name and contact on the left, the picture on the right; a wide column and a narrow one for skills and portfolio.
	classic: page( `<rect x="5" y="6" width="22" height="3"/>${ lines( 5, 12, 30, 2 ) }<rect class="cv-template__photo" x="44" y="5" width="11" height="11"/>
		${ heading( 5, 23, 14 ) }${ lines( 5, 28, 32, 5 ) }${ heading( 5, 46, 14 ) }${ lines( 5, 51, 32, 5 ) }${ lines( 5, 69, 32, 3 ) }
		${ heading( 41, 23, 10 ) }${ lines( 41, 28, 14, 4 ) }<rect class="cv-template__accent" x="41" y="42" width="10" height="1.5"/>${ lines( 41, 46, 14, 4 ) }${ heading( 41, 61, 10 ) }${ lines( 41, 66, 14, 4 ) }` ),
	// Everything in the middle on top, then one column with a line under each heading.
	modern: page( `<circle class="cv-template__photo" cx="30" cy="11" r="5.5"/><rect x="19" y="19" width="22" height="3"/><rect x="14" y="24" width="32" height="1"/>
		${ heading( 5, 31, 14 ) }<rect x="5" y="34" width="50" height="0.5"/>${ lines( 5, 37, 50, 4 ) }${ heading( 5, 52, 14 ) }<rect x="5" y="55" width="50" height="0.5"/>${ lines( 5, 58, 50, 4 ) }${ lines( 5, 72, 50, 3 ) }` ),
	// A dark strip on the left with the picture, contact and skills; the rest beside it.
	sidebar: page( `<rect class="cv-template__strip" width="20" height="84" rx="2"/><circle class="cv-template__photo" cx="10" cy="11" r="5.5"/><g class="cv-template__on-strip">${ lines( 3, 21, 14, 3 ) }${ lines( 3, 35, 14, 4 ) }${ lines( 3, 52, 14, 4 ) }</g>
		<rect x="24" y="6" width="22" height="3"/>${ lines( 24, 12, 30, 2 ) }${ heading( 24, 23, 14 ) }${ lines( 24, 28, 31, 5 ) }${ heading( 24, 46, 14 ) }${ lines( 24, 51, 31, 5 ) }${ lines( 24, 69, 31, 3 ) }` ),
	// Small type and narrow margins: the most on a page.
	compact: page( `<rect x="3" y="4" width="26" height="2.5"/><rect x="3" y="8" width="36" height="1"/><rect class="cv-template__photo" x="50" y="3" width="7" height="7"/>
		${ heading( 3, 14, 12 ) }${ lines( 3, 18, 54, 6, 2 ) }${ heading( 3, 33, 12 ) }${ lines( 3, 37, 54, 6, 2 ) }${ heading( 3, 52, 12 ) }${ lines( 3, 56, 54, 6, 2 ) }${ lines( 3, 71, 54, 5, 2 ) }` ),
	// A band across the top with the name and the picture; two columns under it.
	banner: page( `<rect class="cv-template__strip" width="60" height="19" rx="2"/><g class="cv-template__on-strip"><rect x="5" y="5" width="22" height="3"/>${ lines( 5, 11, 30, 2 ) }</g><rect class="cv-template__photo" x="45" y="4" width="11" height="11"/>
		${ heading( 5, 25, 14 ) }${ lines( 5, 30, 32, 5 ) }${ heading( 5, 48, 14 ) }${ lines( 5, 53, 32, 5 ) }${ lines( 5, 71, 32, 3 ) }
		${ heading( 41, 25, 10 ) }${ lines( 41, 30, 14, 4 ) }${ heading( 41, 46, 10 ) }${ lines( 41, 51, 14, 4 ) }${ lines( 41, 66, 14, 4 ) }` ),
	// A light strip on the right with the picture, contact and skills.
	aside: page( `<rect class="cv-template__pale" x="40" width="20" height="84" rx="2"/><circle class="cv-template__photo" cx="50" cy="11" r="5.5"/>${ lines( 43, 21, 14, 3 ) }${ heading( 43, 33, 8 ) }${ lines( 43, 37, 14, 4 ) }${ heading( 43, 52, 8 ) }${ lines( 43, 56, 14, 4 ) }
		<rect x="5" y="6" width="22" height="3"/>${ lines( 5, 12, 30, 2 ) }${ heading( 5, 23, 14 ) }${ lines( 5, 28, 31, 5 ) }${ heading( 5, 46, 14 ) }${ lines( 5, 51, 31, 5 ) }${ lines( 5, 69, 31, 3 ) }` ),
	// The modern one in a serif font: the name is drawn as serif letters.
	elegant: page( `<circle class="cv-template__photo" cx="30" cy="10" r="5"/><text class="cv-template__serif" x="30" y="23" text-anchor="middle">Aa</text><rect x="14" y="26" width="32" height="1"/>
		${ heading( 23, 32, 14 ) }<rect x="5" y="35" width="50" height="0.5"/>${ lines( 5, 38, 50, 4 ) }${ heading( 23, 53, 14 ) }<rect x="5" y="56" width="50" height="0.5"/>${ lines( 5, 59, 50, 4 ) }${ lines( 5, 73, 50, 3 ) }` ),
	// The classic one with the narrow column first.
	split: page( `<rect x="5" y="6" width="22" height="3"/>${ lines( 5, 12, 30, 2 ) }<rect class="cv-template__photo" x="44" y="5" width="11" height="11"/>
		${ heading( 5, 23, 10 ) }${ lines( 5, 28, 14, 4 ) }${ heading( 5, 44, 10 ) }${ lines( 5, 49, 14, 4 ) }${ lines( 5, 64, 14, 4 ) }
		${ heading( 23, 23, 14 ) }${ lines( 23, 28, 32, 5 ) }${ heading( 23, 46, 14 ) }${ lines( 23, 51, 32, 5 ) }${ lines( 23, 69, 32, 3 ) }` ),
	// The site's own look: glass panels on the sky.
	site: `<svg class="cv-template__thumb cv-template__thumb--site" viewBox="0 0 60 84" aria-hidden="true" focusable="false"><rect class="cv-template__sky" width="60" height="84" rx="2"/><circle class="cv-template__accent" cx="49" cy="10" r="5"/>
		<g class="cv-template__glass"><rect x="5" y="18" width="50" height="14" rx="3"/><rect x="5" y="37" width="50" height="11" rx="3"/><rect x="5" y="52" width="15" height="13" rx="3"/><rect x="22.5" y="52" width="15" height="13" rx="3"/><rect x="40" y="52" width="15" height="13" rx="3"/><rect x="5" y="69" width="50" height="10" rx="3"/></g></svg>`,
};

/**
 * A group of radio buttons to choose a template by its drawing: one card per choice.
 *
 * @param {string} legend what is chosen
 * @param {string} name   the radio buttons' name, unique on the page
 * @param {Object<string, string>} choices value => its name
 * @param {string} value  the choice now
 * @return {{element: HTMLFieldSetElement, value: function(): string}}
 */
export function templatePicker( legend, name, choices, value ) {
	const element = h( 'fieldset', { class: 'cv-template' }, h( 'legend', { text: legend } ),
		Object.entries( choices ).map( ( [ choice, text ] ) => {
			const card = h( 'label', { class: 'cv-template__card' }, h( 'input', { type: 'radio', name, value: choice, checked: choice === value } ) );
			card.insertAdjacentHTML( 'beforeend', TEMPLATE_THUMBS[ choice ] ?? '' );
			card.append( h( 'span', { text } ) );
			return card;
		} ) );
	return { element, value: () => element.querySelector( 'input:checked' )?.value ?? value };
}
