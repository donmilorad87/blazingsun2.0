import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const isCI = Boolean( process.env.CI );

// Every test starts as a visitor who already chose "Accept all" (consent version 1 of the fresh E2E database), so the
// cookie banner does not cover the page; tests/e2e/gdpr-banner.spec.js starts without it. Only the format is read in
// the browser: the server checks the signature, and nothing in these tests asks it to.
const CONSENT = { name: 'gdpr_consent', value: 'v1~00000000-0000-4000-8000-000000000000~1700000000~preferences.theme.language.statistics.marketing.third_party~e2e', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' };

// The specs whose scenes are drawn with WebGL (the snow, the roulette tables, the hall of roulettes): see the *-webgl projects.
const WEBGL = [ 'snow.spec.js', 'space.spec.js', 'roulette-room.spec.js' ];

// E2E tests run against the production build (`npm run build` first), served like production by
// scripts/e2e-server.sh: PHP renders the page and API from a disposable, freshly seeded database.
export default defineConfig( {
	testDir: 'tests/e2e',
	fullyParallel: true,
	forbidOnly: isCI,
	retries: isCI ? 1 : 0,
	reporter: isCI
		? [ [ 'github' ], [ 'list' ], [ 'html', { open: 'never', outputFolder: 'playwright-report' } ] ]
		: [ [ 'list' ] ],
	use: {
		baseURL: `http://127.0.0.1:${ PORT }`,
		trace: 'retain-on-failure',
		storageState: { cookies: [ CONSENT ], origins: [] },
		screenshot: 'only-on-failure',
	},
	projects: [
		{ name: 'desktop', testIgnore: [ 'admin/**', ...WEBGL ], use: { ...devices[ 'Desktop Chrome' ] } },
		{ name: 'mobile', testIgnore: [ 'admin/**', ...WEBGL ], use: { ...devices[ 'Pixel 7' ] } },
		// Scenes drawn with WebGL are drawn in software here (no graphics card): each one keeps its page's renderer busy,
		// and side by side they starved each other until even a one-line page.evaluate() waited minutes. One at a time
		// per screen; the other tests still run beside them.
		{ name: 'desktop-webgl', testMatch: WEBGL, workers: 1, use: { ...devices[ 'Desktop Chrome' ] } },
		{ name: 'mobile-webgl', testMatch: WEBGL, workers: 1, use: { ...devices[ 'Pixel 7' ] } },
		// The admin tests change the content, so they run only after the public page tests have finished.
		{ name: 'admin', testMatch: 'admin/**/*.spec.js', dependencies: [ 'desktop', 'mobile', 'desktop-webgl', 'mobile-webgl' ], use: { ...devices[ 'Desktop Chrome' ] } },
	],
	webServer: {
		command: 'scripts/e2e-server.sh',
		url: `http://127.0.0.1:${ PORT }/api/health`,
		reuseExistingServer: ! isCI,
		timeout: 30_000,
	},
} );
