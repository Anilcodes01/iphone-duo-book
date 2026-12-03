"use client";

import { useEffect, useRef, useState } from "react";

export type ZoomTouch = { id: number; x: number; y: number };
type View = { scale: number; x: number; y: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export default function PageZoom({ page, touches = [], onClose }: { page: number; touches?: ZoomTouch[]; onClose: () => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLImageElement>(null);
  const command = useRef<(scale: number) => void>(() => {});
  const [scale, setScale] = useState(1);
  const initialTouches = useRef(touches);

  useEffect(() => {
    const area = viewport.current!;
    const image = sheet.current!;
    const previousFocus = document.querySelector<HTMLElement>(".zoom-tool");
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const pointers = new Map(initialTouches.current.map(point => [point.id, { x: point.x, y: point.y }]));
    let view: View = { scale: 1, x: 0, y: 0 };
    let base = { ...view };
    let origin = { x: 0, y: 0 };
    let distance = 0;
    let frame = 0;
    let lastTap = 0;
    let moved = false;
    const size = () => {
      const box = area.getBoundingClientRect();
      const height = Math.min(box.height - 24, (box.width - 24) * 1800 / 1273);
      return { box, height, width: height * 1273 / 1800 };
    };
    const paint = () => {
      frame = 0;
      const { box, width, height } = size();
      view.x = clamp(view.x, -Math.max(0, (width * view.scale - box.width) / 2), Math.max(0, (width * view.scale - box.width) / 2));
      view.y = clamp(view.y, -Math.max(0, (height * view.scale - box.height) / 2), Math.max(0, (height * view.scale - box.height) / 2));
      image.style.width = `${width}px`;
      image.style.height = `${height}px`;
      image.style.transform = `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`;
      area.dataset.scale = view.scale.toFixed(2);
      setScale(view.scale);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const center = () => {
      const points = [...pointers.values()];
      return points.length > 1 ? { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 } : points[0];
    };
    const span = () => { const points = [...pointers.values()]; return points.length > 1 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0; };
    const seed = () => { base = { ...view }; origin = center() ?? { x: 0, y: 0 }; distance = span(); };
    const zoomTo = (next: number, anchor?: { x: number; y: number }) => {
      const { box } = size();
      const ratio = clamp(next, 1, 5) / view.scale;
      const x = anchor ? anchor.x - box.left - box.width / 2 : 0;
      const y = anchor ? anchor.y - box.top - box.height / 2 : 0;
      view = { scale: clamp(next, 1, 5), x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio };
      schedule();
    };
    command.current = next => zoomTo(next);
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      area.setPointerCapture(event.pointerId);
      moved = false; seed();
    };
    const move = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      event.preventDefault();
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const current = center();
      if (Math.hypot(current.x - origin.x, current.y - origin.y) > 4 || Math.abs(span() - distance) > 4) moved = true;
      if (pointers.size > 1 && distance > 0) {
        const next = clamp(base.scale * span() / distance, 1, 5);
        const ratio = next / base.scale;
        const { box } = size();
        const x = origin.x - box.left - box.width / 2;
        const y = origin.y - box.top - box.height / 2;
        view = { scale: next, x: current.x - origin.x + x - (x - base.x) * ratio, y: current.y - origin.y + y - (y - base.y) * ratio };
      } else view = { ...view, x: base.x + current.x - origin.x, y: base.y + current.y - origin.y };
      schedule();
    };
    const up = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      const singleTap = pointers.size === 1 && !moved && event.type === "pointerup";
      pointers.delete(event.pointerId);
      if (area.hasPointerCapture(event.pointerId)) area.releasePointerCapture(event.pointerId);
      if (singleTap) {
        const now = performance.now();
        if (lastTap > 0 && now - lastTap < 300) { zoomTo(view.scale > 1.1 ? 1 : 2.5, { x: event.clientX, y: event.clientY }); lastTap = 0; }
        else lastTap = now;
      }
      moved = true; seed();
    };
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoomTo(view.scale * Math.exp(-event.deltaY * 0.003), { x: event.clientX, y: event.clientY }); };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (["+", "=", "-", "0"].includes(event.key)) { event.preventDefault(); zoomTo(event.key === "0" ? 1 : view.scale + (event.key === "-" ? -0.5 : 0.5)); }
      if (event.key === "Tab") {
        const buttons = area.parentElement!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    const resize = new ResizeObserver(() => { schedule(); seed(); });
    resize.observe(area);
    area.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    area.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    paint(); seed();
    return () => {
      cancelAnimationFrame(frame); resize.disconnect();
      area.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      area.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      document.body.style.overflow = oldOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  return <div className="zoom-backdrop" role="dialog" aria-modal="true" aria-label={`Enlarged page ${page}`}>
    <div className="zoom-controls">
      <button aria-label="Zoom out" disabled={scale <= 1.01} onClick={() => command.current(scale - 0.5)}>−</button>
      <button className="zoom-reset" aria-label="Reset zoom" onClick={() => command.current(1)}>{Math.round(scale * 100)}%</button>
      <button aria-label="Zoom in" disabled={scale >= 4.99} onClick={() => command.current(scale + 0.5)}>+</button>
      <button autoFocus aria-label="Close zoom" onClick={onClose}>×</button>
    </div>
    <div ref={viewport} className="zoom-viewport" aria-label="Pinch to zoom, drag to pan, or double tap to zoom">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={sheet} src={`/book/page-${String(page).padStart(3, "0")}.jpg`} alt={`The Jane Protocol, page ${page}, enlarged`} draggable={false}/>
    </div>
  </div>;
}
