import js from '@eslint/js';
import globals from 'globals';

export default [
	// src/space/MiniRouletteGame.js: the roulette's game, taken over as it was written (7,000 lines of another project's style).
	{ ignores: [ 'dist/', 'old/', 'slotm/', 'node_modules/', 'server/vendor/', 'playwright-report/', 'test-results/', '.graphify/', 'src/space/MiniRouletteGame.js' ] },
	js.configs.recommended,
	{
		languageOptions: {
			ecmaVersion: 'latest',
			sourceType: 'module',
			globals: { ...globals.browser },
		},
		rules: {
			'no-console': [ 'error', { allow: [ 'warn', 'error' ] } ],
			eqeqeq: 'error',
			'prefer-const': 'error',
			'no-var': 'error',
		},
	},
	{
		files: [ 'public/sw.js' ],
		languageOptions: { globals: { ...globals.serviceworker } },
	},
	{
		files: [ 'tests/**', 'scripts/**', '*.config.js' ],
		languageOptions: { globals: { ...globals.node } },
	},
];
