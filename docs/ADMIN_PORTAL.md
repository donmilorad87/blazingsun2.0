# Admin portal, CMS, languages and schema

Everything on blazingsun.space is edited at **`/adminportal`**. There is no static `index.html` any more: PHP renders the page from the database for every language and caches it, and every save in the admin updates the site.

1. [Setting up the login](#1-setting-up-the-login)
2. [Using the portal](#2-using-the-portal)
3. [Languages](#3-languages)
4. [Images](#4-images)
5. [Schema graph (JSON-LD)](#5-schema-graph-json-ld)
6. [How it works](#6-how-it-works)
7. [Security](#7-security)
8. [Developer notes](#8-developer-notes)
9. [GDPR](#9-gdpr)

---

## 1. Setting up the login

There is **one admin**. The username and password are **not stored in the database**: they come from the server's config file (`config.php`), which holds only a **hash** of the password, never the password itself.

### Locally (Docker)

The local login comes from `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env` (passed into the PHP container by `docker-compose.yml`). When they are empty, the defaults below apply:

| | |
|---|---|
| URL | http://local.blazingsun.com/adminportal/ (or http://localhost:5173/adminportal/ while `npm run dev` runs) |
| Username | `blazingsun` |
| Password | `blazingsun` |

Steps from scratch:

```bash
npm run build          # builds the site and the admin portal into dist/
npm run docker:up      # nginx + PHP + MySQL
npm run db:migrate     # creates the tables, and seeds the original content (only the first time)
# open http://local.blazingsun.com/adminportal/
```

After changing them in `.env`, run `docker compose up -d php` to apply. Locally there is no minimum length; the deploy requires 12+ characters.

### `.env` (deploying from your machine)

`.env` and `.env.example` list every setting. For the admin portal, fill in:

```dotenv
# Plain password, at least 12 characters: the deploy writes only its hash to the server config.
ADMIN_USERNAME=milorad
ADMIN_PASSWORD='a long password with spaces or $ in single quotes'
# Optional: defaults to https://blazingsun.space
SITE_URL=
```

You type the **plain password**. You do **not** hash it yourself. While deploying, `scripts/write-api-config.sh` turns it into an argon2id hash and writes only that hash into `public_html/api/config/config.php`. The deploy refuses a password shorter than 12 characters. Leave `ADMIN_USERNAME` empty to switch the admin login off.

### Production (GitHub Actions)

In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret | Value |
|---|---|
| `ADMIN_USERNAME` | your login name |
| `ADMIN_PASSWORD` | your password (plain, at least 12 characters) |

The next release deploy (`vX.Y.Z` tag) writes them into the server config. **To change the password**, update the secret and deploy again (or redeploy the current release: Actions → CI/CD → Run workflow on the tag).

Every other secret is listed in the [README](../README.md#github-repository-secrets).

---

## 2. Using the portal

Log in, then pick a screen in the sidebar. Every screen has its own address (`/adminportal/contact/`), so reloading stays on it and Back returns to the screen before.

| Screen | What you edit |
|---|---|
| **Header** | Site name for the dark and the light theme · logo for each theme · icon for each theme (the same icon is the theme switch button **and** the big sun/moon in the home banner) |
| **Home banner** | The title of the home page. Its two buttons lead to the products and the games, which are the site's own pages and are not written here |
| **Terms & privacy** | Title and text of the pages `/terms/` and `/privacy/` (linked from the footer, and from the registration form on `/login/`). Write the text in blocks separated by an empty line: `## ` starts a heading, lines starting with `- ` make a list, `**text**` is bold |
| **Contact** | The box at the end of the home page, under the products and the games: its heading · links (type phone / e-mail / link, the value, optional shown text, an icon character) |
| **Footer** | Name, company, position, country: all optional. Empty, the footer is one line, `© 2015 - {year} {site name}`. A name replaces the site's, a company follows it (`· {company}`), and position and country make a second line (`{position} · {country}`); the year updates by itself |
| **Languages & labels** | Add, edit, delete languages and choose the main one · **Labels**: page title, meta description and screen-reader texts, per language |
| **Schema graph** | A read-only picture of the structured data (JSON-LD) in the page |
| **Users** | Read only: everybody who registered (username, e-mail, activated, date, credits), newest first, with a link to their CV once it is public |

**Contact heading.** The contact box has *before title* (the word next to the little sun), *title* and *description*.

**The home page is a showcase.** Under the banner it lists the products and the games of the site; they are not content. What the home page showed while it was a CV (profile, capabilities, experience, selected work, expanded CV) now belongs to an account's CV (`/settings/cv/`).

**Items.** Each repeatable entry is a card with **↑ / ↓** (move) and **Remove**, plus **+ Add to …** at the end of the list. Nothing changes on the site until you press **Save**: then the order you see becomes the order on the page, removed cards are deleted and new ones are created.

**Formatting.** Text that allows it (home banner title, capability texts) has **I** and **B** buttons: select words and click. *Italic* is the gold accent (`Building <em>digital</em> systems`). No other HTML is accepted.

**Saving and errors.** Save checks everything on the server. Invalid fields turn red with a message under them, and the form switches to the language that has the problem. Nothing is saved until the whole form is valid. When the save works, a "Saved. The site is updated." notice appears and the site shows the change on the next page load.

**Unsaved changes.** If you try to leave or reload with unsaved edits, the browser asks you first.

**Session.** You stay logged in while you work; after 2 hours without activity you have to log in again. **Log out** is at the top right.

---

## 3. Languages

### URLs

| Language | URL |
|---|---|
| The **main** language (English now) | `/` |
| Every other language | `/{iso2}/`, e.g. `/sr/`, `/fr/` |

`/en/` (the main language's own code) redirects to `/`. A code that isn't a language returns 404. The flag menu in the header links to every language's page.

Each page has, for search engines:

- `<html lang="sr">`
- `<link rel="canonical" href="https://blazingsun.space/sr/">`
- `<link rel="alternate" hreflang="…">` for every language, plus `hreflang="x-default"` pointing at the main language

### Translating

Forms show one language at a time: switch with the **language tabs** at the top of the form. A red number on a tab is how many **required** texts are still empty in that language.

An empty translation is not an error: **the page shows the main language's text instead** (the empty input shows that text as a grey placeholder). So you can add a language and translate it bit by bit.

Fields that are the same in every language (links, company names, stat values, images) appear once, in every tab.

### Adding a language

**Languages & labels → Add a language**:

| Field | Example | Notes |
|---|---|---|
| ISO 639-1 code | `de` | two letters; becomes the URL `/de/`; can't be changed later |
| ISO 639-2 code | `deu` | three letters, unique |
| Name | `Deutsch` | in the language itself; shown in the flag menu |
| Flag | an `.svg` file | SVG only; cleaned on upload (see [Images](#4-images)) |

Save, and `/de/` exists immediately (showing the main language's texts until you translate them). Up to 20 languages.

### Main language, editing, deleting

- **Make main**: the language moves to `/` and becomes the fallback for every untranslated text. This is only allowed once **all its required texts are translated**, so the site can never show empty headings. The list shows how many are missing.
- **Edit**: change the ISO 639-2 code, the name or the flag (the ISO 639-1 code stays).
- **Delete**: removes the language **and all its translations** (after a confirmation). The main language can't be deleted; make another language main first.

### Labels

Texts that don't belong to a section, per language: the page **title** (browser tab, search results), the **meta description**, and the screen-reader labels of the main menu, the theme switch and the back-to-top button.

---

## 4. Images

Image fields show the current image, **Upload new image…** and **Choose an uploaded image** (every image uploaded so far). Uploading doesn't change the site until you **Save** the form.

| You upload | What happens |
|---|---|
| PNG, JPEG, WebP | Resized on the server to the same sizes the site already uses (24 – 426 px wide, never enlarged), as WebP plus a PNG fallback. Browsers pick the right size. |
| Animated GIF or animated WebP | Kept exactly as uploaded (resizing would lose the animation). This is how the animated sun works. |
| SVG | Cleaned: scripts, event handlers, external links and CSS that loads anything are removed. |

Limits: 8 MB, 4096 × 4096 pixels. Language flags must be SVG.

The header has four images: a **logo** and an **icon** for each theme. The logo is the small image next to the site name. The icon is used twice: on the theme switch button and as the big sun/moon in the home banner.

On the server, uploads live in `public_html/uploads/media/` (locally `uploads/media/`). Deploys never touch them. If the host's PHP can't write WebP, uploads get PNG only, and `/api/health` shows `"webp": false`.

---

## 5. Schema graph (JSON-LD)

Each page's `<head>` contains structured data for search engines: one `@graph` whose nodes point at each other by `@id`:

```
WebPage ──isPartOf──▶ WebSite ──publisher──▶ ProfessionalService (Blazing Sun)
   │                                             │          ▲
   └──────────────about──────────────▶ Person ◀──founder──┘  │
                                         └──────worksFor──────┘
```

| Node | `@id` | Contents |
|---|---|---|
| **Person** | `https://blazingsun.space/#person` | Unchanged from before: name, job title, description, photo, phone, e-mail, address, LinkedIn/GitHub, `worksFor` → company |
| **ProfessionalService** | `https://blazingsun.space/#company` | The company as a schema.org **LocalBusiness** (ProfessionalService is its subtype for consulting/software businesses): name, logo, phone, e-mail, address, MB and PIB, `founder` → Person |
| **WebSite** | `https://blazingsun.space/#website` | The site, its languages, `publisher` → company |
| **WebPage** | `{page URL}#webpage` | One per language page: title, description, `inLanguage`, `isPartOf` → WebSite, `about` → Person |

The **Schema graph** screen draws these nodes and links and shows the raw JSON. The Person and company data are fixed in `server/src/Page/SchemaGraph.php` (they are not editable in the portal); the page title, description and languages come from the CMS. To check it, paste a page URL into Google's [Rich Results Test](https://search.google.com/test/rich-results) or the [Schema Markup Validator](https://validator.schema.org/).

---

## 6. How it works

```
Visitor ── GET /sr/ ──▶ .htaccess / nginx ──▶ api/page.php
                                              ├─ cached page for "sr"? → send it (no database)
                                              └─ else: load content (ContentRepository) → render templates/page.html.twig (Twig)
                                                       → write the cache → send it

Admin ── POST /api/admin/section ──▶ api/index.php ──▶ login + CSRF check ──▶ validate ──▶ save (one transaction)
                                                                                              └─ clear the page cache
```

- **Content model.** Sections and their fields are defined once in `server/src/Content/Definitions.php`. The API validates against it and the portal builds its forms from it. Every value is one database row: *where* (`section:about`, `item:12`, `header`, `footer`, `labels`), *which field*, *which language* (empty for values that aren't translated).
- **Plain SQL in the models.** Every query is a prepared statement with bound parameters in a model class (`server/src/Models/`); nothing else talks to the database.
- **First deploy.** The migration step creates the tables, then fills the CMS **once** with the original page in English, Serbian and French (`server/content/seed.json`). Later deploys never re-seed, so items you delete stay deleted.
- **Cache.** Rendered pages are files in `api/storage/cache/`. Every admin save deletes them; the next visit renders again (milliseconds). A deploy changes the CSS/JS file names and the year is part of the key, so stale pages are never served.
- **Offline (PWA).** The service worker loads pages from the network first and keeps each language page for offline use, so admin changes show on a normal reload.

---

## 7. Security

| Risk | Protection |
|---|---|
| Password guessing | 5 failed logins per IP in 15 minutes, then blocked (`429`) for 15 minutes. Passwords are compared with argon2id hashes in constant time. |
| Stolen password from the server | Only the hash is on the server; the plain password exists only in your GitHub secret / `.env`. |
| Session hijacking | Cookie is `HttpOnly`, `SameSite=Strict`, `Secure` over HTTPS and only sent to `/api/admin`; a new session id at login; 2-hour idle timeout. |
| Forged requests from other sites (CSRF) | Every change needs the `X-CSRF-Token` that only the logged-in portal knows. |
| Script injection through content | All text is HTML-escaped; only `<em>`/`<b>` are restored. Links must be `https://`, `http://`, `mailto:`, `tel:` or `#section`. |
| Malicious uploads | Type checked from the file's content; images re-encoded; SVGs cleaned; `/uploads/` never executes code and is served with a `sandbox` CSP. |
| Search engines indexing the portal | `noindex, nofollow` meta tag and `X-Robots-Tag` header. |

---

## 8. Developer notes

- **Add an editable field**: add it to `Definitions.php` and print it in `server/templates/page.php`. The form field appears by itself.
- **Tests**: `npm run test:e2e` runs the public page tests (desktop + mobile) and then the admin tests (`tests/e2e/admin/`), which log in as `e2e-admin` / `e2e-password` against a throwaway database (`blazingsun_e2e`). PHP: `npm run test:php`.
- **Local page while developing**: with `npm run dev` running, the PHP-rendered page loads the CSS/JS from Vite (hot reload) through `server/storage/hot`.
- **Reset local content** to the original: `docker compose exec mysql mysql -uroot -proot blazingsun -e "SET FOREIGN_KEY_CHECKS=0; TRUNCATE site_meta; TRUNCATE content_values; TRUNCATE items; TRUNCATE languages; TRUNCATE media;"`, then `npm run db:migrate`.

---

## 9. GDPR

The site follows the GDPR module specification shared with the WordPress theme and the Laravel package (one spec, three independent implementations, the WordPress theme's banner design). The code: `server/src/Gdpr/` (rules and services), `server/src/Models/Gdpr*.php` (SQL), `server/src/Controllers/GdprController.php` (visitors and accounts), `server/src/Controllers/Admin/GdprAdminController.php` (this portal), `server/templates/gdpr/` and `server/templates/emails/gdpr/`, `src/js/gdpr/` (the banner), `src/account/PrivacyApp.js` and `GuestRequestApp.js`, `src/admin/gdpr/`. Tables: migration `010_create_gdpr.sql`.

### What visitors and accounts get

| Where | What |
|---|---|
| Every page | The cookie banner (**Options / Reject all / Accept all**, equally prominent), the options dialog (a switch per category, a "?" panel per category with a switch per service) and, after the first choice, a cookie button at the bottom left that opens it again. Opt-in by default: nothing optional runs before a choice. Every choice is logged on the server as proof (anonymised IP, consent id and time signed by the server; a cookie older than its lifetime counts as no choice). If the choice cannot be recorded, a refusal still applies to the page, but a grant does not: the banner stays open with a short error |
| `/privacy/` | Under the policy text: a link to the privacy request form and the cookie declaration (every category, service and cookie) with **Change your cookie choices** |
| `/privacy-request/` | A visitor's request (access, copy, correction, erasure, restriction, objection, other), confirmed by an e-mailed link (48 hours, single use) |
| `/settings/privacy/` | The logged-in account's data (as text), its profile fields (full name, phone, address, info, marketing opt-in), **Download my data** (ZIP: JSON + a readable HTML page), its cookie choices, consent history and accepted policy versions, its requests, and **Delete my account** (password + confirmation) |
| `/register/` | Required: the terms and privacy policy (current versions) and the minimum age. Optional, unticked: the marketing opt-in. All stored |
| After login | When a policy version that asks everybody again was published, a blocking notice until it is accepted |

The banner's texts are labels like the others: **GDPR: Cookie banner** shows them per language (an empty text is the English one).

### The GDPR screens

| Screen | What you do there |
|---|---|
| **Dashboard** | Open, overdue and soon-due requests; breaches inside their 72 hours; the last retention run; warnings (no privacy policy text, no controller or DPO contact, opt-out mode) |
| **Requests** | Filter by status, type, overdue. A request's timeline; start, note, extend (reason, at most 60 days, never past 90 days from receipt: the subject is e-mailed), export the subject's data (ZIP), erase the subject's account, complete or reject (the answer is e-mailed) |
| **Consent log** | Search by consent id, account or e-mail, dates; the stored proof; CSV export (formula-safe) |
| **Cookie banner** | Categories and services (name, provider, purpose, duration, cookie names with `prefix*`, URL fragments to block, a script snippet), the banner's place, its texts |
| **Compliance** | Opt-in/opt-out, Global Privacy Control, Google Consent Mode v2, blocking other sites' scripts, frames, media, embeds and objects, what happens if the blocker fails (off by default: other sites' scripts and frames stay held back; on: the page is served unblocked), cookie lifetime (at most 30 days per month consent records are kept), minimum age, **Ask every visitor again** |
| **Policies** | Versions of the privacy policy, terms and cookie policy; a new version can ask every account to accept it again (and every visitor about cookies) |
| **Processing register** | The records of processing activities (Art. 30), seeded with the site's own; CSV export |
| **Breaches** | Breaches with the 72-hour countdown, risk, the authority's and the people's notification dates (a reason is required when late; a high risk needs the people told before closing), and the "notify subjects" e-mail |
| **Contacts** | Controller, data protection officer, supervisory authority, the addresses that get new and overdue requests |
| **Retention** | How long consent records (at least as long as the cookie lifetime: months × 30 ≥ days) and closed requests are kept, inactive accounts (off by default), **Run now** and the last run |

Changing the banner's categories or services asks every visitor again (the consent version goes up).

The consent endpoint and the privacy request form are rate-limited per IP address; an IPv6 /64 counts as one address.

### The daily task (cron)

`server/bin/gdpr-retention.php` (deployed as `public_html/api/bin/gdpr-retention.php`) deletes consent records and closed requests past their retention, unconfirmed guest requests after 7 days, warns and then erases inactive accounts when that is switched on (an erased account's consent records stay, anonymised), and e-mails a digest of overdue requests and of breaches whose 72 hours end within a day. Run it once a day:

```bash
# Hostinger: hPanel → Advanced → Cron Jobs, or crontab -e on a server
15 3 * * * php /home/USER/public_html/api/bin/gdpr-retention.php
# Locally (Docker)
docker compose exec php php bin/gdpr-retention.php
```

It prints what it did as JSON; the Retention screen shows the same summary and has **Run now**. A warning e-mail that cannot be sent does not stop the run: the account is not marked as warned (so it is not erased yet) and the next run tries again. Its log lines name accounts by id only, never an e-mail address or an SQL error's text.

