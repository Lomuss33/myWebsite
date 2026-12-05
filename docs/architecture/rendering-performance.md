# Rendering performance

Search names: FPS, canvas rollers, touch swipe, frame rate, lag, stutter, jank, slow scrolling, layers, compositor, layerize, style recalc, off-screen animation.

Verified: 2026-12-04 and 2026-12-05 in headless Chrome on the maintainer's Linux PC, using hardware raster (AMD RX 9070 XT over Vulkan) with 4× CPU throttling and with software raster. Desktop 1279×799 and phone-sized 390×844 layouts were checked. Physical phones, Safari and Firefox are unmeasured.

## Rules

- **Keep composited layers rare.** Every element with `will-change`, a 3D transform, or a 3D-transformed pseudo-element becomes its own layer. Chrome re-layerizes all of them whenever any part of the page repaints, which happens every frame while the garden or an SVG animation is running. Home once had 1,693 layers, and that alone held it near 15 FPS.
  - Do not give per-letter or per-word elements a permanent `will-change` or `translate3d`. [PretextInteractiveText](../../src/components/generic/PretextInteractiveText.jsx) gives resting letters no transform and moving letters a 2D one.
  - Paint a 3D face on the element itself rather than on a coplanar `::after` ([HomeDecorationBand.scss](../../src/components/sections/decorations/home/HomeDecorationBand.scss)).
  - Draw wireframe 3D on a canvas. Home's top roller band projects its former CSS transform chain onto one 2D canvas ([topRollerCanvas.js](../../src/components/sections/decorations/home/topRollerCanvas.js)), replacing about 220 face layers. Keep per-frame canvas code allocation-free: in-place matrices, and culling of geometry outside the canvas. A first version built `DOMMatrix` objects per face and projected every off-canvas strip line, which cost more script time than the layers had saved.
  - Home bands use `content-visibility: auto`, so off-screen roller scenes are neither painted nor layerized. Their box and background still render, and the browser restores their contents ahead of the viewport.
- **Animate the fewest elements that achieve the look.** SVG `stroke-dashoffset` animations run on the main thread and restyle their element (and a `<use>` shadow tree) every frame. Making the property inherited from a shared parent does not help, because every child is still restyled. Home's travelling highlights therefore use one multi-copy path per strand, not one element per tile ([decorative bands](decorative-bands.md)).
- **Stop per-frame loops that nobody can see.** Continuous `requestAnimationFrame` work must pause off screen with an `IntersectionObserver`, and resume from the same state. Single frames needed for layout, such as height syncing and resize, still run. [FallingWords](../../src/components/generic/FallingWords.jsx) pauses only after its initial fall has had time to land (`OFFSCREEN_PAUSE_AFTER_MS`), so visitors who scroll down later still find the landed pile. The [manuscript](../../src/components/generic/illustratedManuscript/createIllustratedManuscript.js) stops its patrol loop below the fold. The garden skips flowers and specks outside its crop.
- **Skip writes that change nothing.** FallingWords only rewrites a word's transform when it moved by at least 0.01px or rotated by at least 0.0002rad. The resting pile creeps by invisible amounts every frame, which otherwise restyled all 147 words.

## Measuring

Build and serve production (`npm run build`, then `npm run preview`), then run `npm run perf:fps`. Options: `--url=`, `--layout=mobile`, `--throttle=` (default 4), `--gpu`, and `--pages=Work,Writing` or `--pages=none`. Set `PLAYWRIGHT_EXECUTABLE_PATH` to use an installed Chrome. [fps-check.js](../../npm/fps-check.js) prints one line per scenario. The scenarios are Home with the guide shown, Home idle and scrolling with the guide dismissed, then each page's click, idle and scroll, and finally the click back to Home.

- Long-animation-frame (`loaf`) time near 0 with low FPS means the cost is rendering (style, paint, layerize, raster), not scripts. Isolate it by hiding one candidate at a time, or by counting layers with the DevTools Layers panel (`LayerTree` over CDP).
- `input` is the slowest input-to-next-paint duration (Event Timing). The heavy part of a page switch usually comes after that first paint.
- Background load moves absolute numbers by 20–30%. Compare two builds served side by side, alternating runs in the same session, rather than against an earlier session's figures.

## Results (2026-12-04)

Desktop, hardware raster, 4× CPU throttling. The table compares the same session's builds before and after the changes above, on an otherwise busy machine. Unthrottled hardware-raster desktop runs reach the 60 FPS cap on these pages.

| Scenario | Before | After |
|---|---|---|
| Home idle, guide dismissed | 13–15 | 40–59 |
| Home idle, guide shown | 13 | 37–45 |
| Home scrolling | 15 | 42–53 |
| Writing idle | 21 | 46–51 (fresh load) |

Top roller band on canvas (2026-12-05, desktop, hardware raster, 4× throttling, Home idle with the guide dismissed, three interleaved runs): composited layers fell from 294 to 74. Main-thread task time over 3s fell from about 2.5s to 1.8s, as style recalculation fell from about 470ms to 200ms and layout slightly; drawing adds about 0.4s of script. Both builds held 58–60 FPS in that run.

Phone layout (390×844 at 3× density, 4× throttling): with hardware raster, Home idle and scrolling hold 59–60 FPS, including CDP touch swipes. The earlier 42 FPS swipe figure came from software raster. There both the old and new builds paint-bound at the same rate: about 45 FPS idle and 29 FPS while scrolling, with no long animation frames. That is the cost of CPU-rasterizing a 1170×2532 surface, which phones do on the GPU. No page has non-passive touch or wheel listeners. Physical phones remain unmeasured.

## Known remaining costs

- **Page switches:** clicks reach the next paint in about 50–100ms at 4× throttling. The new page then mounts during the slide transition, with 300–800ms of rendering work, so the transition drops frames. Writing and returning to Home are the heaviest. Deferring the mount until after the transition belongs to [LayoutSlideshow](../../src/components/layout/LayoutSlideshow.jsx).
- **Home's bottom roller band** is still CSS 3D (opaque faces hide each other, which a flat canvas fill cannot). It is only on screen at the end of Home, and `content-visibility` skips it elsewhere.
- **Writing right after navigation** runs the falling-word drop simulation, about 26–29 FPS at 4× throttling, until the words land.
