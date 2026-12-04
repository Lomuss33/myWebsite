// Frame-rate check for normal site use: Home with and without the startup
// guide, every page (click in, idle, scroll) and common button clicks.
//
//   npm run build && npm run preview          (in another terminal)
//   npm run perf:fps -- [--url=http://localhost:4173/] [--layout=desktop|mobile]
//                       [--throttle=4] [--gpu] [--pages=Work,Writing|none]
//
// One line per scenario: frames per second, 95th-percentile frame gap,
// percentage of frames slower than 25ms, long-animation-frame time and its
// blocking part, slowest input-to-paint event, and the scripts that dominated
// long frames. Compare builds in the same session, interleaved: background
// load moves absolute numbers. CPU throttling approximates slower devices; it
// does not certify a physical phone. --gpu asks Chrome for hardware raster.
import {chromium} from "playwright"

const option = (name, fallback) => {
    const arg = process.argv.find(value => value.startsWith(`--${name}=`))
    if(arg) return arg.slice(name.length + 3)
    return process.argv.includes(`--${name}`) ? true : fallback
}
const url = option("url", "http://localhost:4173/")
const mobile = option("layout", "desktop") === "mobile"
const throttle = Number(option("throttle", 4))
const pagesOption = option("pages", "Work,Education,Software,Hardware,Writing,Art,Contact")
const pages = pagesOption === "none" ? [] : String(pagesOption).split(",")
const gpuArgs = ["--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"]

function collector() {
    const m = window.__fps = {frames: [], loaf: [], events: [], on: false}
    requestAnimationFrame(function tick(time) {
        if(m.on) m.frames.push(time)
        requestAnimationFrame(tick)
    })
    try {
        new PerformanceObserver(list => {
            if(!m.on) return
            for(const entry of list.getEntries()) {
                m.loaf.push({duration: entry.duration, blocking: entry.blockingDuration,
                    scripts: entry.scripts.map(script => ({
                        key: `${(script.sourceURL || "").split("/").pop()}:${script.sourceFunctionName || script.invoker}`,
                        duration: script.duration,
                    }))})
            }
        }).observe({type: "long-animation-frame"})
    } catch { /* unsupported */ }
    try {
        new PerformanceObserver(list => {
            if(m.on) m.events.push(...list.getEntries().map(entry => entry.duration))
        }).observe({type: "event", durationThreshold: 16})
    } catch { /* unsupported */ }
}

const start = page => page.evaluate(() => Object.assign(window.__fps, {frames: [], loaf: [], events: [], on: true}))
const stop = page => page.evaluate(() => {
    const m = window.__fps
    m.on = false
    const gaps = m.frames.slice(1).map((time, i) => time - m.frames[i]).sort((a, b) => a - b)
    const span = m.frames.at(-1) - m.frames[0]
    const scripts = {}
    for(const frame of m.loaf) for(const script of frame.scripts) scripts[script.key] = (scripts[script.key] || 0) + script.duration
    return {
        fps: gaps.length ? Math.round(gaps.length * 1000 / span) : 0,
        p95: Math.round(gaps[Math.ceil(.95 * gaps.length) - 1] || 0),
        slow: gaps.length ? Math.round(100 * gaps.filter(gap => gap > 25).length / gaps.length) : 0,
        loaf: Math.round(m.loaf.reduce((sum, frame) => sum + frame.duration, 0)),
        blocking: Math.round(m.loaf.reduce((sum, frame) => sum + frame.blocking, 0)),
        input: Math.round(Math.max(0, ...m.events)),
        top: Object.entries(scripts).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([key, ms]) => `${key.slice(0, 50)}=${Math.round(ms)}`),
        guide: document.querySelector(".startup-guide-root")?.hasAttribute("data-guiding") || false,
    }
})

function report(label, r) {
    console.log([label.padEnd(22), `${String(r.fps).padStart(3)} fps`, `p95 ${String(r.p95).padStart(3)}ms`,
        `slow ${String(r.slow).padStart(3)}%`, `loaf ${String(r.loaf).padStart(4)}/${String(r.blocking).padStart(4)}ms`,
        `input ${String(r.input).padStart(3)}ms`, r.guide ? "guide" : "     ", r.top.join(" ")].join("  "))
}

async function measure(page, label, action) {
    await start(page)
    await action()
    report(label, await stop(page))
}

async function scroll(page, cdp, ms) {
    const end = Date.now() + ms
    while(Date.now() < end) {
        if(!mobile) {
            await page.mouse.wheel(0, 90)
            await page.waitForTimeout(40)
            continue
        }
        await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x: 200, y: 640}]})
        for(let step = 1; step <= 12; step++) {
            await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: 200, y: 640 - step * 25}]})
            await page.waitForTimeout(16)
        }
        await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []})
        await page.waitForTimeout(250)
    }
}

const navButton = (page, name) => mobile ?
    page.locator(".nav-link-pills-link, .nav-tab-controller-link", {hasText: new RegExp(`^\\s*${name}\\s*$`)}).first() :
    page.locator(".nav-link", {hasText: new RegExp(`^\\s*${name}\\s*$`)}).first()

const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
    args: option("gpu", false) ? gpuArgs : [],
})
try {
    const context = await browser.newContext({
        viewport: mobile ? {width: 390, height: 844} : {width: 1279, height: 799},
        hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 3 : 1,
    })
    const page = await context.newPage()
    await page.addInitScript(collector)
    const cdp = await context.newCDPSession(page)
    if(throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", {rate: throttle})
    console.log(`# ${url} ${mobile ? "mobile 390x844" : "desktop 1279x799"} cpu x${throttle}${option("gpu", false) ? " gpu" : ""}`)

    await page.goto(url)
    await page.waitForSelector("body.body-app-revealed", {timeout: 60000})
    await page.waitForTimeout(2500)
    await measure(page, "Home idle, guide", () => page.waitForTimeout(3000))
    // Dismiss the guide without scrolling. The reminder returns after several
    // seconds of inactivity, which the following scenarios stay within.
    if(mobile) {
        await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x: 5, y: 420}]})
        await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []})
    } else {
        await page.mouse.move(800, 400)
        await page.mouse.move(806, 404)
    }
    await page.waitForTimeout(500)
    await measure(page, "Home idle", () => page.waitForTimeout(3000))
    await measure(page, "Home scroll", () => scroll(page, cdp, 3000))

    for(const name of pages) {
        const button = navButton(page, name)
        if(!(await button.count()) || !(await button.isVisible())) {
            console.log(`(${name}: no visible navigation button in this layout)`)
            continue
        }
        await measure(page, `click ${name}`, async () => { await button.click(); await page.waitForTimeout(1500) })
        await measure(page, `${name} idle`, () => page.waitForTimeout(2000))
        await measure(page, `${name} scroll`, () => scroll(page, cdp, 2500))
    }
    if(pages.length) {
        const home = navButton(page, "Home")
        if(await home.count()) await measure(page, "click Home", async () => { await home.click(); await page.waitForTimeout(1500) })
    }
} finally {
    await browser.close()
}
