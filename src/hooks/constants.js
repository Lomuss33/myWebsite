/**
 * @author Lovro Music
 * @date 2025-05-10
 * @description This hook provides constants that are used throughout the application.
 */

export const useConstants = () => {
    /** @enum */
    const ErrorCodes = {
        FILE_NOT_FOUND: "error_file_not_found",
        MESSAGE_SUBMIT_FAILED: "error_sending_message",
        VALIDATION_EMPTY_FIELDS: "error_validation_empty_fields",
        VALIDATION_EMAIL: "error_validation_email",
        VALIDATION_MESSAGE_LENGTH: "error_validation_message_length",
        VALIDATION_MESSAGE_SPAM: "error_validation_message_spam",
        REPORT_RATE_LIMITED: "error_report_rate_limited",
        REPORT_UNAVAILABLE: "error_report_unavailable",
        REPORT_DESCRIPTION_SHORT: "error_report_description_short"
    }

    /** @const */
    const HTML_CLASSES = {
        bodyNoScroll: "body-no-scroll",
        bodyAfterLoading: "body-theme",
        bodyAppRevealed: "body-app-revealed",
        imageView: "image-view-img",
        scrollbarDecorator: "scrollbar-decorator",
        textHighlight: "text-primary"
    }

    /** @const */
    const MODE = import.meta.env.MODE

    /** @const */
    const PRODUCTION_MODE = MODE === "production"

    /** @const */
    const SECTION_TRANSITION_TOTAL_TIME = 560

    /** @const */
    const SECTION_TRANSITION_REDUCED_TIME = 140

    /** @const */
    const SWIPER_BREAKPOINTS_FOR_THREE_SLIDES = {
        0:    { id: "bp-0", slidesPerView: 1 },
        650:  { id: "bp-1", slidesPerView: 2 },
        991:  { id: "bp-2", slidesPerView: 1 },
        1050: { id: "bp-3", slidesPerView: 2 },
        1600: { id: "bp-4", slidesPerView: 3 }
    }

    /** @const */
    const SWIPER_BREAKPOINTS_FOR_FOUR_SLIDES = {
        0:    { id: "bp-0", slidesPerView: 2 },
        650:  { id: "bp-1", slidesPerView: 3 },
        767:  { id: "bp-2", slidesPerView: 2 },
        900:  { id: "bp-3", slidesPerView: 3 },
        1600: { id: "bp-4", slidesPerView: 4 }
    }

    /** @const */
    const TRACKABLE_CLASSES = [
        {name: 'scrollbar-track', faIcon: 'fa-solid fa-up-down'},
        {name: 'scrollbar-thumb', faIcon: 'fa-solid fa-up-down'},
        {name: 'swiper-pagination-bullet', icon: null},
    ]

    return {
        ErrorCodes,
        HTML_CLASSES,
        MODE,
        PRODUCTION_MODE,
        SECTION_TRANSITION_TOTAL_TIME,
        SECTION_TRANSITION_REDUCED_TIME,
        SWIPER_BREAKPOINTS_FOR_THREE_SLIDES,
        SWIPER_BREAKPOINTS_FOR_FOUR_SLIDES,
        TRACKABLE_CLASSES
    }
}
