import "./ArticleFeature.scss"
import React, {useEffect, useRef, useState} from 'react'
import {layout, prepare} from "@chenglou/pretext"
import Article from "./base/Article.jsx"
import IllustratedManuscript from "../generic/IllustratedManuscript.jsx"
import ImageView from "../generic/ImageView.jsx"
import PretextInteractiveText from "../generic/PretextInteractiveText.jsx"
import {useFloatingFrame} from "../../hooks/floatingFrame.js"

const FEATURE_TEXT_DEFAULT_MIN_SCALE = 1
const FEATURE_TEXT_DEFAULT_MAX_SCALE = 1
const FEATURE_TEXT_ABOUT_INTRO_MAX_SCALE = 1.2
const FEATURE_TEXT_HARD_MAX_SCALE = 1.25
const FEATURE_TEXT_FIT_SEARCH_STEPS = 7
const FEATURE_TEXT_SCALE_EPSILON = 0.01
const FEATURE_TEXT_RESIZE_SETTLE_MS = 160
const FEATURE_TEXT_FIT_TOLERANCE = 4
const MOBILE_VIEW_MEDIA_QUERY = "(max-width: 575.98px)"
const STACKED_FEATURE_MEDIA_QUERY = "(max-width: 991.98px)"
const ABOUT_WORD_FIT_WIDTH_RATIO = 0.94
const ABOUT_PRETEXT_INLINE_END_SAFETY_PX = 32
const WOOD_PRODUCTS_FIT_MIN_FONT_SIZE_PX = 19.5
const WOOD_PRODUCTS_FIT_MAX_FONT_SIZE_PX = 24
const WOOD_PRODUCTS_FIT_LINE_HEIGHT_RATIO = 1.56
const WOOD_PRODUCTS_FIT_MAX_WIDTH_RATIO = 0.92
const WOOD_PRODUCTS_FIT_MIN_WIDTH_PX = 250
const WOOD_PRODUCTS_FIT_MAX_WIDTH_PX = 620
const WOOD_PRODUCTS_FIT_RESERVED_HEIGHT_PX = 10
const WOOD_PRODUCTS_FIT_BINARY_SEARCH_PRECISION_PX = 0.2
const PREPARED_TEXT_CACHE = new Map()
const PREPARED_TEXT_CACHE_LIMIT = 160

function ArticleFeature({ dataWrapper, id }) {
    const [selectedItemCategoryId, setSelectedItemCategoryId] = useState(null)

    return (
        <Article id={dataWrapper.uniqueId}
                 type={Article.Types.SPACING_DEFAULT}
                 dataWrapper={dataWrapper}
                 className={`article-feature`}
                 selectedItemCategoryId={selectedItemCategoryId}
                 setSelectedItemCategoryId={setSelectedItemCategoryId}>
            <ArticleFeatureItems dataWrapper={dataWrapper}
                                 selectedItemCategoryId={selectedItemCategoryId}/>
        </Article>
    )
}

function ArticleFeatureItems({ dataWrapper, selectedItemCategoryId }) {
    const filteredItems = dataWrapper.getOrderedItemsFilteredBy(selectedItemCategoryId)
    const manuscriptSourceItem = filteredItems.find(item => item.id === 1) || filteredItems[0]
    const shouldHideEmbeddedSourceItem = dataWrapper.settings.featureEmbed === "illustrated_manuscript"
    const embedPosition = dataWrapper.settings.featureEmbedPosition === "after_items" ?
        "after_items" :
        "before_items"
    const renderedItems = shouldHideEmbeddedSourceItem ?
        filteredItems.filter(item => item !== manuscriptSourceItem) :
        filteredItems
    const sectionClass = dataWrapper.sectionId ?
        `article-feature-items-section-${dataWrapper.sectionId}` :
        ``

    const imageStyle = {
        ...(dataWrapper.settings.featureImageAspectRatio ? {
            "--article-feature-image-aspect-ratio": dataWrapper.settings.featureImageAspectRatio
        } : {}),
        ...(dataWrapper.settings.featureImageMobileAspectRatio ? {
            "--article-feature-image-mobile-aspect-ratio": dataWrapper.settings.featureImageMobileAspectRatio
        } : {}),
        ...(dataWrapper.settings.featureImageViewportHeight ? {
            "--article-feature-image-viewport-height": dataWrapper.settings.featureImageViewportHeight
        } : {})
    }

    const renderEmbeddedFeature = () => {
        if (dataWrapper.settings.featureEmbed !== "illustrated_manuscript") {
            return null
        }

        return (
            <div className={`article-feature-embed article-feature-embed-illustrated-manuscript`}>
                <IllustratedManuscript storyHtml={manuscriptSourceItem?.locales?.text || ""}
                                       imageSrc={manuscriptSourceItem?.img || null}
                                       imageAlt={manuscriptSourceItem?.imageAlt || ""}/>
            </div>
        )
    }

    return (
        <div className={`article-feature-items ${sectionClass}`}>
            {embedPosition === "before_items" && renderEmbeddedFeature()}

            {renderedItems.map((itemWrapper, key) => (
                <ArticleFeatureItem itemWrapper={itemWrapper}
                                    imageStyle={imageStyle}
                                    key={key}/>
            ))}

            {embedPosition === "after_items" && renderEmbeddedFeature()}
        </div>
    )
}

function ArticleFeatureItem({ itemWrapper, imageStyle }) {
    const itemRef = useRef(null)
    const mediaRef = useRef(null)
    const squareContentRef = useRef(null)
    const squareMeasureRef = useRef(null)
    const textBodyRef = useRef(null)
    const resizeFrameRef = useRef(null)
    const resizeTimeoutRef = useRef(null)
    const writingBookMeasureFrameRef = useRef(null)
    const writingBookMeasureTimeoutRef = useRef(null)
    const baseTypographyRef = useRef(null)
    const [textScale, setTextScale] = useState(1)
    const [writingBookMediaSize, setWritingBookMediaSize] = useState({
        widthPx: null,
        heightPx: null
    })
    const [adaptiveLayoutState, setAdaptiveLayoutState] = useState({
        fontSizePx: null,
        lineHeightPx: null,
        contentMaxWidthPx: null
    })
    const hasAlternateImage = Boolean(itemWrapper.img && itemWrapper.imgAlt)
    const [showAlternateImage, setShowAlternateImage] = useState(false)
    const [introCardIndex, setIntroCardIndex] = useState(0)
    const [introShufflePhase, setIntroShufflePhase] = useState(null)
    const introShuffleTimer = useRef(null)
    const introShuffleBusy = useRef(false)
    useEffect(() => () => window.clearTimeout(introShuffleTimer.current), [])
    const [isMobileView, setIsMobileView] = useState(() => {
        if (typeof window === "undefined" || !window.matchMedia) return false
        return window.matchMedia(MOBILE_VIEW_MEDIA_QUERY).matches
    })

    const floatingFrame = useFloatingFrame({targetSelector: ".article-feature-item-image"})

    const isAboutIntro = itemWrapper.articleWrapper.sectionId === "about" && itemWrapper.id === 1
    const isWritingIntro =
        itemWrapper.articleWrapper.sectionId === "my-writings" &&
        itemWrapper.articleWrapper.id === 2 &&
        itemWrapper.id === 1
    const isWritingBookFeature =
        itemWrapper.articleWrapper.sectionId === "my-writings" &&
        itemWrapper.visualVariant === "writing_book_frame_switch"
    const isWoodProductsFeature =
        itemWrapper.articleWrapper.sectionId === "experience" &&
        itemWrapper.articleWrapper.id === 2 &&
        itemWrapper.id === 1
    const isHomeStyleIntro = isAboutIntro || isWritingIntro
    const articleSettings = itemWrapper.articleWrapper.settings
    const html = itemWrapper.locales.text || itemWrapper.placeholder
    const featureLayoutMode = articleSettings.featureLayoutMode
    const featureStackOrder = articleSettings.featureStackOrder || "media_text"
    const isManagedSplitLayout = featureLayoutMode === "equal_split_auto_stack"
    const isTextLedSplitLayout = featureLayoutMode === "equal_split_text_led"
    const isFixedViewportImageLayout = featureLayoutMode === "equal_split_fixed_vh_image"
    const isSquareFitLayout = featureLayoutMode === "equal_split_square_fit"
    const isConfiguredInteractiveItem = articleSettings.featureInteractiveItemIds.includes(itemWrapper.id)
    const shouldFitTextToMediaHeight = !isAboutIntro && (
        isSquareFitLayout ||
        (isFixedViewportImageLayout && isHomeStyleIntro) ||
        Boolean(articleSettings.featureTextFitToMediaHeight))
    const usesWoodProductsAdaptiveLayout = false
    const defaultFitMaxScale = isHomeStyleIntro ? FEATURE_TEXT_ABOUT_INTRO_MAX_SCALE : FEATURE_TEXT_DEFAULT_MAX_SCALE
    const textFontSize = computeScaledFontSize(baseTypographyRef, textScale)
    const textLineHeight = computeScaledLineHeight(baseTypographyRef, textScale)
    const imageSizes = getFeatureImageSizes(itemWrapper.articleWrapper.sectionId, featureLayoutMode, isHomeStyleIntro)
    const typographyVersion = shouldFitTextToMediaHeight && !isTextLedSplitLayout ?
        (isMobileView ? "square-fit-mobile" : Math.round(textScale * 1000)) :
        0

    useEffect(() => {
        setShowAlternateImage(
            pickAlternateImageDefault({
                hasAlternateImage,
                alternateChance: itemWrapper.imgAltDefaultChance,
                key: `article-feature:${itemWrapper.articleWrapper.sectionId}:${itemWrapper.articleWrapper.id}:${itemWrapper.id}`
            })
        )
    }, [hasAlternateImage, itemWrapper.articleWrapper.sectionId, itemWrapper.articleWrapper.id, itemWrapper.id, itemWrapper.imgAltDefaultChance])

    useEffect(() => {
        if (!usesWoodProductsAdaptiveLayout) {
            setAdaptiveLayoutState({
                fontSizePx: null,
                lineHeightPx: null,
                contentMaxWidthPx: null
            })
            return
        }

        const stackedMediaQuery = window.matchMedia(STACKED_FEATURE_MEDIA_QUERY)
        let resizeObserver = null

        const syncAdaptiveLayout = () => {
            resizeFrameRef.current = null

            if (stackedMediaQuery.matches) {
                setAdaptiveLayoutState(currentState => {
                    if (
                        currentState.fontSizePx === null &&
                        currentState.lineHeightPx === null &&
                        currentState.contentMaxWidthPx === null
                    ) {
                        return currentState
                    }

                    return {
                        fontSizePx: null,
                        lineHeightPx: null,
                        contentMaxWidthPx: null
                    }
                })
                return
            }

            const textBodyElement = textBodyRef.current
            const textMeasureElement = squareMeasureRef.current
            if (!textBodyElement || !textMeasureElement) return

            const nextLayoutState = measureWoodProductsAdaptiveLayout({
                containerElement: textBodyElement,
                measurementElement: textMeasureElement,
                html
            })

            setAdaptiveLayoutState(currentState => {
                if (
                    currentState.fontSizePx === nextLayoutState.fontSizePx &&
                    currentState.lineHeightPx === nextLayoutState.lineHeightPx &&
                    currentState.contentMaxWidthPx === nextLayoutState.contentMaxWidthPx
                ) {
                    return currentState
                }

                return nextLayoutState
            })
        }

        const scheduleAdaptiveLayoutSync = (immediate = false) => {
            if (resizeTimeoutRef.current !== null) {
                clearTimeout(resizeTimeoutRef.current)
                resizeTimeoutRef.current = null
            }

            const flush = () => {
                resizeTimeoutRef.current = null

                if (resizeFrameRef.current !== null) {
                    cancelAnimationFrame(resizeFrameRef.current)
                }

                resizeFrameRef.current = requestAnimationFrame(syncAdaptiveLayout)
            }

            if (immediate) {
                flush()
                return
            }

            if (resizeFrameRef.current !== null) {
                cancelAnimationFrame(resizeFrameRef.current)
                resizeFrameRef.current = null
            }

            resizeTimeoutRef.current = setTimeout(flush, FEATURE_TEXT_RESIZE_SETTLE_MS)
        }

        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(() => scheduleAdaptiveLayoutSync())
            ;[itemRef.current, mediaRef.current, textBodyRef.current].forEach(element => {
                if (element) resizeObserver.observe(element)
            })
        } else {
            window.addEventListener("resize", scheduleAdaptiveLayoutSync)
        }

        const handleViewportChange = () => scheduleAdaptiveLayoutSync(true)

        if (stackedMediaQuery.addEventListener) {
            stackedMediaQuery.addEventListener("change", handleViewportChange)
        } else {
            stackedMediaQuery.addListener(handleViewportChange)
        }

        scheduleAdaptiveLayoutSync(true)

        return () => {
            if (resizeObserver) {
                resizeObserver.disconnect()
            } else {
                window.removeEventListener("resize", scheduleAdaptiveLayoutSync)
            }

            if (stackedMediaQuery.removeEventListener) {
                stackedMediaQuery.removeEventListener("change", handleViewportChange)
            } else {
                stackedMediaQuery.removeListener(handleViewportChange)
            }

            if (resizeFrameRef.current !== null) {
                cancelAnimationFrame(resizeFrameRef.current)
                resizeFrameRef.current = null
            }

            if (resizeTimeoutRef.current !== null) {
                clearTimeout(resizeTimeoutRef.current)
                resizeTimeoutRef.current = null
            }
        }
    }, [html, usesWoodProductsAdaptiveLayout])

    useEffect(() => {
        if (!shouldFitTextToMediaHeight || usesWoodProductsAdaptiveLayout) {
            setTextScale(1)
            setIsMobileView(false)
            return
        }

        const mobileMediaQuery = window.matchMedia(MOBILE_VIEW_MEDIA_QUERY)

        const syncTextScale = () => {
            resizeFrameRef.current = null

            const mobileView = mobileMediaQuery.matches
            setIsMobileView(currentValue => {
                return currentValue === mobileView ? currentValue : mobileView
            })

            if (mobileView) {
                baseTypographyRef.current = null
                setTextScale(currentScale => {
                    return currentScale === 1 ? currentScale : 1
                })
                return
            }

            const squareContentElement = squareContentRef.current
            const textMeasureElement = squareMeasureRef.current
            const mediaElement = mediaRef.current

            if (!squareContentElement || !textMeasureElement) return

            textMeasureElement.style.fontSize = ""
            textMeasureElement.style.lineHeight = ""
            const computedStyle = window.getComputedStyle(textMeasureElement)
            const baseFontSize = parseFloat(computedStyle.fontSize) || 16
            const baseLineHeight = resolvePixelValue(computedStyle.lineHeight, baseFontSize * 1.55)
            baseTypographyRef.current = {
                fontSize: baseFontSize,
                lineHeight: baseLineHeight
            }

            const squareSize = isSquareFitLayout ?
                Math.min(
                    squareContentElement.clientWidth || squareContentElement.offsetWidth || 0,
                    squareContentElement.clientHeight || squareContentElement.offsetHeight || 0
                ) :
                0
            const mediaHeight = mediaElement?.offsetHeight || 0
            const targetHeight = isSquareFitLayout ?
                squareSize :
                mediaHeight

            if (!targetHeight) return

            const contentWidth =
                squareContentElement.getBoundingClientRect().width ||
                squareContentElement.clientWidth ||
                0
            const wordSafeMaxScale = isHomeStyleIntro ?
                computeWordSafeMaxScale(html, computedStyle, contentWidth) :
                FEATURE_TEXT_HARD_MAX_SCALE
            const effectiveMaxScale = Math.min(
                clamp(
                    Number(articleSettings.featureTextFitMaxScale) || defaultFitMaxScale,
                    0.4,
                    1.4
                ),
                wordSafeMaxScale
            )

            const nextScale = findBestFitScale({
                element: textMeasureElement,
                targetHeight: Math.max(1, targetHeight - FEATURE_TEXT_FIT_TOLERANCE),
                minScale: clamp(
                    Number(articleSettings.featureTextFitMinScale) || FEATURE_TEXT_DEFAULT_MIN_SCALE,
                    0.4,
                    1.2
                ),
                maxScale: effectiveMaxScale,
                baseFontSize,
                baseLineHeight
            })

            textMeasureElement.style.fontSize = ""
            textMeasureElement.style.lineHeight = ""

            const boundedScale = clamp(
                nextScale,
                Number(articleSettings.featureTextFitMinScale) || FEATURE_TEXT_DEFAULT_MIN_SCALE,
                effectiveMaxScale
            )

            setTextScale(currentScale => {
                return Math.abs(boundedScale - currentScale) < FEATURE_TEXT_SCALE_EPSILON ?
                    currentScale :
                    Math.round(boundedScale * 1000) / 1000
            })
        }

        const scheduleSync = (immediate = false) => {
            if (resizeTimeoutRef.current !== null) {
                clearTimeout(resizeTimeoutRef.current)
                resizeTimeoutRef.current = null
            }

            const flushSync = () => {
                resizeTimeoutRef.current = null

                if (resizeFrameRef.current !== null) {
                    cancelAnimationFrame(resizeFrameRef.current)
                }

                resizeFrameRef.current = requestAnimationFrame(syncTextScale)
            }

            if (immediate) {
                flushSync()
                return
            }

            if (resizeFrameRef.current !== null) {
                cancelAnimationFrame(resizeFrameRef.current)
                resizeFrameRef.current = null
            }

            resizeTimeoutRef.current = setTimeout(flushSync, FEATURE_TEXT_RESIZE_SETTLE_MS)
        }

        const resizeObserver = new ResizeObserver(() => {
            scheduleSync()
        })
        const handleViewportChange = () => scheduleSync(true)

        ;[itemRef.current, mediaRef.current].forEach(element => {
            if (element) resizeObserver.observe(element)
        })

        if (mobileMediaQuery.addEventListener) {
            mobileMediaQuery.addEventListener("change", handleViewportChange)
        } else {
            mobileMediaQuery.addListener(handleViewportChange)
        }

        scheduleSync(true)

        return () => {
            resizeObserver.disconnect()

            if (mobileMediaQuery.removeEventListener) {
                mobileMediaQuery.removeEventListener("change", handleViewportChange)
            } else {
                mobileMediaQuery.removeListener(handleViewportChange)
            }

            if (resizeFrameRef.current !== null) {
                cancelAnimationFrame(resizeFrameRef.current)
                resizeFrameRef.current = null
            }

            if (resizeTimeoutRef.current !== null) {
                clearTimeout(resizeTimeoutRef.current)
                resizeTimeoutRef.current = null
            }
        }
    }, [html, shouldFitTextToMediaHeight, isSquareFitLayout, articleSettings.featureTextFitMaxScale, articleSettings.featureTextFitMinScale, defaultFitMaxScale, usesWoodProductsAdaptiveLayout])

    useEffect(() => {
        if (!isWritingBookFeature) {
            setWritingBookMediaSize({
                widthPx: null,
                heightPx: null
            })
            return
        }

        const stackedMediaQuery = window.matchMedia(STACKED_FEATURE_MEDIA_QUERY)
        let resizeObserver = null

        const resetMeasuredSize = () => {
            setWritingBookMediaSize(currentSize => {
                if (currentSize.widthPx === null && currentSize.heightPx === null) {
                    return currentSize
                }

                return {
                    widthPx: null,
                    heightPx: null
                }
            })
        }

        const syncWritingBookMediaSize = () => {
            writingBookMeasureFrameRef.current = null

            if (stackedMediaQuery.matches) {
                resetMeasuredSize()
                return
            }

            const textElement = textBodyRef.current
            if (!textElement)
                return

            const measuredHeight = Math.ceil(
                textElement.scrollHeight ||
                textElement.offsetHeight ||
                textElement.getBoundingClientRect().height ||
                0
            )

            if (!measuredHeight) {
                resetMeasuredSize()
                return
            }

            const itemElement = itemRef.current
            const shellElement = itemElement?.querySelector(".article-feature-item-writing-book-shell")
            const columnGap = shellElement ? parseFloat(getComputedStyle(shellElement).columnGap) || 0 : 0
            const availableMediaWidth = itemElement ?
                Math.max(0, itemElement.clientWidth - textElement.offsetWidth - columnGap) :
                Number.POSITIVE_INFINITY
            const measuredWidth = Math.round(Math.min(measuredHeight * 4 / 3, availableMediaWidth))
            const renderedHeight = Math.round(measuredWidth * 3 / 4)

            setWritingBookMediaSize(currentSize => {
                if (
                    currentSize.widthPx === measuredWidth &&
                    currentSize.heightPx === renderedHeight
                ) {
                    return currentSize
                }

                return {
                    widthPx: measuredWidth,
                    heightPx: renderedHeight
                }
            })
        }

        const scheduleWritingBookMediaSizeSync = (immediate = false) => {
            if (writingBookMeasureTimeoutRef.current !== null) {
                clearTimeout(writingBookMeasureTimeoutRef.current)
                writingBookMeasureTimeoutRef.current = null
            }

            const flush = () => {
                writingBookMeasureTimeoutRef.current = null

                if (writingBookMeasureFrameRef.current !== null) {
                    cancelAnimationFrame(writingBookMeasureFrameRef.current)
                }

                writingBookMeasureFrameRef.current = requestAnimationFrame(syncWritingBookMediaSize)
            }

            if (immediate) {
                flush()
                return
            }

            writingBookMeasureTimeoutRef.current = setTimeout(flush, FEATURE_TEXT_RESIZE_SETTLE_MS)
        }

        const observedElements = [
            itemRef.current,
            textBodyRef.current,
            textBodyRef.current?.querySelector(".article-feature-item-text-content"),
            textBodyRef.current?.querySelector(".pretext-interactive-text-content")
        ].filter(Boolean)

        const handleWindowResize = () => scheduleWritingBookMediaSizeSync()
        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(() => scheduleWritingBookMediaSizeSync())
            observedElements.forEach(element => resizeObserver.observe(element))
        } else {
            window.addEventListener("resize", handleWindowResize)
        }

        const handleViewportChange = () => scheduleWritingBookMediaSizeSync(true)

        if (stackedMediaQuery.addEventListener) {
            stackedMediaQuery.addEventListener("change", handleViewportChange)
        } else {
            stackedMediaQuery.addListener(handleViewportChange)
        }

        scheduleWritingBookMediaSizeSync(true)
        const settleTimeout = window.setTimeout(() => scheduleWritingBookMediaSizeSync(true), FEATURE_TEXT_RESIZE_SETTLE_MS)

        return () => {
            clearTimeout(settleTimeout)

            if (resizeObserver) {
                resizeObserver.disconnect()
            } else {
                window.removeEventListener("resize", handleWindowResize)
            }

            if (stackedMediaQuery.removeEventListener) {
                stackedMediaQuery.removeEventListener("change", handleViewportChange)
            } else {
                stackedMediaQuery.removeListener(handleViewportChange)
            }

            if (writingBookMeasureFrameRef.current !== null) {
                cancelAnimationFrame(writingBookMeasureFrameRef.current)
                writingBookMeasureFrameRef.current = null
            }

            if (writingBookMeasureTimeoutRef.current !== null) {
                clearTimeout(writingBookMeasureTimeoutRef.current)
                writingBookMeasureTimeoutRef.current = null
            }
        }
    }, [html, isWritingBookFeature, typographyVersion])

    useEffect(() => {
        if (!isAboutIntro || !mediaRef.current) return
        const media = mediaRef.current
        const photo = media.querySelector(".article-feature-item-image-switch")
        if (!photo) return
        const update = () => {
            // Offsets stay inside the media cell, away from the text and section edges.
            const freeX = Math.max(0, media.clientWidth - photo.offsetWidth)
            const freeY = Math.max(0, media.clientHeight - photo.offsetHeight)
            media.style.setProperty("--intro-card-x", `${freeX * 0.47}px`)
            media.style.setProperty("--intro-card-y", `${freeY * 0.47}px`)
        }
        const observer = new ResizeObserver(update)
        observer.observe(media)
        observer.observe(photo)
        update()
        return () => observer.disconnect()
    }, [isAboutIntro])

    const renderVisibleBody = () => {
        if (isAboutIntro) {
            return (
                <PretextInteractiveText html={html}
                                        revealOnScroll={true}
                                        effectVariant={"gravitySweep"}
                                        pointerScopeSelector={".layout-content"}
                                        pointerScopeIgnoreX={true}
                                        gravityZoneMode={"above_inside_below"}
                                        widthMeasurementMode={"self_only"}
                                        layoutInlineEndSafetyPx={ABOUT_PRETEXT_INLINE_END_SAFETY_PX}
                                        typographyVersion={typographyVersion}/>
            )
        }

        if (isWritingIntro) {
            return (
                <PretextInteractiveText html={html}
                                        revealOnScroll={true}
                                        effectVariant={"wave"}
                                        terrainVariant={"detailed"}
                                        pointerScopeSelector={".layout-content"}
                                        pointerScopeIgnoreX={true}
                                        widthMeasurementMode={"self_only"}
                                        typographyVersion={typographyVersion}/>
            )
        }

        if (isWoodProductsFeature) {
            return (
                <div dangerouslySetInnerHTML={{__html: html}}/>
            )
        }

        if (isConfiguredInteractiveItem) {
            return (
                <PretextInteractiveText html={html}
                                        revealOnScroll={true}
                                        effectVariant={"wave"}
                                        terrainVariant={"detailed"}
                                        pointerScopeSelector={".layout-content"}
                                        pointerScopeIgnoreX={true}
                                        widthMeasurementMode={itemWrapper.articleWrapper.sectionId === "my-writings" ? "self_only" : "parent_max"}
                                        typographyVersion={typographyVersion}/>
            )
        }

        return (
            <div dangerouslySetInnerHTML={{__html: html}}/>
        )
    }

    const itemClassName = [
        "article-feature-item",
        `article-feature-item-id-${itemWrapper.id}`,
        isWritingBookFeature ? "article-feature-item-writing-book" : "",
        isWoodProductsFeature ? "article-feature-item-wood-products" : "",
        isHomeStyleIntro ? "article-feature-item-home-style-intro" : "",
        isManagedSplitLayout ? "article-feature-item-layout-managed" : "",
        isTextLedSplitLayout ? "article-feature-item-layout-text-led" : "",
        isFixedViewportImageLayout ? "article-feature-item-layout-fixed-vh-image" : "",
        isSquareFitLayout ? "article-feature-item-layout-square-fit" : "",
        (isManagedSplitLayout || isTextLedSplitLayout || isFixedViewportImageLayout || isSquareFitLayout) ? `article-feature-item-stack-${featureStackOrder}` : ""
    ].filter(Boolean).join(" ")
    const itemStyle = isWritingBookFeature && writingBookMediaSize.widthPx && writingBookMediaSize.heightPx ? {
        "--article-writing-book-media-width": `${writingBookMediaSize.widthPx}px`,
        "--article-writing-book-media-height": `${writingBookMediaSize.heightPx}px`
    } : undefined

    const onMediaClick = () => {
        if(!hasAlternateImage)
            return

        if (isAboutIntro) {
            if (introShuffleBusy.current) return
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                setIntroCardIndex(current => (current + 1) % 5)
                return
            }
            introShuffleBusy.current = true
            setIntroShufflePhase('lift')
            introShuffleTimer.current = window.setTimeout(() => {
                setIntroCardIndex(current => (current + 1) % 5)
                setIntroShufflePhase('settle')
                introShuffleTimer.current = window.setTimeout(() => {
                    setIntroShufflePhase(null)
                    introShuffleBusy.current = false
                }, 480)
            }, 220)
            return
        }
        setShowAlternateImage(current => !current)
    }

    const shouldPreviewAlternateImageOnTextHover = isWritingBookFeature && hasAlternateImage
    const showTextHoverImagePreview = (event) => {
        if(event?.pointerType === "touch")
            return

        setShowAlternateImage(current => current ? current : true)
    }
    const resetTextHoverImagePreview = (event) => {
        if(event?.pointerType === "touch")
            return

        setShowAlternateImage(false)
    }
    const textHoverImagePreviewProps = shouldPreviewAlternateImageOnTextHover ? {
        onPointerEnter: showTextHoverImagePreview,
        onPointerMove: showTextHoverImagePreview,
        onPointerLeave: resetTextHoverImagePreview,
        onMouseEnter: showTextHoverImagePreview,
        onMouseLeave: resetTextHoverImagePreview
    } : {}

    const floatingFramePointerProps = {
        onPointerEnter: floatingFrame.onPointerEnter,
        onPointerMove: floatingFrame.onPointerMove,
        onPointerLeave: floatingFrame.onPointerLeave
    }

    const adaptiveTextStyle = usesWoodProductsAdaptiveLayout ?
        {
            ...(adaptiveLayoutState.fontSizePx ? {fontSize: `${adaptiveLayoutState.fontSizePx}px`} : {}),
            ...(adaptiveLayoutState.lineHeightPx ? {lineHeight: `${adaptiveLayoutState.lineHeightPx}px`} : {})
        } :
        shouldFitTextToMediaHeight && !isMobileView ? {
            fontSize: `${textFontSize}px`,
            lineHeight: `${textLineHeight}px`
        } :
        undefined

    const adaptiveTextContentStyle = usesWoodProductsAdaptiveLayout && adaptiveLayoutState.contentMaxWidthPx ?
        {
            maxWidth: `${adaptiveLayoutState.contentMaxWidthPx}px`
        } :
        undefined

    const featureBody = (
        <>
            <div ref={mediaRef}
                 className={`article-feature-item-media`}>
                {itemWrapper.img ? (
                    hasAlternateImage ? (
                        <div className={`article-feature-item-image article-feature-item-image-switch floating-frame ${showAlternateImage ? "article-feature-item-image-switch-alt" : ""}`}
                             style={imageStyle}
                             {...floatingFramePointerProps}
                             onClick={onMediaClick}
                             role="button"
                             tabIndex={0}
                             aria-pressed={isAboutIntro ? undefined : showAlternateImage}
                             aria-label={isAboutIntro ? `Show next photo (${introCardIndex + 1} of 5)` : `Toggle feature image`}
                             onKeyDown={(event) => {
                                 if(event.key === "Enter" || event.key === " ") {
                                     event.preventDefault()
                                     onMediaClick()
                                 }
                             }}>
                            {isAboutIntro ? [itemWrapper.img, "/images/lovro-outdoors.webp", itemWrapper.imgAlt,
                                "/images/ejajLovroMusicFinal.png", "/images/ai_lovro_fifa26.png"
                            ].map((src, index) => {
                                const rank = (index - introCardIndex + 5) % 5
                                // Advance one neighboring slot at a time; only the rear card wraps sides.
                                const offset = [0, 0.5, 1, -1, -0.5][rank]
                                return <div key={index}
                                            className={`article-feature-item-image-face article-feature-item-intro-card ${introShufflePhase === "lift" && rank === 0 ? "intro-card-lifting" : ""} ${introShufflePhase === "settle" && rank === 0 ? "intro-card-arriving" : ""}`}
                                            aria-hidden={rank !== 0}
                                            style={{"--intro-card-offset": offset, zIndex: [5, 4, 2, 1, 3][rank]}}>
                                    <img src={src} alt={itemWrapper.imageAlt}
                                         decoding="async"
                                         fetchPriority={rank === 0 ? "high" : "low"}
                                         data-preloader-optional={rank !== 0 || undefined}
                                         onError={event => {
                                             const image = event.currentTarget
                                             const fallback = "/images/profile-placeholder.png"
                                             if (image.getAttribute("src") !== fallback) image.src = fallback
                                         }}/>
                                </div>
                            }) : <>
                            <div className={`article-feature-item-image-face article-feature-item-image-face-front`}>
                                <ImageView src={itemWrapper.img}
                                           alt={itemWrapper.imageAlt}
                                           className={`article-feature-item-image-source`}
                                           hideSpinner={true}
                                           sizes={imageSizes}
                                           loading={isHomeStyleIntro ? "eager" : "lazy"}
                                           fetchPriority={isHomeStyleIntro ? "high" : "auto"}/>
                            </div>

                            <div className={`article-feature-item-image-face article-feature-item-image-face-back`}>
                                <ImageView src={itemWrapper.imgAlt}
                                           alt={itemWrapper.imageAlt}
                                           className={`article-feature-item-image-source`}
                                           hideSpinner={true}
                                           loading={"lazy"}
                                           fetchPriority={`low`}
                                           sizes={imageSizes}/>
                            </div>
                            </>}
                        </div>
                    ) : (
                        <ImageView src={itemWrapper.img}
                                   alt={itemWrapper.imageAlt}
                                   className={`article-feature-item-image floating-frame`}
                                   style={imageStyle}
                                   {...floatingFramePointerProps}
                                   hideSpinner={true}
                                   sizes={imageSizes}
                                   loading={isHomeStyleIntro ? "eager" : "lazy"}
                                   fetchPriority={isHomeStyleIntro ? "high" : "auto"}/>
                    )
                ) : (
                    <div className={`article-feature-item-image article-feature-item-image-fallback floating-frame`}
                         style={imageStyle}
                         {...floatingFramePointerProps}/>
                )}
            </div>

            <div className={`article-feature-item-content ${shouldPreviewAlternateImageOnTextHover ? "article-feature-item-content-image-preview-trigger" : ""}`}
                 {...textHoverImagePreviewProps}>
                {(shouldFitTextToMediaHeight || usesWoodProductsAdaptiveLayout) && !isTextLedSplitLayout && !isMobileView && (
                    <div ref={squareMeasureRef}
                         className={`article-feature-item-text-measure-square last-p-no-margin text-3`}
                         aria-hidden={true}>
                        <div className={`article-feature-item-text-content`}
                             dangerouslySetInnerHTML={{__html: html}}/>
                    </div>
                )}

                <div ref={shouldFitTextToMediaHeight ? squareContentRef : null}
                     className={`article-feature-item-text article-feature-item-text-adaptive last-p-no-margin text-3`}
                     style={adaptiveTextStyle}>
                    <div ref={textBodyRef}
                         className={`article-feature-item-text-body`}>
                        <div className={`article-feature-item-text-content`}
                             style={adaptiveTextContentStyle}>
                            {renderVisibleBody()}
                        </div>
                    </div>
                </div>
            </div>
        </>
    )

    if (isWoodProductsFeature) {
        const footerStart = html.lastIndexOf('<p>')
        return (
            <div ref={itemRef} className={itemClassName + ' wood-project'}>
                <div className="wood-project-flyer"><ImageView src={itemWrapper.img} alt={itemWrapper.imageAlt} loading="lazy" hideSpinner={true}/></div>
                <div className="wood-project-page"><div className="wood-project-description" dangerouslySetInnerHTML={{__html: footerStart > 0 ? html.slice(0, footerStart) : html}}/>
                <div className="wood-project-details" dangerouslySetInnerHTML={{__html: footerStart > 0 ? html.slice(footerStart) : ''}}/></div>
            </div>
        )
    }

    return (
        <div ref={itemRef}
             className={itemClassName}
             style={itemStyle}>
            {isWritingBookFeature ? (
                <div className={`article-feature-item-writing-book-shell`}>
                    {featureBody}
                </div>
            ) : featureBody}
        </div>
    )
}

function computeScaledFontSize(baseTypographyRef, textScale) {
    const baseFontSize = baseTypographyRef.current?.fontSize || 16
    return Math.max(parseFloat(getComputedStyle(document.documentElement).fontSize) || 16, baseFontSize, baseFontSize * textScale)
}

function computeScaledLineHeight(baseTypographyRef, textScale) {
    const baseFontSize = baseTypographyRef.current?.fontSize || 16
    const baseLineHeight = baseTypographyRef.current?.lineHeight || baseFontSize * 1.55

    return Math.max(baseFontSize * textScale * 1.2, baseLineHeight * textScale)
}

function pickAlternateImageDefault({ hasAlternateImage, alternateChance, key }) {
    if (!hasAlternateImage) {
        return false
    }

    return getPageLoadRandomValue(key) < normalizeDefaultChance(alternateChance)
}

function normalizeDefaultChance(value, fallback = 0) {
    const numericValue = Number(value)
    if (!Number.isFinite(numericValue)) {
        return fallback
    }

    return clamp(numericValue, 0, 1)
}

function getPageLoadRandomValue(key) {
    if (typeof window === "undefined") {
        return Math.random()
    }

    const cacheKey = "__pageLoadRandomImageDefaults"
    const scopedCache = window[cacheKey] || (window[cacheKey] = {})

    if (typeof scopedCache[key] === "number") {
        return scopedCache[key]
    }

    scopedCache[key] = Math.random()
    return scopedCache[key]
}

function findBestFitScale({
    element,
    targetHeight,
    minScale,
    maxScale,
    baseFontSize,
    baseLineHeight
}) {
    const lowBound = Math.min(minScale, maxScale)
    let low = lowBound
    let high = Math.max(minScale, maxScale)
    let best = lowBound
    let highHeight = measureScaledTextHeight(
        element,
        high,
        baseFontSize,
        baseLineHeight
    )

    while (highHeight < targetHeight && high < FEATURE_TEXT_HARD_MAX_SCALE) {
        low = high
        best = high
        high = Math.min(FEATURE_TEXT_HARD_MAX_SCALE, high * 1.18)
        highHeight = measureScaledTextHeight(
            element,
            high,
            baseFontSize,
            baseLineHeight
        )
    }

    for (let step = 0; step < FEATURE_TEXT_FIT_SEARCH_STEPS; step += 1) {
        const candidateScale = (low + high) / 2
        const candidateHeight = measureScaledTextHeight(
            element,
            candidateScale,
            baseFontSize,
            baseLineHeight
        )

        if (candidateHeight <= targetHeight) {
            best = candidateScale
            low = candidateScale
            continue
        }

        high = candidateScale
    }

    return best
}

function measureScaledTextHeight(element, scale, baseFontSize, baseLineHeight) {
    element.style.fontSize = `${Math.max(baseFontSize, baseFontSize * scale)}px`
    element.style.lineHeight = `${Math.max(baseFontSize * scale * 1.2, baseLineHeight * scale)}px`
    return element.offsetHeight
}

function computeWordSafeMaxScale(html, computedStyle, availableWidth) {
    if (!availableWidth) return FEATURE_TEXT_HARD_MAX_SCALE

    const plainText = stripHtmlToText(html)
    const words = plainText.match(/[^\s]+/g) || []
    if (!words.length) return FEATURE_TEXT_HARD_MAX_SCALE

    const font = computedStyle.font || buildCanvasFont(computedStyle)
    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d")
    context.font = font

    const widestWord = words.reduce((maxWidth, word) => {
        return Math.max(maxWidth, context.measureText(word).width)
    }, 0)

    if (!widestWord) return FEATURE_TEXT_HARD_MAX_SCALE

    return Math.max(
        FEATURE_TEXT_DEFAULT_MIN_SCALE,
        (availableWidth * ABOUT_WORD_FIT_WIDTH_RATIO) / widestWord
    )
}

function stripHtmlToText(html) {
    const parser = new DOMParser()
    const documentNode = parser.parseFromString(`<div>${html || ""}</div>`, "text/html")
    return documentNode.body.textContent || ""
}

function measureWoodProductsAdaptiveLayout({ containerElement, measurementElement, html }) {
    const width = containerElement.clientWidth
    const height = containerElement.clientHeight

    if (width <= 0 || height <= 0) {
        return {
            fontSizePx: null,
            lineHeightPx: null,
            contentMaxWidthPx: null
        }
    }

    const computedStyles = window.getComputedStyle(measurementElement)
    const fontFamily = computedStyles.fontFamily || "sans-serif"
    const fontWeight = computedStyles.fontWeight || "600"
    const fontStyle = computedStyles.fontStyle || "normal"
    const fontVariant = computedStyles.fontVariant || "normal"
    const text = normalizeFeatureHtmlToMeasureText(html)
    const paragraphCount = countHtmlParagraphs(html)
    const availableHeight = Math.max(1, height - WOOD_PRODUCTS_FIT_RESERVED_HEIGHT_PX)
    const contentMaxWidthPx = clamp(
        Math.round(width * WOOD_PRODUCTS_FIT_MAX_WIDTH_RATIO),
        WOOD_PRODUCTS_FIT_MIN_WIDTH_PX,
        Math.min(WOOD_PRODUCTS_FIT_MAX_WIDTH_PX, width)
    )

    const fitsAt = fontSizePx => {
        const lineHeightPx = fontSizePx * WOOD_PRODUCTS_FIT_LINE_HEIGHT_RATIO
        const font = buildCanvasFont({fontStyle, fontVariant, fontWeight, fontFamily, fontSizePx})
        const prepared = getPreparedText(text, font)
        const layoutResult = layout(prepared, contentMaxWidthPx, lineHeightPx)
        const paragraphGapPx = Math.max(0, paragraphCount - 1) * fontSizePx * 0.96
        const footerAllowancePx = fontSizePx * 1.15
        const totalHeight = layoutResult.height + paragraphGapPx + footerAllowancePx
        return totalHeight <= availableHeight
    }

    let low = WOOD_PRODUCTS_FIT_MIN_FONT_SIZE_PX
    let high = WOOD_PRODUCTS_FIT_MAX_FONT_SIZE_PX
    let best = low

    if (fitsAt(high)) {
        best = high
    } else if (!fitsAt(low)) {
        best = low
    } else {
        while ((high - low) > WOOD_PRODUCTS_FIT_BINARY_SEARCH_PRECISION_PX) {
            const mid = (low + high) / 2

            if (fitsAt(mid)) {
                best = mid
                low = mid
            } else {
                high = mid
            }
        }
    }

    const roundedFontSizePx = roundToQuarter(best)
    return {
        fontSizePx: roundedFontSizePx,
        lineHeightPx: roundToQuarter(roundedFontSizePx * WOOD_PRODUCTS_FIT_LINE_HEIGHT_RATIO),
        contentMaxWidthPx
    }
}

function normalizeFeatureHtmlToMeasureText(html) {
    const parser = new DOMParser()
    const documentNode = parser.parseFromString(`<div>${html || ""}</div>`, "text/html")
    const paragraphs = Array.from(documentNode.body.querySelectorAll("p"))

    if (!paragraphs.length) {
        return (documentNode.body.textContent || "").replace(/\s+/g, " ").trim()
    }

    return paragraphs
        .map(paragraph => (paragraph.textContent || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n\n")
}

function countHtmlParagraphs(html) {
    const parser = new DOMParser()
    const documentNode = parser.parseFromString(`<div>${html || ""}</div>`, "text/html")
    return Math.max(1, documentNode.body.querySelectorAll("p").length || 1)
}

function getPreparedText(text, font) {
    const cacheKey = `${font}::${text}`

    if (PREPARED_TEXT_CACHE.has(cacheKey)) {
        return PREPARED_TEXT_CACHE.get(cacheKey)
    }

    const prepared = prepare(text, font, {
        whiteSpace: "normal",
        wordBreak: "normal"
    })
    PREPARED_TEXT_CACHE.set(cacheKey, prepared)

    if (PREPARED_TEXT_CACHE.size > PREPARED_TEXT_CACHE_LIMIT) {
        const oldestKey = PREPARED_TEXT_CACHE.keys().next().value
        if (oldestKey !== undefined) {
            PREPARED_TEXT_CACHE.delete(oldestKey)
        }
    }

    return prepared
}

function roundToQuarter(value) {
    return Math.round(value * 4) / 4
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

function resolvePixelValue(value, fallback) {
    const parsed = parseFloat(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value))
}

function getFeatureImageSizes(sectionId, featureLayoutMode, isHomeStyleIntro) {
    if(sectionId === "experience")
        return "(max-width: 575.98px) calc(100vw - 32px), (max-width: 991.98px) 640px, 820px"

    if(sectionId === "my-writings")
        return "(max-width: 991.98px) calc(100vw - 48px), 560px"

    if(isHomeStyleIntro || featureLayoutMode === "equal_split_fixed_vh_image")
        return "(max-width: 575.98px) calc(100vw - 32px), (max-width: 991.98px) 640px, 42vw"

    if(featureLayoutMode === "equal_split_text_led" || featureLayoutMode === "equal_split_auto_stack" || featureLayoutMode === "equal_split_square_fit")
        return "(max-width: 575.98px) calc(100vw - 32px), (max-width: 991.98px) 640px, 50vw"

    return "(max-width: 575.98px) calc(100vw - 32px), (max-width: 991.98px) 640px, 48vw"
}

export default ArticleFeature
