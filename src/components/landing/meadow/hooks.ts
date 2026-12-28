import { useEffect, useRef, useState, type PointerEvent } from 'react';

/** True once the element has scrolled into view (or within `rootMargin` of it). */
export function useSeen<T extends Element>(rootMargin = '0px 0px -12% 0px') {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current || seen) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, rootMargin]);
  return { ref, seen };
}

export interface Point { x: number; y: number }

/**
 * Drag points around a box. Positions are percentages of the box, so they survive resizing.
 * With `spring`, a released point returns to where it started.
 */
export function useDragPoints(home: Point[], spring = false) {
  const box = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState(home);
  const [held, setHeld] = useState<number | null>(null);
  const grab = useRef({ dx: 0, dy: 0 });
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const bind = (i: number) => ({
    onPointerDown: (e: PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = at(e);
      grab.current = { dx: points[i].x - p.x, dy: points[i].y - p.y };
      setHeld(i);
    },
    onPointerMove: (e: PointerEvent) => {
      if (held !== i) return;
      const p = at(e);
      const x = Math.min(90, Math.max(2, p.x + grab.current.dx));
      const y = Math.min(88, Math.max(4, p.y + grab.current.dy));
      setPoints((all) => all.map((q, k) => (k === i ? { x, y } : q)));
    },
    onPointerUp: () => { setHeld(null); if (spring) setPoints(home); },
    onPointerCancel: () => { setHeld(null); if (spring) setPoints(home); },
  });
  return { box, points, held, bind };
}
