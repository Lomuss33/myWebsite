import {
    layoutNextLineRange,
    materializeLineRange,
    prepareWithSegments
} from "@chenglou/pretext"
import {
    BG_COLOR,
    MANUSCRIPT_DRAGON_SCALE,
    MANUSCRIPT_DROP_CAP_SCALE,
    MOUSE_IDLE_TIMEOUT,
    TEXT_COLOR,
    getPageOffset,
    getPageScale,
    getResponsiveLayout
} from "./config.js"
import {
    createDragon,
    drawDragon,
    drawFire,
    getDragonExclusions,
    getFireInfluence,
    hasActiveFire,
    loadDragonSprites,
    spawnFire,
    updateDragon,
    updateDragonScale,
    updateFire
} from "./dragon.js"

const MIN_LINE_WIDTH = 40
const DRAGON_PATROL_HALF_CYCLE_MS = 5000
const PATROL_SAMPLE_COUNT = 240
const PATROL_LOOK_AHEAD_DISTANCE = 18
const RESERVED_TEXT_ROWS = 2
const dropCapCache = new Map()
const illustrationCache = new Map()
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const graphemeWidthCache = new Map()

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value))
}

function getDragonFlyBehindMargins(scale) {
    const horizontalMargin = Math.max(24, Math.round(88 * scale))
    const verticalMargin = Math.max(20, Math.round(72 * scale))

    return {
        left: horizontalMargin,
        right: Math.max(12, Math.round(horizontalMargin * 0.5)),
        top: Math.max(10, Math.round(verticalMargin * 0.5)),
        bottom: verticalMargin
    }
}

function isCoarsePointerDevice() {
    if (typeof window === "undefined") return false
    return Boolean(
        window.matchMedia?.("(pointer: coarse)")?.matches ||
        navigator?.maxTouchPoints
    )
}

function resolveAssetPath(path) {
    if (!path) return path
    if (/^https?:\/\//i.test(path)) return path

    const baseUrl = import.meta.env.BASE_URL || ""
    const normalizedPath = String(path).replace(/^\/+/, "")
    return `${baseUrl}${normalizedPath}`.replace(/(^|[^:])\/{2,}/g, "$1/")
}

function normalizeAssetBasePath(assetBasePath) {
    return String(assetBasePath || "").replace(/\/+$/, "")
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.decoding = "async"
        image.onload = () => resolve(image)
        const resolvedSrc = resolveAssetPath(src)
        image.onerror = () => reject(new Error(`Failed to load image: ${resolvedSrc}`))
        image.src = resolvedSrc
    })
}

function loadDropCap(assetBasePath) {
    const normalizedAssetBasePath = normalizeAssetBasePath(assetBasePath)
    const source = `${normalizedAssetBasePath}/dropcap.png`
    const cachedDropCap = dropCapCache.get(source)
    if (cachedDropCap) return cachedDropCap

    const dropCapPromise = loadImage(source).catch(error => {
        dropCapCache.delete(source)
        throw error
    })

    dropCapCache.set(source, dropCapPromise)
    return dropCapPromise
}

function loadIllustration(illustrationSrc) {
    if (!illustrationSrc) return Promise.resolve(null)

    const resolvedSource = resolveAssetPath(illustrationSrc)
    const cachedIllustration = illustrationCache.get(resolvedSource)
    if (cachedIllustration) return cachedIllustration

    const illustrationPromise = loadImage(illustrationSrc).catch(error => {
        illustrationCache.delete(resolvedSource)
        throw error
    })

    illustrationCache.set(resolvedSource, illustrationPromise)
    return illustrationPromise
}

function subtractRanges(ranges, left, right) {
    const result = []

    for (const range of ranges) {
        if (right <= range.left || left >= range.right) {
            result.push(range)
            continue
        }

        if (left > range.left) result.push({ left: range.left, right: left })
        if (right < range.right) result.push({ left: right, right: range.right })
    }

    return result
}

function getRestPosePositions(startX, startY, scale) {
    const poses = []
    const spacing = 30 * scale

    poses.push({ x: startX, y: startY - 2, angle: 0 })

    for (let index = 1; index < 20; index += 1) {
        const angle = -(index / 19 * (Math.PI / 2) * 1.4)
        const previousPose = poses[index - 1]
        poses.push({
            x: previousPose.x - Math.cos(angle) * spacing,
            y: previousPose.y - Math.sin(angle) * spacing,
            angle
        })
    }

    return poses
}

function normalizeAngle(angle) {
    let normalizedAngle = angle

    while (normalizedAngle > Math.PI) normalizedAngle -= Math.PI * 2
    while (normalizedAngle < -Math.PI) normalizedAngle += Math.PI * 2

    return normalizedAngle
}

function getPreparedSegments(story, font, cachedPrepared = null) {
    if (cachedPrepared && cachedPrepared.font === font) {
        return cachedPrepared
    }

    return {
        font,
        segments: prepareWithSegments(story, font)
    }
}

function nextManuscriptLine(prepared, width, cursor) {
    // Pretext 1.x takes width before the cursor, matching its rich-inline API.
    const line = layoutNextLineRange(prepared, width, cursor)
    if(line && !(line.end.segmentIndex > cursor.segmentIndex ||
        (line.end.segmentIndex === cursor.segmentIndex && line.end.graphemeIndex > cursor.graphemeIndex))) {
        throw new Error("Manuscript text layout did not advance its cursor")
    }
    return line
}

function measureGraphemeWidth(context, font, grapheme) {
    const cacheKey = `${font}::${grapheme}`
    const cachedWidth = graphemeWidthCache.get(cacheKey)
    if (cachedWidth !== undefined) return cachedWidth

    const previousFont = context.font
    context.font = font
    const width = context.measureText(grapheme).width
    context.font = previousFont
    graphemeWidthCache.set(cacheKey, width)
    return width
}

function buildLineCharacters(context, font, text) {
    const characters = []
    let offsetX = 0

    for (const part of graphemeSegmenter.segment(text)) {
        const grapheme = part.segment
        const width = measureGraphemeWidth(context, font, grapheme)

        characters.push({
            text: grapheme,
            x: offsetX,
            width
        })

        offsetX += width
    }

    return characters
}

function buildFigureEightPath(radiusX, radiusY, sampleCount = PATROL_SAMPLE_COUNT) {
    const points = []
    let totalLength = 0
    let previousPoint = null

    for (let index = 0; index <= sampleCount; index += 1) {
        const progress = index / sampleCount
        const theta = progress * Math.PI * 2
        const x = Math.sin(theta) * radiusX * 0.88
        const y = Math.sin(theta) * Math.cos(theta) * radiusY * 1.55
        const point = { x, y, length: totalLength }

        if (previousPoint) {
            totalLength += Math.hypot(x - previousPoint.x, y - previousPoint.y)
            point.length = totalLength
        }

        points.push(point)
        previousPoint = point
    }

    return { points, totalLength }
}

function samplePathAtDistance(path, distance) {
    if (!path?.points?.length || path.totalLength <= 0) {
        return { x: 0, y: 0 }
    }

    const wrappedDistance = ((distance % path.totalLength) + path.totalLength) % path.totalLength

    for (let index = 1; index < path.points.length; index += 1) {
        const previousPoint = path.points[index - 1]
        const nextPoint = path.points[index]

        if (wrappedDistance > nextPoint.length) continue

        const segmentLength = nextPoint.length - previousPoint.length
        if (segmentLength <= 0.0001) {
            return { x: nextPoint.x, y: nextPoint.y }
        }

        const segmentProgress = (wrappedDistance - previousPoint.length) / segmentLength
        return {
            x: previousPoint.x + (nextPoint.x - previousPoint.x) * segmentProgress,
            y: previousPoint.y + (nextPoint.y - previousPoint.y) * segmentProgress
        }
    }

    const firstPoint = path.points[0]
    return { x: firstPoint.x, y: firstPoint.y }
}

function createIllustratedManuscript({
    canvas,
    assetBasePath = "/images/writing/manuscript",
    storyText = "",
    illustrationSrc = null,
    onReady,
    onError
}) {
    const context = canvas?.getContext("2d", { alpha: false })
    if (!canvas || !context) {
        return { destroy() {} }
    }

    const normalizedStoryText = typeof storyText === "string" ? storyText : ""
    const storyContent = normalizedStoryText
    const observedElement = canvas.parentElement || canvas

    let destroyed = false
    let frameScheduled = false
    let frameHandle = null
    let resizeObserver = null
    // Below the fold the patrol loop stops after its current frame. Resize,
    // pointer and height-sync frames still render once, so layout stays current.
    let isOnScreen = true
    let visibilityObserver = null
    let ready = false

    let viewportWidth = 1
    let viewportHeight = 1
    let devicePixelRatio = Math.ceil(window.devicePixelRatio || 1)
    let layout = getResponsiveLayout(viewportWidth, viewportHeight)
    let prepared = null
    let textLines = []
    let textDirty = true
    let textBottom = layout.margin
    let illustrationFrame = null
    let patrolPath = null
    const coarsePointerDevice = isCoarsePointerDevice()

    let dropCapImage = null
    let illustrationImage = null
    let sprites = null
    let dragon = null

    const mouse = { x: 0, y: 0 }
    let pointerDown = false
    let pointerInside = false
    let pointerTriggered = false
    let lastMouseMove = -Infinity
    const patrolStartTime = performance.now()

    canvas.style.touchAction = "pan-y"

    const drawFallbackFrame = () => {
        context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
        context.fillStyle = BG_COLOR
        context.fillRect(0, 0, viewportWidth, viewportHeight)

        context.save()
        context.strokeStyle = "rgba(89, 58, 25, 0.18)"
        context.lineWidth = 1
        context.strokeRect(0.5, 0.5, Math.max(0, viewportWidth - 1), Math.max(0, viewportHeight - 1))
        context.restore()
    }

    const getObservedMetrics = () => {
        const rect = observedElement.getBoundingClientRect()
        const renderedWidth = Math.max(1, Math.round(rect.width || observedElement.clientWidth || canvas.clientWidth || 1))
        const renderedHeight = Math.max(1, Math.round(rect.height || observedElement.clientHeight || canvas.clientHeight || 1))
        const layoutWidth = Math.max(1, Math.round(observedElement.offsetWidth || observedElement.clientWidth || renderedWidth))
        const layoutHeight = Math.max(1, Math.round(observedElement.offsetHeight || observedElement.clientHeight || renderedHeight))
        const scaleX = layoutWidth > 0 ? renderedWidth / layoutWidth : 1
        const scaleY = layoutHeight > 0 ? renderedHeight / layoutHeight : 1

        return {
            renderedWidth,
            renderedHeight,
            layoutWidth,
            layoutHeight,
            scaleX: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
            scaleY: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1
        }
    }

    const measureCanvas = () => {
        const metrics = getObservedMetrics()
        const nextWidth = metrics.renderedWidth
        const nextHeight = metrics.renderedHeight
        const nextDevicePixelRatio = Math.ceil(window.devicePixelRatio || 1)
        const hasChanged =
            nextWidth !== viewportWidth ||
            nextHeight !== viewportHeight ||
            nextDevicePixelRatio !== devicePixelRatio

        viewportWidth = nextWidth
        viewportHeight = nextHeight
        devicePixelRatio = nextDevicePixelRatio

        canvas.width = Math.max(1, viewportWidth * devicePixelRatio)
        canvas.height = Math.max(1, viewportHeight * devicePixelRatio)

        return hasChanged
    }

    const setObservedHeight = nextHeight => {
        const metrics = getObservedMetrics()
        const targetRenderedHeight = Math.max(1, Math.ceil(nextHeight || 0))
        const renderScale = metrics.scaleX || metrics.scaleY || 1
        const targetLayoutHeight = Math.max(1, Math.ceil(targetRenderedHeight / renderScale))
        const currentLayoutHeight = Math.max(1, metrics.layoutHeight || targetLayoutHeight)

        if (Math.abs(currentLayoutHeight - targetLayoutHeight) <= 1) {
            return false
        }

        observedElement.style.height = `${targetLayoutHeight}px`
        return true
    }

    const syncMeasuredHeight = ({
        activeDragon = dragon,
        allowShrink = false,
        offsetX = 0,
        offsetY = 0
    } = {}) => {
        const measuredTextBottom = storyContent ?
            measureAllTextBottom(layout, activeDragon, offsetX, offsetY) :
            layout.margin
        const requiredHeight = getRequiredPageHeight(layout, measuredTextBottom)
        const currentHeight = Math.max(
            1,
            Math.round(observedElement.getBoundingClientRect().height || viewportHeight || requiredHeight)
        )
        const shouldGrow = requiredHeight > currentHeight + 1
        const shouldShrink = allowShrink && requiredHeight < currentHeight - 1

        if (!shouldGrow && !shouldShrink) {
            return false
        }

        if (!setObservedHeight(requiredHeight)) {
            return false
        }

        measureCanvas()
        layout = getResponsiveLayout(viewportWidth, viewportHeight)

        if (!prepared || prepared.font !== layout.font) {
            prepared = getPreparedSegments(storyContent, layout.font, prepared)
        }

        textDirty = true
        return true
    }

    const updateLayoutState = (forcePrepare = false, allowShrink = true) => {
        layout = getResponsiveLayout(viewportWidth, viewportHeight)

        if (forcePrepare || !prepared || prepared.font !== layout.font) {
            prepared = getPreparedSegments(storyContent, layout.font, prepared)
        }

        if (dragon) {
            updateDragonScale(dragon, getPageScale(viewportWidth) * MANUSCRIPT_DRAGON_SCALE)
        }

        if ((dropCapImage || illustrationImage) && viewportWidth > 1) {
            syncMeasuredHeight({ activeDragon: dragon, allowShrink })
        }

        textDirty = true
    }

    const getDropCap = (activeLayout = layout) => {
        if (!dropCapImage?.naturalWidth || !dropCapImage?.naturalHeight) {
            return { width: 0, height: 0, drawWidth: 0, drawHeight: 0 }
        }

        const height = activeLayout.lineHeight * 7 * MANUSCRIPT_DROP_CAP_SCALE
        const width = dropCapImage.naturalWidth * (height / dropCapImage.naturalHeight)
        return { width: width + 12 * MANUSCRIPT_DROP_CAP_SCALE, height, drawWidth: width, drawHeight: height }
    }

    const drawDropCap = () => {
        const dropCap = getDropCap()
        context.drawImage(dropCapImage, layout.margin, layout.margin, dropCap.drawWidth, dropCap.drawHeight)
    }

    const getIllustrationSlot = (activeLayout = layout) => {
        if (!illustrationImage?.naturalWidth || !illustrationImage?.naturalHeight) {
            return null
        }

        const imageAspectRatio = illustrationImage.naturalWidth / illustrationImage.naturalHeight
        const gap = Math.max(4, Math.round(activeLayout.lineHeight * 0.2))
        const height = activeLayout.pageWidth / imageAspectRatio

        return {
            x: 0,
            width: activeLayout.pageWidth,
            gap,
            height
        }
    }

    const getIllustrationFrame = (currentTextBottom, activeLayout = layout) => {
        const slot = getIllustrationSlot(activeLayout)
        if (!slot) {
            return null
        }

        const maxImageY = activeLayout.pageHeight - slot.height

        return {
            ...slot,
            y: maxImageY
        }
    }

    const getStaticDropCapExclusions = activeLayout => {
        const dropCap = getDropCap(activeLayout)

        return [{
            x: activeLayout.margin - 4,
            y: activeLayout.margin - 4,
            width: dropCap.width,
            height: dropCap.height
        }]
    }

    const measureAllTextBottom = (activeLayout, activeDragon = null, offsetX = 0, offsetY = 0) => {
        const activePrepared = getPreparedSegments(storyContent, activeLayout.font)
        const exclusions = getStaticDropCapExclusions(activeLayout)
        let cursor = { segmentIndex: 0, graphemeIndex: 0 }
        let y = activeLayout.margin
        let nextTextBottom = activeLayout.margin

        while (true) {
            let ranges = [{ left: activeLayout.margin, right: activeLayout.pageWidth - Math.round(activeLayout.margin * 0.1) }]

            for (const exclusion of exclusions) {
                if (y + activeLayout.lineHeight <= exclusion.y || y >= exclusion.y + exclusion.height) continue
                ranges = subtractRanges(ranges, exclusion.x, exclusion.x + exclusion.width)
            }

            ranges = ranges.filter(range => range.right - range.left >= MIN_LINE_WIDTH)
            if (ranges.length === 0) {
                y += activeLayout.lineHeight
                continue
            }

            if (activeDragon) {
                const dragonExclusions = getDragonExclusions(
                    activeDragon,
                    offsetY + y,
                    offsetY + y + activeLayout.lineHeight,
                    Math.max(2, activeLayout.fontSize * 0.15)
                )

                for (const exclusion of dragonExclusions) {
                    ranges = subtractRanges(ranges, exclusion.left - offsetX, exclusion.right - offsetX)
                }

                ranges = ranges.filter(range => range.right - range.left >= MIN_LINE_WIDTH)
            }

            if (ranges.length === 0) {
                y += activeLayout.lineHeight
                continue
            }

            let finished = false

            for (const range of ranges) {
                const lineRange = nextManuscriptLine(activePrepared.segments, range.right - range.left, cursor)
                if (lineRange === null) {
                    finished = true
                    break
                }

                cursor = lineRange.end
                nextTextBottom = y + activeLayout.lineHeight
            }

            if (finished) break
            y += activeLayout.lineHeight
        }

        return nextTextBottom
    }

    const getRequiredPageHeight = (activeLayout, activeTextBottom = null) => {
        const illustrationSlot = getIllustrationSlot(activeLayout)
        if (!illustrationSlot) return activeLayout.pageHeight

        const reservedTextHeight = activeLayout.lineHeight * RESERVED_TEXT_ROWS
        const textBottomNeeded = storyContent ?
            (activeTextBottom ?? measureAllTextBottom(activeLayout, dragon)) + reservedTextHeight :
            activeLayout.margin + reservedTextHeight
        return Math.ceil(textBottomNeeded + illustrationSlot.gap + illustrationSlot.height + 2)
    }

    const drawIllustration = () => {
        const frame = illustrationFrame
        if (!frame) return null

        context.drawImage(
            illustrationImage,
            frame.x,
            frame.y,
            frame.width,
            frame.height
        )

        return frame
    }

    const getDragonPatrolTarget = time => {
        const frame = illustrationFrame || getIllustrationFrame(textBottom)
        const scale = (dragon?.scale || getPageScale(viewportWidth) * MANUSCRIPT_DRAGON_SCALE)
        const shouldConstrainDragonToViewport = coarsePointerDevice || viewportWidth < 640
        const horizontalInset = shouldConstrainDragonToViewport ? Math.min(
            Math.max(layout.margin, Math.round((coarsePointerDevice ? 104 : 88) * scale)),
            Math.max(layout.margin, Math.floor((viewportWidth - layout.margin * 2) / 2))
        ) : 0

        if (!frame) {
            return {
                x: shouldConstrainDragonToViewport ?
                    clamp(layout.margin + 48 * scale, horizontalInset, Math.max(horizontalInset, viewportWidth - horizontalInset)) :
                    layout.margin + 48 * scale,
                y: layout.pageHeight - layout.margin - 36 * scale,
                angle: 0
            }
        }

        const headInsetX = Math.max(30, 82 * scale)
        const headInsetY = Math.max(14, 30 * scale)
        const radiusX = Math.max(0, (frame.width - headInsetX * 2) / 2)
        const radiusY = Math.min(
            Math.max(10, 18 * scale),
            Math.max(10, frame.height * 0.12)
        )
        const centerX = frame.x + frame.width / 2
        const centerY = frame.y + headInsetY + radiusY
        const elapsed = Math.max(0, time - patrolStartTime)
        const cycleDuration = DRAGON_PATROL_HALF_CYCLE_MS * 2
        const progress = (elapsed % cycleDuration) / cycleDuration

        if (
            !patrolPath ||
            patrolPath.radiusX !== radiusX ||
            patrolPath.radiusY !== radiusY
        ) {
            patrolPath = {
                radiusX,
                radiusY,
                path: buildFigureEightPath(radiusX, radiusY)
            }
        }

        const path = patrolPath.path
        const distance = path.totalLength * progress
        const currentPoint = samplePathAtDistance(path, distance)
        const nextPoint = samplePathAtDistance(path, distance + PATROL_LOOK_AHEAD_DISTANCE)

        return {
            x: shouldConstrainDragonToViewport ?
                clamp(
                    centerX + currentPoint.x,
                    horizontalInset,
                    Math.max(horizontalInset, viewportWidth - horizontalInset)
                ) :
                centerX + currentPoint.x,
            y: centerY + currentPoint.y,
            angle: normalizeAngle(Math.atan2(nextPoint.y - currentPoint.y, nextPoint.x - currentPoint.x))
        }
    }

    const initializeDragon = () => {
        const scale = getPageScale(viewportWidth) * MANUSCRIPT_DRAGON_SCALE
        const offset = getPageOffset(layout, viewportWidth, viewportHeight)
        const patrolTarget = getDragonPatrolTarget(patrolStartTime)
        const dragonStartX = offset.x + patrolTarget.x
        const dragonStartY = offset.y + patrolTarget.y

        dragon = createDragon(dragonStartX, dragonStartY, scale)

        const restPose = getRestPosePositions(dragonStartX, dragonStartY, scale)
        for (let index = 0; index < dragon.segments.length; index += 1) {
            dragon.segments[index].x = restPose[index].x
            dragon.segments[index].y = restPose[index].y
            dragon.segments[index].angle = restPose[index].angle
        }

        textDirty = true
    }

    const updatePointerPositionFromClient = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect()
        const localX = clientX - rect.left
        const localY = clientY - rect.top

        // Keep the raw pointer position so the dragon can drift past the canvas edges.
        mouse.x = localX
        mouse.y = localY

        // If the pointer is slightly above/below the canvas, keep the dragon in idle/patrol
        // instead of snapping to the vertical edge.
        const verticalGrace = Math.max(22, Math.round(viewportHeight * 0.035))
        const isInsideY = localY >= 0 && localY <= viewportHeight
        const isNearOutsideY =
            (localY < 0 && localY >= -verticalGrace) ||
            (localY > viewportHeight && localY <= viewportHeight + verticalGrace)

        pointerInside = isInsideY
        pointerTriggered = true

        if (isInsideY) {
            lastMouseMove = performance.now()
            return
        }

        if (isNearOutsideY) {
            // Immediately drop back to idle/patrol.
            lastMouseMove = -Infinity
            return
        }

        // Far outside vertically: don't keep "active follow" running.
        lastMouseMove = -Infinity
    }

    const handlePointerMove = event => {
        updatePointerPositionFromClient(event.clientX, event.clientY)

        if (ready) {
            scheduleFrame()
        }
    }

    const handlePointerDown = event => {
        pointerDown = true
        updatePointerPositionFromClient(event.clientX, event.clientY)

        if (ready) {
            scheduleFrame()
        }
    }

    const handlePointerUp = () => {
        pointerDown = false
    }

    const handlePointerCancel = () => {
        pointerDown = false
    }

    const handlePointerLeave = event => {
        if (event.pointerType === "mouse") {
            pointerInside = false
            if (!pointerDown) {
                lastMouseMove = -Infinity
            }
        }
    }

    const handleWindowPointerMove = event => {
        if (!event || event.pointerType === "touch") return

        updatePointerPositionFromClient(event.clientX ?? 0, event.clientY ?? 0)

        if (ready) {
            scheduleFrame()
        }
    }

    const handleWindowPointerUp = event => {
        if (!event || event.pointerType === "touch") return

        pointerDown = false
        pointerInside = false
        lastMouseMove = -Infinity

        if (ready) {
            scheduleFrame()
        }
    }

    const getAvailableRanges = (y, lineHeight, exclusions) => {
        let ranges = [{ left: layout.margin, right: layout.pageWidth - Math.round(layout.margin * 0.1) }]

        for (const exclusion of exclusions) {
            if (y + lineHeight <= exclusion.y || y >= exclusion.y + exclusion.height) continue
            ranges = subtractRanges(ranges, exclusion.x, exclusion.x + exclusion.width)
        }

        return ranges.filter(range => range.right - range.left >= MIN_LINE_WIDTH)
    }

    const layoutText = (staticExclusions, offsetX = 0, offsetY = 0) => {
        textLines = []
        context.save()
        context.font = layout.font

        let cursor = { segmentIndex: 0, graphemeIndex: 0 }
        let y = layout.margin
        const ascent = layout.fontSize * 0.857
        const baselineOffset = (layout.lineHeight - ascent) / 2
        const illustrationSlot = getIllustrationSlot()
        const maxTextBottom = illustrationSlot ?
            layout.pageHeight - illustrationSlot.height - illustrationSlot.gap :
            layout.pageHeight - layout.margin
        let nextTextBottom = layout.margin

        while (y + layout.lineHeight <= maxTextBottom) {
            let ranges = getAvailableRanges(y, layout.lineHeight, staticExclusions)

            if (dragon) {
                const dragonExclusions = getDragonExclusions(
                    dragon,
                    offsetY + y,
                    offsetY + y + layout.lineHeight,
                    Math.max(2, layout.fontSize * 0.15)
                )

                for (const exclusion of dragonExclusions) {
                    ranges = subtractRanges(
                        ranges,
                        exclusion.left - offsetX,
                        exclusion.right - offsetX
                    )
                }

                ranges = ranges.filter(range => range.right - range.left >= MIN_LINE_WIDTH)
            }

            if (ranges.length === 0) {
                y += layout.lineHeight
                continue
            }

            let done = false

            for (const range of ranges) {
                const width = range.right - range.left
                const lineRange = nextManuscriptLine(prepared.segments, width, cursor)
                if (lineRange === null) {
                    done = true
                    break
                }

                const line = materializeLineRange(prepared.segments, lineRange)

                textLines.push({
                    text: line.text,
                    x: range.left,
                    y: y + baselineOffset,
                    characters: buildLineCharacters(context, layout.font, line.text)
                })
                cursor = line.end
                nextTextBottom = y + layout.lineHeight
            }

            if (done) break
            y += layout.lineHeight
        }

        context.restore()
        textBottom = nextTextBottom
        illustrationFrame = getIllustrationFrame(textBottom)
        textDirty = false

        return false
    }

    const drawTextWithFireEffect = (line, offsetX, offsetY) => {
        const halfAscent = layout.fontSize * 0.857 / 2
        const baselineY = line.y

        for (const character of line.characters) {
            const drawX = line.x + character.x
            const centerX = drawX + character.width / 2
            const influence = getFireInfluence(dragon, centerX + offsetX, baselineY + halfAscent + offsetY)

            if (influence.strength < 0.01) {
                context.fillStyle = TEXT_COLOR
                context.globalAlpha = 1
                context.fillText(character.text, drawX, baselineY)
            } else {
                const strength = influence.strength

                context.save()
                context.translate(
                    centerX + influence.dx * strength * 45,
                    baselineY + halfAscent + influence.dy * strength * 45
                )
                context.rotate(strength * (influence.dx > 0 ? 1 : -1) * 1.2)
                context.globalAlpha = Math.max(0, 1 - strength * 0.8)
                context.fillStyle = `rgb(${Math.round(42 + strength * 200)},${Math.round(26 + strength * 80)},10)`
                context.fillText(character.text, -character.width / 2, -halfAscent)
                context.restore()
            }
        }

        context.globalAlpha = 1
        context.fillStyle = TEXT_COLOR
    }

    const drawText = (offsetX, offsetY) => {
        context.save()
        context.font = layout.font
        context.textBaseline = "top"

        if (!hasActiveFire(dragon)) {
            for (const line of textLines) {
                context.fillStyle = TEXT_COLOR
                context.fillText(line.text, Math.round(line.x), Math.round(line.y))
            }
        } else {
            for (const line of textLines) {
                drawTextWithFireEffect(line, offsetX, offsetY)
            }
        }

        context.restore()
    }

    const render = time => {
        frameScheduled = false

        if (destroyed || !ready || !dragon || !dropCapImage || !sprites) {
            return
        }

        const offset = getPageOffset(layout, viewportWidth, viewportHeight)
        const dropCap = getDropCap()
        const shouldFollowPointer =
            pointerTriggered &&
            (pointerInside || pointerDown || time - lastMouseMove <= MOUSE_IDLE_TIMEOUT)
        const patrolTarget = getDragonPatrolTarget(time)
        const scale = dragon?.scale || getPageScale(viewportWidth) * MANUSCRIPT_DRAGON_SCALE
        const shouldConstrainDragonToViewport = coarsePointerDevice || viewportWidth < 640
        const flyBehindMargins = shouldConstrainDragonToViewport ? null : getDragonFlyBehindMargins(scale)
        const horizontalInset = shouldConstrainDragonToViewport ? Math.min(
            Math.max(layout.margin, Math.round((coarsePointerDevice ? 104 : 88) * scale)),
            Math.max(layout.margin, Math.floor((viewportWidth - layout.margin * 2) / 2))
        ) : 0
        const target = shouldFollowPointer ? {
            x: offset.x + (
                shouldConstrainDragonToViewport ?
                    clamp(mouse.x, horizontalInset, Math.max(horizontalInset, viewportWidth - horizontalInset)) :
                    clamp(mouse.x, -flyBehindMargins.left, viewportWidth + flyBehindMargins.right)
            ),
            y: offset.y + (
                shouldConstrainDragonToViewport ?
                    clamp(mouse.y, 0, viewportHeight) :
                    clamp(mouse.y, -flyBehindMargins.top, viewportHeight + flyBehindMargins.bottom)
            )
        } : {
            x: offset.x + patrolTarget.x,
            y: offset.y + patrolTarget.y
        }
        const dragonMoved = updateDragon(dragon, time, target.x, target.y, shouldFollowPointer ? {} : {
            desiredHeadAngle: patrolTarget.angle,
            maxHeadTurn: 0.12
        })

        if (pointerDown) {
            spawnFire(dragon, sprites)
        }

        const hasFire = hasActiveFire(dragon)
        if (hasFire) {
            updateFire(dragon, time)
        }

        const dropCapExclusions = [{
            x: layout.margin - 4,
            y: layout.margin - 4,
            width: dropCap.width,
            height: dropCap.height
        }]

        if (textDirty || dragonMoved) {
            layoutText(dropCapExclusions, offset.x, offset.y)
        }

        if (!illustrationFrame) {
            illustrationFrame = getIllustrationFrame(textBottom)
        }

        if (syncMeasuredHeight({
            activeDragon: dragon,
            allowShrink: false,
            offsetX: offset.x,
            offsetY: offset.y
        })) {
            scheduleFrame()
            return
        }

        context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
        context.fillStyle = BG_COLOR
        context.fillRect(0, 0, viewportWidth, viewportHeight)

        context.save()
        context.translate(offset.x, offset.y)
        drawIllustration()
        drawDropCap()
        drawText(offset.x, offset.y)
        context.restore()

        drawFire(context, dragon)
        drawDragon(context, dragon, sprites)

        if (isOnScreen || pointerDown || hasFire) scheduleFrame()
    }

    const scheduleFrame = () => {
        if (destroyed || frameScheduled) return

        frameScheduled = true
        frameHandle = requestAnimationFrame(render)
    }

    const initialize = async () => {
        measureCanvas()
        updateLayoutState(true, true)

        resizeObserver = new ResizeObserver(() => {
            const hasChanged = measureCanvas()
            if (!hasChanged) return

            updateLayoutState(false, true)

            if (ready) {
                scheduleFrame()
            }
        })

        resizeObserver.observe(observedElement)

        if (typeof IntersectionObserver !== "undefined") {
            visibilityObserver = new IntersectionObserver(entries => {
                isOnScreen = entries.at(-1).isIntersecting
                if (isOnScreen && ready) scheduleFrame()
            }, { rootMargin: "200px 0px" })
            visibilityObserver.observe(observedElement)
        }

        canvas.addEventListener("pointermove", handlePointerMove)
        canvas.addEventListener("pointerdown", handlePointerDown)
        canvas.addEventListener("pointerup", handlePointerUp)
        canvas.addEventListener("pointercancel", handlePointerCancel)
        canvas.addEventListener("pointerleave", handlePointerLeave)
        window.addEventListener("pointermove", handleWindowPointerMove, { passive: true })
        window.addEventListener("pointerup", handleWindowPointerUp, { passive: true })
        window.addEventListener("pointercancel", handleWindowPointerUp, { passive: true })

        const fontsReady = document.fonts?.ready || Promise.resolve()
        const [loadedSprites, loadedDropCap, loadedIllustration] = await Promise.all([
            loadDragonSprites(assetBasePath),
            loadDropCap(assetBasePath),
            loadIllustration(illustrationSrc).catch(error => {
                console.warn("IllustratedManuscript illustration", error)
                return null
            }),
            fontsReady
        ])

        if (destroyed) return

        sprites = loadedSprites
        dropCapImage = loadedDropCap
        illustrationImage = loadedIllustration

        updateLayoutState(true, true)
        layoutText([{
            x: layout.margin - 4,
            y: layout.margin - 4,
            width: getDropCap().width,
            height: getDropCap().height
        }], 0, 0)
        initializeDragon()
        if (syncMeasuredHeight({ activeDragon: dragon, allowShrink: true })) {
            initializeDragon()
        }
        ready = true
        onReady?.()
        scheduleFrame()
    }

    initialize().catch(error => {
        if (!destroyed) {
            drawFallbackFrame()
            onError?.(error)
            console.error("IllustratedManuscript", error)
        }
    })

    measureCanvas()
    drawFallbackFrame()

    return {
        destroy() {
            destroyed = true
            ready = false
            pointerDown = false

            if (frameHandle !== null) {
                cancelAnimationFrame(frameHandle)
                frameHandle = null
            }

            if (resizeObserver) {
                resizeObserver.disconnect()
                resizeObserver = null
            }

            visibilityObserver?.disconnect()
            visibilityObserver = null

            canvas.removeEventListener("pointermove", handlePointerMove)
            canvas.removeEventListener("pointerdown", handlePointerDown)
            canvas.removeEventListener("pointerup", handlePointerUp)
            canvas.removeEventListener("pointercancel", handlePointerCancel)
            canvas.removeEventListener("pointerleave", handlePointerLeave)
            window.removeEventListener("pointermove", handleWindowPointerMove)
            window.removeEventListener("pointerup", handleWindowPointerUp)
            window.removeEventListener("pointercancel", handleWindowPointerUp)
        }
    }
}

export default createIllustratedManuscript
