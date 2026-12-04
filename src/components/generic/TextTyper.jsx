import "./TextTyper.scss"
import React, {useEffect, useMemo, useRef} from 'react'
import {useUtils} from "../../hooks/utils.js"
import {useNavigation} from "../../providers/NavigationProvider.jsx"
import {whenAppRevealed} from "../../hooks/appReveal.js"

const EMOJI_POOL = [
    "\u{1F423}", "\u{1F97A}", "\u{1F337}", "✨", "\u{1F389}", "\u{1F6E0}️", "\u{1F4A1}", "\u{1F50C}", "\u{1F5A5}️", "⌨️",
    "\u{1F9E0}", "⚙️", "\u{1F527}", "\u{1F4E1}", "\u{1F4BE}", "\u{1F30D}", "\u{1F680}", "\u{1F525}", "\u{1F39B}️", "\u{1F4DF}"
]
const EASTER_EGG_PREFIX = "\u{1F430}"

// Rhythm, in milliseconds. Typing is jittered and pauses briefly after a
// space; deleting accelerates like a held backspace.
const TYPE_DELAY = 62
const TYPE_JITTER = 0.4
const SPACE_PAUSE = 70
const HOLD_TIME = 1700
const DELETE_START = 46
const DELETE_END = 16
const RECENTER_TIME = 320
const REDUCED_MOTION_HOLD = 4200
const MIN_FIT = 0.8

/**
 * Types sentences one after another. The words shared by every sentence (for
 * example "I love " or "… seviyorum") stay in place and only the varying part is
 * typed and deleted. Each sentence starts from the left edge of its own final,
 * centred width, so typing never shifts the text already shown; the line glides
 * to the next sentence's centre while only the shared words are visible. A
 * sentence wider than the available space is scaled down slightly first.
 *
 * The caret is opt-in (`showCursor`): the profile role deliberately has none.
 *
 * Plain timers write the text directly, so nothing re-renders while it types.
 * It waits for the first-load cover, and pauses during page transitions, while
 * hidden or off screen. Reduced motion shows whole sentences with a crossfade.
 */
function TextTyper({ strings, id, className = "", randomOrder = false, showCursor = false }) {
    const utils = useUtils()
    const navigation = useNavigation()
    const navigationRef = useRef(navigation)
    navigationRef.current = navigation

    const rootRef = useRef(null)
    const spanRef = useRef(null)
    const lineRef = useRef(null)
    const typedRef = useRef(null)
    const accessibleRef = useRef(null)

    const sentences = useMemo(() => (strings || [])
        .map(string => utils.string.stripHTMLTags(string).trim())
        .filter(Boolean), [strings])
    const parts = useMemo(() => splitSharedWords(sentences), [sentences])

    useEffect(() => {
        const root = rootRef.current
        const line = lineRef.current
        const typed = typedRef.current
        if(!root || !line || !typed || !parts.middles.length)
            return

        let disposed = false
        let timer = null
        let onScreen = true
        let availableWidth = 0
        let pendingStep = null
        let order = []
        let completedCycles = 0
        let target = []
        let shown = 0
        let currentMiddle = parts.middles[0]
        let started = false

        const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)")
        const canvas = document.createElement("canvas").getContext("2d")
        const widthCache = new Map()
        const measure = text => {
            const style = getComputedStyle(root)
            const font = style.font || `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
            const key = `${font}::${style.letterSpacing}::${text}`
            if(!widthCache.has(key)) {
                canvas.font = font
                const spacing = parseFloat(style.letterSpacing) || 0
                widthCache.set(key, Math.ceil(canvas.measureText(text).width + spacing * graphemes(text).length) + 1)
            }
            return widthCache.get(key)
        }

        const schedule = (step, delay) => {
            clearTimeout(timer)
            pendingStep = step
            timer = setTimeout(run, delay)
        }
        const run = () => {
            const step = pendingStep
            if(disposed || !step) return
            // Hold the current state while nobody can see it, or while a page
            // transition needs the frame budget, and continue from it later.
            if(document.hidden || !onScreen || navigationRef.current?.isTransitioning?.())
                return schedule(step, 400)
            step()
        }

        const setCaret = mode => { line.dataset.caret = mode }
        const render = () => { typed.textContent = target.slice(0, shown).join("") }

        const nextMiddle = () => {
            // The first sentence always opens; random order applies after it.
            const indexes = parts.middles.map((_, index) => index)
            if(!started) {
                started = true
                order = randomOrder ? [0, ...shuffle(indexes.slice(1))] : indexes
            }
            if(!order.length)
                order = randomOrder ? shuffle(indexes) : indexes
            const index = order.shift()
            completedCycles += 1
            const eligibleForEgg = completedCycles >= 6 && (completedCycles - 6) % 20 === 0
            return eligibleForEgg && Math.random() < 0.05 ? easterEgg() : parts.middles[index]
        }

        // Size and centre the line for the sentence about to be typed.
        const layoutFor = middle => {
            currentMiddle = middle
            const full = measure(parts.prefix + middle + parts.suffix)
            const fit = availableWidth > 0 ? Math.max(MIN_FIT, Math.min(1, availableWidth / full)) : 1
            line.style.setProperty("--text-typer-fit", fit.toFixed(3))
            line.style.width = `${Math.ceil(full * fit)}px`
            if(accessibleRef.current) accessibleRef.current.textContent = parts.prefix + middle + parts.suffix
        }

        const startSentence = () => {
            const middle = nextMiddle()
            target = graphemes(middle)
            shown = 0
            render()
            layoutFor(middle)
            setCaret("solid")
            schedule(typeNext, RECENTER_TIME)
        }

        const typeNext = () => {
            shown += 1
            render()
            if(shown >= target.length) {
                setCaret("blink")
                return schedule(deleteNext, HOLD_TIME)
            }
            const justTypedSpace = /\s/.test(target[shown - 1])
            const delay = TYPE_DELAY * (1 - TYPE_JITTER / 2 + Math.random() * TYPE_JITTER) + (justTypedSpace ? SPACE_PAUSE : 0)
            schedule(typeNext, delay)
        }

        const deleteNext = () => {
            setCaret("solid")
            shown -= 1
            render()
            if(shown <= 0)
                return schedule(startSentence, 140)
            const progress = 1 - shown / target.length
            schedule(deleteNext, DELETE_START + (DELETE_END - DELETE_START) * Math.min(1, progress * 1.4))
        }

        const crossfadeNext = () => {
            line.dataset.fade = "out"
            schedule(() => {
                const middle = nextMiddle()
                target = graphemes(middle)
                shown = target.length
                render()
                layoutFor(middle)
                line.dataset.fade = "in"
                schedule(crossfadeNext, REDUCED_MOTION_HOLD)
            }, 260)
        }

        const begin = () => {
            if(disposed) return
            clearTimeout(timer)
            pendingStep = null
            if(reducedMotionQuery?.matches) {
                setCaret("none")
                const middle = nextMiddle()
                target = graphemes(middle)
                shown = target.length
                render()
                layoutFor(middle)
                line.dataset.fade = "in"
                schedule(crossfadeNext, REDUCED_MOTION_HOLD)
                return
            }
            line.dataset.fade = "in"
            startSentence()
        }

        // Available width is the root's content box minus the text wrapper's
        // padding, which hosts may use to keep text out of edge fades.
        const resizeObserver = new ResizeObserver(entries => {
            const spanStyle = spanRef.current ? getComputedStyle(spanRef.current) : null
            const inset = spanStyle ? (parseFloat(spanStyle.paddingLeft) || 0) + (parseFloat(spanStyle.paddingRight) || 0) : 0
            const width = Math.max(0, entries.at(-1).contentRect.width - inset)
            if(Math.abs(width - availableWidth) < 1) return
            availableWidth = width
            layoutFor(currentMiddle)
        })
        resizeObserver.observe(root)

        const intersectionObserver = typeof IntersectionObserver === "undefined" ? null :
            new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting })
        intersectionObserver?.observe(root)

        const onMotionPreferenceChange = () => begin()
        reducedMotionQuery?.addEventListener?.("change", onMotionPreferenceChange)

        // Show the shared words at the first sentence's position immediately,
        // so the cover lifts onto a settled line rather than an empty one.
        layoutFor(parts.middles[0])
        setCaret(showCursor ? "blink" : "none")
        whenAppRevealed().then(begin)

        return () => {
            disposed = true
            clearTimeout(timer)
            resizeObserver.disconnect()
            intersectionObserver?.disconnect()
            reducedMotionQuery?.removeEventListener?.("change", onMotionPreferenceChange)
        }
    }, [parts, randomOrder, showCursor])

    if(!parts.middles.length)
        return null

    return (
        <div ref={rootRef}
             id={id ? `text-typer-${id}` : undefined}
             className={`text-typer ${showCursor ? "" : "text-typer-no-caret"} ${className}`}>
            <span ref={accessibleRef} className={`visually-hidden`}>
                {parts.prefix + parts.middles[0] + parts.suffix}
            </span>
            <span ref={spanRef} className={`text-typer-span`} aria-hidden={`true`}>
                <span ref={lineRef} className={`text-typer-line`} data-caret={`none`} data-fade={`in`}>
                    {parts.prefix && <span className={`text-typer-fixed`}>{parts.prefix}</span>}
                    <span ref={typedRef} className={`text-typer-typed`}/>
                    <span className={`text-typer-caret`}/>
                    {parts.suffix && <span className={`text-typer-fixed`}>{parts.suffix}</span>}
                </span>
            </span>
        </div>
    )
}

/**
 * Split sentences into the words they all share at the start and the end, and
 * the varying middles. Shared parts end at word boundaries, and every sentence
 * keeps a non-empty middle.
 */
export function splitSharedWords(sentences) {
    if(sentences.length < 2)
        return {prefix: "", suffix: "", middles: sentences}

    let prefix = sentences[0]
    let suffix = sentences[0]
    for(const sentence of sentences) {
        while(!sentence.startsWith(prefix)) prefix = prefix.slice(0, -1)
        while(!sentence.endsWith(suffix)) suffix = suffix.slice(1)
    }
    prefix = prefix.slice(0, prefix.lastIndexOf(" ") + 1)
    const suffixSpace = suffix.indexOf(" ")
    suffix = suffixSpace === -1 ? "" : suffix.slice(suffixSpace)

    const fits = sentence => sentence.length > prefix.length + suffix.length
    if(!sentences.every(fits)) suffix = ""
    if(!sentences.every(fits)) prefix = ""

    return {
        prefix,
        suffix,
        middles: sentences.map(sentence => sentence.slice(prefix.length, sentence.length - suffix.length)),
    }
}

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, {granularity: "grapheme"}) : null

function graphemes(text) {
    return segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text)
}

function shuffle(items) {
    const shuffled = [...items]
    for(let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    return shuffled
}

function easterEgg() {
    const count = Math.floor(Math.random() * 6) + 3
    return [EASTER_EGG_PREFIX, ...Array.from({length: count}, () => EMOJI_POOL[Math.floor(Math.random() * EMOJI_POOL.length)])].join(" ")
}

export default TextTyper
