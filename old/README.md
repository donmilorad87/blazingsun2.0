# Blazing Sun Old (2019)

The original Blazing Sun (2019–2020), kept as it was: a single-page app in plain JavaScript (`script.js`, `style.css`)
with its own PHP backend (`controller.php`, `core/`): registration with e-mail activation, login, and the Bingo game.
This is the finished version as it ran on the server (the first beta is at
<https://github.com/donmilorad87/blazingsun/tree/dev>).

It is served at `/old/` and shares nothing with the rest of the site except the database server, the mail account
and the config file that holds their logins. Its tables are its own (`korisnik`, `stranica`).

## What was changed in 2026 to run it under /old/

Every change is marked with a `2026:` comment.

- `script.js`: the hard-coded `https://blazingsun.space/` addresses and the leading `/` of the path became `/old/`
  (two variables at the top of the file).
- `index.html`, `404.html`: the stylesheet is loaded from this folder (`style.css`) instead of from the domain root.
- `script.js` (end of the file): a "Novi Blazing Sun" button in the menu, and the logo, lead back to the new site's
  home page. In 2019 the logo opened this project's own home page (`/old/naslovna`), which still opens at `/old/`.
- `script.js` (top): when the project is shown inside the new site's frame, its pages replace the history entry
  instead of adding one, and the logo and the button tell the new site to show its home page without a page load.
- `controller.php`: the same address in two answers and in the activation link; the activation e-mail is
  sent through the site's mail account instead of PHP's `mail()`.
- `core/config/configs.php`: the database login is read from the site's config file instead of being written in
  the file. PHP notices are kept out of the JSON answers.
- `.htaccess`: new (routes the app's addresses to `index.html`, closes `core/`). The 2019 one forced HTTPS and
  allowed every origin.
- Not copied: the SQL error logs, the 2019 database password, the unused PHPMailer classes, and everything else
  that sat in the server folder but is not part of this project.
- The tables are created by `server/migrations/005_create_old_blazing_sun.sql` (the 2019 repository has no schema;
  it is rebuilt from the queries).

Everything else, including the design, the texts and how accounts and passwords are handled, is the 2019 code.
