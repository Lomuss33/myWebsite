import "./LayoutSlideshow.scss"
import React, {useEffect, useLayoutEffect, useRef, useState} from "react"
import {createPortal} from "react-dom"
import Section from "../sections/Section.jsx"
import {preloadSectionArticles} from "../sections/SectionBody.jsx"
import {useNavigation} from "../../providers/NavigationProvider.jsx"
import {useFeedbacks} from "../../providers/FeedbacksProvider.jsx"
import {useLanguage} from "../../providers/LanguageProvider.jsx"

function LayoutSlideshow({ sections, currentSection, previousSection }) {
    const slideshowRef = useRef(null)
    const cloudTimersRef = useRef([])
    const paperTimersRef = useRef([])
    const [cloudGuide, setCloudGuide] = useState(null)
    const [paperSwitch, setPaperSwitch] = useState(null)
    const [keyPulse, setKeyPulse] = useState(null)
    const keyPulseTimerRef = useRef(null)
    const navigation = useNavigation()
    const feedbacks = useFeedbacks()
    const currentSectionId = currentSection?.id || null
    const previousSectionId = previousSection?.id || null
    const forceScrollToTopCount = navigation.shouldForceScrollToTopCount

    const isTransitioning = navigation.isTransitioning()
    const transitioningClass = isTransitioning ? "layout-slideshow-transitioning" : ""
    const paperSwitchingClass = paperSwitch ? `layout-slideshow-paper-switching layout-slideshow-paper-${paperSwitch.phase}` : ""
    const currentSectionIndex = sections.findIndex(({ id }) => id === currentSectionId)
    const previousSectionIndex = sections.findIndex(({ id }) => id === previousSectionId)
    const transitionDirection = _resolveTransitionDirection(currentSectionIndex, previousSectionIndex, sections.length)
    const directionClass = isTransitioning ? `layout-slideshow-direction-${transitionDirection}` : ""
    const destinationLink = navigation.sectionLinks.find(({ id }) => id === currentSectionId)
    const destinationLabel = destinationLink?.tooltip || destinationLink?.label || currentSectionId || ""
    const destinationAriaLabel = destinationLabel.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    const previousNavigationTarget = _getAdjacentSection(sections, currentSectionIndex, -1)
    const nextNavigationTarget = _getAdjacentSection(sections, currentSectionIndex, 1)
    const canNavigateWithArrows = !isTransitioning && !paperSwitch && !feedbacks.isBlockedByOverlay()
    const adjacentControls = useAdjacentControlGeometry(slideshowRef)
    const controlsHost = slideshowRef.current?.closest(".layout-navigation-wrapper") || null

    useEffect(() => {
        const clearPaperTimers = () => {
            paperTimersRef.current.forEach((timerId) => window.clearTimeout(timerId))
            paperTimersRef.current = []
        }

        if(isTransitioning && currentSectionId) {
            clearPaperTimers()
            setPaperSwitch({sectionId: currentSectionId, phase: "covering"})
            return clearPaperTimers
        }

        if(!paperSwitch || paperSwitch.phase !== "covering")
            return clearPaperTimers

        const beginPaperReveal = () => {
            clearPaperTimers()
            paperTimersRef.current.push(window.setTimeout(() => {
                setPaperSwitch((sheet) => sheet ? {...sheet, phase: "revealing"} : null)
                paperTimersRef.current.push(window.setTimeout(() => {
                    setPaperSwitch(null)
                }, 580))
            }, 140))
        }

        const revealWhenReady = () => {
            const sectionElement = document.getElementById(`section-${paperSwitch.sectionId}`)
            const isDestinationReady = sectionElement?.classList.contains("section-shown") &&
                !sectionElement.querySelector(".section-loading-placeholder")

            if(!isDestinationReady)
                return false

            beginPaperReveal()
            return true
        }

        if(revealWhenReady())
            return clearPaperTimers

        const observer = new MutationObserver(() => {
            if(revealWhenReady())
                observer.disconnect()
        })
        observer.observe(slideshowRef.current, {attributes: true, childList: true, subtree: true})
        paperTimersRef.current.push(window.setTimeout(() => {
            observer.disconnect()
            beginPaperReveal()
        }, 6000))

        return () => {
            observer.disconnect()
            clearPaperTimers()
        }
    }, [isTransitioning, currentSectionId, paperSwitch?.sectionId])

    useEffect(() => {
        const clearCloudTimers = () => {
            cloudTimersRef.current.forEach((timerId) => window.clearTimeout(timerId))
            cloudTimersRef.current = []
        }

        if(isTransitioning && destinationLink) {
            clearCloudTimers()
            setCloudGuide({
                sectionId: currentSectionId,
                link: destinationLink,
                label: destinationLabel,
                ariaLabel: destinationAriaLabel,
                direction: transitionDirection,
                phase: "visible"
            })
            return clearCloudTimers
        }

        if(!cloudGuide || cloudGuide.phase !== "visible")
            return clearCloudTimers

        const finishWhenReady = () => {
            const sectionElement = document.getElementById(`section-${cloudGuide.sectionId}`)
            const isPageReady = sectionElement?.classList.contains("section-shown") &&
                !sectionElement.querySelector(".section-loading-placeholder")

            if(!isPageReady)
                return false

            clearCloudTimers()
            cloudTimersRef.current.push(window.setTimeout(() => {
                setCloudGuide((guide) => guide ? {...guide, phase: "leaving"} : null)
                cloudTimersRef.current.push(window.setTimeout(() => {
                    setCloudGuide(null)
                }, 440))
            }, 620))
            return true
        }

        if(finishWhenReady())
            return clearCloudTimers

        const observer = new MutationObserver(() => {
            if(finishWhenReady())
                observer.disconnect()
        })
        observer.observe(slideshowRef.current, {attributes: true, childList: true, subtree: true})

        return () => {
            observer.disconnect()
            clearCloudTimers()
        }
    }, [isTransitioning, currentSectionId, destinationLabel, transitionDirection, cloudGuide?.sectionId])

    const _shouldTransition = (section) => {
        const isCurrentOrPrevious = section.id === currentSectionId || section.id === previousSectionId
        return isCurrentOrPrevious && isTransitioning
    }

    const _getNavigationLink = (section) => {
        if(!section)
            return null
        return navigation.sectionLinks.find(({ id }) => id === section.id) || null
    }

    const _getNavigationLabel = (section) => {
        if(!section)
            return ""

        const link = _getNavigationLink(section)
        return (link?.label || section.id || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    }

    const _getSectionPosition = (section) => {
        const index = sections.findIndex(({ id }) => id === section?.id)
        return index < 0 ? null : {index: index + 1, count: sections.length}
    }

    /** Briefly light up the matching edge tab, so arrow keys teach the control. */
    const _pulseAdjacentControl = (direction) => {
        window.clearTimeout(keyPulseTimerRef.current)
        setKeyPulse({direction, id: Date.now()})
        keyPulseTimerRef.current = window.setTimeout(() => setKeyPulse(null), 520)
    }

    useEffect(() => () => window.clearTimeout(keyPulseTimerRef.current), [])

    const _navigateToAdjacentSection = (section) => {
        if(!section || !canNavigateWithArrows)
            return

        navigation.navigateToSectionWithLink(`#${section.id}`)
    }

    useEffect(() => {
        const onKeyDown = (event) => {
            if(event.defaultPrevented || event.repeat)
                return

            if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
                return

            if(event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return

            if(_isEditableNavigationTarget(event.target))
                return

            const section = event.key === "ArrowLeft" ? previousNavigationTarget : nextNavigationTarget
            if(!section || !canNavigateWithArrows)
                return

            event.preventDefault()
            _pulseAdjacentControl(event.key === "ArrowLeft" ? "previous" : "next")
            navigation.navigateToSectionWithLink(`#${section.id}`)
        }

        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [
        previousNavigationTarget?.id,
        nextNavigationTarget?.id,
        canNavigateWithArrows,
        navigation.navigateToSectionWithLink
    ])

    return (
        <div className={`layout-slideshow ${transitioningClass} ${directionClass} ${paperSwitchingClass}`.trim()}
             ref={slideshowRef}
             >
            {sections.map((section) => (
                <Section
                    key={section.id}
                    section={section}
                    visible={section.id === currentSectionId}
                    shouldTransition={_shouldTransition(section)}
                    forceScrollToTopCount={section.id === currentSectionId ? forceScrollToTopCount : null}
                />
            ))}

            {paperSwitch && (
                <div className={`layout-slideshow-paper-sheet layout-slideshow-paper-sheet-${paperSwitch.phase}`}
                     aria-hidden="true">
                    <span className="layout-slideshow-paper-sheet-edge"/>
                </div>
            )}

            {controlsHost && createPortal(
                <div className="layout-slideshow-adjacent-controls"
                     style={adjacentControls.style}>
                    {[["previous", previousNavigationTarget], ["next", nextNavigationTarget]].map(([direction, target]) => (
                        <AdjacentSectionButton key={direction}
                                               direction={direction}
                                               target={target}
                                               link={_getNavigationLink(target)}
                                               label={_getNavigationLabel(target)}
                                               position={_getSectionPosition(target)}
                                               placement={adjacentControls.placement[direction]}
                                               pulseId={keyPulse?.direction === direction ? keyPulse.id : null}
                                               disabled={!target || !canNavigateWithArrows}
                                               onClick={() => _navigateToAdjacentSection(target)}/>
                    ))}
                </div>,
                controlsHost
            )}

            {cloudGuide && (
                <div
                    className={`layout-slideshow-transition-guide layout-slideshow-transition-guide-${cloudGuide.direction} layout-slideshow-transition-guide-${cloudGuide.phase}`}
                    role="status"
                    aria-label={cloudGuide.ariaLabel}
                >
                    <span className="layout-slideshow-transition-destination">
                        <span className="layout-slideshow-transition-cloud-glow" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-cloud-sheen" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-cloud-puff layout-slideshow-transition-cloud-puff-1" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-cloud-puff layout-slideshow-transition-cloud-puff-2" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-cloud-puff layout-slideshow-transition-cloud-puff-3" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-cloud-puff layout-slideshow-transition-cloud-puff-4" aria-hidden="true"/>
                        <span className="layout-slideshow-transition-direction" aria-hidden="true">
                            <i className={`fa-solid ${cloudGuide.direction === "forward" ? "fa-arrow-right-long" : "fa-arrow-left-long"}`} aria-hidden="true"/>
                        </span>
                        <span
                            className="layout-slideshow-transition-label"
                            dangerouslySetInnerHTML={{ __html: cloudGuide.label }}
                        />
                        <i className={cloudGuide.link.faIcon} aria-hidden="true"/>
                    </span>
                </div>
            )}
        </div>
    )
}

/** Open tab width; keep in sync with --adjacent-tab-width in LayoutSlideshow.scss. */
const ADJACENT_TAB_WIDTH = 30
/** Gap between the page edge and a tab hanging outside it. */
const ADJACENT_OUTSIDE_GAP = 4

/**
 * Places the two edge tabs as far out of the way as possible:
 *  - "outside": the gutter beside the page can hold the open tab, so it hangs
 *    just outside the page edge, never over the page;
 *  - "edge": no room outside (the page meets the sidebar or the screen edge),
 *    so it hugs that boundary.
 * At rest only a thin sliver shows on the side touching the page edge (or the
 * boundary). Tabs are always on screen and centred on the visible page.
 */
function useAdjacentControlGeometry(slideshowRef) {
    const [geometry, setGeometry] = useState(null)

    useLayoutEffect(() => {
        const slideshowElement = slideshowRef.current
        if(!slideshowElement)
            return undefined

        let measureFrameId = null
        let settleFrameId = null
        let isDisposed = false

        const measure = () => {
            const pageElement = slideshowElement.closest(".layout-navigation-children-inner") || slideshowElement
            const layoutElement = pageElement.closest(".layout-navigation-wrapper")
            const navigationElement = layoutElement?.querySelector(":scope > nav.nav-sidebar")
            const scrollViewport = slideshowElement.querySelector("section.section-shown .scrollable")
            const rect = (scrollViewport || pageElement).getBoundingClientRect()
            const navigationRect = navigationElement?.getBoundingClientRect()
            const viewportWidth = window.visualViewport?.width || window.innerWidth
            const viewportHeight = window.visualViewport?.height || window.innerHeight
            const scrollbarWidth = scrollViewport ? Math.max(0, scrollViewport.offsetWidth - scrollViewport.clientWidth) : 0

            const visibleTop = Math.max(0, rect.top)
            const visibleBottom = Math.min(viewportHeight, rect.bottom)
            const centerY = visibleBottom > visibleTop ?
                visibleTop + (visibleBottom - visibleTop) / 2 :
                viewportHeight / 2

            const leftEdge = Math.max(0, navigationRect?.right ?? 0)
            const rightEdge = viewportWidth
            const leftGutter = rect.left - leftEdge
            const rightGutter = rightEdge - rect.right
            const fitsOutside = (gutter) => gutter >= ADJACENT_TAB_WIDTH + ADJACENT_OUTSIDE_GAP * 2

            const previousOutside = fitsOutside(leftGutter)
            const nextOutside = fitsOutside(rightGutter)
            const previousX = previousOutside ?
                rect.left - ADJACENT_OUTSIDE_GAP - ADJACENT_TAB_WIDTH :
                Math.max(leftEdge, rect.left)
            const nextX = nextOutside ?
                rect.right + ADJACENT_OUTSIDE_GAP :
                Math.min(rightEdge, rect.right - scrollbarWidth) - ADJACENT_TAB_WIDTH

            if(![centerY, previousX, nextX].every(Number.isFinite))
                return

            const next = {
                style: {
                    "--adjacent-control-opacity": "1",
                    "--adjacent-control-center-y": `${Math.round(centerY)}px`,
                    "--adjacent-control-previous-x": `${Math.round(previousX)}px`,
                    "--adjacent-control-next-x": `${Math.round(nextX)}px`
                },
                placement: {
                    previous: previousOutside ? "outside" : "edge",
                    next: nextOutside ? "outside" : "edge"
                }
            }

            // Skip identical results: measuring runs on many layout signals.
            setGeometry((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next)
        }

        const scheduleMeasure = () => {
            if(measureFrameId !== null)
                return

            measureFrameId = window.requestAnimationFrame(() => {
                measureFrameId = null
                measure()
            })
        }

        const settleMeasurements = (framesRemaining = 24) => {
            if(isDisposed)
                return

            measure()
            if(framesRemaining <= 1)
                return

            settleFrameId = window.requestAnimationFrame(() => settleMeasurements(framesRemaining - 1))
        }

        settleMeasurements()

        const resizeObserver = new ResizeObserver(scheduleMeasure)
        resizeObserver.observe(slideshowElement)

        const pageElement = slideshowElement.closest(".layout-navigation-children-inner")
        if(pageElement)
            resizeObserver.observe(pageElement)

        const layoutElement = slideshowElement.closest(".layout-navigation-wrapper")
        const navigationElement = layoutElement?.querySelector(":scope > nav.nav-sidebar")
        const scrollViewport = slideshowElement.querySelector("section.section-shown .scrollable")
        if(layoutElement)
            resizeObserver.observe(layoutElement)
        if(navigationElement)
            resizeObserver.observe(navigationElement)
        if(scrollViewport)
            resizeObserver.observe(scrollViewport)

        const mutationObserver = new MutationObserver(scheduleMeasure)
        const mutationOptions = {
            attributes: true,
            attributeFilter: ["class", "style"]
        }
        mutationObserver.observe(layoutElement || pageElement || slideshowElement, mutationOptions)
        if(pageElement && pageElement !== layoutElement)
            mutationObserver.observe(pageElement, mutationOptions)
        if(navigationElement)
            mutationObserver.observe(navigationElement, mutationOptions)
        mutationObserver.observe(slideshowElement, {
            attributes: true,
            attributeFilter: ["class"],
            subtree: true
        })

        const settleAfterFonts = () => settleMeasurements(8)
        document.fonts?.ready.then(settleAfterFonts)

        window.addEventListener("load", settleAfterFonts)
        window.addEventListener("resize", scheduleMeasure)
        layoutElement?.addEventListener("transitionend", scheduleMeasure)
        window.visualViewport?.addEventListener("resize", scheduleMeasure)
        window.visualViewport?.addEventListener("scroll", scheduleMeasure)

        return () => {
            isDisposed = true
            resizeObserver.disconnect()
            mutationObserver.disconnect()
            if(measureFrameId !== null)
                window.cancelAnimationFrame(measureFrameId)
            if(settleFrameId !== null)
                window.cancelAnimationFrame(settleFrameId)
            window.removeEventListener("load", settleAfterFonts)
            window.removeEventListener("resize", scheduleMeasure)
            layoutElement?.removeEventListener("transitionend", scheduleMeasure)
            window.visualViewport?.removeEventListener("resize", scheduleMeasure)
            window.visualViewport?.removeEventListener("scroll", scheduleMeasure)
        }
    }, [slideshowRef])

    return geometry || {
        style: {
            "--adjacent-control-opacity": "0",
            "--adjacent-control-center-y": "50vh",
            "--adjacent-control-previous-x": "0px",
            "--adjacent-control-next-x": "calc(100vw - 30px)"
        },
        placement: {previous: "edge", next: "edge"}
    }
}

/**
 * Desktop edge tab for the previous/next section. At rest a thin sliver on
 * the page edge; on hover/focus it opens into a tab with a chevron and a card
 * slides out towards the page with the destination's icon, name and position. Hovering also preloads the destination.
 */
function AdjacentSectionButton({ direction, target, link, label, position, placement, pulseId, disabled, onClick }) {
    const language = useLanguage()
    const isPrevious = direction === "previous"
    const directionLabel = language.getString(isPrevious ? "adjacent_previous" : "adjacent_next")
    const chevronClass = isPrevious ? "fa-solid fa-chevron-left" : "fa-solid fa-chevron-right"
    const ariaLabel = label ? `${directionLabel}: ${label}` : directionLabel
    const classes = [
        "layout-slideshow-adjacent-button",
        `layout-slideshow-adjacent-button-${direction}`,
        `layout-slideshow-adjacent-button-${placement}`,
        pulseId ? "layout-slideshow-adjacent-button-pulse" : ""
    ].filter(Boolean).join(" ")

    const preload = () => {
        if(target && !disabled)
            preloadSectionArticles(target)
    }

    return (
        <button className={classes}
                type="button"
                data-direction={direction}
                aria-label={ariaLabel}
                aria-keyshortcuts={isPrevious ? "ArrowLeft" : "ArrowRight"}
                disabled={disabled}
                onPointerEnter={preload}
                onFocus={preload}
                onClick={onClick}>
            <span className="layout-slideshow-adjacent-handle"
                  key={pulseId || "rest"}
                  aria-hidden="true">
                <i className={`layout-slideshow-adjacent-chevron ${chevronClass}`}/>
            </span>

            {target && (
                <span className="layout-slideshow-adjacent-card"
                      aria-hidden="true">
                    <span className="layout-slideshow-adjacent-card-icon">
                        <i className={link?.faIcon || chevronClass}/>
                    </span>
                    <span className="layout-slideshow-adjacent-card-text">
                        <span className="layout-slideshow-adjacent-card-eyebrow">
                            {directionLabel}
                            {position && (
                                <span className="layout-slideshow-adjacent-card-position">
                                    {position.index}/{position.count}
                                </span>
                            )}
                        </span>
                        <span className="layout-slideshow-adjacent-card-label">{label}</span>
                    </span>
                </span>
            )}
        </button>
    )
}

function _getAdjacentSection(sections, currentSectionIndex, offset) {
    if(!Array.isArray(sections) || sections.length <= 1 || currentSectionIndex < 0)
        return null

    const nextIndex = (currentSectionIndex + offset + sections.length) % sections.length
    return sections[nextIndex]
}

function _resolveTransitionDirection(currentSectionIndex, previousSectionIndex, sectionCount) {
    if(currentSectionIndex < 0 || previousSectionIndex < 0)
        return "forward"

    if(previousSectionIndex === sectionCount - 1 && currentSectionIndex === 0)
        return "forward"

    if(previousSectionIndex === 0 && currentSectionIndex === sectionCount - 1)
        return "backward"

    return currentSectionIndex < previousSectionIndex ? "backward" : "forward"
}

function _isEditableNavigationTarget(target) {
    if(!target || !(target instanceof Element))
        return false

    const tagName = target.tagName?.toLowerCase()
    if(tagName === "input" || tagName === "textarea" || tagName === "select")
        return true

    if(target.isContentEditable)
        return true

    return Boolean(target.closest?.('[contenteditable="true"], input, textarea, select, [role="textbox"]'))
}

export default LayoutSlideshow
