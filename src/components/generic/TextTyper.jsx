import "./TextTyper.scss"
import React, {useEffect, useRef, useState} from 'react'
import { measureNaturalWidth, prepareWithSegments } from "@chenglou/pretext"
import Animable from "../capabilities/Animable.jsx"
import {useUtils} from "../../hooks/utils.js"
import {useNavigation} from "../../providers/NavigationProvider.jsx"
import {isAppRevealed} from "../../hooks/appReveal.js"

const EMOJI_POOL = [
    "\u{1F423}", "\u{1F97A}", "\u{1F337}", "\u2728", "\u{1F389}", "\u{1F6E0}\uFE0F", "\u{1F4A1}", "\u{1F50C}", "\u{1F5A5}\uFE0F", "\u2328\uFE0F",
    "\u{1F9E0}", "\u2699\uFE0F", "\u{1F527}", "\u{1F4E1}", "\u{1F4BE}", "\u{1F30D}", "\u{1F680}", "\u{1F525}", "\u{1F39B}\uFE0F", "\u{1F4DF}"
]
const EASTER_EGG_PREFIX = "\u{1F430}"
const EASTER_EGG_MEASURE_STRING = [EASTER_EGG_PREFIX, ...EMOJI_POOL.slice(0, 10)].join(" ")
const textWidthCache = new Map()
const TEXT_WIDTH_CACHE_LIMIT = 200

function TextTyper({ strings, id, typingSpeed = 0.11, deletingSpeed = 0.015, displayTime = 1, className = "", fixedPrefix = "", randomOrder = false, showCursor = false }) {
    const utils = useUtils()
    const navigation = useNavigation()
    const dynamicSpanRef = useRef(null)

    const [parsedStrings, setParsedStrings] = useState(null)
    const [currentText, setCurrentText] = useState("")
    const [targetWord, setTargetWord] = useState("")
    const [randomQueue, setRandomQueue] = useState([])
    const [completedCycles, setCompletedCycles] = useState(0)
    const [status, setStatus] = useState(TextTyper.Status.INITIALIZING)
    const [statusElapsed, setStatusElapsed] = useState(0)
    const [cursorVisible, setCursorVisible] = useState(false)
    const [cursorElapsed, setCursorElapsed] = useState(0)
    const [dynamicWidth, setDynamicWidth] = useState(null)

    const animationId = `text-typer-` + (id || "default")

    useEffect(() => {
        if(!strings || !strings.length)
            return

        _reset()
        setParsedStrings(strings.map(string => { return utils.string.stripHTMLTags(string) }))
    }, [strings])

    useEffect(() => {
        if(!parsedStrings?.length || !dynamicSpanRef.current) {
            setDynamicWidth(null)
            return
        }

        const computedStyles = window.getComputedStyle(dynamicSpanRef.current)
        const candidateStrings = [...parsedStrings, EASTER_EGG_MEASURE_STRING]
        const font = computedStyles.font || buildCanvasFont(computedStyles)
        const letterSpacing = resolveLetterSpacing(computedStyles.letterSpacing)
        const textTransform = computedStyles.textTransform

        let nextWidth = 0
        candidateStrings.forEach(candidateString => {
            const measuredText = applyTextTransform(showCursor ? `${candidateString}_` : candidateString, textTransform)
            const cacheKey = `${font}::${letterSpacing}::${measuredText}`
            let measuredWidth = textWidthCache.get(cacheKey)

            if(measuredWidth === undefined) {
                const prepared = prepareWithSegments(measuredText, font, { letterSpacing })
                measuredWidth = Math.ceil(measureNaturalWidth(prepared))
                writeCachedValue(textWidthCache, cacheKey, measuredWidth, TEXT_WIDTH_CACHE_LIMIT)
            }

            nextWidth = Math.max(nextWidth, measuredWidth)
        })

        setDynamicWidth(nextWidth || null)
    }, [parsedStrings, showCursor])

    const _reset = () => {
        setStatus(TextTyper.Status.INITIALIZING)
        setCurrentText("")
        setTargetWord(null)
        setRandomQueue([])
        setCompletedCycles(0)
        setStatusElapsed(0)
        if(showCursor) {
            setCursorVisible(false)
            setCursorElapsed(0)
        }
    }

    const _shuffleStrings = (items) => {
        const shuffled = [...items]

        for(let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            const temp = shuffled[i]
            shuffled[i] = shuffled[j]
            shuffled[j] = temp
        }

        return shuffled
    }

    const _buildRandomQueue = (currentWord) => {
        const candidates = parsedStrings.filter(string => string !== currentWord)
        return _shuffleStrings(candidates)
    }

    const _buildEasterEggString = () => {
        const emojiCount = Math.floor(Math.random() * 8) + 3
        const randomEmojis = Array.from({ length: emojiCount }, () => {
            const randomIndex = Math.floor(Math.random() * EMOJI_POOL.length)
            return EMOJI_POOL[randomIndex]
        })

        return [EASTER_EGG_PREFIX, ...randomEmojis].join(" ")
    }

    const _maybeCreateEasterEgg = (nextWord, nextCycleCount) => {
        const isEligibleCycle = nextCycleCount >= 6 && (nextCycleCount - 6) % 20 === 0

        if(isEligibleCycle && Math.random() < 0.05)
            return _buildEasterEggString()
        return nextWord
    }

    const _getTypingDelay = () => {
        if(!targetWord)
            return typingSpeed

        const totalLength = Math.max(targetWord.length - 1, 1)
        const progress = Math.min(currentText.length / totalLength, 1)
        const fastDelay = Math.max(typingSpeed * 0.18, 0.02)
        const slowDelay = Math.max(typingSpeed, 0.09)
        const curvedProgress = Math.pow(progress, 2.2)

        return fastDelay + ((slowDelay - fastDelay) * curvedProgress)
    }

    const _getDeletingDelay = () => {
        if(!targetWord)
            return deletingSpeed

        const deletedCount = targetWord.length - currentText.length
        const totalLength = Math.max(targetWord.length - 1, 1)
        const progress = Math.min(deletedCount / totalLength, 1)
        const slowDelay = Math.max(deletingSpeed, 0.011)
        const fastDelay = Math.max(deletingSpeed * 0.015, 0.00075)
        const curvedProgress = Math.pow(progress, 6)

        return slowDelay - ((slowDelay - fastDelay) * curvedProgress)
    }

    const _update = (event) => {
        // Hold on the first frame until the loading cover has gone: visitors see
        // the typing from its first letter, and no renders compete with the load.
        if(!isAppRevealed())
            return

        if(!parsedStrings || !parsedStrings.length) {
            _reset()
            return
        }

        setStatusElapsed(prevState => prevState + event.currentTickElapsed)
        if(showCursor) setCursorElapsed(prevState => prevState + event.currentTickElapsed)

        const statusHandlers = {
            [TextTyper.Status.INITIALIZING]:        { hook: _onStatusInitializing },
            [TextTyper.Status.TYPING]:              { hook: _onStatusTyping },
            [TextTyper.Status.SHOWING]:             { hook: _onStatusShowing },
            [TextTyper.Status.DELETING]:            { hook: _onStatusDeleting },
        }

        if(navigation.isTransitioning()) {
            if(showCursor) {
                if(targetWord?.length > 0) _toggleCursor(0.2)
                else setCursorVisible(false)
            }
            return
        }

        const handler = statusHandlers[status]
        const handlerHook = handler?.hook
        if(handlerHook) handlerHook(event.ticks)
    }

    const _onStatusInitializing = () => {
        setTargetWord(parsedStrings[0])
        if(randomOrder)
            setRandomQueue(_buildRandomQueue(parsedStrings[0]))
        if(showCursor) setCursorVisible(true)
        _nextStatus()
    }

    const _onStatusTyping = () => {
        if(showCursor) setCursorVisible(true)

        const currentDelay = _getTypingDelay()
        if(statusElapsed <= currentDelay)
            return

        const nextChar = targetWord.charAt(currentText.length)
        setCurrentText(currentText + nextChar)
        setStatusElapsed(0)
        if((currentText.length + 1) >= targetWord.length)
            _nextStatus()
    }

    const _onStatusShowing = () => {
        _toggleCursor(0.2)

        if(statusElapsed > displayTime) {
            _nextStatus()
        }
    }

    const _onStatusDeleting = () => {
        if(showCursor) setCursorVisible(true)

        const currentDelay = _getDeletingDelay()
        if(statusElapsed <= currentDelay)
            return

        const currentTextSliced = currentText.slice(0, currentText.length - 1)
        setCurrentText(currentTextSliced)
        setStatusElapsed(0)
        if(currentTextSliced.length <= 0) {
            const nextCycleCount = completedCycles + 1
            setCompletedCycles(nextCycleCount)

            if(randomOrder) {
                let nextQueue = [...randomQueue]

                if(nextQueue.length === 0)
                    nextQueue = _buildRandomQueue(targetWord)

                const nextWord = nextQueue[0] || parsedStrings[0]
                setRandomQueue(nextQueue.slice(1))
                setTargetWord(_maybeCreateEasterEgg(nextWord, nextCycleCount))
            }
            else {
                const targetWordIndex = parsedStrings.indexOf(targetWord)
                const nextWordIndex = (targetWordIndex + 1) % parsedStrings.length
                setTargetWord(_maybeCreateEasterEgg(parsedStrings[nextWordIndex], nextCycleCount))
            }
            _nextStatus()
        }
    }

    const _nextStatus = () => {
        const order = {
            [TextTyper.Status.INITIALIZING]:        TextTyper.Status.TYPING,
            [TextTyper.Status.TYPING]:              TextTyper.Status.SHOWING,
            [TextTyper.Status.SHOWING]:             TextTyper.Status.DELETING,
            [TextTyper.Status.DELETING]:            TextTyper.Status.TYPING,
        }

        setStatusElapsed(0)

        const nextStatus = order[status]
        if(nextStatus) setStatus(nextStatus)
    }

    const _toggleCursor = (frequency) => {
        if(showCursor && cursorElapsed > frequency) {
            setCursorVisible(!cursorVisible)
            setCursorElapsed(0)
        }
    }

    return (
        <Animable animationId={animationId}
                  className={`text-typer ${className}`}
                  onEnterFrame={_update}>
            <TextTyperSpan currentText={currentText}
                           cursorVisible={cursorVisible}
                           showCursor={showCursor}
                           dynamicWidth={dynamicWidth}
                           dynamicSpanRef={dynamicSpanRef}
                           fixedPrefix={fixedPrefix}/>
        </Animable>
    )
}

function TextTyperSpan({ currentText, cursorVisible, showCursor, dynamicWidth, dynamicSpanRef, fixedPrefix }) {
    const visibleClass = cursorVisible ?
        `text-typer-span-cursor-visible` :
        ``

    const transitionClass = currentText.length === 0 ?
        `text-typer-span-cursor-no-transition` :
        ``

    const dynamicStyle = dynamicWidth ?
        { width: `min(100%, ${dynamicWidth}px)` } :
        undefined

    return (
        <span className={`text-typer-span`}>
            {fixedPrefix && (
                <span className={`text-typer-span-prefix`}>
                    {fixedPrefix}
                </span>
            )}

            <span ref={dynamicSpanRef}
                  className={`text-typer-span-dynamic`}
                  style={dynamicStyle}>
                {currentText}
                {showCursor && (
                    <span aria-hidden={`true`}
                          className={`text-typer-span-cursor ${visibleClass} ${transitionClass}`}>_</span>
                )}
            </span>
        </span>
    );
}

TextTyper.Status = {
    INITIALIZING: "initializing",
    TYPING: "typing",
    SHOWING: "showing",
    DELETING: "deleting"
}

function buildCanvasFont(style) {
    const fontStyle = style.fontStyle || "normal"
    const fontVariant = style.fontVariant || "normal"
    const fontWeight = style.fontWeight || "400"
    const fontStretch = style.fontStretch && style.fontStretch !== "normal" ? `${style.fontStretch} ` : ""
    const fontSize = style.fontSize || "16px"
    const fontFamily = style.fontFamily || "sans-serif"

    return `${fontStyle} ${fontVariant} ${fontWeight} ${fontStretch}${fontSize} ${fontFamily}`.trim()
}

function resolveLetterSpacing(value) {
    if(value === "normal") return 0

    const parsed = parseFloat(value)
    return Number.isFinite(parsed) ? parsed : 0
}

function applyTextTransform(text, textTransform) {
    if(!text || !textTransform || textTransform === "none")
        return text

    if(textTransform === "uppercase")
        return text.toLocaleUpperCase()

    if(textTransform === "lowercase")
        return text.toLocaleLowerCase()

    if(textTransform === "capitalize") {
        return text.replace(/\b(\p{L})/gu, character => character.toLocaleUpperCase())
    }

    return text
}

function writeCachedValue(cache, key, value, limit) {
    cache.set(key, value)

    if(cache.size <= limit)
        return

    const oldestKey = cache.keys().next().value
    if(oldestKey !== undefined)
        cache.delete(oldestKey)
}

export default TextTyper
