/**
 * "Revealed" means the first-load cover (Preloader.jsx) has fully gone; it also
 * holds when the cover is disabled. Page animations that only decorate wait for
 * it, so the loader and its exit get the main thread and GPU to themselves,
 * and visitors see those animations from their start rather than mid-way.
 */
import {useEffect, useState} from "react"

const REVEALED_CLASS = "body-app-revealed"

export function isAppRevealed() {
    if(typeof document === "undefined" || !document.body)
        return true
    return document.body.classList.contains(REVEALED_CLASS)
}

export function whenAppRevealed() {
    if(isAppRevealed())
        return Promise.resolve()

    return new Promise((resolve) => {
        const observer = new MutationObserver(() => {
            if(!isAppRevealed())
                return
            observer.disconnect()
            resolve()
        })
        observer.observe(document.body, {attributes: true, attributeFilter: ["class"]})
    })
}

export function useAppRevealed() {
    const [isRevealed, setIsRevealed] = useState(isAppRevealed)

    useEffect(() => {
        if(isRevealed)
            return
        let isMounted = true
        whenAppRevealed().then(() => {
            if(isMounted)
                setIsRevealed(true)
        })
        return () => {
            isMounted = false
        }
    }, [isRevealed])

    return isRevealed
}
