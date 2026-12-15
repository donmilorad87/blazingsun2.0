---
name: blazing-sun-design
description: The Blazing Sun site's design system - glass panels, theme tokens (dark "White Moon" / light "Blazing Sun"), typography, buttons, forms, tables, layout, and how a new page is added. Use before building or restyling any page, component or app screen of the Blazing Sun site (src/scss, src/account, src/chat, src/bingo, game pages, server/templates/page.html.twig), or when asked to make something "follow the Blazing Sun design".
---

# Blazing Sun design

One look for the whole site: **transparent glass over a living sky**. A page is the site's header, a `<main>`, and
the footer; the sky (stars, clouds, the fixed sun/moon orb) is behind everything. Content sits in glass panels.

The source of truth is the code. Read these before designing; never copy values out of this file into new CSS:

| What | Where |
|---|---|
| Tokens (colours, fonts, glass, buttons, breakpoints), both themes | `src/scss/_tokens.scss` |
| The glass surface and its mixins | `src/scss/_glass.scss` |
| App pages: panels, forms, buttons, status line | `src/scss/chat.scss` |
| Account pages: profile, wallet, tables, errors | `src/scss/account.scss` |
| A reference page built only from these | `src/account/WalletApp.js` |

## Rules

1. **Tokens only.** Every colour, font, shadow and blur is a `var(--…)` from `_tokens.scss`. No hex or `rgb()` in
   component styles. A value that is missing becomes a new token, defined for **both** `:root` and `:root.light`.
2. **Two themes, always.** Dark ("White Moon") is the default; `html.light` ("Blazing Sun") only overrides token
   values. Never write `.light .component { … }`: change the token. Check both themes before calling it done.
3. **One glass.** Surfaces use `@include glass` (`--glass-bg`, `--glass-border`, `--glass-shadow`, `--glass-blur`).
   No opaque cards, no second kind of surface, no extra borders or drop shadows of your own.
4. **Reuse the classes that exist** before writing any: `.chat` (the page column), `.chat__panel` (a section),
   `.chat__form` (labels above inputs), `.chat__button` (+ `--primary` yellow, `--danger` red, `--success` green, `--info` blue), `.chat__actions` (a row of
   buttons), `.chat__status` (the one line of feedback). New styles go in the page's own block (BEM:
   `.account__table`), in its own stylesheet, with `@use "tokens" as *;`.
5. **The site is around every page.** A page is rendered by `server/templates/page.html.twig` with the header and
   footer. No iframes and no documents with their own design for site pages. (The exceptions are deliberate: the
   slot machine and the roulette are whole documents of the product "Blazing Sun in Space", `templates/space`.)

## Tokens in short

- **Text:** `--text` (headings, values), `--copy` (paragraphs, table cells), `--muted` (labels, table headers),
  `--lead` (intros).
- **Accents:** `--gold` (positive, status, highlighted numbers, links), `--pink` (negative, danger, failures),
  `--account-error` (a form field's error).
- **Lines:** `--glass-border` for every hairline: panel edges, table rows, inputs.
- **Controls:** `--control-bg` (inputs), `--btn-primary-bg` / `--btn-primary-text` / `--btn-primary-shadow`
  (the one golden call to action), `--btn-hover-border`.
- **Fonts:** `--font-sans` (Inter: everything), `--font-serif` (Instrument Serif: page titles and big display
  numbers, weight 400, `clamp()` sizes), `--font-mono` (JetBrains Mono: code, tags).
- **Motion:** `--ease-out`; honour `prefers-reduced-motion`.
- **Breakpoints (SCSS):** `$breakpoint-phone` 650px, `$breakpoint-orb` 700px, `$breakpoint-tablet` 850px.

## Shapes and sizes

- Radius: panels 20–22px, inputs 12px, inner boxes 14px, buttons and chips fully round (`999px`).
- Gaps: 18px between panels, 14px inside a panel, 10px between buttons.
- Panel padding: `clamp(16px, 4vw, 28px)`.
- Every control is at least 44px high; inputs are 16px text (`1rem`) so iOS does not zoom.
- Weights: buttons 750, labels 600, body 400.

## Components

- **Page column:** `<main class="wrap chat">`: a grid, `max-width: 860px`, that keeps the footer at the bottom.
- **Panel:** `<section class="chat__panel" aria-labelledby="…">` with an `<h2>`. Panels stack; side by side only
  from `$breakpoint-tablet + 1`.
- **Buttons:** every button has the tweed weave (`--button-pattern`) over a see-through colour: `.chat__button` is glass, `--danger` red (remove), `--success` green, `--info` blue; **one** `.chat__button--primary` (golden) per decision. Links that act as
  buttons take the same class. Destructive: `--danger`.
- **Forms:** `.chat__form`, each `<label>` wrapping its input; errors in a `<p class="account__error">` tied with
  `aria-describedby` (see `ValidatedForm.js`).
- **Feedback:** one `<p class="chat__status" role="status" aria-live="polite">` at the top of the app. Its height is
  reserved, so a message never moves the page. No toasts, no alerts.
- **Tables:** `.account__table` inside `.account__scroll` (a wide table scrolls in its panel; the page never
  scrolls sideways). Amounts: `.account__amount--credit` (gold) / `--debit` (pink), with a real sign (+ / −).
- **Home page cards:** `.panel` (`_glass.scss`): the glass with no drawn edge; hovered, it does not move: only a soft
  light follows the cursor. For marketing sections, not for app screens.

## Behaviour that is part of the design

- **Nothing jumps.** Reserve the room of anything that arrives later (status line, images with `width`/`height`,
  video tiles with `aspect-ratio`). CLS stays under 0.1.
- **Mobile first.** Flex and grid, `min()`/`clamp()`, no fixed widths. Buttons wrap (`flex-wrap`).
- **Accessible.** Semantic elements (`section`, `nav`, `table` with `<th scope>`), labels on every control,
  `aria-live` for changes, visible `:focus-visible` (2px `--gold` outline), WCAG AA contrast in both themes,
  `[hidden]` for hiding (it is enforced globally in `_base.scss`).
- **Safe markup.** An app's template is a static string; every value from the user or the server is set with
  `textContent`, never interpolated into HTML.

## Adding a page

1. Route: add the slug to the page regex in **five** places: `docker/nginx/default.conf`, `public/.htaccess`,
   `vite.config.js` (dev proxy), `server/dev-router.php`, `server/src/Page/PageController.php`
   (a renamed page keeps its old address as a redirect in `server/public/page.php`; restart the nginx container: its config is a single-file mount).
2. `PageController::APPS`: slug => the Vite entry that starts it.
3. `server/templates/page.html.twig`: the page in the `apps` map (label, title, intro) and its `data-…` hook on
   `<main>`.
4. The app: a vanilla ES6 class mounted with `Page.mount( selector, … )` (pages change without a reload,
   `src/js/Page.js`), with a `#guard` around every action that writes errors to the status line and sends a 401 to
   `/login/?next=…`.
5. Tests: `server/tests/Unit/PageControllerTest.php` for the page, a Playwright spec in `tests/e2e/` for the flow.

## Before calling it done

- Both themes, a 390px phone and a desktop: no sideways scroll, nothing cramped, the footer at the bottom.
- `npx stylelint "src/**/*.scss"`, `npx eslint .`, `npm test`, `npm run test:php`, `npm run build`.
