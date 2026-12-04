# First-load cover

Feature ID: `first-load-cover`. Search names: preloader, loading animation, loading screen, splash, intro animation, Pac-Man logo, conveyor belt, belt zoom, fly into the belt, glare, second loading screen.
Purpose and route: on a fresh page load, the logo animation hides the first page while it is prepared, then reveals that page already finished. Any route can be first, including `#about` (Home) and direct section links.
Verified: 2026-12-04 against the owners below. Smoothness re-checked the same day with Chrome screencast frames and long-task and frame timing. The entrance stays ordered through the Home-mount tasks, arming lands after the worker drop, and the exit has no main-thread task, at 1366 px and 390 px. Judge smoothness on a production build: the Vite dev server runs unbundled development React and stutters where production does not. Checked with production-build Chromium (system Chrome) timeline probes: cold, warm, about 6 Mbps throttled, 390 px mobile throttled, reduced motion, `#contact`, `#my-software`, and all images failing. Also checked with the CI smoke and Grain of Salt specs. Firefox and WebKit were not checked.

## Accepted behavior

- The first section mounts under the cover immediately, with no section transition. Navigation does not wait for the cover; it must never return to "reveal first, then load".
- The cover lifts when the page is presentable. The section's real content must be mounted with no `.section-loading-placeholder`, fonts must be settled (at most 2.5 s), and images in view must be loaded and decoded or have failed. Below-the-fold images stay lazy.
- Images hidden with `visibility: hidden` (the image cache) and images marked `data-preloader-optional` (stacked Home portrait back cards) are not waited on. Use the attribute for any in-view image that is covered by another.
- The cover shows for at least 2 s, including on cached loads and with reduced motion, and for at most 8 s, so a hung resource never traps visitors.
- Smoothness rule: everything visitors watch on the cover animates only `transform`/`opacity`, so it runs on the compositor while Home mounts underneath (about 100 ms main-thread tasks). The entrance is pure CSS from the first paint, with no JS timers: the title fades up into reserved space, the belt rises, and the worker drops onto the belt and then rocks. The worker falls already leaning 4° (held by the sway's backwards fill), lands at 0.8 s with a squash from the feet, and the rock starts from that lean at rest at the same moment, like a pendulum released at its turning point. The rock is a sine-like ±4° alternate on the outer element; the drop runs on the inner logo, so each element has one transform animation. The belt stripes move by transform, exactly four stripe periods per loop.
- While it is up, the cover takes pointer input and the content is `aria-busy`. The page underneath lays out and loads but stays `visibility: hidden` (unpainted) until the exit is armed. The exit is armed once the page is ready, but never before 1.15 s, so the heavy first paint of the page lands after the worker has landed. Arming makes the page paint and applies `body-theme`, so the exit's first frame is a single class change.
- Decorative page motion (the buffer garden canvas, the text typer and the guide's ambient motion) waits for `body-app-revealed` (`src/hooks/appReveal.js`), so it never competes with the exit. Home's articles are preloaded and rendered synchronously, so a late lazy load cannot remount content or show a Suspense placeholder.
- The exit takes about 1.4 s: we fly into the middle of the conveyor belt. The title and worker step away (240 ms). The belt then zooms about 56× around the centre of its track (940 ms) while a yellow bloom around the track and a warm glare inside it brighten, until the stripes and the yellow balls rolling through are larger than the screen. Inside the belt, the whole cover fades onto the page (400 ms). The zoom keyframes are eased in log space, so the flight accelerates and then lands softly. Each element runs at most one animation per property, so Chrome keeps all of it composited. Earlier exits (a cut line and splitting doors) were replaced; shading bands on doors read as "the background moving down". With reduced motion, the exit is a 0.24 s fade and the entrance a plain fade-in.
- The cover follows the saved theme from the very first paint. An inline script in `index.html` applies `data-theme` and the background before any CSS or JS loads, and `ThemeProvider` takes over later. The light cover is paper-light (`#f4f7fb`) with dark ink and belt, and a deeper amber glare with a restrained bloom. The cover therefore fades light-on-light onto the white guide veil, never through a dark-to-white flash.
- On Home, the [startup guide](startup-guide.md) starts as soon as the exit is armed, under the still cover. It appears instantly, with its spotlight at rest and its veil fully opaque, so the cover fades onto it. When the cover is fully gone, `body-app-revealed` is added and the veil eases to its normal strength over 3 s. Input while the cover is up is ignored, so it cannot cancel the guide; after the reveal, dismissal works as usual.

## Ownership and dependencies

| Owner link | Role / when to read it |
|---|---|
| [Preloader.jsx](../../src/components/loaders/Preloader.jsx) | Cover state, minimum/maximum display, armed exit (never before 1.15 s), `body-theme` and `body-app-revealed` |
| [initialPageReadiness.js](../../src/components/loaders/initialPageReadiness.js) | What "page ready" means: section, fonts, visible images |
| [Preloader.scss](../../src/components/loaders/Preloader.scss) | Artwork, input blocking, worker drop and rock, belt-zoom exit (keep in sync with `EXIT_TIME_MS`), reduced motion |
| [NavigationProvider.jsx](../../src/providers/NavigationProvider.jsx) | Seeds the first section immediately without a transition |
| [PacMan.scss](../../src/components/widgets/PacMan.scss) | Conveyor belt artwork; stripes and loops must stay transform-only |
| [ArticleFeature.jsx](../../src/components/articles/ArticleFeature.jsx) | Home portrait stack: front card `high` priority, back cards optional and `low` priority |
| [index.html](../../index.html) | Pre-paint theme script and background for both palettes |
| [settings.json](../../public/data/settings.json) | `preloaderSettings` (enabled, title, logo offset); `stayOnThePreloaderScreen` developer flag |

## Focused verification

- On a cold production load, check timing in the page: the section reaches `section-shown` with `.section-content-page-ready` before `.preloader-window-hidden` appears, and no `.section-loading-placeholder` exists afterwards.
- With network throttling, the reveal should wait for the visible portrait, not run to the 8 s limit. If it does, find which in-view image is pending.
- Block all images: the cover still lifts promptly, and error fallbacks are visible.
- Check reduced motion, mobile at 390 px, and a direct `#contact` link.
- Record the load with a screencast. The zoom, glare, fade and guide should flow without a held frame. The cover must fade onto an opaque guide veil that reaches its normal strength about 3 s after `body-app-revealed`, and moving the mouse afterwards must dismiss it.
- Run `tests/first-load-cover.spec.js`. It checks a finished page at the exit, the 2 s minimum, input blocking, and the guide in place before the exit starts, on desktop, on mobile and with a direct link. Also run `tests/deploy-smoke.spec.js` and `npm run test:startup-guide`, which has 4 first-load checks.
- Load with `storage-preferences.preferredTheme` set to `light`. The first frame should already be light, with no dark flash during the zoom or fade.
