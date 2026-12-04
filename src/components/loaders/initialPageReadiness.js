/**
 * Detects when the first page rendered under the preloader is presentable.
 *
 * The page is considered ready when:
 *  1. the active section has mounted its real content (lazy articles resolved,
 *     no Suspense placeholder left),
 *  2. web fonts have settled, so text no longer reflows,
 *  3. every visible image intersecting the viewport has loaded and decoded,
 *     or failed into its error fallback. The image cache and images marked
 *     `data-preloader-optional` (e.g. covered stacked cards) are skipped.
 *
 * Below-the-fold images stay lazy. Callers own the overall time limit.
 */

const READY_SECTION_SELECTOR = "section.section-shown"
const PAGE_READY_SELECTOR = ".section-content-page-ready"
const PLACEHOLDER_SELECTOR = ".section-loading-placeholder"
const EXCLUDED_IMAGE_SCOPE = ".preloader-window"
/**
 * Images never part of the first view: covered stacked cards opt out with
 * data-preloader-optional; the hidden image cache only prefetches.
 * (Visibility is not checked: the whole page is visibility:hidden while the
 * cover holds, yet still lays out and loads.)
 */
const OPTIONAL_IMAGE_SELECTOR = "[data-preloader-optional], .layout-image-cache"
const FONT_WAIT_LIMIT_MS = 2500
const MAX_IMAGE_PASSES = 3

export async function waitForInitialPage(signal) {
    await _waitForReadySection(signal)
    await _waitForFonts(signal)
    // Let layout settle after fonts swap so viewport measurements are final.
    await _nextFrame()
    await _nextFrame()
    await _waitForVisibleImages(signal)
    await _nextFrame()
}

function _findReadySection() {
    const section = document.querySelector(READY_SECTION_SELECTOR)
    if(!section || !section.querySelector(PAGE_READY_SELECTOR))
        return null

    if(section.querySelector(PLACEHOLDER_SELECTOR))
        return null

    return section
}

function _waitForReadySection(signal) {
    if(_findReadySection())
        return Promise.resolve()

    return new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => {
            if(!_findReadySection())
                return
            finish()
            resolve()
        })

        const onAbort = () => {
            finish()
            reject(signal.reason)
        }

        const finish = () => {
            observer.disconnect()
            signal?.removeEventListener("abort", onAbort)
        }

        if(signal?.aborted)
            return onAbort()

        signal?.addEventListener("abort", onAbort, { once: true })
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["class"]
        })
    })
}

function _waitForFonts(signal) {
    _throwIfAborted(signal)
    const fontsReady = document.fonts?.ready
    if(!fontsReady)
        return Promise.resolve()

    return Promise.race([
        fontsReady.catch(() => {}),
        _delay(FONT_WAIT_LIMIT_MS)
    ])
}

async function _waitForVisibleImages(signal) {
    const settledImages = new WeakSet()

    // Fonts and freshly decoded images can shift layout, moving new images
    // into view, so re-scan a few times until nothing visible is pending.
    for(let pass = 0; pass < MAX_IMAGE_PASSES; pass++) {
        _throwIfAborted(signal)
        const pendingImages = _getVisibleImages().filter((image) => !settledImages.has(image))
        if(pendingImages.length === 0)
            return

        await Promise.all(pendingImages.map((image) => _settleImage(image).then(() => {
            settledImages.add(image)
        })))
        await _nextFrame()
    }
}

function _getVisibleImages() {
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    return Array.from(document.images).filter((image) => {
        if(image.closest(EXCLUDED_IMAGE_SCOPE) || image.closest(OPTIONAL_IMAGE_SELECTOR))
            return false

        const rect = image.getBoundingClientRect()
        return rect.width > 0 &&
            rect.height > 0 &&
            rect.bottom > 0 &&
            rect.right > 0 &&
            rect.top < viewportHeight &&
            rect.left < viewportWidth
    })
}

function _settleImage(image) {
    const decode = () => {
        if(image.naturalWidth <= 0 || typeof image.decode !== "function")
            return Promise.resolve()
        return image.decode().catch(() => {})
    }

    if(image.complete)
        return decode()

    return new Promise((resolve) => {
        const done = () => {
            image.removeEventListener("load", done)
            image.removeEventListener("error", done)
            resolve()
        }
        image.addEventListener("load", done)
        image.addEventListener("error", done)
    }).then(decode)
}

/** requestAnimationFrame pauses in background tabs; never let that stall loading. */
function _nextFrame() {
    return new Promise((resolve) => {
        let settled = false
        const done = () => {
            if(settled)
                return
            settled = true
            window.clearTimeout(timeoutId)
            resolve()
        }
        const timeoutId = window.setTimeout(done, 100)
        window.requestAnimationFrame(done)
    })
}

function _delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function _throwIfAborted(signal) {
    if(signal?.aborted)
        throw signal.reason ?? new DOMException("Aborted", "AbortError")
}
