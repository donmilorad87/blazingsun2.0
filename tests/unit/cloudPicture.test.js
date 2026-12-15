import test from 'node:test';
import assert from 'node:assert/strict';
import { seededRandom } from '../../src/js/cloudPicture.js';

test( 'the same seed gives the same numbers again, between 0 and 1', () => {
	const first = seededRandom( 12345 );
	const again = seededRandom( 12345 );
	const numbers = Array.from( { length: 50 }, first );
	assert.deepEqual( numbers, Array.from( { length: 50 }, again ) );
	assert.ok( numbers.every( ( number ) => number >= 0 && number < 1 ) );
	assert.ok( new Set( numbers ).size > 45, 'the numbers differ from each other' );
} );

test( 'another seed gives other numbers', () => {
	assert.notEqual( seededRandom( 1 )(), seededRandom( 2 )() );
} );
