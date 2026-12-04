import React, {lazy, useEffect, useMemo, useState} from 'react'
import {useParser} from "../../hooks/parser.js"
import ArticleNotFound from "../articles/ArticleNotFound.jsx"
import SectionDecorationBand from "./SectionDecorationBand.jsx"

function _loadArticleCards() { return import("../articles/ArticleCards.jsx") }
function _loadArticleArtistSpotlight() { return import("../articles/ArticleArtistSpotlight.jsx") }
function _loadArticleComplaintForm() { return import("../articles/ArticleComplaintForm.jsx") }
function _loadArticleContactForm() { return import("../articles/ArticleContactForm.jsx") }
function _loadArticleDataProbe() { return import("../articles/ArticleDataProbe.jsx") }
function _loadArticleFeature() { return import("../articles/ArticleFeature.jsx") }
function _loadArticleFacts() { return import("../articles/ArticleFacts.jsx") }
function _loadArticleFallingWords() { return import("../articles/ArticleFallingWords.jsx") }
function _loadArticleInfoList() { return import("../articles/ArticleInfoList.jsx") }
function _loadArticleLocationCompare() { return import("../articles/ArticleLocationCompare.jsx") }
function _loadArticleLookAtThisGraph() { return import("../articles/ArticleLookAtThisGraph.jsx") }
function _loadArticleInlineList() { return import("../articles/ArticleInlineList.jsx") }
function _loadArticleManuscript() { return import("../articles/ArticleManuscript.jsx") }
function _loadArticleNameOrigins() { return import("../articles/ArticleNameOrigins.jsx") }
function _loadArticlePortfolio() { return import("../articles/ArticlePortfolio.jsx") }
function _loadArticleSkills() { return import("../articles/ArticleSkills.jsx") }
function _loadArticleStack() { return import("../articles/ArticleStack.jsx") }
function _loadArticleTestimonials() { return import("../articles/ArticleTestimonials.jsx") }
function _loadArticleText() { return import("../articles/ArticleText.jsx") }
function _loadArticleThread() { return import("../articles/ArticleThread.jsx") }
function _loadArticleTimeline() { return import("../articles/ArticleTimeline.jsx") }
function _loadArticleSecretPearls() { return import("../articles/ArticleSecretPearls.jsx") }
function _loadArticleWebArt() { return import("../articles/ArticleWebArt.jsx") }

const ARTICLE_LOADERS = {
    ArticleArtistSpotlight: _loadArticleArtistSpotlight,
    ArticleCards: _loadArticleCards,
    ArticleComplaintForm: _loadArticleComplaintForm,
    ArticleContactForm: _loadArticleContactForm,
    ArticleDataProbe: _loadArticleDataProbe,
    ArticleFeature: _loadArticleFeature,
    ArticleFacts: _loadArticleFacts,
    ArticleFallingWords: _loadArticleFallingWords,
    ArticleInfoList: _loadArticleInfoList,
    ArticleLocationCompare: _loadArticleLocationCompare,
    ArticleLookAtThisGraph: _loadArticleLookAtThisGraph,
    ArticleInlineList: _loadArticleInlineList,
    ArticleManuscript: _loadArticleManuscript,
    ArticleNameOrigins: _loadArticleNameOrigins,
    ArticlePortfolio: _loadArticlePortfolio,
    ArticleSkills: _loadArticleSkills,
    ArticleStack: _loadArticleStack,
    ArticleTestimonials: _loadArticleTestimonials,
    ArticleText: _loadArticleText,
    ArticleThread: _loadArticleThread,
    ArticleTimeline: _loadArticleTimeline,
    ArticleSecretPearls: _loadArticleSecretPearls,
    ArticleWebArt: _loadArticleWebArt
}

/** Article modules that have finished loading, by component name. */
const loadedArticleModules = new Map()
const pendingArticleModules = new Map()

function loadArticleModule(componentName) {
    if(loadedArticleModules.has(componentName))
        return Promise.resolve(loadedArticleModules.get(componentName))
    if(pendingArticleModules.has(componentName))
        return pendingArticleModules.get(componentName)

    const loader = ARTICLE_LOADERS[componentName]
    if(!loader)
        return Promise.resolve(null)

    const pending = loader().then((module) => {
        loadedArticleModules.set(componentName, module)
        return module
    }).finally(() => {
        pendingArticleModules.delete(componentName)
    })
    pendingArticleModules.set(componentName, pending)
    return pending
}

/**
 * Like React.lazy, but renders synchronously once the module is loaded. A lazy
 * component always suspends on its first render, and that Suspense retry can be
 * starved by frequent updates elsewhere on slow devices, so a section whose
 * articles were preloaded must not suspend at all. Each instance keeps the
 * component it started with, so a late load never remounts an article.
 */
function createArticleComponent(componentName) {
    const LazyArticle = lazy(() => loadArticleModule(componentName))

    function Article(props) {
        const [Component] = useState(() => loadedArticleModules.get(componentName)?.default || LazyArticle)
        return <Component {...props}/>
    }

    Article.displayName = `Article(${componentName})`
    return Article
}

const ARTICLE_COMPONENTS = Object.fromEntries(
    Object.keys(ARTICLE_LOADERS).map((componentName) => [componentName, createArticleComponent(componentName)])
)

function preloadArticleComponent(componentName) {
    return loadArticleModule(componentName).catch(() => null)
}

/** Starts loading a section's article code; resolves when all of it has arrived (or failed). */
export function preloadSectionArticles(section) {
    const articles = Array.isArray(section?.data?.articles) ? section.data.articles : []
    return Promise.all(articles.map((article) => preloadArticleComponent(article?.component)))
}

function _scheduleIdleWork(work, timeoutMs = 900) {
    if(typeof window === "undefined") {
        work()
        return () => {}
    }

    if("requestIdleCallback" in window) {
        const idleId = window.requestIdleCallback(() => work(), { timeout: timeoutMs })
        return () => window.cancelIdleCallback(idleId)
    }

    const timeoutId = window.setTimeout(work, 120)
    return () => window.clearTimeout(timeoutId)
}

function SectionBody({ section, showDecorationBands = true }) {
    const parser = useParser()
    const articleDataWrappers = useMemo(() => {
        return parser.parseSectionArticles(section)
    }, [parser.parseSectionArticles, section])
    // End Home with the human stack, preceded by the name origins.
    const visibleArticleWrappers = useMemo(() => {
        if(section?.id === "experience") {
            return [...articleDataWrappers].sort((a, b) =>
                Number(a.id === 2) - Number(b.id === 2))
        }
        if(section?.id !== "about")
            return articleDataWrappers

        return [...articleDataWrappers].sort((firstArticle, secondArticle) => {
            return ({ArticleNameOrigins: 1, ArticleStack: 2}[firstArticle.component] || 0) -
                ({ArticleNameOrigins: 1, ArticleStack: 2}[secondArticle.component] || 0)
        })
    }, [articleDataWrappers, section?.id])

    useEffect(() => {
        if(visibleArticleWrappers.length <= 0) return

        const preloadVisibleArticleTypes = () => {
            for(const dataWrapper of visibleArticleWrappers) {
                preloadArticleComponent(dataWrapper?.component)
            }
        }

        const cancelIdlePreload = _scheduleIdleWork(preloadVisibleArticleTypes, 500)
        return () => {
            cancelIdlePreload?.()
        }
    }, [visibleArticleWrappers])

    return (
        <div className={`section-body`}>
            {visibleArticleWrappers && visibleArticleWrappers.map((dataWrapper, key) => {
                const Component = ARTICLE_COMPONENTS[dataWrapper.component] || ArticleNotFound
                return (
                    <React.Fragment key={dataWrapper.uniqueId}>
                        {showDecorationBands && key > 0 && !section?.data?.disabledArticleDividerIndexes?.includes(key) && (
                            <SectionDecorationBand type="between-articles"
                                                   sectionId={section?.id}
                                                   index={key}/>
                        )}

                        <Component dataWrapper={dataWrapper}
                                   id={key}/>
                    </React.Fragment>
                )
            })}
        </div>
    )
}

export default SectionBody
