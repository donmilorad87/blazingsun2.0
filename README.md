# Blazing Sun — blazingsun.space

Portfolio site of **Milorad Đuković**, Senior Full Stack Web Engineer.

| Part | Technology |
|---|---|
| Frontend | One page, **Vite**, **SCSS**, vanilla JavaScript as **ES6 classes**. Two themes (White Moon / Blazing Sun), one URL per language (`/`, `/sr/`, `/fr/`, …), offline PWA |
| Backend | **PHP 8.5** (no framework; **Twig** is the only runtime Composer dependency) with **MySQL**; the SQL lives in the model classes as prepared statements. PHP renders the page from the CMS content with Twig templates and caches it on disk |
| Admin | **`/adminportal`**: a CMS for the home banner, the contact box, the header, footer, languages and labels; every screen has its own address (`/adminportal/contact/`) (vanilla ES6 classes, its own Vite entry) |
| Local dev | **Docker Compose**: nginx 1.31, PHP-FPM 8.5, MySQL 26.10 |
| CI/CD | **GitHub Actions**: lint → unit → PHP API → build → E2E on every PR and push; deploy to Hostinger over SSH (rsync, changed files only, maintenance page while it runs) only for release tags (`vX.Y.Z`) |

All content is edited in the [admin portal](#admin-portal-cms). See **[docs/ADMIN_PORTAL.md](docs/ADMIN_PORTAL.md)** for the full guide. The API also has a **page-visit counter**. Every page load is counted, and the all-time total is written into a **hidden** element in the footer, so you can only see it in DevTools (see [Checking the visit counter](#checking-the-visit-counter)).

---

## Table of contents

1. [Requirements](#requirements)
2. [Quick start](#quick-start)
3. [Local Docker stack](#local-docker-stack)
4. [npm and Composer scripts](#npm-and-composer-scripts)
5. [Project structure](#project-structure)
6. [How the frontend works](#how-the-frontend-works)
7. [How the PHP API works](#how-the-php-api-works)
8. [Admin portal (CMS)](#admin-portal-cms) · full guide: [docs/ADMIN_PORTAL.md](docs/ADMIN_PORTAL.md)
9. [Testing](#testing)
10. [CI/CD pipeline](#cicd-pipeline)
11. [Deploying](#deploying)
12. [Common tasks](#common-tasks)
13. [Troubleshooting](#troubleshooting)

---

## Requirements

| Tool | Version | Used for |
|---|---|---|
| Node.js | 20+ (CI uses 22) | frontend build, lint, tests |
| Docker + Docker Compose | recent | local nginx + PHP 8.5 + MySQL |
| Chromium for Playwright | — | E2E tests (one-time `npx playwright install chromium`) |
| PHP 8.5 + Composer | optional on the host | only to run PHP tools outside Docker |

## Quick start

```bash
git clone https://github.com/donmilorad87/blazingsun2.0.git
cd blazingsun2.0
npm install
npx playwright install chromium            # once, for E2E tests

npm run build                              # dist/ (site + packaged API)
npm run docker:up                          # nginx + PHP 8.5 + MySQL → http://local.blazingsun.com
docker compose exec php composer install   # PHP dev tools (PHPUnit, PHPStan) into server/vendor
npm run db:migrate                         # create the tables

npm run dev                                # http://localhost:5173, hot reload; /api goes to Docker
```

---

## Local Docker stack

`docker-compose.yml` plus `docker/` reproduce production locally:

```
browser ──► nginx :80 ────┬── /        → dist/ (built site)
                          └── /api/*   → php-fpm (PHP 8.5) → server/public/index.php ──► mysql (MySQL 26.10)
```

| Service | Image | Notes |
|---|---|---|
| `nginx` | `nginx:1.31-alpine` | Serves `dist/`; forwards `/api/*` to PHP. Config: `docker/nginx/default.conf` |
| `php` | built from `docker/php/Dockerfile` (`php:8.5-fpm-alpine` + `pdo_mysql` + Composer) | Mounts `server/`, so PHP changes apply without a rebuild. Runs as your user, so `vendor/` stays yours |
| `mysql` | `mysql:26.10` | Database `blazingsun` (app) and `blazingsun_test` (integration tests). Data lives in the `mysql-data` volume |

| What | Value |
|---|---|
| Site + API | http://local.blazingsun.com (API at `/api/…`); needs `127.0.0.1 local.blazingsun.com` in `/etc/hosts` |
| MySQL from the host | `127.0.0.1:3307`, user `blazingsun` / password `blazingsun` (root: `root`) |
| Local API config | `docker/php/config.local.php` (local-only credentials; migration token `local-dev-token`) |

Ports bind to `127.0.0.1` only (nginx `127.0.0.1:80`, MySQL `127.0.0.1:3307`), so the stack runs alongside the other local sites, which use their own `127.0.0.x` addresses. To change the ports, set `BLAZINGSUN_HTTP_PORT` / `BLAZINGSUN_DB_PORT` in `.env`.

### Opening it from another PC on the LAN

The shared reverse proxy (`../reverse-proxy`, the same one the rgbc sites use) serves **https://local.blazingsun.com** on this machine's LAN address `192.168.0.109:443`. It has its own `server` block and mkcert certificate (`certs/blazingsun.pem`), and forwards to `127.0.0.1:80`. The stack has to be running (`npm run docker:up`).

On the other PC:

1. Add to its hosts file (`/etc/hosts`, or `C:\Windows\System32\drivers\etc\hosts` on Windows): `192.168.0.109 local.blazingsun.com`
2. Trust this machine's mkcert CA, once (`$(mkcert -CAROOT)/rootCA.pem`). Skip this if that PC already opens the rgbc sites without a certificate warning.
3. Open https://local.blazingsun.com

macOS resolves `.local` names through Bonjour first, so the first load can take a few seconds there.

### Two ways to work locally

- **Hot-reload frontend:** `npm run dev` (Vite on :5173). Vite forwards `/api` to nginx on port 80, so the visit counter works too.
- **Production-like:** `npm run build`, then open http://local.blazingsun.com. nginx serves the built `dist/`, just like Hostinger.

### Everyday Docker commands

```bash
npm run docker:up          # start (builds the PHP image the first time)
npm run docker:down        # stop
npm run docker:logs        # follow logs of all services
npm run db:migrate         # apply migrations (safe to run any time)
npm run test:php           # PHPUnit (unit + integration) inside the php container
docker compose exec php composer analyse      # PHPStan
docker compose exec mysql mysql -ublazingsun -pblazingsun blazingsun   # SQL shell
docker compose down -v     # stop AND delete the database volume (fresh start)
```

---

## npm and Composer scripts

### npm (project root)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload at :5173; the page (PHP), `/api` and `/uploads` come from the Docker stack, which loads the JS/CSS from Vite while it runs |
| `npm run build` | `vite build`, then `scripts/build-api.sh` copies the PHP API into `dist/api/` |
| `npm run preview` | Serves `dist/` with Vite (frontend only) |
| `npm run lint` | Every linter, as CI runs it: ESLint, Stylelint, html-validate (admin shell; the rendered page is validated in E2E), then `php -l` and PHPStan level 8 (needs PHP 8.5 and `server/vendor` on the host) |
| `npm test` | Frontend unit tests (`node:test`) |
| `npm run test:e2e` | Playwright E2E against `dist/` served by `scripts/e2e-server.sh` (PHP + the Docker MySQL, database `blazingsun_e2e`, wiped and re-seeded each run). Run `build` first |
| `npm run check` | Frontend lint, unit, build, E2E |
| `npm run images` | Regenerate responsive WebP/PNG/GIF variants from `images-src/` |
| `npm run deploy` | `check`, then deploy from your machine (needs `.env`) |
| `npm run docker:up` / `docker:down` / `docker:logs` | Local stack |
| `npm run db:migrate` | Run migrations on the local stack |
| `npm run test:php` | PHP tests inside Docker |

### Composer (`server/`, run inside the container: `docker compose exec php composer <script>`)

| Script | What it does |
|---|---|
| `composer lint` | `php -l` on every PHP file |
| `composer analyse` | PHPStan, level 8 |
| `composer test:unit` | PHPUnit unit suite (no database) |
| `composer test:integration` | PHPUnit integration suite (needs `TEST_DB_*`, set by Docker) |
| `composer test` | Both suites |

---

## Project structure

```
blazing_sun/
├── adminportal/index.html        Admin portal shell (its own Vite entry: src/admin/main.js)
├── src/                          FRONTEND
│   ├── main.js                   Entry point: imports main.scss, `new App().start()`
│   ├── js/
│   │   ├── App.js                Creates and wires all components, registers the service worker
│   │   ├── ThemeSwitcher.js      Dark/light toggle; swaps logo, orb and brand name; emits `themechange`
│   │   ├── LanguagePicker.js     Flag dropdown of language links (click, outside-click, Escape)
│   │   ├── VisitCounter.js       POST /api/visits → writes the total into the hidden footer element
│   │   ├── ThemeOrb.js           Places the fixed sun/moon, drop-in / rise-out animations
│   │   ├── BackToTop.js          Glass back-to-top button with scroll-progress ring
│   │   ├── GlassSpotlight.js, Reveal.js   Card cursor light, staggered rise-in
│   │   ├── CanvasLayer.js        Base class: full-screen canvas, animates only while active
│   │   ├── StarField.js          Parallax stars (dark theme)
│   │   ├── CloudLayer.js         Drifting clouds (light theme)
│   │   └── PreferenceStore.js    Safe localStorage wrapper
│   ├── admin/                    Admin portal: AdminApp (login, screens), ContentForm (fields, items, language
│   │                             tabs), FieldInput, screens (sections, menu, languages, schema), Api, model (pure helpers)
│   └── scss/                     _tokens (all colours as CSS variables), _base, _sky, _glass,
│                                 _header, _hero, _sections, _footer → main.scss; admin.scss
├── public/                       Copied unchanged to the web root: sw.js, manifest.json, favicon, fonts/, images/responsive/
├── images-src/                   Original images (not deployed); `npm run images` generates the responsive variants
│
├── server/                       PHP 8.5 API (deployed to public_html/api/)
│   ├── public/
│   │   ├── index.php             API front controller: loads config, registers routes, handles the request
│   │   ├── page.php              Page front controller: / and /{iso2}/ (cached HTML, else render)
│   │   └── .htaccess             Sends every /api request to index.php; nothing else is reachable
│   ├── routes/api.php            Route table (path → controller), admin routes behind AdminAuth
│   ├── templates/                Twig: page.html.twig (the public pages), emails/ (activate, forgot-password, password-updated)
│   ├── content/seed.json         The original content, seeded once into an empty CMS
│   ├── bin/migrate.php           CLI (not deployed): migrate + seed; --fresh wipes *_e2e / *_test databases
│   ├── dev-router.php            Router for `php -S` (E2E), mirrors nginx/Apache
│   ├── src/                      namespace BlazingSun\Api\
│   │   ├── Application.php       Runs the router; turns unexpected errors into a logged, generic 500
│   │   ├── autoload.php          Loads vendor/ (Twig) and the app's own classes
│   │   ├── Config/               Config (validated settings), ConfigException
│   │   ├── Database/             Connection (lazy PDO, prepared statements), SqlMigrationRunner
│   │   ├── Http/                 Request, Router, JsonResponse
│   │   ├── Controllers/          VisitController, HealthController, MigrationController, Admin/ (Auth, Content, Media)
│   │   ├── Content/              Definitions (editable fields), Content (snapshot + fallback), Validator, RichText,
│   │   │                         ContentEditor (saves), ContentSeeder
│   │   ├── Page/                 PageController, PageView, PageRenderer, PageCache, Picture, Assets, SchemaGraph
│   │   ├── Media/                MediaStore (GD resizing), SvgSanitizer
│   │   ├── Auth/                 AdminAuth (login, CSRF, rate limit), NativeSession
│   │   ├── Account/              Accounts (register, login, passwords, credits), AccountMails, Avatars, UserStore
│   │   ├── View/                 Templates (Twig)
│   │   └── Models/               PageVisit, ContentRepository, LoginFailures, Users — all SQL is here
│   ├── migrations/               *.sql, all run on every deploy (must be idempotent)
│   ├── config/config.example.php Template; the real config.php is git-ignored / written at deploy
│   ├── tests/Unit, tests/Integration   PHPUnit
│   ├── composer.json, phpunit.xml, phpstan.neon
│
├── docker-compose.yml            Local stack (nginx + PHP-FPM + MySQL)
├── docker/
│   ├── nginx/default.conf        Site, page (/ and /{iso2}/), /api, /uploads, /adminportal routing
│   ├── php/Dockerfile            PHP 8.5-FPM + pdo_mysql + Composer
│   ├── php/config.local.php      Local API config (Docker credentials only)
│   └── mysql/init/               SQL run once on a new database volume (creates the test DB)
│
├── tests/                        FRONTEND tests: unit/ (node:test), e2e/ (Playwright)
├── scripts/
│   ├── build-api.sh              Copies the runtime PHP files into dist/api/
│   ├── e2e-server.sh             E2E server: fresh seeded DB + `php -S` on dist/
│   ├── write-api-config.sh       Writes config.php from env vars (safely escaped with var_export)
│   ├── deploy.sh                 Config, maintenance on, rsync (changed files), migrations, health, maintenance off
│   └── ci/                       summary.sh (job summaries), api-smoke-test.sh (HTTP checks)
├── .github/workflows/ci-cd.yml   The pipeline
├── vite.config.js                Build (two entries + asset manifest), dev proxy, PHP hot file, service-worker stamping
├── playwright.config.js, eslint.config.js, .stylelintrc.json, .htmlvalidate.json, .editorconfig
└── .env.example                  Template for local deploy credentials
```

---

## How the frontend works

**Startup.** An inline script in `<head>` applies the saved light theme before the first paint. `App.start()` then:

1. Starts the star and cloud canvases. Only the one for the current theme animates.
2. Restores the theme (the language is the URL).
3. Records the visit with `VisitCounter`.
4. Registers the service worker (production only).

**Theming.** Every colour lives in `src/scss/_tokens.scss`: dark values on `:root`, light overrides on `:root.light`. Components only use variables.

**Content and languages.** There is no static `index.html`: `server/templates/page.php` renders the page from the CMS for each language. The main language is at `/`, every other language at `/{iso2}/`, each with `<html lang>`, a canonical link and the full set of `hreflang` alternates (plus `x-default`). The language picker is a list of plain links.

**Offline.** `public/sw.js` serves pages (each language URL separately) network-first and assets stale-while-revalidate. At build time its cache version is stamped as `<version>-<commit>`, so every deploy refreshes returning visitors' caches. API calls are `POST`, which the service worker never caches.

### Responsive images and fonts

- **Images:** the sun/moon orb, the header logo, the theme toggle and the flags are all `<picture>` elements: a WebP `<source>` plus a PNG/GIF fallback `<img>`, each with a `srcset` of several widths and a `sizes` hint, so the browser downloads only the file that fits the slot. The sun stays animated as WebP (1.3 MB at full size instead of the 3.9 MB GIF), and a 24px icon loads a 0.7–47 KB file instead of the full image.
  - Originals live in `images-src/` and are not deployed. The widths per image are defined once in `src/js/imageSets.js`, which the page, the theme/language switchers, the generator and the tests all share.
  - After changing a source image, run `npm run images` (uses `sharp`, dev-only) to regenerate `public/images/responsive/`, and commit the result.
- **Fonts:** self-hosted WOFF2 files in `public/fonts/`: *JetBrains Mono* (labels, dates, tech lists) and *Instrument Serif* italic (the quote and *digital* in the hero). Both are under the SIL Open Font License; the license texts sit next to the files. Latin-ext files load only when characters like č, ć, š, ž or đ appear.
- **Glass:** one style for every card, the header, the footer and the language menu: `--glass-*` tokens in `_tokens.scss`, very transparent (4–6%) with a 6px blur. Cards add a light-catching gradient edge, a cursor spotlight (`GlassSpotlight.js`), corner ticks on hover and a staggered rise-in (`Reveal.js`; off with reduced motion).

### Sun and moon (`ThemeOrb.js`)

- **No flash, no jump on load:** both themes' logo, name and orb are in the HTML, and CSS shows the right ones based on `html.light`, which an inline `<head>` script sets before first paint. The other theme's images are `loading="lazy"`, so they download only when shown. The orb stays hidden (`html.orb-pending`) until the web fonts and its image are ready and its spot has been measured. Then it drops in from the top and lands exactly on the spot, with no overshoot or correction.
- **Theme switch:** the current sun/moon rises out of the top, the theme changes, then the other one drops in. Clicks during the sequence are ignored. Progress is exposed as `<html data-orb="arriving|idle|leaving">`. With reduced motion, the switch is instant.
- **Shape and glow:** the moon is shown at 87.9% so its disc matches the sun's body (flares excluded). The glow is a static `box-shadow` on a disc-sized circle **behind** each image. That's cheap: a `drop-shadow` filter would be recomputed on every frame of the animated sun. The disc ratios were measured from the image pixels and live in `_tokens.scss` (`$sun-disc`, `$moon-disc`, `$sun-disc-offset-x`).
- **Desktop layout:** the hero fills exactly the space between header and footer and centres its content vertically, in CSS only. The heading size is also capped by the viewport height, so longer languages (French) still fit.

### Hover glass and back to top

- Nav links, language menu items and the ghost button get the same glass on hover (the `glass-hover` mixin): blurred background plus the standard glass border. The border is always present (transparent), so nothing moves, and its colour never changes.
- `BackToTop.js` adds a round glass button bottom-right that appears after scrolling. Its gold ring fills with scroll progress, it scrolls smoothly back to the top, then moves keyboard focus to the logo. Its label is translated via `data-i18n-aria-label`.

### Checking the visit counter

The footer contains:

```html
<span class="site-footer__visits" data-visit-counter hidden data-visits="1234">1234</span>
```

It's invisible on the page and to screen readers. To read it, open DevTools → Elements and search for `data-visit-counter`, or run `document.querySelector('[data-visit-counter]').dataset.visits` in the Console.

---

## How the PHP API works

### Request flow

```
POST /api/visits
  → .htaccess (Hostinger) / nginx (Docker) → public/index.php
  → Config::fromFile(config/config.php)          validated; missing keys → 503
  → routes/api.php registers routes on Router
  → Application::handle(Request)                  exceptions → error_log + generic 500
  → Router → VisitController::record
  → PageVisit::record() → INSERT … ON DUPLICATE KEY UPDATE
  ← {"total": 1234}   (Content-Type: application/json, Cache-Control: no-store)
```

### Endpoints

| Method + path | Purpose | Response |
|---|---|---|
| `POST /api/visits` | Count one page load | `{"total": N}` |
| `GET /api/health` | Deploy smoke test: database reachable; reads the total without counting; `webp` = this host's GD can write WebP; `hub` = the live hub answers (`ok`) or not (`down`, still HTTP 200) | `{"status":"ok","database":"ok","visits":N,"webp":true,"hub":"ok"}` |
| `POST /api/migrations` | Run migrations (no SSH on Hostinger), then the one-time content seed, then clear the page cache. Needs `Authorization: Bearer <MIGRATION_TOKEN>` | `{"applied":["001_…sql",…],"seeded":bool}`, or `401` / `404` if no token is configured |
| `POST /api/admin/login`, `GET /api/admin/session`, `POST /api/admin/logout` | Admin session (see [Admin portal](#admin-portal-cms)) | `{"username","csrf"}` |
| `GET /api/admin/content` | Field definitions + every value, language, image and the schema graph | JSON |
| `POST /api/admin/section`, `/settings`, `/menu`, `/languages`, `/languages/delete`, `/languages/main` | Save one form; answer is the new content, or `422 {"error","fields":{path: message}}` | JSON |
| `GET /api/admin/users` | The registered accounts, newest first (admin portal's Users screen) | `{"users":[{"id","username","email","active","credits","registered","cv_published"}]}` |
| `GET` / `POST /api/account/profile` | The logged-in account's details for its CV (name, job title, phone, socials, PDF template, published) | `{"profile","networks"}` or `422` with `fields` |
| `GET /api/account/cv`, `POST /api/account/cv/section`, `POST /api/account/cv/copy` | The logged-in account's own CV: read it, save one section, copy one language's texts into another (`{"from","to"}`) | definitions + values, as `/api/admin/content` |
| `POST /api/account/cv/image`, `POST /api/account/media` | Upload a picture for the CV's page design (logo, background), or an image for its portfolio (multipart `file`) | `201 {"name","url"}` / `201 {"id","kind","url",…}` |
| `GET /api/cv/pdf?user=&lang=&template=&doc=` | An account's CV as a PDF; `404` unless it is published or the owner asks. `doc=letter`: the owner's cover letter | `application/pdf` |
| `POST /api/admin/media` | Upload an image (multipart `file`, `purpose` = `image` or `flag`) | `201 {"id","kind","url",…}` |
| `GET /api/space/page/…`, `POST /api/space/games/slot-machine`, `POST /api/space/games/roulette`, `GET /api/space/games/slot-machine/history`, `/api/space/wallet/…` | Blazing Sun in Space (see [below](#blazing-sun-in-space-space)) | HTML documents; `{"success","data"}` |
| anything else | — | `404 {"error":"Not found"}` / `405` with an `Allow` header |

### In-page navigation (SPA)

Pages change without a reload, in the manner of Inertia. `src/js/PageRouter.js` catches clicks on links to other pages of this site and asks the server for the page with the header `X-Blazing-Visit: true`. `PageController` then answers JSON instead of HTML: `{ url, lang, title, assets: { css, js }, regions }`, where `regions` is the HTML of every element marked `data-region` in `server/templates/page.html.twig` (the main content and the parts of the header and footer that differ per page). The router swaps those elements, loads bundles the document does not have yet, and updates the address, title and history (Back, Forward and scroll positions).

- A page's own bundle mounts with `Page.mount( selector, mount )` (`src/js/Page.js`), which runs on load and after every visit; `Page.LEAVING` tells an app to end what is running (the chat closes its room).
- A normal page load happens when the language changes, when the site was deployed since the page was opened, or when the answer is not such a page. Links to other origins (Talkila, Takovoberry, Fotobook) are never touched.
- To add a page: add its slug to the route patterns (`PageController`, `public/.htaccess`, `docker/nginx/default.conf`, `server/dev-router.php`, `vite.config.js`) and a branch in the template whose `<main>` has `data-region="main"`.

### Blazing Sun 0 (`/legacy/blazing-sun/`)

The 2019 project, kept as it was (its own design, script, accounts and Bingo), in `old/`: see `old/README.md` for the few changes that let it run under `/old/`. The build copies it to `dist/old/`. It has its own PHP backend (`old/controller.php`) and its own tables (`korisnik`, `stranica`, migration `005`); from the site it takes only the database and mail logins (the config file) and the mail classes. 

### Slot 0 (`/legacy/slot-machine/`)

The 2020 slot machine, kept as it was, in `slotm/` (see `slotm/README.md`); the build copies it to `dist/slotm/`. Its PHP backend is one file (`slotm/controller.php`), with no database.

### Blazing Sun in Space (`/space/`)

The slot machine project that used to be a Node.js + TypeScript app (Express, Prisma, PostgreSQL), now a product of this site with a PHP backend. Its frontend is kept as it was: the TypeScript and CSS in `src/space/` (Vite compiles them; the only edits are the API addresses, the Stripe redirect and one view transition) and its pages in `server/templates/space/` (the Handlebars views as Twig).

- **Pages.** `/space/` (the opening crawl and the sky, for fun) is a page of the site (`data-space`); `src/space/shell.js` shows the product's own document (`GET /api/space/page/home`, `SpacePageController`) in a frame that fills the window, behind the site's glass header and footer. The games are not framed: `/games/slot/` and `/games/roulette/…` are the product's documents themselves, the whole page (`server/public/page.php` hands those addresses to `SpacePageController`), without the site's header, footer, sky, sun/moon or bundle: only the game's own stylesheet and script, and a link back (All games, Tables). They are opened by a normal page load (`OWN_DOCUMENT` in `PageRouter.js`). The background's buttons (Space Controlls, Opening Crawl, Win Animation) stand in a rail on the left side. The slot machine is laid out for a 1024px window (its own viewport).
- **Games.** `/games/` lists every game: the slot machine (`/games/slot/`), the roulette (`/games/roulette/`), Bingo (`/games/bingo/`), Dominoes (`/games/dominoes/`), Lines, Solitaire, Mines, FreeCell, Spider, Hearts, Chess and Jamb, each with its own icon. A logged-in user has them in the header's Games menu. Visitors see the games too (with the credits a new account starts with); playing needs the account: the game's API answers 401 and `src/space/frame.js` sends the window to `/login/?next=…`, which leads to the registration and back to the game. Bingo shows its own "Log in to play" panel.
- **Vremenska prognoza.** `/weather/` (`src/weather/`): the forecast for the next five days where the visitor is (the browser asks for the location only after the button is pressed) or for a place by its name, as an own SVG temperature chart and as days; Serbian on `/sr/weather/`. The forecast comes from `GET /api/weather?lat=…&lon=…` or `?city=…` (`server/src/Weather/OpenWeather.php`): the server asks OpenWeatherMap with the key from `OPENWEATHER_KEY` (`.env` locally, a secret on deploy; without it the page says the forecast is not set up), trims the reply and keeps it for ten minutes per place. The name field suggests places from Open-Meteo's free geocoding API, called by the browser. The same reply carries everything else OpenWeather's free plan has for the place: the weather right now and the air quality (asked by where the forecast says the place is; without them the forecast is still shown), and `GET /api/weather/map?layer=…&x=…&y=…` passes on the tiles of its weather maps, drawn over OpenStreetMap at one zoom. When the visitor gives their location, the site's sky takes the share of clouds over them (`weather:clouds`, `CloudLayer.setCover`).
- **Account and credits.** The player is the site's account (`/login/`, `/settings/`); there is no separate registration. The game is played with the account's credits (one slot coin = one credit), the same ones Bingo uses.
- **Game.** `Space/SlotGame.php` (reels, lines, joker, odds) and `Space/MiniGame.php` (tickets, odds; the draw is `BingoGame::draw`) are pure functions pinned by the unit tests to the numbers of the Node and Rust versions. `POST /api/space/games/slot-machine` takes `{action: slot_spin | slot_minigame | slot_history | slot_stats}` and answers `{success, data}` or `{success: false, message}`, as the game's scripts expect.
- **Roulette.** (`/games/roulette/`) One roulette with a menu of tables (`roulette-menu.html.twig`): American (0, 00), French (one 0; racetrack Voisins du zéro, Jeu 0, Tiers, Orphelins), triple zero (0, 00, 000) and mini (0 to 12). A table has its own address, `/games/roulette/{american,french,triple-zero,mini}/`. The game is the `bonusfinder-mini-games` WordPress plugin with its frontend kept: one custom element (`src/space/MiniRouletteGame.js`, the plugin's script as an ES module, shared with the Roulette Room; it posts every action as form fields to `POST /api/space/games/roulette`, `Controllers/RouletteController.php`). On it are built, in layers: `src/space/roulette-2.js` (the wheel in 3D: `Wheel3D.js`, plain WebGL, and the throw simulated by `BallPhysics.js` so that it ends on the server's number; every pocket has trapdoor doors on small hinges, over a vault with a heap of chips, and once the wheel has stopped the winning pocket's doors open and the ball drops), `src/space/roulette-3.js` (element `<mini-roulette-table>`: the wheel and the betting table on one felt, seen by one camera; a click is followed from the camera to the table) and `src/space/RouletteHud.js` (the info bar above and the chips and buttons below, real buttons calling the game's own code; Options holds History, Logs, the view and the light). The player chooses a 3D or a flat (2D) table in Options (kept in `localStorage` as `roulette-view`); without WebGL the table is flat. Both have the same bars.
- **Roulette Room.** (`/games/roulette-room/`, not in the menus yet) A 3D hall with four electronic roulettes of eight seats (French, American, triple zero, mini): octagonal wood-and-brass cabinets with eight terminals, stools, a sign, and the wheel under a glass dome. It is a document of its own like the roulette's tables (`roulette-room.html.twig`, entry `src/space/roulette-room.js`), drawn with plain WebGL by `src/room/`: `roomData.js` (the hall's bounds, tables, seats and colliders as plain data, also for the avatars), `roomWheel.js` (pocket colours, the fields of the layout pictured on the terminals), `roomGeometry.js` (the shapes, built once), `roomTextures.js` (one atlas with every table's layout and sign), `RoomRenderer.js` (one program; the hall, and per table its cabinet and dome; the tables' wheels are drawn between them by the roulettes' own `Wheel3D`), `FreeCamera.js` and `RoomApp.js` (keys, drag, the buttons that fly to a table; `spinTo( table, number, atMs )` starts a wheel's spin). The matrices, the mesh builders and the wheel's cross-sections are shared with `Wheel3D.js` through `src/space/shapes3d.js`. Without WebGL the page describes the hall in words. Its rounds and money are the server's (`docs/roulette-room.md`). A logged-in account (`data-user-id` in the template) is in the hall as a figure: `roomFigure.js` (a man and a woman, the same low-poly pieces with other measures, posed walking or seated straight into the renderer's vertices: everybody is one more draw call, and nothing is allocated per frame), `roomWalk.js` (a stride where one looks, sliding along walls, tables and stools with `isFree`, the stool within reach), `RoomPeople.js` (the others from the hall's `pos`, `sit` and `stand` events, eased between positions, gone after 15 s of silence or 30 s seated), `RoomLink.js` (the stream first, then the state, and the state again after every reconnect; `POST move` at most 5 times a second while walking and every 5 s as the heartbeat; sit and stand) and `RoomPlayer.js` (the keys and the touch stick, the camera behind the figure, the names over the heads, the prompt at a stool, the chooser of the figure). **For what is built on a seat** (the betting terminal): the page's `[data-roulette-room]` gets the events `roulette-room:seated` (`detail: { table, seat }`) and `roulette-room:stood` and carries `data-seated="<table key>"` meanwhile, and `RoomApp.player.link` passes on every state (`state`) and every event of the hall (`event`: bets, clear, result…). **The game** is `RoomGame.js`: it spins every table's ball from the results the hall hears (`RoomApp.spinTo` on the server's clock, `app.now` = the page's clock plus the offset from `state.now_ms`) and, for a seated player, fills the betting terminal (`[data-room-terminal]` in the template): the roulette's own bars (`RouletteHud`, with its look shared through `src/space/hudStyle.js`) under the roulette's own betting table. **Every table is the roulette it is** (`RoomRoulette.js`, loaded after the hall's first picture): the single roulettes' game (`MiniRouletteGame.js`, `roulette-2.js`, the board of `tableBoard.js`) as a hidden element that draws into the hall's picture with `Wheel3D.drawIn()` / `boardIn()`: the same wheel, pockets, materials and admin-saved physics, the ball moved by `BallPhysics`, and the same betting table, laid on the terminal of one's seat (`shapes3d.placement`); every other terminal shows a picture of it, drawn once per table into the hall's atlas (`RoomRenderer.paintLayout`, as large as the real one: `TERMINAL_BOARD` in `roomGeometry.js`), and one's own seat's picture is not drawn (`RoomRenderer.hide`). Every seat's chips of the running round stand on its terminal for the whole hall (`roomChips.js`: one stack per seat and field, the game's own chip pictures painted into the atlas by `RoomRenderer.paintChips`, all stacks of the hall in one buffer and one draw call, written anew only when the state or a `bets`/`clear` event changes them, emptied when a table's round ends; one's own seat's chips are on its live board instead). `data-seat-chips` on `[data-roulette-room]` lists what the terminals show, for the tests. On an upright screen (a phone) the seat's view is square down on it, upright, its whole breadth in the screen, while bets are taken (`FreeCamera.over`) and on the wheel while the ball rolls. Seated, the picture can be zoomed from that fit to 3x (`roomZoom.js`, the camera's `zoom`, through which `viewProjection()` draws and `ray()` follows a pointer): the mouse wheel over the table round the pointer, two fingers round their middle, one finger drags it while zoomed, and a double tap off the fields or the Fit table button brings the fit back; a drag or a pinch never bets. A finger's tap within 12 px of a number's middle is a bet on the number (`FINGER_PX` in `RoomGame.js`). It asks the server for nothing and decides nothing: the hall tells it the round's number and the chips the server took (`showBets`), and a click on the table becomes the field's key (`FreeCamera.ray`, `boardPoint`, `fieldAt`) that `RoomGame.js` sends as before. Its logic is in plain modules with unit tests: `roomRound.js` (the round and its phase from `starts_ms` and `clock` alone, the countdown's line), `roomBoard.js` (the fields of each wheel's layout, the bet a chip on a field is, the field a server's bet lies on), `roomBets.js` (the batch of chips sent together; one's own bets and credits only from the server's answers, the other seats' chips from the state and the `bets`/`clear` events) and `roomSpin.js` (a spin's lead and throw from the table, the throw's moment and the number alone, seeded: every page, also one that opens mid-spin, plans the same flight with `BallPhysics` and shows the ball in the round's pocket at the same moment, at the latest 19 s after the throw). The bets between the numbers (split, street, corner, line, the trios and the first four or top line round the zeros) are fields of `roomBoard.js` too, each with the point of the table it lies on (`spot`: along the table in streets, across it in half rows), as the zeros and the numbers have their cell; the racetrack zones of the other wheels are sector bets on their numbers. Every field is also a button nobody sees, laid over its place in the picture (`RoomGame.js` projects the roulette's own field positions): the keyboard and a screen reader bet with those, and the focused field is lit on the table. Each part of the layout is one stop of the Tab key, with the arrow keys inside it. The rules the layout must agree with (the server's `RouletteGame.php`) are in `tests/unit/fixtures/rouletteRules.json`. A visitor has no stream and no state: `RoomVisitor.js` asks the public feed (`GET public`) when the page opens and once per table and round a moment after its throw (`publicAskIn()` in `roomRound.js`), and spins the balls the same way. From a round's throw until its ball lies (`ballRolls()` in `roomRound.js`: until the page sees it in its pocket, at the latest the end of the spin by the clock), `TableBets.hold()` keeps back what the server already says of it (the number, the winnings, the paid credits), also on a page loaded during the spin; credits it does not know yet show as a dash, never as 0.
- **Dominoes.** (`/games/dominoes/`, `src/dominoes/`) Classic dominoes for two accounts, without credits, on a page without the site's header and footer: the table has the whole window. A room has its own address, `/games/dominoes/{room name}/`: its players are back at the table when they open or reload it, anybody else gets the lobby with the name filled in. One player creates a room (name, password, a set from 4:4 to 16:16, the points that lose the game), the other joins it with the password; from then on only those two accounts get in, so a player who lost the connection comes back by joining again, and the game waits meanwhile. The rules are in `server/src/Dominoes/DominoGame.php` (ten dominoes each; the highest double opens the first round, the loser the next ones; whoever is on turn may buy one by one, also with a domino to play, never the last three; whoever loses a round counts the dominoes left in their hand, the double blank as 20, and the first to reach the room's target, 101 unless the creator chose otherwise, loses the game), the rooms in `DominoRooms.php` (one JSON file per room in `server/storage/dominoes`, like the chat). The other player's move arrives at once: the page keeps `/api/dominoes/events` open (server-sent events), on which PHP sends the game whenever it changed: told by the live hub, or, while the hub is not running, by looking at the room's version file several times a second. While that connection is down the page asks `/api/dominoes/state` every two seconds. The table is a grid of cells (`src/dominoes/DominoTable.js`, checked again by the server): a domino is dragged from the hand towards an open end, where it is drawn to the nearest place it fits and turned as that place needs (where the line may turn, the other places are outlined and R or the mouse wheel steps through them); dominoes lie in two rows, never one after another: the matching number goes beside an open end and the domino half a domino further, and after three dominoes in a row it may stand just after the end, across the two rows, which turns the line towards the side the next domino would have gone to; there is never a third row. The pile, in the bar at the top beside the buttons, is one block of stacks of five; Instructions (beside Leave) opens the rules in a dialog. A player who can neither play nor buy is passed by the game. The table is seen in perspective, leaning back (`untilt()` leads from the pointer back to the cell under it). It has no scroll bars: it is dragged, the mouse wheel or two fingers zoom it, and Center zooms it so that every domino is seen; it does so by itself when a new domino lies outside the window.
- **Single-player games.** Lines (`/games/lines/`, `src/lines/`: five in a row on a 9 × 9 board; colours, the preview of the next three orbs and what happens to a covered one are options; undo, a playing clock, named saves in IndexedDB), Solitaire (`/games/solitaire/`, `src/solitaire/`: Klondike rules, draw 1 or 3, Vegas mode, right click sends a card to its foundation), Mines (`/games/mines/`), FreeCell (`/games/freecell/`), Spider (`/games/spider/`) and Hearts against three bots (`/games/hearts/`). All run in the browser only: rules in a class without DOM (tested in `tests/unit`), the game kept in `localStorage`.
- **Chess and Jamb.** (`/games/chess/`, `/games/jamb/`) For two accounts in a room with a name and a password, built like Dominoes: rules and rooms on the server (`server/src/Chess`, `server/src/Jamb`; one JSON file per room in `server/storage/chess` and `server/storage/jamb`), the API `/api/chess|jamb/enter|state|events|act`, moves pushed through the live hub.
- **Wallet.** The site's one wallet, for Bingo and the slot machine: the page `/settings/wallet/` (the site's own page and design, `src/account/WalletApp.js`; its data: `GET /api/space/wallet`). Credits are bought through Stripe Checkout (`Space/Stripe.php`, no SDK; `Space/Wallet.php`): one credit costs one cent. A paid session is credited once (`space_topups`), whether the player's return or the webhook (`POST /api/space/wallet/stripe/webhook`, signature checked) reports it first. Keys: `STRIPE_SECRET` and `STRIPE_WEBHOOK_SECRET` in `.env` (test keys for development). Without them the wallet says that payments are not set up and takes no payments; the deploy does not set them.
- **Left out** of the Node project: its own login, registration and profile (the site's are used) and the Brand Compliance Checker.

### Old projects and the in-page navigation

Both old projects (Blazing Sun 0, Slot 0) are whole documents with their own scripts and styles, header and footer: like the slot machine and the roulette they are the whole page, with nothing of this site around them (no header, footer, back-to-top, sky or themes) and no frame. A link to `/old/` or `/slotm/` is a normal page load (`PageRouter` leaves it to the browser); their logo and their "Return to Blazing Sun" button load the site's home page. Page changes inside the site use view transitions (a cross-fade) where the browser has them and the visitor did not ask for reduced motion.

### Database

All SQL is written in the model classes (`server/src/Models/`) as prepared statements with bound parameters, through `Connection::select()`, `scalar()` and `execute()`. Changes that span several statements run in `Connection::transaction()`.

| Table | Definition |
|---|---|
| `page_visits` | `visit_date DATE PK`, `visits INT UNSIGNED`, `updated_at`. One row per day, so the total is the sum and daily history comes for free |
| `languages`, `sections`, `items`, `content_values`, `media`, `site_meta`, `login_failures` | CMS content (`002_create_content.sql`). Every text is a `content_values` row keyed by scope (`section:about`, `item:12`, `header`, `footer`, `labels`, `legal`), field and language (`''` = not translated) |
| `item_owners`, `user_profiles` | An account's CV (`009_create_cv.sql`): whose item an `items` row is (none: the home page's), and one JSON document per account with its details, PDF template and whether the CV is public |
| `users` | Blazing Sun accounts (`003_create_users.sql`): username, e-mail, argon2id password hash, activation and reset token hashes, profile picture, play credits |
| `credit_transactions` | Every change of an account's credits (welcome gift, added credits, each bingo draw, slot spin, mini game, Roulette Room bet and win, and Stripe top-up) with the balance after it: the wallet history on `/settings/wallet/` |
| `space_spins`, `space_stripe_customers`, `space_topups` | Blazing Sun in Space (`006_create_space.sql`): every spin with its mini game, the Stripe customer and default card of an account, and the paid Checkout sessions already credited |

Tables are declared `utf8mb4_unicode_ci` explicitly. The integration suite passes on MySQL 26.10 and MariaDB 11.4.

**Migrations** (`server/migrations/*.sql`) all run, in name order, on every deploy. Every migration **must be idempotent**: use `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, and so on. Separate the statements in a file with a line containing only `-- statement-break`.

### PHP 8.5 features used

| Feature | Where |
|---|---|
| **Pipe operator** `\|>` | `Request::path()` (parse, strip `/api`, trim) |
| **`Uri\Rfc3986\Uri`** (new built-in URI extension) | `Request::path()` parses the request URI by the RFC 3986 standard |
| **`clone($obj, [...])`** (clone with) | `JsonResponse::withHeader()` on a readonly class |
| **`#[\NoDiscard]`** | `Router::dispatch()`, `Application::handle()`, `Config::fromArray()`. Ignoring their result is a bug |
| **`(void)` cast** | tests that intentionally ignore a `#[\NoDiscard]` result |
| Property hooks (8.4) | `Connection::$pdo` connects lazily on first access |
| `final readonly class`, typed class constants (8.2/8.3) | Config, Request, JsonResponse, controllers, model |

### Configuration and security

- `config/config.php` returns an array (DB credentials plus the migration token). It is **never committed**. Locally Docker uses `docker/php/config.local.php`; in production the deploy writes it from GitHub secrets with `scripts/write-api-config.sh`. That script escapes values with `var_export`, so a password containing quotes or `$` can't break the file.
- The config exists in `dist/` only while the upload runs, and is never part of a build artifact.
- `.htaccess` routes every `/api/...` request to `index.php`, so `config/`, `src/` and `migrations/` can't be downloaded (tested: `/api/config/config.php` returns 404).
- Clients only ever see generic error messages. The details go to the PHP error log.
- The migrations endpoint compares the token with `hash_equals` and returns 404 when no token is configured.
- Anyone can `POST /api/visits`, so the count can be inflated on purpose. That's fine for a private counter; add rate limiting if it ever matters.

---

## CV pages (`/cv/{username}/`)

Every account has a CV built on the home page's CMS: the same tables, validator, editor and forms, per account. Only the admin (`/adminportal`) edits the home page.

- **Details** (`/settings/`, "About you"): full name, job title, date of birth, city, country, phone, whether to show the e-mail address, and up to 12 socials from a fixed list (`Account\Profile::NETWORKS`; addresses must be `https://`). The picture is the account's.
- **Editor** (`/settings/cv/`): work experience (with bullet points: one per line, a leading `-` puts a point under the one above), skills (level 0 to 10), a portfolio (title, link and an uploaded image each), education, projects, more about you, capabilities, summary, headline and extra contact links (`Definitions::cvSections()`), in every language of the site. "Another language" copies one language's texts into another where it is still empty, to translate them there.
- **Page**: private (404 for everybody but its owner, `noindex`) until "Everybody may see my CV" is saved. Rendered on every request, never cached.
- **PDF** (`/api/cv/pdf`): drawn by `Cv\CvPdf` on dompdf's canvas with its own column layout (`PdfLayout`, `PdfColumn`). Templates (`Definitions::CV_TEMPLATES`): classic (two columns), modern, sidebar, compact; the owner picks the default, `?template=` overrides it.
- **Page design** (editor, "Page design"; `cv_page` in the profile): the site's header, the account's own (logo, name, up to 6 links) or none; the site's footer or the account's own line; the site's sky, a plain background (white, dark in the dark theme) or an uploaded picture or repeating pattern (dark veil over it in the dark theme); which of the site's languages the CV is offered in (the main one always); and the layout of the CV itself (`cv_page.layout`): the site's glass panels, or a white sheet laid out as one of the PDF templates of `Definitions::CV_TEMPLATES` (`main.cv--paper.cv--t-{template}`, `_cv.scss`). A CV with its own header, footer or background is always loaded as a whole page (`main[data-own-page]`), never swapped in by the in-page navigation.
- **Cover letter** (editor, "Cover letter"): date, recipient, subject, greeting, paragraphs and closing, per language. Never on the page; `GET /api/cv/pdf?doc=letter` draws it in the same templates as the CV, in the one chosen for it (`letter_template`), for its owner only; an owner without a letter is sent to `/settings/cv/#letter`, where the editor opens the section and says to write it.
- **Storage**: an account's section values are `content_values` rows under the scope `user:{id}:section:{slug}`, its items have a row in `item_owners`; `ContentRepository::forOwner()` reads and writes only those, and refuses the site's own scopes and other owners' items.
- **Import**: `docker compose exec php php bin/import-cv.php <username> <file.json>` fills an account's profile and CV from a JSON file (keep such files in `server/storage/`, which git ignores).

## Admin portal (CMS)

> **Full guide: [docs/ADMIN_PORTAL.md](docs/ADMIN_PORTAL.md)**: setting up the login locally and in production, every screen, languages, images, the schema graph and how it all works.

**`/adminportal`** (not indexed: `noindex` meta + `X-Robots-Tag`). One admin; the login comes from the config (`admin.username` + `admin.password_hash`). In production the deploy writes them from the `ADMIN_USERNAME` / `ADMIN_PASSWORD` secrets, storing only the password's hash. Locally: `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`, default **blazingsun / blazingsun**.

| Screen | What you edit |
|---|---|
| Header | Site name, logo and icon for each theme (the icon is also the theme switch and the hero sun/moon) |
| Home banner | The home page's title (italic = gold accent). Its buttons lead to the products and the games |
| Contact | The box under the products and the games: before title, title, description and its links |
| Footer | Name, company, position, country, all optional (empty: `© 2015 - {year} {site name}` on one line) |
| Languages & labels | Add (ISO 639-1, ISO 639-2, name, SVG flag), edit, delete, make main; page title, meta description and screen-reader labels |
| Schema graph | Read-only diagram of the page's JSON-LD and the raw JSON |
| Users | Read-only list of the registered accounts, with a link to each public CV |

How it works:

- **Sections are fixed.** Their fields are defined once in `server/src/Content/Definitions.php`; the API validates against it and the portal builds its forms from it. Adding a field = one line there + its output in `server/templates/page.php`.
- **Translations.** Text fields have a value per language. An empty translation falls back to the main language, both on the page and as the placeholder in the form; the language tabs count the required texts still missing. A language can only become main once all its required texts are filled in; the main language can't be deleted.
- **Formatting.** Only `<em>` and `<b>` (two buttons in the form). Everything is HTML-escaped and only those four tags are restored (`RichText`), so stored content can never inject markup.
- **Images.** PNG/JPEG/WebP are resized by GD to the same widths as the built-in images (24–426 px, WebP + PNG). Animated GIF/WebP are kept as they are (max 8 MB). SVGs are cleaned (`SvgSanitizer`: no scripts, handlers, external links or CSS that loads anything), and `/uploads/` is served with a `sandbox` CSP and never executes anything (`public/uploads/.htaccess`).
- **Security.** Session cookie `HttpOnly`, `SameSite=Strict`, `Secure` over HTTPS, limited to `/api/admin`; a CSRF token on every change; 5 failed logins per IP per 15 minutes, then `429`; sessions end after 2 idle hours.
- **Publishing.** Every save clears the page cache (`server/storage/cache/`, `public_html/api/storage/cache/` in production); the next visit renders and caches the page again. The cache key includes the asset version and the year, so deploys and New Year never serve stale HTML.
- **Seed.** On the first migration run, `ContentSeeder` fills the CMS with the original page (`server/content/seed.json`, en/sr/fr), exactly once (`site_meta.content_seeded`), so later deploys never bring deleted items back.

**Schema.** The `@graph` has four linked nodes: `Person` (unchanged), `ProfessionalService` (the company, a schema.org LocalBusiness; `founder` → Person, Person `worksFor` it), `WebSite` (`publisher` → company) and the language's `WebPage` (`isPartOf` → WebSite, `about` → Person). It is fixed in `server/src/Page/SchemaGraph.php`.

---

## Testing

| Suite | Tool | Runs on | What it checks |
|---|---|---|---|
| Frontend unit | `node:test` | Node | PreferenceStore; image sets match the CMS seed; admin helpers (item moves, missing translations, schema graph) |
| Frontend E2E | Playwright (Chromium desktop + Pixel 7, then admin) | built `dist/` + PHP + MySQL | Rendering, images, nav, theme, language URLs, hreflang/canonical, JSON-LD graph, valid HTML, mobile layout, service worker, visit counter; then the admin portal: login, edits in two languages, items, validation, menu, uploads, add/delete a language |
| PHP unit | PHPUnit 12 | PHP 8.5 | Config, URI parsing, router, JSON, migration auth; validation, rich text, translation fallback, page rendering/escaping/cache, admin auth (CSRF, rate limit, idle timeout), SVG sanitizer, image detection |
| PHP integration | PHPUnit 12 | PHP 8.5 + MySQL | Migrations idempotent; accounts and credits; seed; saving sections/items/menu/settings; languages add/main/delete |
| Shell (deploy and host scripts) | bash, `tests/ci/*.test.sh` | bash, fake `curl`/`php` on `PATH` | Release rules, the deploy's hub health check, the hub keepalive cron (starts the hub only when it does not answer) |
| API smoke | `scripts/ci/api-smoke-test.sh` | `php -S` + MySQL over HTTP | Every endpoint, status code and body; config not reachable; `no-store` header |
| PHP static | `php -l`, PHPStan level 8 | PHP 8.5 | Syntax, types, discarded `#[\NoDiscard]` results |

```bash
npm run check                                  # frontend: lint + unit + build + E2E
npm run test:php                               # PHP unit + integration (Docker)
docker compose exec php composer analyse       # PHPStan
```

### Test groups

`tests/groups.json` splits the tests by part of the site (site, admin, account, gdpr, card-games, puzzle-games,
multiplayer-games, chat, space, roulette-room, snow, weather, hub, release, legacy); each group lists its `php`, `unit`, `e2e` and `ci`
(shell tests in `tests/ci`) files (globs allowed). `scripts/test-groups.mjs` runs them with the usual commands (PHPUnit in the php container, `node --test`,
Playwright — build `dist/` first for E2E):

```bash
npm run test:groups -- --list                  # groups, descriptions, file counts
npm run test:groups -- --check                 # fails if a test file is in no group (CI lint job runs it)
npm run test:groups -- gdpr,snow               # those groups, every kind
npm run test:groups -- all --kind=unit         # one kind only
npm run test:groups -- chat --print=e2e        # just the file list (CI uses this)
```

In CI, a push or PR picks its groups with a flag: `[test: gdpr]` or `[test: auth,gdpr]` in the head commit message
(push) or the PR title (PR); `[test: all]` or no flag runs all of them, and an unknown name fails the run with the list
of valid names. Release tags always run all groups. A manual run (Actions → CI/CD → Run workflow) takes **Test groups**
(`all` or comma-separated) instead. The 🧭 Test groups job (`scripts/ci/pick-groups.mjs`) decides and shows the groups
and why in the run summary. A test job whose groups have no files of its kind skips its test step.

---

## CI/CD pipeline

Workflow file: `.github/workflows/ci-cd.yml`.

### When it runs

**Tests run on every change. The site is deployed only when you push a release tag.**

| Event | Name in the Actions list | Tests | Deploys |
|---|---|---|---|
| **Pull request into `master`**: opened, new commits, reopened, or draft marked "Ready for review" | `🔎 PR #12: <PR title>` | ✅ | ❌ |
| **PR merged into `master`** (merge, squash or rebase) | `✅ master: <commit message>` | ✅ | ❌ |
| **Direct push to `master`** | `✅ master: <commit message>` | ✅ | ❌ |
| **Release tag pushed**: `vX.Y.Z` | `🚀 Release v1.2.0` | ✅ | ✅ only if every test **and** the release check pass |
| **Manual** (Actions → CI/CD → Run workflow) on a **branch** | `🔁 Manual checks on master by <you>` | ✅ | ❌ |
| **Manual** on a **tag** (choose the tag under "Use workflow from") | `🚀 Release v1.2.0` | ✅ | ✅ redeploys that release |

### Pull request workflow

Use pull requests to test changes on GitHub before they reach `master`:

```bash
git checkout -b feature/new-section        # work on a branch, not on master
# …edit, commit…
git push -u origin feature/new-section     # then open a PR into master on GitHub
```

1. **PR opened, or new commits pushed to it:** `🔎 PR #N: …` runs Lint, Unit tests, PHP API, Build and E2E. Results show on the PR page under **Checks** and in the run's **Summary**.
2. **More commits pushed to the PR:** the running check is cancelled and restarted on the newest code.
3. **PR merged into `master`:** `✅ master: …` runs every test again on the merged code. **Nothing is deployed.** `master` collects tested changes until you decide to release.
4. **PR closed without merging:** nothing runs.
5. **Ready to go live?** Bump the version and push a tag; see [Releasing](#releasing-deploying-to-the-live-site).

To make sure only green PRs can be merged, see the optional branch rule under [GitHub repository secrets](#github-repository-secrets).

### Jobs

```
🔍 Lint ──────────────────────────────────┐
🧪 Unit tests ────────────────────────────┤
🐘 PHP API (PHP 8.5 + MySQL 26.10) ───────┤
📦 Build ──→ 🎭 E2E (Playwright) ─────────┼──→ 🚀 Deploy to blazingsun.space
🏷️ Release check (tags only) ─────────────┘        (tags only, everything green)
```

| Job | Runs on | Steps | Shown in the run summary |
|---|---|---|---|
| 🔍 **Lint** | everything | ESLint, Stylelint, html-validate (all three always run) | ✅/❌ per linter with output |
| 🧪 **Unit tests** | everything | `node --test` with coverage; the selected groups' shell tests (`tests/ci/*.test.sh`: release rules, hub scripts) | Test lists and coverage table |
| 🐘 **PHP API** | everything | `composer validate`, `php -l`, PHPStan level 8, PHPUnit unit, **API smoke test** over HTTP, PHPUnit integration on MySQL 26.10, `docker compose config` | ✅/❌ per step with output |
| 📦 **Build** | everything | `vite build` and the packaged API; verifies the service-worker version; uploads `dist/` | Every file with its size |
| 🎭 **E2E** | everything | Playwright on the built `dist/`, desktop and mobile | Results plus the `playwright-report` artifact |
| 🏷️ **Release check** | tags only | `scripts/ci/check-release.sh`: tag is `vX.Y.Z`, equals `package.json` version, is higher than every earlier release, and its commit is on `master` | Release notes (commits since the previous tag), or why the tag was rejected |
| 🚀 **Deploy** | tags only | Writes `api/config/config.php` from secrets, turns the maintenance page on, rsyncs only the changed files of the **tested** `dist/` over SSH, runs `POST /api/migrations`, checks `GET /api/health`, smoke-tests the live `sw.js` | Release, uploaded files, migration and health results |

Deploys never overlap. Outdated PR runs are cancelled. Deploys appear under **Environments → production**.

### GitHub repository variables and secrets

**Settings → Secrets and variables → Actions → Variables tab → New repository variable** (not secret, visible in logs):

| Variable | Value |
|---|---|
| `SSH_HOST` | `46.202.158.29` (hPanel → Advanced → SSH Access) |
| `SSH_PORT` | `65002` |
| `SSH_USER` | `u383076216` |
| `DEPLOY_PATH` | `domains/blazingsun.space/public_html` (relative to the SSH home folder) |

**Secrets tab → New repository secret**:

| Secret | Value | Notes |
|---|---|---|
| `SSH_PRIVATE_KEY` | the private deploy key (whole file, including the `-----BEGIN`/`END` lines) | its `.pub` half is added in hPanel → SSH Access → SSH keys; the same key works for every site on this hosting account |
| `DB_HOST` | `localhost` | PHP runs on the same server as MySQL (the remote hostname in hPanel is only for outside access) |
| `DB_PORT` | `3306` | |
| `DB_NAME` | database name from hPanel → Databases | |
| `DB_USER` | database user from hPanel → Databases | |
| `DB_PASSWORD` | database password from hPanel | |
| `MIGRATION_TOKEN` | output of `openssl rand -hex 32` | protects `POST /api/migrations` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` | the mailbox that sends account e-mails (Hostinger: `smtp.hostinger.com`, `465`, the mailbox address and its password) | activation and password e-mails. Without them the live site sends nothing: registration answers "We could not send the activation e-mail" and the account is not created |
| `ADMIN_USERNAME` | the admin portal login name | empty = admin login disabled |
| `ADMIN_PASSWORD` | the admin portal password, at least 12 characters | plain text in the secret; the deploy writes only its argon2id hash to the server |
| `SITE_URL` | `https://blazingsun.space` | optional (this is the default): canonical and hreflang links |

Optional: **Settings → Branches → Add rule for `master`**, then require the checks *Lint*, *Unit tests*, *PHP API* and *E2E* before merging.

---

## Deploying

### One-time Hostinger setup

1. **hPanel → Websites → blazingsun.space → Advanced → PHP Configuration**, and select **PHP 8.5**. The API uses PHP 8.5 syntax and won't run on older versions.
2. Create the database and its user in hPanel → Databases (already done for this site). The deploy creates the tables and seeds the content itself.
3. In the PHP configuration, make sure **GD** is enabled (WebP variants of uploads; `/api/health` reports `"webp"`) and `upload_max_filesize` is at least **8M** (animated hero images).
4. Add the [secrets](#github-repository-secrets), including `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

### Releasing (deploying to the live site)

**Only a pushed release tag deploys.** Pushing or merging to `master` only runs the tests.

A release tag is `v` + the `"version"` in `package.json`, always three numbers: `vMAJOR.MINOR.PATCH`, for example `v1.2.0`. The **🏷️ Release check** job rejects a tag (and nothing is deployed) if:

| Rule | Example of a rejected tag |
|---|---|
| The tag must look like `vX.Y.Z` | `v1.0`, `v.1.0`, `1.0.0`, `v1.0.0-beta` |
| It must equal the `package.json` version at that commit, so the version was bumped | `v1.1.0` while `package.json` still says `1.0.0` |
| It must be higher than every earlier release | `v1.0.4` after `v1.0.5` exists |
| Its commit must already be on `master` | a tag on a feature branch |

**Recommended: one command bumps and tags.** Start on an up-to-date `master` with all your changes merged:

```bash
git checkout master && git pull

npm version patch          # 1.0.0 → 1.0.1  bug fixes
npm version minor          # 1.0.1 → 1.1.0  new features
npm version major          # 1.1.0 → 2.0.0  big/breaking changes
# npm version edits package.json, commits "1.1.0" and creates the tag v1.1.0

git push origin master --follow-tags     # pushes the bump commit AND the tag
```

This starts two runs: `✅ master: 1.1.0` (tests only) and `🚀 Release v1.1.0` (tests, release check, deploy).

**Manual alternative.** Same result, step by step:

```bash
git checkout master && git pull
# 1. Bump "version" in package.json (e.g. "1.0.0" → "1.1.0"), then:
git commit -am "Release 1.1.0"
git push origin master
# 2. Tag that commit and push the tag:
git tag -a v1.1.0 -m "v1.1.0: <what changed>"
git push origin v1.1.0
```

**First release after setting this up:** `package.json` says `1.0.0`, so the first release tag is `v1.0.0`:

```bash
git checkout master && git pull
git tag -a v1.0.0 -m "v1.0.0: first release"
git push origin v1.0.0
```

**If a release is rejected or fails:** fix the problem, then release a **new** version (`npm version patch` and push again). To retry the same tag after a temporary failure (e.g. SSH timeout), use **Re-run failed jobs** on that run.

### Deploy without the tests (deploy-only flag)

For a release whose code is already tested (a text change, a hotfix that cannot wait), the pipeline can skip every
test job and only check the tag, build and deploy. Two ways to set the flag:

```bash
# 1. In the release commit's message: the tag's run sees it
npm version patch -m "%s [deploy-only]"
git push origin master --follow-tags

# 2. Redeploying an existing tag by hand (or tick "Deploy only" in Actions → CI/CD → Run workflow)
gh workflow run ci-cd.yml --ref v1.1.0 -f deploy_only=true
```

The release check (🏷️) still runs, and a failed build still stops the deploy. Nothing tests that release: use the
flag only for changes the tests already passed on.

### Redeploy a release

**Actions → CI/CD → Run workflow → Use workflow from: Tags → `v1.1.0`**, or with the GitHub CLI:

```bash
gh workflow run ci-cd.yml --ref v1.1.0
```

Only the **latest** release can be redeployed. To go back to older code, revert it on `master` and release a new version; this prevents accidental rollbacks.

### Useful tag commands

```bash
git tag                                # list local tags
git ls-remote --tags origin            # list tags on GitHub
git show v1.0.0                        # see what a tag points to
git tag -d v1.0.0                      # delete a local tag
git push origin --delete v1.0.0        # delete a tag on GitHub
git checkout v1.0.0                    # look at a release's code (read-only; go back with: git checkout master)
```

### Deploy from your machine

```bash
cp .env.example .env       # once; fill in SSH_*, SSH_KEY_FILE (path to your key), DB_PASSWORD, MIGRATION_TOKEN
npm run deploy             # check, then config, maintenance, rsync, migrations, health check
```

### What ends up on the server

```
public_html/
├── .htaccess                                                        ← / and /{iso2}/ → api/page.php; maintenance window
├── maintenance.php                                                  ← 503 page while a deploy runs (.maintenance exists)
├── asset-manifest.json, assets/, images/, sw.js, manifest.json      ← frontend build
├── adminportal/index.html                                           ← admin portal shell
├── uploads/.htaccess                                                ← deployed; uploads/media/* are written by the admin, never by deploys
└── api/
    ├── .htaccess, index.php, page.php                               ← entry points (API, page)
    ├── src/, routes/, migrations/, templates/, content/             ← unreachable over HTTP
    ├── storage/cache/                                               ← rendered pages (created by PHP)
    └── config/config.php                                            ← written at deploy from secrets
```

rsync sends only files whose content changed and never deletes anything: `public_html` also holds other sites (`talkila/`) and files that are not part of `dist/` (the PDFs). The deploy only deletes the old static `index.html`. Old hashed `assets/*` files pile up harmlessly.

**Live hub.** `server/bin/hub.php` is a small Swoole server (PHP 8.5 CLI with ext-swoole 6.2, which Hostinger's PHP has; one process, no dependencies) that tells waiting pages at once that something changed (dominoes, chess and jamb: the other player's move; the text chat: a new message, or who came or went, over `/api/chat/events`, which is refused with 503 while the hub is down: the page then asks `/api/chat/poll` once a second and tries the stream again every minute; one peer may write 10 messages in 5 seconds). Hostinger's shared hosting opens no ports, not even locally, so the hub listens on a socket file (`public_html/api/storage/hub.sock`, mode 600, for this account only) and PHP is its only client (`server/src/Live/Hub.php`): after a move PHP posts to it (`POST /send?topic=`), and the request each page keeps open (`/api/dominoes/events`) listens to it (`GET /listen?topic=`, server-sent events with a `: ping` every two seconds). Its limits: 500 listeners, 2000-byte messages, topics of `[a-z0-9_-]{1,64}`, 256 KB unsent per connection (a page that stops reading is let go). Hostinger stops background processes of an account after about an hour, so an **hPanel cron** restarts it: hPanel → Advanced → Cron Jobs, type Custom, every field `*` (every minute), command `/bin/bash /home/u383076216/blazing-hub/keepalive.sh`. That file is `scripts/hub-keepalive.sh`: if the hub answers `ok` on `/health` it does nothing (never a second hub); otherwise it stops the old hub process if one is still there, starts `hub.php` and writes a line to `~/blazing-hub/hub.log` (tests: `tests/ci/hub-keepalive.test.sh`). `scripts/start-hub.sh` runs, over SSH, at every deploy (last step of `scripts/deploy.sh`) and every ten minutes from GitHub Actions as a second check (`.github/workflows/hub.yml`, also startable by hand: Actions → Live hub → Run workflow): it copies the hub to `~/blazing-hub/hub.php` and the keepalive to `~/blazing-hub/keepalive.sh` (mode 700), starts the hub if it does not answer on its socket, and starts it again if its code changed. Nothing depends on it: if it is down, PHP logs that once and the open requests watch the room's version file instead (150 ms steps), so moves still arrive at once. Still, a hub that is down is a failure: `/api/health` reports `"hub":"down"`, and the deploy (after the maintenance page is off, so the site stays up) and the scheduled check fail red unless it reports `"hub":"ok"` after the start (`scripts/ci/hub-health.sh`). By hand: `scripts/start-hub.sh` (with the SSH settings in `.env`), or `nohup php hub.php ~/domains/blazingsun.space/public_html/api/storage/hub.sock >> hub.log 2>&1 &` in `~/blazing-hub/`. Every open page holds one PHP process of the hosting plan while it listens. Locally: `docker compose exec php php bin/hub.php storage/hub.sock` (the Docker PHP image has Swoole); the E2E server starts its own, and `server/tests/Unit/HubServerTest.php` starts one on a temporary socket.

**Maintenance mode.** During a deploy the file `public_html/.maintenance` exists and `.htaccess` answers every page with `maintenance.php` (HTTP 503, `Retry-After: 60`); `/api/*` stays reachable for the migrations and health check. If a deploy fails after that point the site **stays** in maintenance, so it's never half-updated: fix the cause and redeploy, or remove the flag over SSH (`rm domains/blazingsun.space/public_html/.maintenance`).

---

## Common tasks

**Add an API endpoint**

1. Write a PHPUnit test first.
2. If it needs data, write a migration in `server/migrations/NNN_name.sql` with the table changes.
3. Add a model method with the SQL (`Connection::select()` / `scalar()` / `execute()`, parameters always bound).
4. Add a controller.
5. Register the route in `server/routes/api.php`.
6. Add a line to `scripts/ci/api-smoke-test.sh`.

**Change the database**

Add a new idempotent migration file; never edit one that's already deployed. Then run `npm run db:migrate` locally, and `npm run test:php`.

**Change or add text**

Content: in `/adminportal`. Page structure: `server/templates/page.php`. A new editable field: add it to `server/src/Content/Definitions.php` and print it in the template (the admin form appears by itself).

**Change colours**

Edit `src/scss/_tokens.scss` only.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm run dev`: visit counter warning `[VisitCounter] could not record visit` | Start Docker (`npm run docker:up`) and run `npm run db:migrate` |
| `http://local.blazingsun.com` shows nginx 404 / old site | Run `npm run build`; nginx serves `dist/` |
| API returns `503 Service unavailable` | `config.php` missing or incomplete: check the secrets, or `docker/php/config.local.php` locally |
| API returns `500` | Read the PHP error log (`npm run docker:logs` locally; hPanel → Error logs in production) |
| `composer test:integration` skips everything | `TEST_DB_*` isn't set. Run it inside Docker (`npm run test:php`) |
| Integration tests can't access `blazingsun_test` | The DB volume predates `docker/mysql/init/`. Run `docker compose down -v` and start again |
| Pushed to `master` but the site didn't change | Expected: `master` only runs tests. Push a release tag; see [Releasing](#releasing-deploying-to-the-live-site) |
| 🏷️ Release check failed | Read its summary; the tag isn't `vX.Y.Z`, doesn't match `package.json`, isn't higher than the last release, or isn't on `master` |
| Deploy: `Migrations failed` / `Health check failed` | Wrong DB secrets, PHP not set to 8.5 in hPanel, or `MIGRATION_TOKEN` mismatch. The step log shows the API's response |
| Deploy times out connecting over SSH | Check that SSH access is enabled in hPanel and the deploy key is added; Hostinger may also be blocking GitHub's servers. Deploy locally with `npm run deploy` |
| Site shows "Updating the site" after a failed deploy | Maintenance stayed on on purpose. Redeploy, or `rm domains/blazingsun.space/public_html/.maintenance` over SSH |
| Smoke test ⚠️ "HTTP 403" | Hostinger's bot check blocked the request; the upload succeeded |
| E2E: "Executable doesn't exist" | `npx playwright install chromium` |
| E2E web server won't start (`Unknown database 'blazingsun_e2e'`) | The DB volume predates the E2E database: create it once with `docker compose exec mysql mysql -uroot -proot -e "CREATE DATABASE blazingsun_e2e; GRANT ALL ON blazingsun_e2e.* TO 'blazingsun'@'%'"` |
| Page shows `Service temporarily unavailable` | `page.php` couldn't render: no `dist/asset-manifest.json` (run `npm run build`) or no database (read the PHP error log) |
| An admin save doesn't show on the site | The service worker serves pages network-first, so a normal reload shows it; if not, check that `api/storage/cache/` is writable by PHP |
| Admin login always says "Not found" | `ADMIN_USERNAME` / `ADMIN_PASSWORD` are not configured |
| Deploy: `ADMIN_PASSWORD must be at least 12 characters` | Set a longer `ADMIN_PASSWORD` secret (or in `.env` for a local deploy) |
| Admin: `Too many failed logins` | 5 wrong passwords from your IP within 15 minutes; wait, or delete the rows in `login_failures` |
| Upload: `413 Request Entity Too Large` | Raise `upload_max_filesize` / `post_max_size` in hPanel (≥ 8M) |
| Stylelint complains about colour notation | `npx stylelint "src/**/*.scss" --fix` |

## Snow page music

`/snow/` plays `public/audio/snow.mp3` on its record player. The file is in the repository and is deployed with the
site; without it the record player hides itself. It is a commercial recording: publishing it needs a licence from its
rights holders.
