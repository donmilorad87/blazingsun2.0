// The settings of the control panel (the snow scene's ParameterDashboard) are kept in localStorage under snow_<name>
// (switches) and snow_<name>_0 (numbers). The record player and the disco ball read theirs with these.

/** @return {number} the number set in the panel, or `fallback` when none (or no number) is set */
export const snowParam = ( name, fallback ) => {
	const value = parseFloat( window.localStorage.getItem( `snow_${ name }_0` ) );
	return Number.isFinite( value ) ? value : fallback;
};

/** @return {boolean} the switch set in the panel, or `fallback` when it has not been touched */
export const snowParamBool = ( name, fallback ) => {
	const value = window.localStorage.getItem( `snow_${ name }` );
	return value === null ? fallback : value === 'true';
};

/** @return {string} the colour (#rrggbb) set in the panel, or `fallback` when none, or something else, is stored */
export const snowParamColour = ( name, fallback ) => {
	const value = window.localStorage.getItem( `snow_${ name }_0` );
	return value !== null && /^#[0-9a-f]{6}$/i.test( value ) ? value : fallback;
};
