/**
 * The visitor's system, from the browser's user agent: 'windows', 'macos', 'linux', 'android', 'iphone' or null.
 * Only a hint for the page (it marks one download card); every card works without it.
 *
 * @param {{ userAgent?: string, maxTouchPoints?: number }|null} browser `navigator`, or a stand-in in the tests
 * @return {string|null}
 */
export function platformOf( browser ) {
	const agent = typeof browser?.userAgent === 'string' ? browser.userAgent : '';
	if ( /iPhone|iPad|iPod/.test( agent ) ) {
		return 'iphone';
	}
	// Android's agent says "Linux" too, so it is asked first.
	if ( /Android/.test( agent ) ) {
		return 'android';
	}
	if ( /Windows/.test( agent ) ) {
		return 'windows';
	}
	if ( /Macintosh|Mac OS X/.test( agent ) ) {
		// An iPad asking for the desktop site says it is a Mac; only its touch screen tells it apart.
		return ( browser?.maxTouchPoints ?? 0 ) > 1 ? 'iphone' : 'macos';
	}
	if ( /Linux|X11/.test( agent ) ) {
		return 'linux';
	}
	return null;
}
