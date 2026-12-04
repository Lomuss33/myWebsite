# First-load cover

Feature ID: `first-load-cover`. Search names: preloader, loading animation, loading screen, splash, intro animation, Pac-Man logo, iris reveal, second loading screen.
Purpose and route: on a fresh page load, the logo animation hides the first page while it is prepared, then reveals that page already finished. Any route can be first, including `#about` (Home) and direct section links.
Verified: 2026-12-04 against the owners below. Checked with production-build Chromium (system Chrome) timeline probes: cold, warm, about 6 Mbps throttled, 390 px mobile throttled, reduced motion, `#contact`, `#my-software`, and all images failing. Also checked with the CI smoke and Grain of Salt specs. Firefox and WebKit were not checked.

## Accepted behavior

- The first section mounts under the cover immediately, with no section transition. Navigation does not wait for the cover; it must never return to "reveal first, then load".
- The cover lifts when the page is presentable. The section's real content must be mounted with no `.section-loading-placeholder`, fonts must be settled (at most 2.5 s), and images in view must be loaded and decoded or have failed. Below-the-fold images stay lazy.
- Images hidden with `visibility: hidden` (the image cache) and images marked `data-preloader-optional` (stacked Home portrait back cards) are not waited on. Use the attribute for any in-view image that is covered by another.
- The cover shows for at least 1.4 s (0.3 s with reduced motion) so the logo entrance never flashes. It shows for at most 8 s, so a hung resource never traps visitors.
- While it is up, the cover takes pointer input and the content is `aria-busy`. Exit: a soft-edged iris opens from the centre while the logo shrinks away, taking about 0.75 s. Without registered custom properties it uses a plain fade; with reduced motion it uses a 0.2 s fade and no sway.
- `body-theme` is added when the reveal starts. The [startup guide](startup-guide.md) keys off that class, so it still appears only after the reveal.

## Ownership and dependencies

| Owner link | Role / when to read it |
|---|---|
| [Preloader.jsx](../../src/components/loaders/Preloader.jsx) | Cover state, minimum/maximum display, exit timing, `body-theme` |
| [initialPageReadiness.js](../../src/components/loaders/initialPageReadiness.js) | What "page ready" means: section, fonts, visible images |
| [Preloader.scss](../../src/components/loaders/Preloader.scss) | Artwork, input blocking, iris/fade exit, reduced motion |
| [NavigationProvider.jsx](../../src/providers/NavigationProvider.jsx) | Seeds the first section immediately without a transition |
| [ArticleFeature.jsx](../../src/components/articles/ArticleFeature.jsx) | Home portrait stack: front card `high` priority, back cards optional and `low` priority |
| [settings.json](../../public/data/settings.json) | `preloaderSettings` (enabled, title, logo offset); `stayOnThePreloaderScreen` developer flag |

## Focused verification

- On a cold production load, check timing in the page: the section reaches `section-shown` with `.section-content-page-ready` before `.preloader-window-hidden` appears, and no `.section-loading-placeholder` exists afterwards.
- With network throttling, the reveal should wait for the visible portrait, not run to the 8 s limit. If it does, find which in-view image is pending.
- Block all images: the cover still lifts promptly, and error fallbacks are visible.
- Check reduced motion, mobile at 390 px, and a direct `#contact` link.
- Run `tests/deploy-smoke.spec.js` and `npm run test:startup-guide`.
