"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type Lenis from "lenis";
import { useLenis } from "lenis/react";
import { useTranslations } from "next-intl";

/** Vertical scroll distance (px) after which the Scroll to Top button appears. */
export const SCROLL_THRESHOLD = 350;

/** Smooth scroll duration (ms) for the native RAF fallback when Lenis is inactive. */
const FALLBACK_SCROLL_DURATION_MS = 700;

/** Smooth scroll duration (s) when delegating to Lenis. */
const LENIS_SCROLL_DURATION_S = 1.0;

/** Radius and circumference of the circular scroll-progress indicator. */
const RING_RADIUS = 20.5;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Subtle floating button centered in the bottom-right gutter strip that smoothly scrolls back to top. */
export default function ScrollToTop() {
  const t = useTranslations("ScrollToTop");
  const [visible, setVisible] = useState(false);
  const [scrollingUp, setScrollingUp] = useState(false);
  const rafIdRef = useRef<number | null>(null);
  const progressRingRef = useRef<SVGCircleElement | null>(null);

  const cancelFallbackAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const syncScrollState = useCallback((scrollTop: number, limit?: number) => {
    setVisible(scrollTop > SCROLL_THRESHOLD);
    if (scrollTop <= 4) {
      setScrollingUp(false);
    }

    if (progressRingRef.current) {
      const maxScroll = limit ?? document.documentElement.scrollHeight - window.innerHeight;
      const progress = maxScroll > 0 ? Math.min(Math.max(scrollTop / maxScroll, 0), 1) : 0;
      progressRingRef.current.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
    }
  }, []);

  const handleLenisScroll = useCallback(
    (instance: Lenis) => {
      syncScrollState(instance.scroll, instance.limit);
    },
    [syncScrollState],
  );

  const lenis = useLenis(handleLenisScroll);

  useEffect(() => {
    const updateFromNative = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      syncScrollState(scrollTop);
    };
    updateFromNative();
    window.addEventListener("scroll", updateFromNative, { passive: true });
    return () => window.removeEventListener("scroll", updateFromNative);
  }, [syncScrollState, visible]);

  useEffect(() => {
    const stopOnUserInput = () => {
      cancelFallbackAnimation();
      setScrollingUp(false);
    };
    window.addEventListener("wheel", stopOnUserInput, { passive: true });
    window.addEventListener("touchstart", stopOnUserInput, { passive: true });
    return () => {
      window.removeEventListener("wheel", stopOnUserInput);
      window.removeEventListener("touchstart", stopOnUserInput);
      cancelFallbackAnimation();
    };
  }, [cancelFallbackAnimation]);

  const scrollToTop = () => {
    const currentScroll = window.scrollY || document.documentElement.scrollTop;

    if (lenis && !lenis.prefersReducedMotion) {
      if (currentScroll > 0 && (lenis.targetScroll === 0 || Math.abs(lenis.animatedScroll - currentScroll) > 1)) {
        lenis.resize();
      }
      setScrollingUp(true);
      lenis.scrollTo(0, {
        duration: LENIS_SCROLL_DURATION_S,
        easing: easeInOutCubic,
        force: true,
        onComplete: () => setScrollingUp(false),
      });
      return;
    }

    cancelFallbackAnimation();
    if (currentScroll <= 0) return;

    setScrollingUp(true);
    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startTime) / FALLBACK_SCROLL_DURATION_MS, 1);
      const nextTop = Math.round(currentScroll * (1 - easeInOutCubic(progress)));
      window.scrollTo(0, nextTop);
      syncScrollState(nextTop);
      if (progress < 1) {
        rafIdRef.current = requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
        setScrollingUp(false);
      }
    };
    rafIdRef.current = requestAnimationFrame(step);
  };

  return (
    <div dir="ltr" className="pointer-events-none fixed inset-x-0 bottom-5 sm:bottom-6 z-40 flex justify-center">
      <div className="flex w-full max-w-[1440px] justify-end">
        <div className="flex w-5 sm:w-12 md:w-16 lg:w-20 shrink-0 justify-end sm:justify-center pr-3 sm:pr-0">
          <AnimatePresence>
            {visible && (
              <motion.button
                type="button"
                onClick={scrollToTop}
                aria-label={t("label")}
                title={t("label")}
                data-scrolling={scrollingUp ? "up" : undefined}
                initial={{ opacity: 0, y: 12, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={scrollingUp ? { opacity: 0, y: -14, scale: 0.85 } : { opacity: 0, y: 12, scale: 0.9 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`pointer-events-auto group relative flex h-10 w-10 sm:h-9 sm:w-9 md:h-10 md:w-10 lg:h-11 lg:w-11 items-center justify-center rounded-full border bg-nav-bg backdrop-blur-md transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-heading-highlight/60 cursor-pointer ${
                  scrollingUp
                    ? "border-heading-highlight/70 text-foreground shadow-[0_0_20px_-4px_color-mix(in_srgb,var(--heading-highlight)_55%,transparent)]"
                    : "border-border text-foreground-secondary shadow-card hover:border-foreground/25 hover:bg-hover hover:text-foreground"
                }`}
              >
                {/* Circular scroll-progress arc */}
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
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={RING_CIRCUMFERENCE}
                    className="transition-[stroke-dashoffset] duration-75 ease-out"
                  />
                </svg>

                {/* Launch pulse ring when clicked */}
                {scrollingUp && (
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.9, opacity: 0.75 }}
                    animate={{ scale: 1.55, opacity: 0 }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-heading-highlight"
                  />
                )}

                {/* Upward arrow with continuous launch-loop animation while ascending */}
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
                    animate={scrollingUp ? { y: [0, -20, 20, 0] } : { y: 0 }}
                    transition={
                      scrollingUp
                        ? { duration: 0.65, ease: [0.16, 1, 0.3, 1], repeat: Infinity }
                        : { duration: 0.2 }
                    }
                    className="transition-transform duration-200 group-hover:-translate-y-0.5"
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
