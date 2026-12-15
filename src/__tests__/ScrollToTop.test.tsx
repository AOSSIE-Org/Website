import { act, fireEvent, screen } from '@testing-library/react';
import Lenis from 'lenis';
import { LenisContext } from 'lenis/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScrollToTop, { easeInOutCubic, RING_CIRCUMFERENCE, SCROLL_THRESHOLD } from '@/components/ScrollToTop';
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
    expect(button).toHaveClass('bg-nav-bg', 'border-border', 'text-foreground-secondary');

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

  it('also reads documentElement.scrollTop when window.scrollY is 0', () => {
    setScrollY(0);
    document.documentElement.scrollTop = 420;
    renderWithIntl(<ScrollToTop />);
    expect(screen.getByRole('button', { name: en.label })).toBeInTheDocument();
  });

  it('animates the arrow and scrolls smoothly across frames when Lenis is unavailable', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextId++;
      rafQueue.set(id, cb);
      return id;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id);
    });

    setScrollY(600);
    setScrollDimensions(1600, 1000);
    renderWithIntl(<ScrollToTop />);
    const button = screen.getByRole('button', { name: en.label });
    fireEvent.click(button);

    // Ascent state activates launch animation & pulse ring
    expect(button).toHaveAttribute('data-scrolling', 'up');
    expect(button.querySelector('svg[data-animate]')).toHaveAttribute(
      'data-animate',
      JSON.stringify({ y: [0, -20, 20, 0] }),
    );

    // Clicking again mid-animation cancels the previous RAF loop cleanly
    fireEvent.click(button);
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    // Mid-way frame (~350ms -> progress 0.5)
    now = 1350;
    const midCb = [...rafQueue.values()].at(-1)!;
    rafQueue.clear();
    act(() => midCb(now));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 300);

    // Final frame (>= 700ms -> progress 1)
    now = 1750;
    const endCb = [...rafQueue.values()].at(-1)!;
    rafQueue.clear();
    act(() => endCb(now));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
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

  it('uses the smooth fallback animation even when prefers-reduced-motion disables LenisProvider', async () => {
    matchingMedia.add('(prefers-reduced-motion: reduce)');
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    setScrollY(450);
    renderWithIntl(
      <LenisProvider>
        <ScrollToTop />
      </LenisProvider>,
    );
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: en.label }));

    now = 350;
    act(() => rafQueue.at(-1)!(now));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 225);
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

  it('tracks Lenis scroll updates, activates ascent animation, and resets on completion', () => {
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
    expect(resize).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('data-scrolling', 'up');
    expect(scrollTo).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        duration: 1.0,
        easing: easeInOutCubic,
        force: true,
        onComplete: expect.any(Function),
      }),
    );

    act(() => {
      scrollTo.mock.calls[0][1].onComplete();
    });
    expect(button).not.toHaveAttribute('data-scrolling');
    expect(window.scrollTo).not.toHaveBeenCalled();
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
        duration: 1.0,
        easing: easeInOutCubic,
        force: true,
      }),
    );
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
          duration: 1.0,
          easing: easeInOutCubic,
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

  it('evaluates easeInOutCubic smoothly across both halves of the curve', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.25)).toBeCloseTo(0.0625);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(0.75)).toBeCloseTo(0.9375);
    expect(easeInOutCubic(1)).toBe(1);
  });
});
