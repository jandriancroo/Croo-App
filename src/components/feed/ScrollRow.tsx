import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Sideways row: swipe on touch screens, arrow buttons for a mouse (only on the side that has more). */
export function ScrollRow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  // Cards load after the row does, so re-measure when the row or anything in it changes size.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    const mo = new MutationObserver(() => {
      Array.from(el.children).forEach((c) => ro.observe(c));
      measure();
    });
    mo.observe(el, { childList: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [measure]);

  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  const arrow = 'absolute top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md hover:bg-muted [@media(hover:hover)]:flex';

  return (
    <div className="relative">
      <div ref={ref} onScroll={measure} className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {children}
      </div>
      {more.left && (
        <button type="button" aria-label="Scroll left" className={`${arrow} left-0`} onClick={() => go(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
      {more.right && (
        <button type="button" aria-label="Scroll right" className={`${arrow} right-0`} onClick={() => go(1)}>
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
