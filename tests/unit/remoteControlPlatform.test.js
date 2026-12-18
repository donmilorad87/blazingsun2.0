import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformOf } from '../../src/remote-control/platform.js';

const UA = {
	windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
	macos: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
	linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
	android: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
	iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
};

test( 'each system is told by its user agent', () => {
	for ( const [ os, userAgent ] of Object.entries( UA ) ) {
		assert.equal( platformOf( { userAgent, maxTouchPoints: 0 } ), os, os );
	}
} );

test( 'Android is not taken for Linux, nor an iPhone for a Mac', () => {
	assert.equal( platformOf( { userAgent: UA.android } ), 'android' );
	assert.equal( platformOf( { userAgent: UA.iphone } ), 'iphone' );
} );

test( 'an iPad that asks for the desktop site (a Mac with a touch screen) gets the iPhone build', () => {
	assert.equal( platformOf( { userAgent: UA.macos, maxTouchPoints: 5 } ), 'iphone' );
} );

test( 'an unknown or missing system highlights nothing', () => {
	assert.equal( platformOf( { userAgent: 'curl/8.0' } ), null );
	assert.equal( platformOf( {} ), null );
	assert.equal( platformOf( null ), null );
} );
