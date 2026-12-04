import {test, expect} from '@playwright/test'

// First-load cover contract (docs/architecture/first-load-cover.md):
// the page renders underneath, the cover lifts only onto a finished page,
// it holds for at least 2 s, and on Home it opens onto the startup guide.
test.setTimeout(60000)

test.beforeEach(async ({page})=>{
    await page.addInitScript(()=>{
        const startedAt = performance.now()
        const record = window.__cover = {}
        const visibleImages = () => Array.from(document.images).filter(image => {
            if(image.closest('.preloader-window, [data-preloader-optional]')) return false
            if(getComputedStyle(image).visibility !== 'visible') return false
            const rect = image.getBoundingClientRect()
            return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
                rect.top < innerHeight && rect.left < innerWidth
        })
        new MutationObserver(()=>{
            if(record.shownAt === undefined && document.querySelector('.preloader-window'))
                record.shownAt = performance.now() - startedAt
            if(record.exitAt === undefined && document.querySelector('.preloader-window-hidden')) {
                record.exitAt = performance.now() - startedAt
                record.placeholderAtExit = Boolean(document.querySelector('.section-loading-placeholder'))
                record.unfinishedAtExit = visibleImages().filter(image => !image.complete).length
                record.guideAtExit = Boolean(document.querySelector('.startup-guide-root[data-intro]'))
            }
        }).observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']})
    })
})

for(const [device, width, height] of [['desktop', 1366, 768], ['mobile', 390, 844]]) {
    test(`${device}: cover lifts onto a finished Home and opens onto the guide`, async ({page})=>{
        await page.setViewportSize({width, height})
        await page.goto('/#about', {waitUntil: 'commit'})

        // Content is ready while the cover still blocks input.
        await expect(page.locator('#section-about.section-shown .section-content-page-ready')).toBeAttached()
        const hit = await page.evaluate(()=>document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.preloader-window') !== null)
        expect(hit, 'cover intercepts input while loading').toBe(true)

        await expect(page.locator('.preloader-window')).toHaveCount(0, {timeout: 20000})
        const record = await page.evaluate(()=>window.__cover)
        expect(record.placeholderAtExit, 'no loading placeholder when the cover lifts').toBe(false)
        expect(record.unfinishedAtExit, 'visible images settled when the cover lifts').toBe(0)
        expect(record.exitAt - record.shownAt, 'cover holds at least 2 s').toBeGreaterThanOrEqual(1950)
        expect(record.guideAtExit, 'guide is in place with an opaque veil before the doors open').toBe(true)

        await expect(page.locator('body')).toHaveClass(/body-app-revealed/)
        await expect(page.locator('.startup-guide-root')).not.toHaveAttribute('data-intro', '')
    })
}

test('direct section link reveals that section without a placeholder', async ({page})=>{
    await page.goto('/#contact', {waitUntil: 'commit'})
    await expect(page.locator('.preloader-window')).toBeAttached()
    await expect(page.locator('.preloader-window')).toHaveCount(0, {timeout: 20000})
    const record = await page.evaluate(()=>window.__cover)
    expect(record.placeholderAtExit).toBe(false)
    await expect(page.locator('#section-contact.section-shown input.form-input').first()).toBeVisible()
})
