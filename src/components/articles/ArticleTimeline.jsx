import "./ArticleTimeline.scss"
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import Article from "./base/Article.jsx"
import AvatarView from "../generic/AvatarView.jsx"
import ImageView from "../generic/ImageView.jsx"
import StandardButton from "../buttons/StandardButton.jsx"
import {useLanguage} from "../../providers/LanguageProvider.jsx"
import {useViewport} from "../../providers/ViewportProvider.jsx"
import {ArticleItemInfoForTimelines, ArticleItemInfoForTimelinesHeader, ArticleItemInfoForTimelinesBody, ArticleItemInfoForTimelinesPreviewFooter} from "./partials/ArticleItemInfoForTimelines.jsx"
import Link from "../generic/Link.jsx"
import GalleryLink from "../generic/GalleryLink.jsx"
import {useUtils} from "../../hooks/utils.js"

const FINE_POINTER_MEDIA_QUERY = "(hover: hover) and (pointer: fine)"
const EDUCATION_YEAR_AXIS_NEWEST_INTERVAL_WEIGHT = 1.75
const EDUCATION_YEAR_AXIS_OLDEST_INTERVAL_WEIGHT = 1
const EDUCATION_CRYSTAL_COLORS_BY_ID = {
    6: "#ff2d3f", // Erasmus: red
    2: "#005b3c", // THM: dark green
    3: "#c7d2de", // BWS: metallic silver
    1: "#123a8f", // Provadis: dark blue
    4: "#8b35dc", // EDS: purple
    5: "#c46a2e", // Primary school: vibrant brown
    7: "#39ff14", // Life: bright green
}

function getEducationCrystalColor(itemId) {
    return EDUCATION_CRYSTAL_COLORS_BY_ID[itemId] || "#60a5fa"
}

function getEducationYearTicks(items) {
    const years = items.flatMap(item => [item.dateStart, item.dateEnd])
        .filter(date => date instanceof Date && Number.isFinite(date.getTime()))
        .map(date => date.getFullYear())

    if(!years.length)
        return []

    const firstYear = Math.min(...years)
    const lastYear = Math.max(...years)
    const range = lastYear - firstYear
    const intervalWeights = Array.from({length: range}, (_, index) => {
        const progress = range <= 1 ? 0 : index / (range - 1)
        return EDUCATION_YEAR_AXIS_NEWEST_INTERVAL_WEIGHT +
            (EDUCATION_YEAR_AXIS_OLDEST_INTERVAL_WEIGHT - EDUCATION_YEAR_AXIS_NEWEST_INTERVAL_WEIGHT) * progress
    })
    const totalIntervalWeight = intervalWeights.reduce((total, weight) => total + weight, 0)

    return Array.from({length: range + 1}, (_, index) => {
        const year = lastYear - index
        const elapsedWeight = intervalWeights.slice(0, index).reduce((total, weight) => total + weight, 0)
        const position = range === 0 ? 50 : elapsedWeight / totalIntervalWeight * 100
        return {year, position}
    })
}

function buildEducationTimelinePath(listElement) {
    if(!listElement)
        return null

    const listRect = listElement.getBoundingClientRect()
    const stageRect = listElement.closest('.article-timeline-items-stage--education')?.getBoundingClientRect()
    const articleRect = listElement.closest('article')?.getBoundingClientRect()
    const clipHeight = Math.max(0, (articleRect?.bottom ?? listRect.bottom) - listRect.top)
    const pathHeight = Math.max(listRect.height, clipHeight)
    const avatars = [...listElement.querySelectorAll(":scope > .article-timeline-item .article-timeline-item-avatar-wrapper")]
    if(avatars.length < 2 || listRect.width <= 0 || listRect.height <= 0)
        return null

    const points = avatars.map(avatar => {
        const rect = avatar.getBoundingClientRect()
        return {
            x: rect.left + rect.width / 2 - listRect.left,
            y: rect.top + rect.height / 2 - listRect.top,
            size: Math.min(rect.width, rect.height)
        }
    })
    const segments = []
    for(let index = 0; index < points.length - 1; index++) {
        const start = points[index]
        const end = points[index + 1]
        const deltaY = end.y - start.y
        const deltaX = end.x - start.x
        const idealAmplitude = Math.min(start.size * 1.7, listRect.width * 0.34, 240)
        const safeEdge = 24
        const leftAmplitude = Math.max(0, Math.min(idealAmplitude, Math.min(start.x, end.x) - safeEdge))
        const rightAmplitude = Math.max(0, Math.min(idealAmplitude, listRect.width - Math.max(start.x, end.x) - safeEdge))
        const midpointX = start.x + deltaX * 0.5
        const midpointY = start.y + deltaY * 0.5
        const verticalAmplitude = Math.max(start.size * 0.38, Math.min(deltaY * 0.12, listRect.height * 0.06))
        const phase = index * 0.83 + (index % 2 === 0 ? 0 : Math.PI * 0.31)
        const sampleCount = 96
        const weaveKnots = Array.from({length: sampleCount - 1}, (_, knotIndex) => {
            const step = knotIndex + 1
            const progress = step / sampleCount
            const envelope = Math.sin(Math.PI * progress) ** 0.58
            const xWave = Math.max(-1, Math.min(1,
                0.78 * Math.sin(2 * Math.PI * 3 * progress + phase) +
                0.22 * Math.sin(2 * Math.PI * 5 * progress - phase * 0.65)
            ))
            const yWave =
                0.72 * Math.sin(2 * Math.PI * 2 * progress + phase * 0.5) +
                0.28 * Math.sin(2 * Math.PI * 3 * progress - phase * 0.75)

            return {
                progress,
                x: start.x + deltaX * progress + (xWave < 0 ? leftAmplitude : rightAmplitude) * xWave * envelope,
                y: start.y + deltaY * progress + verticalAmplitude * yWave * envelope
            }
        })
        const curvePoints = [
            {x: start.x, y: start.y},
            ...weaveKnots.map(({x, y}) => ({x, y})),
            {x: end.x, y: end.y}
        ]
        const commands = [`M ${start.x} ${start.y}`]

        // Compact, low-amplitude waves create small rounded swirls while
        // keeping the path close to the avatar-to-avatar route.
        for(let knotIndex = 0; knotIndex < curvePoints.length - 1; knotIndex++) {
            const previous = curvePoints[Math.max(0, knotIndex - 1)]
            const current = curvePoints[knotIndex]
            const next = curvePoints[knotIndex + 1]
            const following = curvePoints[Math.min(curvePoints.length - 1, knotIndex + 2)]
            const tension = 0.9
            const control1 = {
                x: current.x + (next.x - previous.x) * tension / 6,
                y: current.y + (next.y - previous.y) * tension / 6
            }
            const control2 = {
                x: next.x - (following.x - current.x) * tension / 6,
                y: next.y - (following.y - current.y) * tension / 6
            }
            commands.push(`C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${next.x} ${next.y}`)
        }

        segments.push({
            path: commands.join(" "),
            startX: start.x,
            startY: start.y,
            endX: end.x,
            endY: end.y,
            index
        })
    }

    // The final avatar also has a short continuation through the remaining
    // article space. Earlier spans always use the full, unclipped item layout.
    const lastPoint = points[points.length - 1]
    const tailLength = pathHeight - lastPoint.y
    if(tailLength > 0) {
        const tailX = Math.min(listRect.width - 24, lastPoint.x + Math.min(lastPoint.size * 0.4, listRect.width * 0.1))
        segments.push({
            path: `M ${lastPoint.x} ${lastPoint.y} C ${lastPoint.x} ${lastPoint.y + tailLength * 0.3}, ${tailX} ${pathHeight - tailLength * 0.3}, ${lastPoint.x} ${pathHeight}`,
            startX: lastPoint.x,
            startY: lastPoint.y,
            endX: lastPoint.x,
            endY: pathHeight,
            index: points.length - 1
        })
    }

    return {
        segments,
        width: listRect.width,
        height: pathHeight,
        left: listRect.left - (stageRect?.left ?? listRect.left),
        top: listRect.top - (stageRect?.top ?? listRect.top),
        clipHeight
    }
}

/**
 * @param {ArticleDataWrapper} dataWrapper
 * @param {Number} id
 * @return {JSX.Element}
 * @constructor
 */
const RAIL_RULE_HOSTS = [
    {selector: ".article-timeline-item-info-for-timelines-header-title", pseudo: "::after"},
    {selector: ".article-timeline-item-info-for-timelines-body", pseudo: "::before"},
    // The vertical divider between metadata and actions takes the rail colour
    // at the same height, so it samples the gradient at the rail's x.
    {selector: ".article-timeline-item-info-preview-footer--meta-end", pseudo: "::before", atRail: true}
]

/** Space kept between the metadata text and a circle beside it, in px. */
const META_CIRCLE_GAP_PX = 10

function _setStyleVar(element, name, value) {
    if(element.style.getPropertyValue(name) !== value)
        element.style.setProperty(name, value)
}

/**
 * Writings separators take their colour from the rail where they meet it.
 * The rail is the entry frame's border, painted with --timeline-writing-gradient
 * across the frame's border box. Each separator paints the same gradient, sized
 * to that box and offset by the separator's position inside it, so every pixel
 * of the line matches the rail colour at the same point.
 *
 * The metadata row can sit beside the entry's circle (when the title is short
 * of the circle's height). It is then inset by exactly how far the circle
 * reaches into it, plus a gap, via --meta-circle-inset on the band.
 * @param {HTMLElement} listElement
 */
function mapRailRules(listElement) {
    listElement.querySelectorAll(":scope > li.article-timeline-item").forEach(item => {
        const frame = item.querySelector(".article-timeline-item-content")
        if(!frame)
            return

        const frameRect = frame.getBoundingClientRect()
        // Layout px; the rects also carry any transform (section transitions).
        const scale = frame.offsetWidth ? frameRect.width / frame.offsetWidth : 1
        if(!scale)
            return

        const frameStyle = getComputedStyle(frame)
        const borderLeft = parseFloat(frameStyle.borderLeftWidth) || 0
        const borderRight = parseFloat(frameStyle.borderRightWidth) || 0
        const railX = borderRight >= borderLeft ?
            frame.offsetWidth - borderRight / 2 :
            borderLeft / 2
        const size = `${frame.offsetWidth}px ${frame.offsetHeight}px`

        RAIL_RULE_HOSTS.forEach(({selector, pseudo, atRail}) => {
            const host = frame.querySelector(selector)
            if(!host)
                return

            const rule = getComputedStyle(host, pseudo)
            const left = parseFloat(rule.left)
            const top = parseFloat(rule.top)
            if(!Number.isFinite(left) || !Number.isFinite(top))
                return

            const hostRect = host.getBoundingClientRect()
            const x = atRail ?
                railX - (parseFloat(rule.width) || 0) / 2 :
                (hostRect.left - frameRect.left) / scale + host.clientLeft + left
            const y = (hostRect.top - frameRect.top) / scale + host.clientTop + top
            _setStyleVar(host, "--rail-rule-size", size)
            _setStyleVar(host, "--rail-rule-position", `${(-x).toFixed(1)}px ${(-y).toFixed(1)}px`)
        })

        _fitMetaBesideCircle(item, frame, scale)
    })
    listElement.dataset.railRules = "mapped"
}

function _fitMetaBesideCircle(item, frame, scale) {
    const band = frame.querySelector(".article-timeline-item-info-for-timelines-header-meta-band")
    const list = band?.querySelector(":scope > ul")
    const circle = item.querySelector(".article-timeline-item-avatar-wrapper > *")
    if(!band || !list || !circle)
        return

    const bandRect = band.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    const circleRect = circle.getBoundingClientRect()
    let inset = 0
    if(circleRect.width > 0 && listRect.height > 0) {
        const radius = circleRect.width / 2 + META_CIRCLE_GAP_PX * scale
        const cx = circleRect.left + circleRect.width / 2
        const cy = circleRect.top + circleRect.height / 2
        const dy = cy < listRect.top ? listRect.top - cy : (cy > listRect.bottom ? cy - listRect.bottom : 0)
        if(dy < radius) {
            const halfChord = Math.sqrt(radius * radius - dy * dy)
            const circleOnRight = cx > bandRect.left + bandRect.width / 2
            inset = circleOnRight ?
                bandRect.right - (cx - halfChord) :
                (cx + halfChord) - bandRect.left
        }
    }

    _setStyleVar(band, "--meta-circle-inset", `${Math.max(0, inset / scale).toFixed(1)}px`)
}

function ArticleTimeline({ dataWrapper, id }) {
    const [selectedItemCategoryId, setSelectedItemCategoryId] = useState(null)
    const isMyArtTimeline = useMemo(() => {
        return Boolean(dataWrapper?.uniqueId?.includes("section-my-art"))
    }, [dataWrapper?.uniqueId])
    const isExperienceTimeline = useMemo(() => {
        return Boolean(dataWrapper?.uniqueId?.includes("section-experience"))
    }, [dataWrapper?.uniqueId])
    const isEducationTimeline = useMemo(() => {
        return Boolean(dataWrapper?.uniqueId?.includes("section-education"))
    }, [dataWrapper?.uniqueId])
    const isPhotographyTimeline = dataWrapper?.settings?.timelineVariant === "art-photography"
    const isDigitalExpressionTimeline = dataWrapper?.settings?.timelineVariant === "art-digital-expression"
    const isWritingsTimeline = Boolean(dataWrapper?.uniqueId?.includes("section-my-writings"))
    const timelineVariantClass = useMemo(() => {
        const timelineVariant = dataWrapper?.settings?.timelineVariant
        return timelineVariant ? `article-timeline--${timelineVariant}` : ""
    }, [dataWrapper?.settings?.timelineVariant])

    return (
        <Article id={dataWrapper.uniqueId}
                 type={Article.Types.SPACING_DEFAULT}
                 dataWrapper={dataWrapper}
                 className={`article-timeline ${isMyArtTimeline ? "article-timeline--my-art" : ""} ${isExperienceTimeline ? "article-timeline--experience" : ""} ${isEducationTimeline ? "article-timeline--education" : ""} ${timelineVariantClass}`}
                 selectedItemCategoryId={selectedItemCategoryId}
                 setSelectedItemCategoryId={setSelectedItemCategoryId}>
            <ArticleTimelineItems dataWrapper={dataWrapper}
                                  selectedItemCategoryId={selectedItemCategoryId}
                                  isMyArtTimeline={isMyArtTimeline}
                                  isExperienceTimeline={isExperienceTimeline}
                                  isEducationTimeline={isEducationTimeline}
                                  isPhotographyTimeline={isPhotographyTimeline}
                                  isDigitalExpressionTimeline={isDigitalExpressionTimeline}
                                  isWritingsTimeline={isWritingsTimeline}/>
        </Article>
    )
}

/**
 * @param {ArticleDataWrapper} dataWrapper
 * @param {String} selectedItemCategoryId
 * @return {JSX.Element}
 * @constructor
 */
function ArticleTimelineItems({ dataWrapper, selectedItemCategoryId, isMyArtTimeline = false, isExperienceTimeline = false, isEducationTimeline = false, isPhotographyTimeline = false, isDigitalExpressionTimeline = false, isWritingsTimeline = false }) {
    const language = useLanguage()
    const utils = useUtils()
    const viewport = useViewport()
    const filteredItems = dataWrapper.getOrderedItemsFilteredBy(selectedItemCategoryId)
    const initialVisibleItems = dataWrapper.settings.maxRowsCollapseThreshold || filteredItems.length
    const [visibleItems, setVisibleItems] = useState(initialVisibleItems)
    const listRef = useRef(null)
    const [avatarColumnSizePx, setAvatarColumnSizePx] = useState(null)
    const [artItemHeightsPx, setArtItemHeightsPx] = useState([])
    const [timelineOffsetsPx, setTimelineOffsetsPx] = useState({
        topOffsetPx: null,
        bottomOffsetPx: null
    })
    const [educationTimelinePath, setEducationTimelinePath] = useState(null)
    const [educationTimelineViewportHeightPx, setEducationTimelineViewportHeightPx] = useState(null)
    const [educationTimelineFullHeightPx, setEducationTimelineFullHeightPx] = useState(null)
    const [expandedEducationItemIds, setExpandedEducationItemIds] = useState(() => new Set())
    const [activeOverlayItemId, setActiveOverlayItemId] = useState(null)
    const [supportsFinePointer, setSupportsFinePointer] = useState(() => {
        if(typeof window === "undefined" || !isExperienceTimeline)
            return true

        return utils.device.canHoverWithFinePointer()
    })
    const usesTimelineLineOffsets = isMyArtTimeline || isExperienceTimeline || isEducationTimeline
    const usesArtItemHeightMeasurement = isMyArtTimeline
    const usesTapOverlay = isExperienceTimeline && !supportsFinePointer

    useEffect(() => {
        setVisibleItems(Math.min(initialVisibleItems, filteredItems.length))
    }, [initialVisibleItems, filteredItems.length, selectedItemCategoryId])

    const visibleItemCount = Math.min(visibleItems, filteredItems.length)
    const visibleItemWrappers = filteredItems.slice(0, visibleItemCount)
    const timelineItemWrappers = isEducationTimeline ? filteredItems : visibleItemWrappers
    const canExpand = visibleItemCount < filteredItems.length
    const educationYearTicks = isEducationTimeline ?
        getEducationYearTicks(dataWrapper.getOrderedItemsFilteredBy(null)) :
        []
    const educationTimelineStageStyle = isEducationTimeline ? {
        ...(Number.isFinite(educationTimelineViewportHeightPx) ? {height: `${educationTimelineViewportHeightPx}px`} : {}),
        ...(Number.isFinite(educationTimelineFullHeightPx) ? {"--education-timeline-full-height": `${educationTimelineFullHeightPx}px`} : {})
    } : undefined

    useEffect(() => {
        if(!isExperienceTimeline || typeof window === "undefined" || !window.matchMedia)
            return

        const mediaQuery = window.matchMedia(FINE_POINTER_MEDIA_QUERY)
        const update = () => setSupportsFinePointer(mediaQuery.matches)

        update()

        if(mediaQuery.addEventListener) {
            mediaQuery.addEventListener("change", update)
            return () => mediaQuery.removeEventListener("change", update)
        }

        mediaQuery.addListener(update)
        return () => mediaQuery.removeListener(update)
    }, [isExperienceTimeline])

    useEffect(() => {
        if(usesTapOverlay)
            return

        setActiveOverlayItemId(null)
    }, [usesTapOverlay])

    useEffect(() => {
        if(activeOverlayItemId === null)
            return

        const isActiveItemVisible = visibleItemWrappers.some(itemWrapper => itemWrapper.id === activeOverlayItemId)
        if(!isActiveItemVisible)
            setActiveOverlayItemId(null)
    }, [activeOverlayItemId, visibleItemWrappers])

    useEffect(() => {
        if(!usesTapOverlay || activeOverlayItemId === null)
            return

        const handlePointerDown = event => {
            const listElement = listRef.current
            const target = event.target

            if(!listElement || !(target instanceof Element)) {
                setActiveOverlayItemId(null)
                return
            }

            if(!listElement.contains(target)) {
                setActiveOverlayItemId(null)
                return
            }

            const targetItem = target.closest(".article-timeline-item--experience")
            if(!targetItem) {
                setActiveOverlayItemId(null)
                return
            }

            const targetItemId = Number(targetItem.getAttribute("data-overlay-item-id"))
            if(targetItemId === activeOverlayItemId)
                return
        }

        document.addEventListener("pointerdown", handlePointerDown, true)
        return () => document.removeEventListener("pointerdown", handlePointerDown, true)
    }, [usesTapOverlay, activeOverlayItemId])

    useEffect(() => {
        if(!usesArtItemHeightMeasurement)
            return

        setArtItemHeightsPx(Array(visibleItemWrappers.length).fill(null))
    }, [usesArtItemHeightMeasurement, visibleItemWrappers.length, selectedItemCategoryId])

    useLayoutEffect(() => {
        if(!isExperienceTimeline && !isEducationTimeline)
            return

        const listElement = listRef.current
        if(!listElement)
            return

        const _updateOffsets = () => {
            const listRect = listElement.getBoundingClientRect()

            if(isEducationTimeline) {
                const itemElements = listElement.querySelectorAll(":scope > .article-timeline-item")
                // Collapsed avatars follow the header; expanded avatars use
                // the available space above it without crossing the prior row.
                itemElements.forEach((itemElement, index) => {
                    const header = itemElement.querySelector('.article-timeline-item-info-for-timelines-header')
                    const avatar = itemElement.querySelector('.article-timeline-item-avatar-wrapper')
                    if(!header || !avatar)
                        return
                    const itemRect = itemElement.getBoundingClientRect()
                    const headerRect = header.getBoundingClientRect()
                    const avatarTop = Math.max(8, headerRect.top - itemRect.top + (headerRect.height - avatar.offsetHeight) / 2)
                    const offset = `${Math.round(avatarTop * 100) / 100}px`
                    if(itemElement.style.getPropertyValue('--education-avatar-top') !== offset)
                        itemElement.style.setProperty('--education-avatar-top', offset)

                    const previousItem = itemElements[index - 1]
                    const previousAvatar = previousItem?.querySelector('.article-timeline-item-avatar')
                    const safeTop = Math.max(
                        listRect.top,
                        previousItem ? previousItem.getBoundingClientRect().bottom + 8 : listRect.top,
                        previousAvatar ? previousAvatar.getBoundingClientRect().bottom + 8 : listRect.top
                    )
                    // Allow for the outer frame's rotation/scale and its edge
                    // halo, including the logo's 120% expanded size.
                    const frameClearance = Math.max(avatar.offsetWidth, avatar.offsetHeight) * 0.09 + 6
                    const expandedTop = safeTop - itemRect.top + frameClearance
                    const expandedOffset = `${Math.round(expandedTop * 100) / 100}px`
                    if(itemElement.style.getPropertyValue('--education-avatar-expanded-top') !== expandedOffset)
                        itemElement.style.setProperty('--education-avatar-expanded-top', expandedOffset)
                })
                const lastVisibleItem = itemElements[Math.max(0, Math.min(visibleItemCount, itemElements.length) - 1)]
                const viewportHeightPx = lastVisibleItem ?
                    Math.ceil(lastVisibleItem.getBoundingClientRect().bottom - listRect.top) :
                    0
                const fullHeightPx = Math.ceil(listElement.scrollHeight)

                setEducationTimelineViewportHeightPx(current => current === viewportHeightPx ? current : viewportHeightPx)
                setEducationTimelineFullHeightPx(current => current === fullHeightPx ? current : fullHeightPx)

                const nextPath = buildEducationTimelinePath(listElement)
                setEducationTimelinePath(current => {
                    if(current?.width === nextPath?.width && current?.height === nextPath?.height &&
                        current?.left === nextPath?.left && current?.top === nextPath?.top &&
                        current?.clipHeight === nextPath?.clipHeight &&
                        current?.segments.length === nextPath?.segments.length &&
                        current?.segments.every((segment, index) => segment.path === nextPath.segments[index].path))
                        return current
                    return nextPath
                })
            }

            const avatarSelector = isExperienceTimeline ?
                ".article-timeline-item-avatar-wrapper--experience" :
                ".article-timeline-item-avatar-wrapper"
            const avatarElements = listElement.querySelectorAll(avatarSelector)
            if(!avatarElements.length) {
                setTimelineOffsetsPx(currentValue => {
                    if(currentValue.topOffsetPx === null && currentValue.bottomOffsetPx === null)
                        return currentValue

                    return {
                        topOffsetPx: null,
                        bottomOffsetPx: null
                    }
                })
                return
            }

            const articleRect = listElement.closest("article")?.getBoundingClientRect()
            const firstRect = avatarElements[0].getBoundingClientRect()
            const lastRect = avatarElements[avatarElements.length - 1].getBoundingClientRect()
            const topOffsetPx = Math.max(0, Math.round((firstRect.top - listRect.top) + firstRect.height / 2))
            const bottomOffsetPx = isExperienceTimeline ?
                Math.max(0, Math.round((articleRect?.bottom ?? listRect.bottom) - listRect.bottom)) :
                Math.max(0, Math.round(listRect.bottom - (lastRect.top + lastRect.height / 2)))

            setTimelineOffsetsPx(currentValue => {
                if(currentValue.topOffsetPx === topOffsetPx && currentValue.bottomOffsetPx === bottomOffsetPx)
                    return currentValue

                return {
                    topOffsetPx,
                    bottomOffsetPx
                }
            })
        }

        _updateOffsets()

        // Moving the avatar does not resize its wrapper. Follow its CSS motion
        // explicitly so the winding connector stays attached while it glides.
        const movingAvatars = new Set()
        let avatarAnimationFrame = null
        const followAvatars = () => {
            avatarAnimationFrame = null
            _updateOffsets()
            if(movingAvatars.size)
                avatarAnimationFrame = requestAnimationFrame(followAvatars)
        }
        const onAvatarTransition = event => {
            if(event.propertyName !== 'top' || !event.target.classList.contains('article-timeline-item-avatar-wrapper'))
                return
            if(event.type === 'transitionrun') {
                movingAvatars.add(event.target)
                if(avatarAnimationFrame === null)
                    avatarAnimationFrame = requestAnimationFrame(followAvatars)
            } else {
                movingAvatars.delete(event.target)
                _updateOffsets()
            }
        }
        if(isEducationTimeline) {
            listElement.addEventListener('transitionrun', onAvatarTransition)
            listElement.addEventListener('transitionend', onAvatarTransition)
            listElement.addEventListener('transitioncancel', onAvatarTransition)
        }
        // The text-gap anchor can move without resizing either the row or its
        // avatar. Follow that first-row style update as well as size changes.
        const firstExperienceRow = isExperienceTimeline ? listElement.querySelector('.article-timeline-item--experience') : null
        const positionObserver = firstExperienceRow && typeof MutationObserver !== 'undefined' ? new MutationObserver(_updateOffsets) : null
        if(positionObserver)
            positionObserver.observe(firstExperienceRow, {attributes: true, attributeFilter: ['style']})
        const cleanupAvatarMotion = () => {
            positionObserver?.disconnect()
            if(avatarAnimationFrame !== null)
                cancelAnimationFrame(avatarAnimationFrame)
            listElement.removeEventListener('transitionrun', onAvatarTransition)
            listElement.removeEventListener('transitionend', onAvatarTransition)
            listElement.removeEventListener('transitioncancel', onAvatarTransition)
        }

        if(typeof ResizeObserver !== "undefined") {
            const resizeObserver = new ResizeObserver(() => _updateOffsets())
            resizeObserver.observe(listElement)
            if(isEducationTimeline && listElement.closest('article'))
                resizeObserver.observe(listElement.closest('article'))
            const itemSelector = isExperienceTimeline ?
                ".article-timeline-item--experience" :
                ".article-timeline-item"
            const avatarSelector = isExperienceTimeline ?
                ".article-timeline-item-avatar-wrapper--experience" :
                ".article-timeline-item-avatar-wrapper"

            listElement.querySelectorAll(itemSelector).forEach(itemElement => resizeObserver.observe(itemElement))
            listElement.querySelectorAll(avatarSelector).forEach(avatarElement => resizeObserver.observe(avatarElement))
            if(isEducationTimeline)
                listElement.querySelectorAll('.article-timeline-item-info-for-timelines-header').forEach(header => resizeObserver.observe(header))
            return () => {
                resizeObserver.disconnect()
                cleanupAvatarMotion()
            }
        }

        window.addEventListener("resize", _updateOffsets)
        return () => {
            window.removeEventListener("resize", _updateOffsets)
            cleanupAvatarMotion()
        }
    }, [isExperienceTimeline, isEducationTimeline, visibleItemWrappers.length, visibleItemCount, selectedItemCategoryId, expandedEducationItemIds])

    useLayoutEffect(() => {
        const listElement = listRef.current
        if(!isWritingsTimeline || !listElement)
            return

        let frame = 0
        const schedule = () => {
            if(frame)
                return
            frame = requestAnimationFrame(() => {
                frame = 0
                mapRailRules(listElement)
            })
        }

        mapRailRules(listElement)
        document.fonts?.ready?.then(schedule)
        window.addEventListener("resize", schedule)
        const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null
        resizeObserver?.observe(listElement)
        listElement.querySelectorAll(":scope > li.article-timeline-item .article-timeline-item-content")
            .forEach(frameElement => resizeObserver?.observe(frameElement))

        return () => {
            cancelAnimationFrame(frame)
            window.removeEventListener("resize", schedule)
            resizeObserver?.disconnect()
        }
    }, [isWritingsTimeline, visibleItemCount, selectedItemCategoryId])

    useLayoutEffect(() => {
        if(!isMyArtTimeline)
            return

        const el = listRef.current
        if(!el)
            return

        const _readAvatarColumnSize = () => {
            const computed = getComputedStyle(el)
            const raw = computed.getPropertyValue("--avatar-size") || ""
            const parsed = parseFloat(raw)
            if(!Number.isFinite(parsed))
                return null
            return parsed
        }

        const _update = () => {
            const nextValue = _readAvatarColumnSize()
            setAvatarColumnSizePx(currentValue => currentValue === nextValue ? currentValue : nextValue)
        }

        _update()

        if(typeof ResizeObserver !== "undefined") {
            const ro = new ResizeObserver(() => _update())
            ro.observe(el)
            return () => ro.disconnect()
        }

        window.addEventListener("resize", _update)
        return () => window.removeEventListener("resize", _update)
    }, [isMyArtTimeline])

    const _expand = () => {
        setVisibleItems(currentValue => {
            if(isPhotographyTimeline)
                return filteredItems.length

            return Math.min(currentValue + 3, filteredItems.length)
        })
    }

    const _activateOverlay = useCallback((itemId) => {
        if(!usesTapOverlay)
            return

        setActiveOverlayItemId(itemId)
    }, [usesTapOverlay])

    const _toggleOverlay = useCallback((itemId) => {
        if(!usesTapOverlay)
            return

        setActiveOverlayItemId(currentItemId => currentItemId === itemId ? null : itemId)
    }, [usesTapOverlay])

    const _expandEducationItem = useCallback((itemId) => {
        if(!isEducationTimeline)
            return

        if(expandedEducationItemIds.has(itemId)) {
            setExpandedEducationItemIds(currentIds => {
                const nextIds = new Set(currentIds)
                nextIds.delete(itemId)
                return nextIds
            })
            return
        }
        setExpandedEducationItemIds(currentIds => new Set(currentIds).add(itemId))
    }, [expandedEducationItemIds, isEducationTimeline])

    const _onMyArtItemHeightChange = useCallback((itemIndex, heightPx) => {
        if(!usesArtItemHeightMeasurement)
            return

        if(!Number.isFinite(heightPx) || heightPx <= 0)
            return

        setArtItemHeightsPx(currentHeights => {
            if(itemIndex < 0 || itemIndex >= currentHeights.length)
                return currentHeights

            if(currentHeights[itemIndex] === heightPx)
                return currentHeights

            const nextHeights = [...currentHeights]
            nextHeights[itemIndex] = heightPx
            return nextHeights
        })
    }, [usesArtItemHeightMeasurement])

    const timelineLineOffsetsStyle = useMemo(() => {
        const style = {}
        if(isExperienceTimeline || isEducationTimeline) {
            if(Number.isFinite(timelineOffsetsPx.topOffsetPx))
                style["--timeline-line-top-offset"] = `${timelineOffsetsPx.topOffsetPx}px`

            if(Number.isFinite(timelineOffsetsPx.bottomOffsetPx))
                style["--timeline-line-bottom-offset"] = `${timelineOffsetsPx.bottomOffsetPx}px`

            return Object.keys(style).length ? style : null
        }

        if(!usesTimelineLineOffsets)
            return null

        const firstHeight = artItemHeightsPx[0]
        const lastHeight = artItemHeightsPx[artItemHeightsPx.length - 1]
        const topOffset = Number.isFinite(firstHeight) ? Math.round(firstHeight / 2) : null
        const bottomOffset = Number.isFinite(lastHeight) ? Math.round(lastHeight / 2) : null

        if(Number.isFinite(topOffset))
            style["--timeline-line-top-offset"] = `${topOffset}px`

        if(Number.isFinite(bottomOffset))
            style["--timeline-line-bottom-offset"] = `${bottomOffset}px`

        return style
    }, [usesTimelineLineOffsets, isExperienceTimeline, isEducationTimeline, artItemHeightsPx, timelineOffsetsPx])

    const TimelineClip = isEducationTimeline ? 'div' : React.Fragment

    return (
        <>
            <div className={`article-timeline-items-stage${isEducationTimeline ? " article-timeline-items-stage--education" : ""}`}
                 style={educationTimelineStageStyle}>
                {isEducationTimeline && educationTimelinePath && (
                    <svg className="article-timeline-education-snake"
                         viewBox={`0 0 ${educationTimelinePath.width} ${educationTimelinePath.height}`}
                         style={{
                             left: educationTimelinePath.left,
                             top: educationTimelinePath.top,
                             width: educationTimelinePath.width,
                             height: educationTimelinePath.height,
                             clipPath: `inset(0 0 ${Math.max(0, educationTimelinePath.height - educationTimelinePath.clipHeight)}px 0)`
                         }}
                         preserveAspectRatio="none"
                         aria-hidden="true">
                        <defs>
                            {educationTimelinePath.segments.map(segment => (
                                <linearGradient id={`education-timeline-crystal-${segment.index}`}
                                                gradientUnits="userSpaceOnUse"
                                                x1={segment.startX}
                                                y1={segment.startY}
                                                x2={segment.endX}
                                                y2={segment.endY}
                                                key={segment.index}>
                                    <stop offset="0%" stopColor={getEducationCrystalColor(timelineItemWrappers[segment.index]?.id)}/>
                                    <stop offset="100%" stopColor={getEducationCrystalColor(timelineItemWrappers[Math.min(segment.index + 1, timelineItemWrappers.length - 1)]?.id)}/>
                                </linearGradient>
                            ))}
                        </defs>
                        {educationTimelinePath.segments.map(segment => (
                            <path d={segment.path}
                                  stroke={`url(#education-timeline-crystal-${segment.index})`}
                                  key={segment.index}/>
                        ))}
                    </svg>
                )}
                <TimelineClip {...(isEducationTimeline ? {className: 'article-timeline-education-clip'} : {})}>
                <ul className={`article-timeline-items${isEducationTimeline && educationTimelinePath ? " article-timeline-items-has-education-snake" : ""}`}
                    ref={listRef}
                    style={timelineLineOffsetsStyle || undefined}>
                    {timelineItemWrappers.map((itemWrapper, key) => (
                        <ArticleTimelineItem itemWrapper={itemWrapper}
                                             itemIndex={key}
                                             isEducationItemVisible={key < visibleItemCount}
                                             isMyArtTimeline={isMyArtTimeline}
                                             isExperienceTimeline={isExperienceTimeline}
                                             isEducationTimeline={isEducationTimeline}
                                             isPhotographyTimeline={isPhotographyTimeline}
                                             isEducationExpanded={expandedEducationItemIds.has(itemWrapper.id)}
                                             nextEducationItemId={timelineItemWrappers[key + 1]?.id}
                                             isDigitalExpressionTimeline={isDigitalExpressionTimeline}
                                             isOverlayActive={isExperienceTimeline && activeOverlayItemId === itemWrapper.id}
                                             usesTapOverlay={usesTapOverlay}
                                             avatarColumnSizePx={isMyArtTimeline ? avatarColumnSizePx : null}
                                             onMyArtItemHeightChange={isMyArtTimeline ? _onMyArtItemHeightChange : null}
                                             onOverlayActivate={_activateOverlay}
                                             onOverlayToggle={_toggleOverlay}
                                             onEducationExpand={_expandEducationItem}
                                              key={itemWrapper.id}/>
                    ))}
                </ul>
                {isEducationTimeline && educationYearTicks.length > 0 && (
                    <div className="article-timeline-year-axis" aria-hidden="true">
                        {educationYearTicks.map(({year, position}) => (
                            <span className={`article-timeline-year-axis-tick${educationYearTicks.length === 1 ? " article-timeline-year-axis-tick--only" : ""}`}
                                  style={{top: `${position}%`}}
                                  key={year}>{year}</span>
                        ))}
                    </div>
                )}
                </TimelineClip>
            </div>

            {Boolean(canExpand) && (
                <div className={`collapsable-menu`}>
                    <StandardButton variant={`contrast`}
                                    className={`article-timeline-see-more-button see-more-button-modern`}
                                    faIcon={`fa-solid fa-caret-down`}
                                    displayIconOnBothSides={true}
                                    label={language.getString("see_more")}
                                    tooltip={language.getString("see_more")}
                                    onClick={_expand}/>
                </div>
            )}
        </>
    )
}

/**
 * @param {ArticleItemDataWrapper} itemWrapper
 * @return {JSX.Element}
 * @constructor
 */
function ArticleTimelineItem({
    itemWrapper,
    itemIndex = 0,
    isMyArtTimeline = false,
    isExperienceTimeline = false,
    isEducationTimeline = false,
    isPhotographyTimeline = false,
    isEducationExpanded = false,
    isEducationItemVisible = true,
    nextEducationItemId = null,
    isDigitalExpressionTimeline = false,
    isOverlayActive = false,
    usesTapOverlay = false,
    avatarColumnSizePx = null,
    onMyArtItemHeightChange = null,
    onOverlayActivate = null,
    onOverlayToggle = null,
    onEducationExpand = null
}) {
    const language = useLanguage()
    const utils = useUtils()

    const avatarSrc = itemWrapper.img || itemWrapper.preview?.screenshots?.[0] || ""
    const avatarFaIcon = itemWrapper.faIcon || itemWrapper.preview?.links?.[0]?.faIcon || itemWrapper.faIconWithFallback
    const shouldShowDateInterval = Boolean(itemWrapper.dateEnd)
    const itemRef = useRef(null)
    const contentRef = useRef(null)
    const [myArtAvatarSizePx, setMyArtAvatarSizePx] = useState(null)

    const screenshots = itemWrapper.preview?.screenshots || []
    const canOpenGallery = Boolean(screenshots?.length)
    const previewLinks = itemWrapper.preview?.links || []
    const primaryPreviewLink = previewLinks.find(link => isNonEmptyHref(link?.href) && link?.faIcon === avatarFaIcon) ||
        previewLinks.find(link => isNonEmptyHref(link?.href)) ||
        null
    const primaryAvatarLink = (isExperienceTimeline || isEducationTimeline) && isNonEmptyHref(itemWrapper.link?.href) ?
        itemWrapper.link :
        null
    const isWritingsTimeline = Boolean(itemWrapper?.articleWrapper?.uniqueId?.includes("section-my-writings"))
    const shouldUsePreviewLinkAvatar = isWritingsTimeline && !canOpenGallery && Boolean(primaryPreviewLink)
    const shouldUseItemLinkAvatar = !canOpenGallery && Boolean(primaryAvatarLink)
    const writingPreviewFooter = isWritingsTimeline ? (
        <ArticleItemInfoForTimelinesPreviewFooter itemWrapper={itemWrapper}
                                                  className={`article-timeline-item-info-preview-footer--meta-end`}/>
    ) : null
    const writingMobilePreviewFooter = isWritingsTimeline ? (
        <ArticleItemInfoForTimelinesPreviewFooter itemWrapper={itemWrapper}
                                                  excludePrimaryAction={true}
                                                  className={`article-timeline-item-info-preview-footer--mobile-avatar`}/>
    ) : null

    const galleryMetadata = useMemo(() => {
        if(!canOpenGallery)
            return null

        const splitTitle = utils.string.extractFirstPart(itemWrapper.locales?.title || "")
        const title = splitTitle.length < 35 ?
            splitTitle :
            language.getString("get_to_know_more")

        return {
            title: title,
            images: screenshots,
        }
    }, [canOpenGallery, itemWrapper.locales?.title, language, screenshots, utils])

    const previewFooter = !isWritingsTimeline && !isPhotographyTimeline ? (
        <ArticleItemInfoForTimelinesPreviewFooter itemWrapper={itemWrapper}
                                                  galleryMetadata={isDigitalExpressionTimeline ? galleryMetadata : null}/>
    ) : null

    useLayoutEffect(() => {
        if(!isExperienceTimeline) return
        const row = itemRef.current
        const card = contentRef.current
        const paragraph = card?.querySelector('.article-timeline-item-info-for-timelines-body-text')
        const list = card?.querySelector('.article-timeline-item-info-for-timelines-body-list')
        if(!row || !card || !paragraph || !list) return

        let disposed = false
        const alignAvatar = () => {
            if(disposed) return
            // Cancel the card's hover translation and page scroll, retaining
            // the gap's layout coordinate relative to the avatar's row.
            const cardTop = card.getBoundingClientRect().top
            const gapCenter = (paragraph.getBoundingClientRect().bottom + list.getBoundingClientRect().top) / 2
            const offset = `${Math.max(0, gapCenter - cardTop + card.offsetTop).toFixed(2)}px`
            if(row.style.getPropertyValue('--experience-text-gap-y') !== offset)
                row.style.setProperty('--experience-text-gap-y', offset)
        }
        alignAvatar()
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(alignAvatar) : null
        for(const element of [row, card, paragraph, list]) observer?.observe(element)
        window.addEventListener('resize', alignAvatar)
        document.fonts?.ready.then(alignAvatar)
        return () => {
            disposed = true
            observer?.disconnect()
            window.removeEventListener('resize', alignAvatar)
            row.style.removeProperty('--experience-text-gap-y')
        }
    }, [isExperienceTimeline, itemWrapper.locales.text])

    useLayoutEffect(() => {
        if(!isMyArtTimeline)
            return

        const el = contentRef.current
        if(!el)
            return

        const _compute = () => {
            const rect = el.getBoundingClientRect()
            const heightPx = Math.round(rect.height)

            if(Number.isFinite(heightPx) && heightPx > 0) {
                onMyArtItemHeightChange?.(itemIndex, heightPx)
            }

            const computedAvatarSize = Math.round(heightPx * 0.7)
            const clampedAvatarSize = (Number.isFinite(avatarColumnSizePx) && avatarColumnSizePx > 0) ?
                Math.min(computedAvatarSize, Math.round(avatarColumnSizePx)) :
                computedAvatarSize

            if(!Number.isFinite(clampedAvatarSize) || clampedAvatarSize <= 0)
                return

            setMyArtAvatarSizePx(currentValue => currentValue === clampedAvatarSize ? currentValue : clampedAvatarSize)
        }

        _compute()

        if(typeof ResizeObserver !== "undefined") {
            const ro = new ResizeObserver(() => _compute())
            ro.observe(el)
            return () => ro.disconnect()
        }

        window.addEventListener("resize", _compute)
        return () => window.removeEventListener("resize", _compute)
    }, [isMyArtTimeline, itemIndex, avatarColumnSizePx, onMyArtItemHeightChange])

    const avatarStyle = useMemo(() => {
        const baseStyle = itemWrapper?.faIconStyle && typeof itemWrapper.faIconStyle === "object" ?
            itemWrapper.faIconStyle :
            {}

        if(!isMyArtTimeline || !Number.isFinite(myArtAvatarSizePx))
            return baseStyle

        return {
            ...baseStyle,
            width: `${myArtAvatarSizePx}px`,
            height: `${myArtAvatarSizePx}px`,
            fontSize: `${Math.round(myArtAvatarSizePx / 2.35)}px`
        }
    }, [itemWrapper?.faIconStyle, isMyArtTimeline, myArtAvatarSizePx])
    const avatarSizes = isMyArtTimeline ?
        "(max-width: 575.98px) 88px, (max-width: 767.98px) 120px, (max-width: 991.98px) 144px, 168px" :
        isExperienceTimeline ?
            "(min-width: 2000px) 184px, (max-width: 575.98px) 96px, (max-width: 767.98px) 104px, (max-width: 991.98px) 164px, (max-width: 1199.98px) 192px, 208px" :
        isEducationTimeline ?
            "(max-width: 575.98px) 110px, (max-width: 767.98px) 140px, (max-width: 991.98px) 156px, 188px" :
            "(max-width: 575.98px) 42px, (max-width: 767.98px) 54px, (max-width: 991.98px) 60px, 72px"
    const shouldInterceptGalleryTap = Boolean(isExperienceTimeline && usesTapOverlay && !isOverlayActive)
    const experienceItemClass = isExperienceTimeline ? "article-timeline-item--experience" : ""
    const overlayActiveClass = isOverlayActive ? "is-overlay-active" : ""
    const visualVariantClass = itemWrapper?.visualVariant ?
        `article-timeline-item--visual-${String(itemWrapper.visualVariant).replace(/[^a-z0-9-]/gi, "").toLowerCase()}` :
        ""
    const shouldRenderDigitalImageStack = Boolean(isDigitalExpressionTimeline && canOpenGallery)
    const shouldSwapDigitalStackOuterLayers = Boolean(
        isDigitalExpressionTimeline &&
        itemWrapper?.id === 2 &&
        primaryPreviewLink?.href?.includes("tattoo-favorites-collection")
    )
    const avatarWrapperClass = isExperienceTimeline ?
        "article-timeline-item-avatar-wrapper article-timeline-item-avatar-wrapper--experience" :
        "article-timeline-item-avatar-wrapper"
    const avatarLinkClass = isExperienceTimeline ?
        "article-timeline-item-avatar-link article-timeline-item-avatar-link--experience" :
        "article-timeline-item-avatar-link"
    const contentClass = isExperienceTimeline ?
        "article-timeline-item-content article-timeline-item-content--experience" :
        "article-timeline-item-content"
    const overlayActionLabel = itemWrapper?.imageAlt || itemWrapper.locales?.title || language.getString("get_to_know_more")
    const avatarActionLabel = primaryAvatarLink?.tooltip || primaryPreviewLink?.tooltip || overlayActionLabel
    const avatarLinkHref = (primaryAvatarLink || primaryPreviewLink)?.href
    const photographyCountryStyle = isPhotographyTimeline ?
        getPhotographyCountryStyle(itemWrapper?.locales?.country) :
        null
    const educationExpandedClass = isEducationExpanded ? "article-timeline-item--education-expanded" : ""
    const educationExpandedStyle = {
        ...(isEducationTimeline ? {
            "--education-crystal-color": getEducationCrystalColor(itemWrapper.id),
            "--education-next-crystal-color": getEducationCrystalColor(nextEducationItemId ?? itemWrapper.id)
        } : {})
    }

    const _onGalleryAvatarClick = () => {
        if(!shouldInterceptGalleryTap)
            return

        onOverlayActivate?.(itemWrapper.id)
    }

    const _onStaticAvatarClick = () => {
        if(!usesTapOverlay)
            return

        onOverlayToggle?.(itemWrapper.id)
    }

    const _onEducationAvatarLinkClick = (event) => {
        if(!isEducationTimeline || !avatarLinkHref)
            return

        event.preventDefault()
        window.open(avatarLinkHref, "_blank", "noopener,noreferrer")
    }

    return (
        <li className={`article-timeline-item ${experienceItemClass} ${overlayActiveClass} ${visualVariantClass} ${educationExpandedClass}`.trim()}
            ref={itemRef}
            style={{
                ...educationExpandedStyle,
                ...(isEducationTimeline && !isEducationItemVisible ? {visibility: "hidden"} : {})
            }}
            data-education-item-id={isEducationTimeline ? itemWrapper.id : undefined}
            data-overlay-item-id={isExperienceTimeline ? itemWrapper.id : undefined}>
            {!shouldRenderDigitalImageStack && (
                <div className={avatarWrapperClass}>
                    {canOpenGallery ? (
                        <GalleryLink metadata={galleryMetadata}
                                     className={avatarLinkClass}
                                     tooltip={language.getString("open_gallery")}
                                     ariaLabel={overlayActionLabel}
                                     intercept={shouldInterceptGalleryTap}
                                     onClick={_onGalleryAvatarClick}>
                            <AvatarView src={avatarSrc}
                                         faIcon={avatarFaIcon}
                                         style={avatarStyle}
                                         alt={itemWrapper?.imageAlt}
                                         sizes={avatarSizes}
                                         className={`article-timeline-item-avatar article-timeline-item-avatar--button ${isExperienceTimeline ? "article-timeline-item-avatar--experience" : ""}`.trim()}/>
                        </GalleryLink>
                    ) : shouldUseItemLinkAvatar || shouldUsePreviewLinkAvatar ? (
                        <Link href={avatarLinkHref}
                              target={isEducationTimeline ? "_blank" : undefined}
                              className={avatarLinkClass}
                              tooltip={avatarActionLabel}
                              ariaLabel={avatarActionLabel}
                              onClick={isEducationTimeline ? _onEducationAvatarLinkClick : undefined}>
                            <AvatarView src={avatarSrc}
                                         faIcon={avatarFaIcon}
                                         style={avatarStyle}
                                         alt={itemWrapper?.imageAlt}
                                         sizes={avatarSizes}
                                         className={`article-timeline-item-avatar article-timeline-item-avatar--button ${isExperienceTimeline ? "article-timeline-item-avatar--experience" : ""}`.trim()}/>
                        </Link>
                    ) : (
                        <button type={"button"}
                                className={`article-timeline-item-avatar-button-reset ${isExperienceTimeline ? "article-timeline-item-avatar-button-reset--experience" : ""}`.trim()}
                                aria-label={overlayActionLabel}
                                aria-pressed={usesTapOverlay ? isOverlayActive : undefined}
                                onClick={_onStaticAvatarClick}>
                            <AvatarView src={avatarSrc}
                                        faIcon={avatarFaIcon}
                                        style={avatarStyle}
                                        alt={itemWrapper?.imageAlt}
                                        sizes={avatarSizes}
                                        className={`article-timeline-item-avatar article-timeline-item-avatar--button ${isExperienceTimeline ? "article-timeline-item-avatar--experience" : ""}`.trim()}/>
                        </button>
                    )}
                </div>
            )}

            {writingMobilePreviewFooter}

            <ArticleItemInfoForTimelines className={contentClass}
                                         itemWrapper={itemWrapper}
                                         countryStyle={photographyCountryStyle}
                                         isEducationTimeline={isEducationTimeline}
                                         isEducationExpanded={isEducationExpanded}
                                         onEducationExpand={onEducationExpand}
                                         containerRef={contentRef}>
                <ArticleItemInfoForTimelinesHeader itemWrapper={itemWrapper}
                                                   dateInterval={shouldShowDateInterval}
                                                   metaEnd={writingPreviewFooter}
                                                   forceDateInMetaBand={isWritingsTimeline}
                                                   dateOnlyMeta={isPhotographyTimeline}
                                                   showMeta={!isDigitalExpressionTimeline}/>

                {shouldRenderDigitalImageStack && (
                    <DigitalExpressionImageStack screenshots={screenshots}
                                                 galleryMetadata={galleryMetadata}
                                                 label={overlayActionLabel}
                                                 swapOuterLayers={shouldSwapDigitalStackOuterLayers}/>
                )}

                <ArticleItemInfoForTimelinesBody itemWrapper={itemWrapper}
                                                 isEducationTimeline={isEducationTimeline}
                                                 isEducationExpanded={isEducationExpanded}
                                                 onEducationExpand={onEducationExpand}/>

                {previewFooter}
                {isPhotographyTimeline && !isWritingsTimeline && (
                    <ArticleItemInfoForTimelinesPreviewFooter itemWrapper={itemWrapper}
                                                              className={`article-timeline-item-info-preview-footer--mobile-card`}/>
                )}
            </ArticleItemInfoForTimelines>

            {isPhotographyTimeline && !isWritingsTimeline && (
                <ArticleItemInfoForTimelinesPreviewFooter itemWrapper={itemWrapper}
                                                          className={`article-timeline-item-info-preview-footer--outside`}/>
            )}
        </li>
    )
}

function getPhotographyCountryStyle(country = "") {
    const normalizedCountry = String(country).trim().toLowerCase()

    if(!normalizedCountry)
        return "default"

    if(normalizedCountry.includes("macedon") || normalizedCountry.includes("mazedon") || normalizedCountry.includes("makedon"))
        return "macedonia"
    if(normalizedCountry.includes("greece") || normalizedCountry.includes("griechen") || normalizedCountry.includes("grčka") || normalizedCountry.includes("yunan"))
        return "greece"
    if(normalizedCountry.includes("bulgar") || normalizedCountry.includes("bugars"))
        return "bulgaria"
    if(normalizedCountry.includes("serb") || normalizedCountry.includes("srb") || normalizedCountry.includes("sırb"))
        return "serbia"
    if(normalizedCountry.includes("bosn"))
        return "bosnia-herzegovina"
    if(normalizedCountry.includes("croatia") || normalizedCountry.includes("kroat") || normalizedCountry.includes("hrvat"))
        return "croatia"
    if(normalizedCountry.includes("germany") || normalizedCountry.includes("deutsch") || normalizedCountry.includes("njema") || normalizedCountry.includes("almany"))
        return "germany"

    return "default"
}

function DigitalExpressionImageStack({ screenshots = [], galleryMetadata = null, label = "", swapOuterLayers = false }) {
    const language = useLanguage()
    const sourceImages = screenshots.slice(0, 4)
    const firstImage = sourceImages[0]

    if(!firstImage)
        return <></>

    const layerCount = 4
    const layerImages = Array.from({ length: layerCount }, (_, index) => sourceImages[index] || firstImage)
    if(swapOuterLayers && layerImages.length > 1) {
        const lastIndex = layerImages.length - 1
        const firstLayerImage = layerImages[0]
        layerImages[0] = layerImages[lastIndex]
        layerImages[lastIndex] = firstLayerImage
    }
    const primaryLayerIndex = layerImages.findIndex(src => src === firstImage)
    const sizes = "(max-width: 575.98px) calc(32vw - 8px), (max-width: 991.98px) 92px, 128px"

    return (
        <div className={`digital-expression-layer-stack`}>
            <GalleryLink metadata={galleryMetadata}
                         className={`digital-expression-layer-stack__link`}
                         tooltip={language.getString("open_gallery")}
                         ariaLabel={label}>
                {layerImages.map((src, index) => {
                    const isPrimaryLayer = index === primaryLayerIndex
                    return (
                        <span className={`digital-expression-layer-stack__layer digital-expression-layer-stack__layer--${index + 1}`}
                              aria-hidden={!isPrimaryLayer}
                              key={`${src}-${index}`}>
                            <ImageView src={src}
                                       alt={isPrimaryLayer ? label : ""}
                                       className={`digital-expression-layer-stack__image`}
                                       sizes={sizes}
                                       hideSpinner={!isPrimaryLayer}/>
                        </span>
                    )
                })}
            </GalleryLink>
        </div>
    )
}

export default ArticleTimeline

function isNonEmptyHref(href) {
    return typeof href === "string" && href.trim().length > 0
}
