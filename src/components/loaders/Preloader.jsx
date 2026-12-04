import "./Preloader.scss"
import React, {useEffect, useState} from 'react'
import PacMan from "../widgets/PacMan.jsx"
import "../widgets/Logo.scss"
import {useUtils} from "../../hooks/utils.js"
import {useConstants} from "../../hooks/constants.js"
import {waitForInitialPage} from "./initialPageReadiness.js"

const PreloaderState = {
    NONE:               { id: 0, key: "none" },
    SHOWING:            { id: 1, key: "showing" },
    HIDING:             { id: 2, key: "hiding" },
    HIDDEN:             { id: 3, key: "hidden" },
}

/** The animation always plays for at least this long, even on cached loads. */
const MIN_DISPLAY_TIME_MS = 2000
/** Never trap visitors behind the cover if a resource hangs. */
const MAX_DISPLAY_TIME_MS = 8000
/** Matches the shutter choreography in Preloader.scss. */
const EXIT_TIME_MS = 1380
const EXIT_TIME_REDUCED_MS = 260
/**
 * Earliest moment to arm the exit. Arming paints the whole page under the
 * cover for the first time (a heavy frame); doing it after the worker has
 * landed keeps that hitch out of the entrance animation.
 */
const EARLIEST_ARM_MS = 1150

/**
 * The app renders underneath this cover from the first frame. The cover lifts
 * once the first page is presentable (see initialPageReadiness.js), so the
 * visitor never sees a second loading state after the animation.
 */
function Preloader({ children, preloaderSettings }) {
    const utils = useUtils()
    const constants = useConstants()

    const enabled = preloaderSettings?.enabled
    const title = preloaderSettings?.title || ""
    const logoOffset = preloaderSettings?.logoOffset || {}

    const [state, setState] = useState(PreloaderState.NONE)
    /** The page is ready; exit prep (measuring, theming) runs now, while the cover still holds. */
    const [isExitArmed, setIsExitArmed] = useState(false)

    const shouldShowPreloaderWindow = enabled && state.id < PreloaderState.HIDDEN.id
    const isHiding = state.id >= PreloaderState.HIDING.id

    /** @constructs **/
    useEffect(() => {
        setState(enabled ? PreloaderState.SHOWING : PreloaderState.HIDDEN)
    }, [enabled])

    /**
     * Prepare the first page under the cover; reveal it once ready.
     * @listens PreloaderState.SHOWING
     */
    useEffect(() => {
        if(state !== PreloaderState.SHOWING)
            return

        if(utils.storage.getWindowVariable("stayOnThePreloaderScreen"))
            return

        const controller = new AbortController()
        const timers = []
        const startedAt = performance.now()
        const minDisplayTime = MIN_DISPLAY_TIME_MS

        let didReveal = false
        const reveal = () => {
            if(didReveal)
                return
            didReveal = true
            setState(PreloaderState.HIDING)
        }

        timers.push(window.setTimeout(() => {
            setIsExitArmed(true)
            // Give the armed render a frame to commit before the exit starts.
            timers.push(window.setTimeout(reveal, 50))
        }, MAX_DISPLAY_TIME_MS))

        const arm = () => {
            setIsExitArmed(true)
            const remaining = minDisplayTime - (performance.now() - startedAt)
            timers.push(window.setTimeout(reveal, Math.max(50, remaining)))
        }

        waitForInitialPage(controller.signal).then(() => {
            const untilArm = EARLIEST_ARM_MS - (performance.now() - startedAt)
            if(untilArm > 0)
                timers.push(window.setTimeout(arm, untilArm))
            else
                arm()
        }).catch(() => {})

        return () => {
            controller.abort()
            timers.forEach((timerId) => window.clearTimeout(timerId))
        }
    }, [state])

    /**
     * Theme the page body while it is still covered, so the exit itself only
     * runs compositor animations and the page beneath is already final.
     */
    useEffect(() => {
        if(!isExitArmed)
            return

        document.body.classList.add(constants.HTML_CLASSES.bodyAfterLoading)
        _restoreSectionFocus()
    }, [isExitArmed])

    /**
     * @listens PreloaderState.HIDING
     */
    useEffect(() => {
        if(state !== PreloaderState.HIDING)
            return

        const exitTime = _prefersReducedMotion() ? EXIT_TIME_REDUCED_MS : EXIT_TIME_MS
        const timerId = window.setTimeout(() => {
            setState(PreloaderState.HIDDEN)
        }, exitTime)

        return () => window.clearTimeout(timerId)
    }, [state])

    /**
     * @listens PreloaderState.HIDDEN
     */
    useEffect(() => {
        if(state !== PreloaderState.HIDDEN)
            return
        document.body.classList.add(constants.HTML_CLASSES.bodyAfterLoading)
        // Signals the cover is fully gone; the startup guide waits for this.
        document.body.classList.add(constants.HTML_CLASSES.bodyAppRevealed)
    }, [state])

    return (
        <div className={`preloader-content-wrapper`}>
            {shouldShowPreloaderWindow && (
                <PreloaderWindow title={title}
                                 logoOffset={logoOffset}
                                 isHiding={isHiding}/>
            )}

            <PreloaderContent isCovered={shouldShowPreloaderWindow}
                              isPainted={!shouldShowPreloaderWindow || isExitArmed || isHiding}>
                {children}
            </PreloaderContent>
        </div>
    )
}

/**
 * The active section focuses its scroller when shown, but that happens while the
 * page is still unpainted (visibility: hidden), where focus() is ignored.
 * Restore it now so desktop keyboard scrolling works right after the reveal.
 * Mobile layouts never take this focus (see SectionFocusManager).
 */
function _restoreSectionFocus() {
    if(document.documentElement.dataset.layout === "mobile")
        return
    if(document.activeElement && document.activeElement !== document.body)
        return

    document.querySelector("section.section-shown .scrollable")?.focus({preventScroll: true})
}

function _prefersReducedMotion() {
    return typeof window !== "undefined" &&
        Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
}

function PreloaderWindow({ title, logoOffset, isHiding }) {
    const hiddenClass = isHiding ?
        `preloader-window-hidden` : ``

    return (
        <div className={`preloader-window ${hiddenClass}`}
             aria-hidden={true}>
            {/* Exit: we fly into the middle of the belt, then the cover fades onto the page. */}
            {/* Entrance and loop are pure CSS, so main-thread work never stutters them. */}
            <div className={`preloader-window-content`}>
                <PreloaderWindowTitle title={title}/>

                <div className={`preloader-window-machine`}>
                    <PreloaderWorker logoOffset={logoOffset}/>

                    <PacMan variant={PacMan.ColorVariants.LOADER}/>
                </div>
            </div>
        </div>
    )
}

function PreloaderWindowTitle({ title }) {
    return (
        <div className={`preloader-window-title`}>
            {/* Keyed so the title fades in when settings deliver it, without shifting layout. */}
            <h5 className={`lead-2 mb-0`}
                key={title}
                dangerouslySetInnerHTML={{__html: title}}/>
        </div>
    )
}

function PreloaderWorker({ logoOffset }) {
    const utils = useUtils()

    const [offsetTop, setOffsetTop] = useState(0)
    const [offsetRight, setOffsetRight] = useState(0)

    const logoSrc = utils.file.resolvePath(`/images/svg/logo.svg`)
    const logoStyle = {
        marginTop: `${offsetTop}px`,
        marginRight: `${offsetRight}px`,
    }

    useEffect(() => {
        window.addEventListener('resize', _onResize)
        _onResize()
        return () => {
            window.removeEventListener('resize', _onResize)
        }
    }, [])

    const _onResize = () => {
        if (!logoOffset)
            return

        let scale = 1

        const width = window.innerWidth
        const { BREAKPOINTS } = utils.css

        if (width < BREAKPOINTS.sm) scale = 0.72
        else if (width < BREAKPOINTS.md) scale = 0.84
        else if (width < BREAKPOINTS.lg) scale = 0.90
        else if (width < BREAKPOINTS.xl) scale = 0.95

        setOffsetTop(logoOffset.top * scale)
        setOffsetRight(logoOffset.right * scale)
    }

    return (
        <div className={`preloader-window-worker`}>
            {/* The logo art twice: body and head, so the head can swing on the neck. */}
            <div className={`logo-wrapper logo-wrapper-size-3 preloader-window-logo`}
                 style={logoStyle}>
                <img className={`preloader-worker-body`} src={logoSrc} alt={``}/>
                <img className={`preloader-worker-head`} src={logoSrc} alt={``}/>
            </div>
        </div>
    )
}

/**
 * While the cover is opaque the page still lays out, loads images and fonts,
 * but is not painted: its animations would otherwise compete with the loader
 * for every frame. It is painted once the exit is armed, while the cover still
 * holds, so the exit's own frames never carry that first full paint.
 */
function PreloaderContent({ children, isCovered, isPainted }) {
    return (
        <div className={`preloader-content ${isPainted ? "" : "preloader-content-unpainted"}`.trim()}
             aria-busy={isCovered || undefined}>
            {children}
        </div>
    )
}

export default Preloader
