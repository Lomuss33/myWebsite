import {test, expect} from '@playwright/test'

// Desktop previous/next section edge tabs (docs/architecture/section-edge-tabs.md).
test.setTimeout(60000)

async function openHome(page, width, height) {
    await page.setViewportSize({width, height})
    await page.goto('/#about')
    await expect(page.locator('body')).toHaveClass(/body-app-revealed/, {timeout: 20000})
    // Dismiss the startup guide.
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.move(width / 2 + 40, height / 2 + 20)
    await expect(page.locator('.layout-slideshow-adjacent-controls')).toHaveCSS('opacity', '1')
}

for(const [width, height, placement] of [[1366, 768, 'edge'], [1920, 1080, 'outside']]) {
    test(`${width}px: tabs stay on screen, beside the sidebar, ${placement}`, async ({page})=>{
        await openHome(page, width, height)
        const boxes = await page.evaluate(()=>{
            const nav = document.querySelector('nav.nav-sidebar').getBoundingClientRect()
            return {navRight: nav.right, tabs: [...document.querySelectorAll('.layout-slideshow-adjacent-button')].map((tab)=>{
                const rect = tab.getBoundingClientRect()
                return {left: rect.left, right: rect.right, className: tab.className}
            })}
        })
        expect(boxes.tabs).toHaveLength(2)
        for(const tab of boxes.tabs) {
            expect(tab.left).toBeGreaterThanOrEqual(boxes.navRight)
            expect(tab.right).toBeLessThanOrEqual(width)
            expect(tab.className).toContain(`layout-slideshow-adjacent-button-${placement}`)
        }
        // Out of the way: outside the page when the gutter has room.
        if(placement === 'outside') {
            const pane = await page.evaluate(()=>{
                const rect = document.querySelector('section.section-shown .scrollable').getBoundingClientRect()
                return {left: rect.left, right: rect.right}
            })
            expect(boxes.tabs[0].right).toBeLessThanOrEqual(pane.left)
            expect(boxes.tabs[1].left).toBeGreaterThanOrEqual(pane.right)
        }
    })
}

test('hover reveals the destination card and click navigates', async ({page})=>{
    await openHome(page, 1366, 768)
    const next = page.locator('.layout-slideshow-adjacent-button-next')
    await expect(next).toHaveAttribute('aria-keyshortcuts', 'ArrowRight')
    await expect(next).toHaveAttribute('aria-label', /Next: /)
    await next.hover()
    const card = next.locator('.layout-slideshow-adjacent-card')
    await expect(card).toHaveCSS('opacity', '1')
    await expect(card.locator('.layout-slideshow-adjacent-card-position')).toHaveText(/^\d+\/\d+$/)
    const cardBox = await card.boundingBox()
    expect(cardBox.x).toBeGreaterThanOrEqual(0)
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(1366)
    await next.click()
    await expect(page).toHaveURL(/#experience$/)
})

test('arrow keys pulse the matching tab and navigate', async ({page})=>{
    await openHome(page, 1366, 768)
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.layout-slideshow-adjacent-button-previous')).toHaveClass(/layout-slideshow-adjacent-button-pulse/)
    await expect(page).toHaveURL(/#contact$/)
})
