import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const isCI = Boolean( process.env.CI );

// Every test starts as a visitor who already chose "Accept all" (consent version 1 of the fresh E2E database), so the
// cookie banner does not cover the page; tests/e2e/gdpr-banner.spec.js starts without it. Only the format is read in
// the browser: the server checks the signature, and nothing in these tests asks it to.
const CONSENT = { name: 'gdpr_consent', value: 'v1~00000000-0000-4000-8000-000000000000~1700000000~preferences.theme.language.statistics.marketing.third_party~e2e', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' };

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
		{ name: 'desktop', testIgnore: 'admin/**', use: { ...devices[ 'Desktop Chrome' ] } },
		{ name: 'mobile', testIgnore: 'admin/**', use: { ...devices[ 'Pixel 7' ] } },
		// The admin tests change the content, so they run only after the public page tests have finished.
		{ name: 'admin', testMatch: 'admin/**/*.spec.js', dependencies: [ 'desktop', 'mobile' ], use: { ...devices[ 'Desktop Chrome' ] } },
	],
	webServer: {
		command: 'scripts/e2e-server.sh',
		url: `http://127.0.0.1:${ PORT }/api/health`,
		reuseExistingServer: ! isCI,
		timeout: 30_000,
	},
} );
