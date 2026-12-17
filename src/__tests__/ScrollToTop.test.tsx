import { act, fireEvent, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import Lenis from 'lenis';
import { LenisContext } from 'lenis/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScrollToTop, { easeOutQuart, RING_CIRCUMFERENCE, SCROLL_THRESHOLD } from '@/components/ScrollToTop';
import { LenisProvider } from '@/components/providers/lenis-provider';
import { matchingMedia } from './test-utils/browser';
import { messages, renderWithIntl } from './test-utils/render';

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value });
}

function setScrollDimensions(scrollHeight: number, innerHeight: number) {
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: innerHeight });
}

afterEach(() => {
  setScrollY(0);
  setScrollDimensions(0, 768);
  document.documentElement.scrollTop = 0;
  vi.restoreAllMocks();
});

describe('ScrollToTop', () => {
  const en = messages('en').ScrollToTop;

  it('stays hidden at or below the scroll threshold and appears centered in the right strip past it', () => {
    setScrollY(0);
    setScrollDimensions(2000, 1000);
    renderWithIntl(<ScrollToTop />);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();

    setScrollY(300);
    fireEvent.scroll(window);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();

    setScrollY(SCROLL_THRESHOLD);
    fireEvent.scroll(window);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();

    setScrollY(500);
    fireEvent.scroll(window);
    const button = screen.getByRole('button', { name: en.label });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('title', en.label);
    expect(button).toHaveClass('bg-nav-bg', 'border-border', 'text-foreground-secondary', 'hover:-translate-y-0.5', 'active:scale-95');

    // Progress ring reflects 500 / (2000 - 1000) = 0.5 scroll progress
    const ring = button.querySelector('circle')!;
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(RING_CIRCUMFERENCE * 0.5);

    // Centered inside the right slanted strip container matching PageWrapper/Home geometry
    const stripWrapper = button.parentElement!;
    expect(stripWrapper).toHaveClass('w-5', 'sm:w-12', 'md:w-16', 'lg:w-20', 'sm:justify-center');
    expect(stripWrapper.parentElement).toHaveClass('max-w-[1440px]', 'justify-end');
    expect(stripWrapper.parentElement?.parentElement).toHaveAttribute('dir', 'ltr');

    setScrollY(100);
    fireEvent.scroll(window);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();
  });

  it('recomputes the progress ring on viewport resize, cleans up the listener, and updates on next scroll', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    setScrollY(500);
    setScrollDimensions(2000, 1000);
    const { unmount } = renderWithIntl(<ScrollToTop />);

    const ring = screen.getByRole('button', { name: en.label }).querySelector('circle')!;
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(RING_CIRCUMFERENCE * 0.5);

    // Viewport resize changes maxScroll to 2500 - 500 = 2000 -> progress 500 / 2000 = 0.25
    setScrollDimensions(2500, 500);
    fireEvent(window, new Event('resize'));
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(RING_CIRCUMFERENCE * 0.75);

    // Next scroll also updates the progress ring (1000 / 2000 = 0.5)
    setScrollY(1000);
    fireEvent.scroll(window);
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(RING_CIRCUMFERENCE * 0.5);

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('renders cleanly on the server without touching window', () => {
    const markup = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={messages('en')} timeZone="UTC">
        <LenisContext.Provider value={null}>
          <ScrollToTop />
        </LenisContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(markup).toContain('dir="ltr"');
  });

  it('also reads documentElement.scrollTop when window.scrollY is 0', () => {
    setScrollY(0);
    document.documentElement.scrollTop = 420;
    renderWithIntl(<ScrollToTop />);
    expect(screen.getByRole('button', { name: en.label })).toBeInTheDocument();
  });

  it('animates the arrow and ignores repeated clicks while scrolling smoothly across frames', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextId++;
      rafQueue.set(id, cb);
      return id;
    });

    vi.spyOn(window, 'scrollTo').mockImplementation((_x: unknown, y?: unknown) => {
      if (typeof y === 'number') setScrollY(y);
    });
    setScrollY(600);
    setScrollDimensions(1600, 1000);
    renderWithIntl(<ScrollToTop />);
    const button = screen.getByRole('button', { name: en.label });
    fireEvent.click(button);

    // Ascent state activates arrow rise/fade loop
    expect(button).toHaveAttribute('data-scrolling', 'up');
    expect(button.querySelector('svg[data-animate]')).toHaveAttribute(
      'data-animate',
      JSON.stringify({ y: [0, -18, 18, 0], opacity: [1, 0, 0, 1] }),
    );

    // Repeated click while running does not restart the animation
    const rafCountBeforeSecondClick = rafSpy.mock.calls.length;
    fireEvent.click(button);
    expect(rafSpy.mock.calls.length).toBe(rafCountBeforeSecondClick);

    // Early frame (70ms -> progress 0.1, scrollTop ~394 > 350 so button stays visible and ascending)
    now = 1070;
    const midCb = [...rafQueue.values()].at(-1)!;
    rafQueue.clear();
    act(() => midCb(now));
    expect(window.scrollTo).toHaveBeenCalledWith(0, Math.round(600 * (1 - easeOutQuart(0.1))));
    expect(screen.getByRole('button', { name: en.label })).toHaveAttribute('data-scrolling', 'up');

    // Final frame (>= 700ms -> progress 1) reaches top and hides the button
    now = 1750;
    const endCb = [...rafQueue.values()].at(-1)!;
    rafQueue.clear();
    act(() => endCb(now));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();
  });

  it('cancels the fallback scroll animation and ascent state when user scrolls with wheel', () => {
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);

    setScrollY(500);
    renderWithIntl(<ScrollToTop />);
    const button = screen.getByRole('button', { name: en.label });
    fireEvent.click(button);
    expect(button).toHaveAttribute('data-scrolling', 'up');

    fireEvent.wheel(window);
    expect(cancelSpy).toHaveBeenCalledWith(42);
    expect(button).not.toHaveAttribute('data-scrolling');
  });

  it('disables transforms, animations, and smooth scrolling when prefers-reduced-motion is enabled', async () => {
    matchingMedia.add('(prefers-reduced-motion: reduce)');
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    setScrollY(450);
    renderWithIntl(
      <LenisProvider>
        <ScrollToTop />
      </LenisProvider>,
    );
    await act(async () => {});
    const button = screen.getByRole('button', { name: en.label });
    const arrowSvg = button.querySelector('svg[data-animate]')!;

    // Entry/exit translation and hover/press transforms are disabled
    expect(button).toHaveAttribute('data-animate', JSON.stringify({ opacity: 1 }));
    expect(button).not.toHaveClass('hover:-translate-y-0.5', 'active:scale-95');
    expect(arrowSvg).not.toHaveClass('group-hover:-translate-y-0.5');

    // Looping arrow animation is disabled in reduced-motion mode
    expect(arrowSvg).toHaveAttribute('data-animate', JSON.stringify({ y: 0, opacity: 1 }));

    // Clicking scrolls immediately without scheduling a RAF animation
    fireEvent.click(button);
    expect(rafSpy).not.toHaveBeenCalled();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();
  });

  it('ignores fallback scroll when native scroll is already 0', () => {
    const callbacks = new Set<(lenis: Lenis) => void>();
    const mockLenis = { scroll: 400, limit: 1000, prefersReducedMotion: true } as unknown as Lenis;
    setScrollY(400);

    renderWithIntl(
      <LenisContext.Provider
        value={{
          lenis: mockLenis,
          addCallback: (cb) => callbacks.add(cb),
          removeCallback: (cb) => callbacks.delete(cb),
        }}
      >
        <ScrollToTop />
      </LenisContext.Provider>,
    );

    setScrollY(0);
    fireEvent.click(screen.getByRole('button', { name: en.label }));
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('tracks Lenis scroll updates, guards repeated clicks, and resets via onComplete', () => {
    const callbacks = new Set<(lenis: Lenis) => void>();
    const scrollTo = vi.fn();
    const resize = vi.fn();
    const mockLenis = {
      scroll: 0,
      limit: 1000,
      targetScroll: 0,
      animatedScroll: 0,
      prefersReducedMotion: false,
      scrollTo,
      resize,
    } as unknown as Lenis;

    renderWithIntl(
      <LenisContext.Provider
        value={{
          lenis: mockLenis,
          addCallback: (cb) => callbacks.add(cb),
          removeCallback: (cb) => callbacks.delete(cb),
        }}
      >
        <ScrollToTop />
      </LenisContext.Provider>,
    );

    expect(screen.queryByRole('button', { name: en.label })).toBeNull();

    setScrollY(400);
    act(() => {
      (mockLenis as unknown as { scroll: number; targetScroll: number; animatedScroll: number }).scroll = 400;
      (mockLenis as unknown as { targetScroll: number }).targetScroll = 400;
      (mockLenis as unknown as { animatedScroll: number }).animatedScroll = 400;
      callbacks.forEach((cb) => cb(mockLenis));
    });

    const button = screen.getByRole('button', { name: en.label });
    fireEvent.click(button);
    fireEvent.click(button); // ignored while scrollingUp is active
    expect(resize).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('data-scrolling', 'up');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        duration: 1.35,
        easing: easeOutQuart,
        force: true,
        onComplete: expect.any(Function),
      }),
    );

    act(() => {
      scrollTo.mock.calls[0][1].onComplete();
    });
    expect(button).not.toHaveAttribute('data-scrolling');
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Resets scrollingUp when scroll reaches top via Lenis scroll callback
    fireEvent.click(button);
    expect(button).toHaveAttribute('data-scrolling', 'up');
    setScrollY(0);
    act(() => {
      (mockLenis as unknown as { scroll: number }).scroll = 0;
      callbacks.forEach((cb) => cb(mockLenis));
    });
    expect(screen.queryByRole('button', { name: en.label })).toBeNull();
  });

  it('syncs Lenis before scrolling when native scroll moved while targetScroll is 0', () => {
    const callbacks = new Set<(lenis: Lenis) => void>();
    const scrollTo = vi.fn();
    const resize = vi.fn();
    const mockLenis = {
      scroll: 400,
      limit: 1000,
      targetScroll: 0,
      animatedScroll: 0,
      prefersReducedMotion: false,
      scrollTo,
      resize,
    } as unknown as Lenis;

    setScrollY(400);
    renderWithIntl(
      <LenisContext.Provider
        value={{
          lenis: mockLenis,
          addCallback: (cb) => callbacks.add(cb),
          removeCallback: (cb) => callbacks.delete(cb),
        }}
      >
        <ScrollToTop />
      </LenisContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: en.label }));
    expect(resize).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        duration: 1.35,
        easing: easeOutQuart,
        force: true,
      }),
    );
  });

  it('cancels an active Lenis scroll on user input and leaves idle Lenis untouched', () => {
    const callbacks = new Set<(lenis: Lenis) => void>();
    const stop = vi.fn();
    const start = vi.fn();
    const mockLenis = {
      scroll: 400,
      limit: 1000,
      targetScroll: 400,
      animatedScroll: 400,
      prefersReducedMotion: false,
      isStopped: false,
      scrollTo: vi.fn(),
      resize: vi.fn(),
      stop,
      start,
    } as unknown as Lenis;

    setScrollY(400);
    renderWithIntl(
      <LenisContext.Provider
        value={{
          lenis: mockLenis,
          addCallback: (cb) => callbacks.add(cb),
          removeCallback: (cb) => callbacks.delete(cb),
        }}
      >
        <ScrollToTop />
      </LenisContext.Provider>,
    );

    // Idle wheel does not stop/start Lenis
    fireEvent.wheel(window);
    expect(stop).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();

    const button = screen.getByRole('button', { name: en.label });
    fireEvent.click(button);
    expect(button).toHaveAttribute('data-scrolling', 'up');

    fireEvent.touchStart(window);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop.mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]);
    expect(button).not.toHaveAttribute('data-scrolling');

    // Also preserves stopped state if Lenis was already stopped when interrupted
    (mockLenis as unknown as { isStopped: boolean }).isStopped = true;
    fireEvent.click(button);
    expect(button).toHaveAttribute('data-scrolling', 'up');
    fireEvent.wheel(window);
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(start.mock.invocationCallOrder[1]).toBeLessThan(stop.mock.invocationCallOrder[1]);
    expect(button).not.toHaveAttribute('data-scrolling');
  });

  it('integrates with LenisProvider when smooth scrolling is active', async () => {
    vi.useFakeTimers();
    try {
      const scrollToSpy = vi.spyOn(Lenis.prototype, 'scrollTo').mockImplementation(() => {});
      const { unmount } = renderWithIntl(
        <LenisProvider>
          <ScrollToTop />
        </LenisProvider>,
      );
      await act(async () => {});

      setScrollY(400);
      fireEvent.scroll(window);

      fireEvent.click(screen.getByRole('button', { name: en.label }));
      expect(scrollToSpy).toHaveBeenCalledWith(
        0,
        expect.objectContaining({
          duration: 1.35,
          easing: easeOutQuart,
          force: true,
        }),
      );

      act(() => {
        vi.runOnlyPendingTimers();
      });
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders localized accessible labels in other locales', () => {
    const hi = messages('hi').ScrollToTop;
    setScrollY(400);
    renderWithIntl(<ScrollToTop />, { locale: 'hi' });
    const button = screen.getByRole('button', { name: hi.label });
    expect(button).toHaveAttribute('title', hi.label);
  });

  it('evaluates easeOutQuart smoothly with soft deceleration at the end', () => {
    expect(easeOutQuart(0)).toBe(0);
    expect(easeOutQuart(0.5)).toBeCloseTo(0.9375);
    expect(easeOutQuart(1)).toBe(1);
  });
});
