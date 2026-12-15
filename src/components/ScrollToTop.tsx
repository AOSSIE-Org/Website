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

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Subtle floating button centered in the bottom-right gutter strip that smoothly scrolls back to top. */
export default function ScrollToTop() {
  const t = useTranslations("ScrollToTop");
  const [visible, setVisible] = useState(false);
  const rafIdRef = useRef<number | null>(null);

  const cancelFallbackAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const handleLenisScroll = useCallback((instance: Lenis) => {
    setVisible(instance.scroll > SCROLL_THRESHOLD);
  }, []);

  const lenis = useLenis(handleLenisScroll);

  useEffect(() => {
    const updateVisibility = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      setVisible(scrollTop > SCROLL_THRESHOLD);
    };
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  useEffect(() => {
    const stopOnUserInput = () => cancelFallbackAnimation();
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
      lenis.scrollTo(0, {
        duration: LENIS_SCROLL_DURATION_S,
        easing: easeInOutCubic,
        force: true,
      });
      return;
    }

    cancelFallbackAnimation();
    if (currentScroll <= 0) return;

    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startTime) / FALLBACK_SCROLL_DURATION_MS, 1);
      const nextTop = Math.round(currentScroll * (1 - easeInOutCubic(progress)));
      window.scrollTo(0, nextTop);
      if (progress < 1) {
        rafIdRef.current = requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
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
                initial={{ opacity: 0, y: 12, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.9 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-auto group flex h-10 w-10 sm:h-9 sm:w-9 md:h-10 md:w-10 lg:h-11 lg:w-11 items-center justify-center rounded-full border border-border bg-nav-bg text-foreground-secondary shadow-card backdrop-blur-md transition-all duration-200 hover:border-foreground/25 hover:bg-hover hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-heading-highlight/60 cursor-pointer"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="transition-transform duration-200 group-hover:-translate-y-0.5"
                >
                  <path d="M12 19V5" />
                  <path d="m5 12 7-7 7 7" />
                </svg>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
