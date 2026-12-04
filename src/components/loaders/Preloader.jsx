import "./Preloader.scss"
import React, {useEffect, useState} from 'react'
import PacMan from "../widgets/PacMan.jsx"
import Logo from "../widgets/Logo.jsx"
import {useScheduler} from "../../hooks/scheduler.js"
import {useUtils} from "../../hooks/utils.js"
import {useConstants} from "../../hooks/constants.js"
import {waitForInitialPage} from "./initialPageReadiness.js"

const PreloaderState = {
    NONE:               { id: 0, key: "none" },
    SHOWING:            { id: 1, key: "showing" },
    HIDING:             { id: 2, key: "hiding" },
    HIDDEN:             { id: 3, key: "hidden" },
}

/** Keeps the logo entrance from flashing on fast or cached loads. */
const MIN_DISPLAY_TIME_MS = 1400
const MIN_DISPLAY_TIME_REDUCED_MS = 300
/** Never trap visitors behind the cover if a resource hangs. */
const MAX_DISPLAY_TIME_MS = 8000
const EXIT_TIME_MS = 760
const EXIT_TIME_REDUCED_MS = 220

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
        const minDisplayTime = _prefersReducedMotion() ? MIN_DISPLAY_TIME_REDUCED_MS : MIN_DISPLAY_TIME_MS

        let didReveal = false
        const reveal = () => {
            if(didReveal)
                return
            didReveal = true
            setState(PreloaderState.HIDING)
        }

        timers.push(window.setTimeout(reveal, MAX_DISPLAY_TIME_MS))

        waitForInitialPage(controller.signal).then(() => {
            const remaining = minDisplayTime - (performance.now() - startedAt)
            timers.push(window.setTimeout(reveal, Math.max(0, remaining)))
        }).catch(() => {})

        return () => {
            controller.abort()
            timers.forEach((timerId) => window.clearTimeout(timerId))
        }
    }, [state])

    /**
     * Mark the app as ready the moment the reveal starts, so the page under the
     * opening cover already wears its theme background.
     * @listens PreloaderState.HIDING
     */
    useEffect(() => {
        if(state !== PreloaderState.HIDING)
            return

        document.body.classList.add(constants.HTML_CLASSES.bodyAfterLoading)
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
    }, [state])

    return (
        <div className={`preloader-content-wrapper`}>
            {shouldShowPreloaderWindow && (
                <PreloaderWindow title={title}
                                 logoOffset={logoOffset}
                                 showElements={true}
                                 isHiding={isHiding}/>
            )}

            <PreloaderContent isCovered={shouldShowPreloaderWindow && !isHiding}>
                {children}
            </PreloaderContent>
        </div>
    )
}

function _prefersReducedMotion() {
    return typeof window !== "undefined" &&
        Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
}

/** Registered custom properties let the iris radius animate; otherwise fade. */
function _supportsIrisReveal() {
    return typeof window !== "undefined" &&
        typeof window.CSS?.registerProperty === "function" &&
        Boolean(window.CSS?.supports?.("mask-image", "radial-gradient(black, transparent)") ||
            window.CSS?.supports?.("-webkit-mask-image", "radial-gradient(black, transparent)"))
}

function PreloaderWindow({ title, logoOffset, showElements, isHiding }) {
    const scheduler = useScheduler()
    const [isPacManHidden, setIsPacManHidden] = useState(true)

    const [revealClass] = useState(() => _supportsIrisReveal() ?
        `preloader-window-iris` : `preloader-window-fade`)
    const hiddenClass = isHiding ?
        `preloader-window-hidden` : ``

    useEffect(() => {
        if(!showElements) {
            setIsPacManHidden(true)
            return
        }

        scheduler.clearAllWithTag("preloader-pacman")
        scheduler.schedule(() => {
            setIsPacManHidden(false)
        }, 100, "preloader-pacman")
    }, [showElements])

    return (
        <div className={`preloader-window ${revealClass} ${hiddenClass}`}
             aria-hidden={true}>
            <div className={`preloader-window-content`}>
                <PreloaderWindowTitle title={title}/>

                <div className={`preloader-window-machine`}>
                    <PreloaderWorker logoOffset={logoOffset}
                                     hidden={!showElements}/>

                    <PacMan variant={PacMan.ColorVariants.LOADER}
                            hidden={isPacManHidden}/>
                </div>
            </div>
        </div>
    )
}

function PreloaderWindowTitle({ title }) {
    return (
        <div className={`preloader-window-title`}>
            <h5 className={`lead-2 mb-0`}
                dangerouslySetInnerHTML={{__html: title}}/>
        </div>
    )
}

function PreloaderWorker({ logoOffset, hidden }) {
    const utils = useUtils()
    const scheduler = useScheduler()

    const [isHidden, setIsHidden] = useState(true)

    const hiddenClass = isHidden ?
        `preloader-window-worker-hidden` : ``

    const [offsetTop, setOffsetTop] = useState(0)
    const [offsetRight, setOffsetRight] = useState(0)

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

    useEffect(() => {
        if(hidden) {
            setIsHidden(true)
            return
        }

        scheduler.clearAllWithTag("preloader-window-info")
        scheduler.schedule(() => {
            setIsHidden(false)
        }, 600, "preloader-window-info")
    }, [hidden])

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
        <div className={`preloader-window-worker ${hiddenClass}`}>
            <Logo size={3}
                  className={`preloader-window-logo`}
                  style={logoStyle}/>
        </div>
    )
}

function PreloaderContent({ children, isCovered }) {
    return (
        <div className={`preloader-content`}
             aria-busy={isCovered || undefined}>
            {children}
        </div>
    )
}

export default Preloader
