/**
 * The tabs of the account's settings, on top of both of its pages: Settings (/settings/) and Wallet
 * (/settings/wallet/). Links: each tab is a page of its own. Static markup.
 *
 * @param {'profile'|'wallet'|'cv'} current the page it is shown on
 * @return {string}
 */
export function settingsTabs( current ) {
	const tab = ( name, href, label ) => `<a class="chat__button${ name === current ? ' chat__button--primary" aria-current="page' : '' }" href="${ href }">${ label }</a>`;
	return `<nav class="chat__actions" aria-label="Settings">${ tab( 'profile', '/settings/', 'Settings' ) }${ tab( 'wallet', '/settings/wallet/', 'Wallet' ) }${ tab( 'cv', '/settings/cv/', 'CV' ) }</nav>`;
}
