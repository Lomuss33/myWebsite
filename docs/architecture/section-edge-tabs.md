# Section edge tabs

Feature ID: `section-edge-tabs`. Search names: previous/next section buttons, adjacent page buttons, slideshow arrows, side arrows, edge arrows, jump page, arrow keys.
Purpose and route: on desktop layouts, two tabs at the page's side edges move to the previous/next section in navigation order (wrapping around). The Left/Right arrow keys do the same. Mobile hides them and uses its own navigation.
Verified: 2026-12-04 against the owners below in production-build Chromium (system Chrome) at 1168×730, 1366×768 and 1920×1080 (dark), with earlier checks at 1024×700, 2560×1080 and the light theme. Firefox and WebKit were not checked.

## Accepted behavior

- Placement keeps them maximally out of the way. When the gutter beside the page can hold the open 30px tab plus 4px gaps, the tab hangs just outside the page edge ("outside") and never covers the page. Otherwise it hugs the boundary the page meets, the sidebar on the left or the screen edge on the right ("edge"), clear of the scrollbar. Tabs never leave the viewport or cover the sidebar. They are vertically centred on the visible part of the page and re-measured on resize, sidebar changes, section switches and font loading.
- Rest: only a thin 5px sliver shows, on the side touching the page edge (outside) or the boundary (edge). Its chevron and accent are hidden.
- Hover/keyboard focus: the sliver opens into the full tab, which glows, and the chevron nudges, and a card slides out towards the page. The card shows the destination's navigation icon, the localized "Previous"/"Next" with the destination's position (for example `2/8`), and its name (the arrow keys are announced via `aria-keyshortcuts`, not drawn). Hovering or focusing also preloads the destination's article code, so the jump starts at once.
- Arrow keys: Left/Right (without modifiers, outside editable fields, with no overlay open) navigate and pulse the matching tab with a press and an outward ring, so the shortcut teaches the control. The pulse stays visible although navigation briefly disables the tabs.
- Tabs are disabled during a section transition and while an overlay (gallery, video, dialogs, spinner) is open.
- Accessibility: `aria-label` is "Previous: Contact"-style and `aria-keyshortcuts` names the arrow key. The card is decorative (`aria-hidden`); a visible focus outline marks keyboard focus.
- Motion is transform/opacity, except the small tab's width when it opens. Reduced motion keeps short fades, with no nudge or press.

## Ownership and dependencies

| Owner link | Role / when to read it |
|---|---|
| [LayoutSlideshow.jsx](../../src/components/layout/LayoutSlideshow.jsx) | `useAdjacentControlGeometry` (placement math; keep its width constants in sync with the SCSS), `AdjacentSectionButton`, arrow keys and pulse, hover preload |
| [LayoutSlideshow.scss](../../src/components/layout/LayoutSlideshow.scss) | Sliver, tab, card, outside/edge anchoring, pulse and reduced motion; colours come from theme tokens |
| [strings.json](../../public/data/strings.json) | `adjacent_previous` / `adjacent_next` in en/de/hr/tr |
| [SectionBody.jsx](../../src/components/sections/SectionBody.jsx) | `preloadSectionArticles`, used on hover/focus |

## Focused verification

- Run `tests/section-edge-tabs.spec.js`: on-screen placement beside the sidebar (edge at 1366×768; outside the page at 1920×1080), the hover card and its position, click navigation, and the arrow-key pulse.
- `tests/deploy-smoke.spec.js` and `tests/gallery.spec.js` cover arrow keys that must keep working inside the gallery.
- Check light and dark themes and a narrow desktop (about 1024px); at rest the edge slivers must cover no more than 5px of the page.
