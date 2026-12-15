# Slot 0 (2020)

A five-reel slot machine in plain JavaScript modules and canvas, with a small PHP backend (`controller.php`) that
spins the reels and works out the winnings. Kept as it was and served at `/legacy/slot-machine/` (`/slotm/`, the address it always had, leads there). It
has no database and shares nothing with the rest of the site.

## What was changed in 2026

- `index.html`: the logo's link and picture no longer name the domain (`/` and `/legacy/slot-machine/assets/img/blazingsun.gif`),
  so they also work on a local copy. The logo leads to the new Blazing Sun, as it led to the site's home page then,
  and so does a "Return to Blazing Sun" button next to it.
- `controller.php`: it was written for PHP 7. On a line without a win PHP 7 only warned; PHP 8 stops the script.
  Two small functions at the top (marked `2026:`) do what PHP 7 did.

Everything else is the 2020 code.
