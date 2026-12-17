"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type Lenis from "lenis";
import { useLenis } from "lenis/react";
import { useTranslations } from "next-intl";

/** Vertical scroll distance (px) after which the Scroll to Top button appears. */
export const SCROLL_THRESHOLD = 350;

/** Smooth scroll durations for non-reduced-motion scrolling. */
const LENIS_SCROLL_DURATION_S = 1.35;
const FALLBACK_SCROLL_DURATION_MS = 700;

/** Radius and circumference of the circular scroll-progress indicator. */
const RING_RADIUS = 20.5;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Quartic ease-out for a smooth upward glide with soft deceleration at the end. */
export function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function subscribeReducedMotion(callback: () => void) {
  const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  mediaQuery.addEventListener("change", callback);
  return () => mediaQuery.removeEventListener("change", callback);
}

function getReducedMotionSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getServerReducedMotionSnapshot() {
  return false;
}

/** Subtle floating button centered in the bottom-right gutter strip that smoothly scrolls back to top. */
export default function ScrollToTop() {
  const t = useTranslations("ScrollToTop");
  const [visible, setVisible] = useState(false);
  const [scrollingUp, setScrollingUp] = useState(false);
  const scrollingUpRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const progressRingRef = useRef<SVGCircleElement | null>(null);

  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getServerReducedMotionSnapshot,
  );

  const updateProgressRing = useCallback((scrollTop: number, limit?: number) => {
    // Shrink/fill the circular progress ring in proportion to scroll depth
    if (!progressRingRef.current) return;
    const maxScroll = limit ?? document.documentElement.scrollHeight - window.innerHeight;
    const progress = maxScroll > 0 ? Math.min(Math.max(scrollTop / maxScroll, 0), 1) : 0;
    progressRingRef.current.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
  }, []);

  const syncScrollState = useCallback(
    (scrollTop: number, limit?: number) => {
      setVisible(scrollTop > SCROLL_THRESHOLD);
      if (scrollTop <= 4 && scrollingUpRef.current) {
        scrollingUpRef.current = false;
        setScrollingUp(false);
      }
      updateProgressRing(scrollTop, limit);
    },
    [updateProgressRing],
  );

  const handleLenisScroll = useCallback(
    (instance: Lenis) => {
      syncScrollState(instance.scroll, instance.limit);
    },
    [syncScrollState],
  );

  const lenis = useLenis(handleLenisScroll);

  const stopScrollingAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    } else if (scrollingUpRef.current && lenis) {
      if (lenis.isStopped) {
        lenis.start?.();
        lenis.stop?.();
      } else {
        lenis.stop?.();
        lenis.start?.();
      }
    }
    scrollingUpRef.current = false;
    setScrollingUp(false);
  }, [lenis]);

  useEffect(() => {
    const updateFromNative = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      syncScrollState(scrollTop);
    };
    updateFromNative();
    window.addEventListener("scroll", updateFromNative, { passive: true });
    window.addEventListener("resize", updateFromNative, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateFromNative);
      window.removeEventListener("resize", updateFromNative);
    };
  }, [syncScrollState]);

  useEffect(() => {
    if (!visible) return;
    const scrollTop = lenis ? lenis.scroll : window.scrollY || document.documentElement.scrollTop;
    updateProgressRing(scrollTop, lenis?.limit);
  }, [visible, lenis, updateProgressRing]);

  useEffect(() => {
    const stopOnUserInput = () => stopScrollingAnimation();
    window.addEventListener("wheel", stopOnUserInput, { passive: true });
    window.addEventListener("touchstart", stopOnUserInput, { passive: true });
    return () => {
      window.removeEventListener("wheel", stopOnUserInput);
      window.removeEventListener("touchstart", stopOnUserInput);
      stopScrollingAnimation();
    };
  }, [stopScrollingAnimation]);

  const scrollToTop = () => {
    // Guard against repeated clicks while the upward scroll animation is already running
    if (scrollingUpRef.current) return;

    const currentScroll = window.scrollY || document.documentElement.scrollTop;

    // 1. Upward scroll motion via Lenis with soft quartic deceleration
    if (lenis && !lenis.prefersReducedMotion) {
      if (currentScroll > 0 && (lenis.targetScroll === 0 || Math.abs(lenis.animatedScroll - currentScroll) > 1)) {
        lenis.resize();
      }
      scrollingUpRef.current = true;
      setScrollingUp(true);
      lenis.scrollTo(0, {
        duration: LENIS_SCROLL_DURATION_S,
        easing: easeOutQuart,
        force: true,
        onComplete: () => {
          scrollingUpRef.current = false;
          setScrollingUp(false);
        },
      });
      return;
    }

    if (currentScroll <= 0) return;

    // Jump immediately when reduced motion is preferred; otherwise run smooth RAF fallback
    if (prefersReducedMotion) {
      window.scrollTo(0, 0);
      syncScrollState(0);
      return;
    }

    scrollingUpRef.current = true;
    setScrollingUp(true);
    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startTime) / FALLBACK_SCROLL_DURATION_MS, 1);
      const nextTop = Math.round(currentScroll * (1 - easeOutQuart(progress)));
      window.scrollTo(0, nextTop);
      syncScrollState(nextTop);
      if (progress < 1) {
        rafIdRef.current = requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
        scrollingUpRef.current = false;
        setScrollingUp(false);
      }
    };
    rafIdRef.current = requestAnimationFrame(step);
  };

  return (
    <div dir="ltr" className="pointer-events-none fixed inset-x-0 bottom-5 sm:bottom-6 z-40 flex justify-center">
      <div className="flex w-full max-w-[1440px] justify-end">
        <div className="flex w-5 sm:w-12 md:w-16 lg:w-20 shrink-0 justify-end sm:justify-center pr-3 sm:pr-0">
          {/* 4. Entry/exit: fade and slide up on appear, fade and slide down on disappear */}
          <AnimatePresence>
            {visible && (
              <motion.button
                type="button"
                onClick={scrollToTop}
                aria-label={t("label")}
                title={t("label")}
                data-scrolling={scrollingUp ? "up" : undefined}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                transition={{ duration: prefersReducedMotion ? 0.1 : 0.24, ease: [0.16, 1, 0.3, 1] }}
                // 5. Hover and press feedback: subtle lift + theme-matched glow on hover, gentle scale-down on click
                className={`pointer-events-auto group relative flex h-10 w-10 sm:h-9 sm:w-9 md:h-10 md:w-10 lg:h-11 lg:w-11 items-center justify-center rounded-full border bg-nav-bg backdrop-blur-md duration-200 hover:shadow-[0_6px_18px_-4px_color-mix(in_srgb,var(--heading-highlight)_45%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-heading-highlight/60 cursor-pointer ${
                  prefersReducedMotion
                    ? "transition-opacity"
                    : "transition-[transform,opacity] hover:-translate-y-0.5 active:scale-95"
                } ${
                  scrollingUp
                    ? "border-heading-highlight/70 text-foreground shadow-[0_6px_18px_-4px_color-mix(in_srgb,var(--heading-highlight)_45%,transparent)]"
                    : "border-border text-foreground-secondary shadow-card hover:border-foreground/25 hover:bg-hover hover:text-foreground"
                }`}
              >
                {/* 3. Progress ring: thin circular arc in primary theme color shrinking to empty as page goes up */}
                <svg
                  viewBox="0 0 44 44"
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-[1px] h-[calc(100%+2px)] w-[calc(100%+2px)] -rotate-90"
                >
                  <circle
                    ref={progressRingRef}
                    cx="22"
                    cy="22"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="var(--heading-highlight)"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={RING_CIRCUMFERENCE}
                  />
                </svg>

                {/* 2. Arrow animation: rises upward & fades out, re-enters from below, loops until scroll completes (disabled for reduced motion) */}
                <span className="relative flex h-5 w-5 items-center justify-center overflow-hidden">
                  <motion.svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    animate={
                      scrollingUp && !prefersReducedMotion
                        ? { y: [0, -18, 18, 0], opacity: [1, 0, 0, 1] }
                        : { y: 0, opacity: 1 }
                    }
                    transition={
                      scrollingUp && !prefersReducedMotion
                        ? { duration: 0.7, times: [0, 0.4, 0.45, 1], ease: "easeInOut", repeat: Infinity }
                        : { duration: prefersReducedMotion ? 0.1 : 0.2 }
                    }
                    className={prefersReducedMotion ? undefined : "transition-transform duration-200 group-hover:-translate-y-0.5"}
                  >
                    <path d="M12 19V5" />
                    <path d="m5 12 7-7 7 7" />
                  </motion.svg>
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
