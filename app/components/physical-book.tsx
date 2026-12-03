"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { ZoomTouch } from "./page-zoom";
import type { PageFlip } from "page-flip";
import { makeRendererEfficient } from "../lib/efficient-renderer";
import { PaperAudio } from "../lib/paper-audio";
import { shouldCompleteTurn, stepPaperSpring } from "../lib/book-physics";

const TOTAL = 125;
const BACK = TOTAL;
const LEAVES = TOTAL + 1;
const source = (page: number) => `/book/page-${String(page).padStart(3, "0")}.jpg`;
type Point = { x: number; y: number };

export type PhysicalBookHandle = { goTo: (page: number, animate?: boolean) => void; riffleTo: (page: number) => void };
type Props = {
  ref: Ref<PhysicalBookHandle>;
  initialPage: number;
  bookmarks: number[];
  soundEnabled: boolean;
  onPageChange: (page: number) => void;
  onOrientationChange: (single: boolean) => void;
  onZoom: (page: number, touches?: ZoomTouch[]) => void;
  onRiffleChange: (running: boolean) => void;
};

type Grab = {
  id: number; start: Point; last: Point; time: number; tappedPage: number;
  direction: number; corner: "top" | "bottom"; seed: Point;
  pageWidth: number; pageHeight: number; gain: number; commitX: number; crossedSpine: boolean; sourceIndex: number; targetIndex: number;
  progress: number; furthestProgress: number; velocity: number; moved: boolean; hard: boolean;
};

/** React owns the mount; the fold engine exclusively owns the sheets inside it. */
export default function PhysicalBook({ ref, initialPage, bookmarks, soundEnabled, onPageChange, onOrientationChange, onZoom, onRiffleChange }: Props) {
  const startingPage = useRef(initialPage);
  const mount = useRef<HTMLDivElement>(null);
  const engine = useRef<PageFlip | null>(null);
  const audio = useRef<PaperAudio | null>(null);
  const callbacks = useRef({ onPageChange, onOrientationChange, onZoom, onRiffleChange });
  const preferences = useRef(soundEnabled);
  const pending = useRef<number | null>(null);
  const cancelTap = useRef<() => void>(() => {});
  const riffleCommand = useRef<(page: number) => void>(() => {});
  const beginSound = useRef<(hard: boolean, direction: number) => void>(() => {});
  const [failed, setFailed] = useState(false);

  useEffect(() => { callbacks.current = { onPageChange, onOrientationChange, onZoom, onRiffleChange }; }, [onPageChange, onOrientationChange, onZoom, onRiffleChange]);
  useEffect(() => {
    preferences.current = soundEnabled;
    audio.current?.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useImperativeHandle(ref, () => ({
    goTo(page, animate = true) {
      cancelTap.current();
      const index = Math.max(0, Math.min(BACK, page - 1));
      const book = engine.current;
      if (!book) { pending.current = index; return; }
      if (mount.current?.dataset.riffling === "true") { riffleCommand.current(page); return; }
      if (book.getState() !== "read" && book.getState() !== "fold_corner") return;
      const current = book.getCurrentPageIndex();
      const lastBody = book.getOrientation() === "portrait" ? BACK - 1 : BACK - 2;
      if ((current === 0 && index > 1) || (current === BACK && index < lastBody)) { riffleCommand.current(page); return; }
      const spread = (i: number) => book.getOrientation() === "portrait" || i === BACK ? i : Math.floor((i + 1) / 2);
      if (spread(current) === spread(index)) return;
      audio.current?.unlock();
      beginSound.current(current === 0 || index === 0 || current === BACK || index === BACK, index > current ? 1 : -1);
      if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        book.turnToPage(index);
      }
      else book.flip(index, "bottom");
    },
    riffleTo(page) { riffleCommand.current(page); },
  }), []);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let book: PageFlip | undefined;
    let frame = 0;
    let dragFrame = 0;
    let pointerRect: DOMRect | null = null;
    let renderer: ReturnType<typeof makeRendererEfficient> | undefined;
    const images: HTMLImageElement[] = [];
    const mobile = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
    const device = navigator as Navigator & { deviceMemory?: number };
    const lean = mobile || (device.deviceMemory !== undefined && device.deviceMemory <= 4) || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);
    let turnFrame = 0;
    let coverSide: "front" | "back" | null = null;
    let coverOpening = true;
    let pageAudio: { riffle: boolean; played: boolean } | null = null;
    let riffleTarget: number | null = null;
    let riffleTimer: ReturnType<typeof setTimeout> | undefined;
    let pumpRiffle = () => {};
    const gestures = new AbortController();
    const sounds = new PaperAudio();
    sounds.setEnabled(preferences.current);
    audio.current = sounds;
    const root = mount.current;
    if (!root) return;
    let settling = false;
    let grab: Grab | null = null;
    const touchPoints = new Map<number, ZoomTouch>();
    let lastTap: { time: number; page: number } | null = null;

    const setCoverPose = (progress: number) => {
      if (coverSide) root.style.setProperty(coverSide === "front" ? "--front-open" : "--back-open", String(coverOpening ? progress : 1 - progress));
    };
    const syncCoverPose = (index: number) => {
      root.style.setProperty("--front-open", index === 0 ? "0" : "1");
      root.style.setProperty("--back-open", index === BACK ? "0" : "1");
    };
    const maybePlayPageSound = (progress: number) => {
      if (!pageAudio || pageAudio.played || progress < 0.38) return;
      pageAudio.played = true;
      if (pageAudio.riffle) sounds.riffle(); else sounds.page();
    };
    const startSound = (hard: boolean, direction: number) => {
      const index = book?.getCurrentPageIndex() ?? 0;
      coverSide = hard ? (index === 0 || (index !== BACK && direction < 0) ? "front" : "back") : null;
      coverOpening = index === 0 || index === BACK;
      pageAudio = hard ? null : { riffle: riffleTarget !== null, played: false };
      if (coverSide) {
        root.dataset.coverMotion = coverSide;
        sounds.cover(coverOpening);
      } else {
        delete root.dataset.coverMotion;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) maybePlayPageSound(1);
      }
    };
    beginSound.current = startSound;
    cancelTap.current = () => { lastTap = null; };
    root.dataset.performance = lean ? "lean" : "full";
    const warmPages = (index: number) => {
      const current = book?.getCurrentPageIndex() ?? startingPage.current - 1;
      images.forEach((image, i) => {
        if (Math.abs(i - index) <= 3 || Math.abs(i - current) <= 3) {
          if (!image.hasAttribute("src")) {
            image.src = mobile ? `/book/mobile/page-${String(i + 1).padStart(3, "0")}.webp` : source(i + 1);
            void image.decode().catch(() => {});
          }
        } else if (image.hasAttribute("src")) image.removeAttribute("src");
      });
    };

    const initialize = async () => {
      try {
        const { PageFlip } = await import("page-flip");
        if (disposed) return;
        const binding = document.createElement("div");
        binding.className = "book-binding";
        binding.setAttribute("aria-hidden", "true");
        binding.innerHTML = '<i class="cover-board board-left"></i><i class="cover-board board-right"></i><i class="binding-spine"></i>';
        const edges = document.createElement("div");
        edges.className = "book-paper-edges";
        edges.setAttribute("aria-hidden", "true");
        edges.innerHTML = '<i class="page-stack stack-left"></i><i class="page-stack stack-right"></i>';
        const host = document.createElement("div");
        host.className = "physical-book-engine";
        root.append(binding, edges, host);

        const pages = Array.from({ length: LEAVES }, (_, index) => {
          const leaf = document.createElement("div");
          leaf.className = "physical-leaf";
          leaf.dataset.page = String(index + 1);
          leaf.dataset.density = index === 0 || index >= BACK - 1 ? "hard" : "soft";
          if (index === BACK) {
            leaf.classList.add("back-cover");
            leaf.innerHTML = '<div class="back-cover-art"><span class="back-cover-edition">THE READING ROOM · ILLUSTRATED EDITION</span><span class="back-cover-title">The Jane<br/>Protocol</span><span class="back-cover-rule"></span><p>Observe more.<br/>Understand deeper.</p><span class="back-cover-colophon">100 DAYS. 100 PROTOCOLS.</span></div>';
            host.appendChild(leaf);
            return leaf;
          }
          const image = document.createElement("img");
          images.push(image);
          image.alt = index === 0 ? "The Jane Protocol hardcover" : `The Jane Protocol, page ${index + 1}`;
          image.dataset.page = String(index + 1);
          image.decoding = "async";
          image.draggable = false;
          const ribbon = document.createElement("span");
          ribbon.className = "ribbon";
          ribbon.hidden = true;
          ribbon.setAttribute("aria-label", "Bookmarked");
          leaf.append(image, ribbon);
          host.appendChild(leaf);
          return leaf;
        });

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        book = new PageFlip(host, {
          width: 430, height: 608,
          size: "stretch", minWidth: 210, maxWidth: 900, minHeight: 297, maxHeight: 1273,
          autoSize: false, usePortrait: true,
          showCover: true, drawShadow: !lean, maxShadowOpacity: 0.42,
          flippingTime: reducedMotion ? 1 : mobile ? 650 : 1150,
          showPageCorners: false, useMouseEvents: true,
          mobileScrollSupport: false, disableFlipByClick: true, startPage: Math.max(0, Math.min(TOTAL - 1, startingPage.current - 1)),
        });
        const instance = book;
        engine.current = instance;
        instance.on("flip", event => {
          renderer?.invalidate();
          const index = Number(event.data);
          warmPages(index);
          root.dataset.page = String(index + 1);
          root.dataset.cover = String(index === 0 || index === BACK);
          root.dataset.backCover = String(index === BACK);
          const readFraction = Math.min(1, index / (TOTAL - 1));
          root.style.setProperty("--left-stack", `${2 + readFraction * 6}px`);
          root.style.setProperty("--right-stack", `${8 - readFraction * 6}px`);
          syncCoverPose(index);
          callbacks.current.onPageChange(index + 1);
        });
        instance.on("changeOrientation", event => {
          renderer?.invalidate();
          const portrait = event.data === "portrait";
          root.dataset.single = String(portrait);
          callbacks.current.onOrientationChange(portrait);
        });
        instance.on("changeState", event => {
          renderer?.invalidate();
          const wasAutomaticTurn = root.dataset.state === "flipping";
          root.dataset.state = String(event.data);
          if (event.data === "flipping") {
            const trackTurn = () => {
              if (disposed) return;
              const calculation = instance.getFlipController().getCalculation();
              if (calculation) {
                const progress = Math.max(0, Math.min(1, calculation.getFlippingProgress() / 100));
                if (coverSide) setCoverPose(progress);
                else maybePlayPageSound(progress);
              }
              turnFrame = requestAnimationFrame(trackTurn);
            };
            cancelAnimationFrame(turnFrame);
            turnFrame = requestAnimationFrame(trackTurn);
          }
          if (event.data === "read") {
            root.dataset.settling = "false";
            root.style.setProperty("--sheet-lift", "0");
            cancelAnimationFrame(turnFrame);
            if (wasAutomaticTurn) maybePlayPageSound(1);
            pageAudio = null;
            coverSide = null;
            delete root.dataset.coverMotion;
            syncCoverPose(instance.getCurrentPageIndex());
            if (riffleTarget !== null) { clearTimeout(riffleTimer); riffleTimer = setTimeout(pumpRiffle, 0); }
          }
        });
        instance.loadFromHTML(pages);
        renderer = makeRendererEfficient(instance);
        const normalTime = instance.getSettings().flippingTime;
        const normalize = (index: number) => instance.getOrientation() === "portrait" || index === 0 || index === BACK
          ? index : 1 + Math.floor((index - 1) / 2) * 2;
        pumpRiffle = () => {
          if (disposed || riffleTarget === null) return;
          if (instance.getState() !== "read" || grab || settling) return;
          const current = instance.getCurrentPageIndex();
          const destination = normalize(riffleTarget);
          if (reducedMotion && current !== destination) {
            riffleTarget = null;
            const hard = current === 0 || current === BACK || destination === 0 || destination === BACK;
            startSound(hard, Math.sign(destination - current));
            instance.turnToPage(destination);
            root.dataset.riffling = "false";
            callbacks.current.onRiffleChange(false);
            instance.getSettings().flippingTime = normalTime;
            return;
          }
          if (current === destination) {
            riffleTarget = null;
            root.dataset.riffling = "false";
            callbacks.current.onRiffleChange(false);
            instance.getSettings().flippingTime = normalTime;
            return;
          }
          const portrait = instance.getOrientation() === "portrait";
          const lastBody = portrait ? BACK - 1 : BACK - 2;
          const goal = destination === 0 ? 1 : destination === BACK ? lastBody : destination;
          let next: number;
          if (current === 0) next = 1;
          else if (current === BACK) next = lastBody;
          else if (current === goal) next = destination;
          else {
            const step = portrait ? 1 : 2;
            const remaining = Math.abs(goal - current);
            const hop = Math.max(step, Math.ceil(remaining / 4 / step) * step);
            next = current + Math.sign(goal - current) * Math.min(remaining, hop);
          }
          const hard = current === 0 || current === BACK || next === 0 || next === BACK;
          instance.getSettings().flippingTime = reducedMotion ? 1 : hard ? 620 : 155;
          root.style.setProperty("--riffle-packet", String(Math.min(6, Math.max(1, Math.abs(next - current) / 2))));
          warmPages(next);
          startSound(hard, Math.sign(next - current));
          if (reducedMotion) {
            instance.turnToPage(next);
            riffleTimer = setTimeout(pumpRiffle, 0);
          } else instance.flip(next, "bottom");
        };
        riffleCommand.current = (page: number) => {
          sounds.unlock();
          cancelTap.current();
          riffleTarget = Math.max(0, Math.min(BACK, page - 1));
          root.dataset.riffling = "true";
          callbacks.current.onRiffleChange(true);
          clearTimeout(riffleTimer);
          pumpRiffle();
        };
        const surface = host.querySelector<HTMLElement>(".stf__block")!;
        const point = (event: PointerEvent): Point => {
          const rect = pointerRect ?? surface.getBoundingClientRect();
          return { x: event.clientX - rect.left, y: event.clientY - rect.top };
        };
        const options = { signal: gestures.signal };
        const controller = instance.getFlipController();

        const foldAt = (g: Grab, progress: number, lift: number) => {
          const p = Math.max(0.001, Math.min(0.999, progress));
          const rise = Math.sin(Math.PI * p) * g.pageHeight * (g.hard ? 0.025 : 0.12);
          controller.fold({
            x: g.seed.x - g.direction * p * g.pageWidth * 2,
            y: g.seed.y + (g.corner === "bottom" ? -rise : rise) + lift,
          });
          if (g.hard) setCoverPose(p); else maybePlayPageSound(p);
          if (!lean) {
            root.style.setProperty("--sheet-lift", String(Math.sin(Math.PI * p)));
            root.style.setProperty("--pull-direction", String(g.direction));
          }
        };

        const settle = (g: Grab, cancelled: boolean) => {
          const completing = !cancelled && shouldCompleteTurn(g.progress, g.velocity, g.furthestProgress, g.crossedSpine);
          const target = completing ? 1 : 0;
          settling = true;
          root.dataset.settling = "true";
          let spring = { position: Math.max(0, Math.min(1, g.progress)), velocity: cancelled ? 0 : Math.max(-3, Math.min(3, g.velocity)) };
          let previous = performance.now();
          const started = previous;
          const animate = (now: number) => {
            if (disposed) return;
            const elapsed = Math.min(0.04, (now - previous) / 1000);
            previous = now;
            for (let time = 0; time < elapsed; time += 1 / 120) {
              spring = stepPaperSpring(spring, target, Math.min(1 / 120, elapsed - time), g.hard);
            }
            foldAt(g, spring.position, 0);
            if (reducedMotion || (Math.abs(spring.position - target) < 0.002 && Math.abs(spring.velocity) < 0.025) || now - started > 1400) {
              foldAt(g, target, 0);
              // Clear the engine's temporary geometry, then enforce our release decision.
              // A rejected final fold must not silently choose the opposite destination.
              controller.stopMove();
              instance.getRender().finishAnimation();
              const destination = completing ? g.targetIndex : g.sourceIndex;
              // Reassert both the spread and its rendered pages, even if the index
              // already matches after the engine's cleanup callback.
              instance.turnToPage(destination);
              settling = false;
              return;
            }
            frame = requestAnimationFrame(animate);
          };
          frame = requestAnimationFrame(animate);
        };

        surface.addEventListener("pointerdown", event => {
          if (event.pointerType === "touch") {
            touchPoints.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY });
            if (touchPoints.size === 2 && instance.getCurrentPageIndex() < BACK && !settling && riffleTarget === null && instance.getState() !== "flipping") {
              event.preventDefault();
              const page = grab?.tappedPage ?? instance.getCurrentPageIndex() + 1;
              cancelAnimationFrame(dragFrame); dragFrame = 0;
              if (grab) {
                const sourceIndex = grab.sourceIndex;
                if (surface.hasPointerCapture(grab.id)) surface.releasePointerCapture(grab.id);
                grab = null;
                controller.stopMove(); instance.getRender().finishAnimation(); instance.turnToPage(sourceIndex);
              }
              pointerRect = null; cancelTap.current();
              callbacks.current.onZoom(page, [...touchPoints.values()]);
              touchPoints.clear();
              return;
            }
          }
          if (!event.isPrimary || event.button !== 0 || settling || riffleTarget !== null || instance.getState() === "flipping" || grab) return;
          // Prevent compatibility mouse events from starting the engine's corner-only path.
          event.preventDefault();
          sounds.unlock();
          pointerRect = surface.getBoundingClientRect();
          const start = point(event);
          const rect = instance.getBoundsRect();
          const portrait = instance.getOrientation() === "portrait";
          const direction = portrait ? 0 : start.x < rect.left + rect.pageWidth ? -1 : 1;
          const corner = start.y - rect.top < rect.height / 2 ? "top" : "bottom";
          grab = {
            id: event.pointerId, start, last: start, time: performance.now(),
            tappedPage: Number((event.target as HTMLElement).closest<HTMLElement>(".physical-leaf")?.dataset.page || instance.getCurrentPageIndex() + 1),
            direction, corner, seed: { x: 0, y: 0 },
            pageWidth: rect.pageWidth, pageHeight: rect.height,
            commitX: rect.left + rect.pageWidth, crossedSpine: false,
            sourceIndex: instance.getCurrentPageIndex(), targetIndex: instance.getCurrentPageIndex(),
            gain: 1, progress: 0, furthestProgress: 0, velocity: 0, moved: false,
            hard: instance.getCurrentPageIndex() === 0,
          };
          surface.setPointerCapture(event.pointerId);
        }, options);

        const movePointer = (event: PointerEvent) => {
          if (touchPoints.has(event.pointerId)) touchPoints.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY });
          if (grab?.id !== event.pointerId) return;
          const g = grab;
          const pos = point(event);
          const dx = pos.x - g.start.x;
          const dy = pos.y - g.start.y;
          if (!g.moved && Math.hypot(dx, dy) < 6) return;
          if (!g.moved) {
            cancelTap.current();
            const rect = instance.getBoundsRect();
            if (g.direction === 0) g.direction = dx < 0 ? 1 : -1;
            const portrait = instance.getOrientation() === "portrait";
            const index = instance.getCurrentPageIndex();
            const target = portrait ? index + g.direction
              : g.direction === 1 ? (index === 0 ? 1 : index + 2) : (index <= 2 ? 0 : index - 2);
            if (target < 0 || target >= LEAVES) return;
            g.sourceIndex = index;
            g.targetIndex = target;
            g.seed = {
              x: rect.left + (g.direction === 1 ? rect.pageWidth * 2 - 1 : 1),
              y: rect.top + (g.corner === "bottom" ? rect.height - 1 : 1),
            };
            // Interior grabs have more leverage than a corner pinch; no corner teleport.
            const hinge = rect.left + rect.pageWidth;
            g.commitX = portrait && g.direction === -1 ? hinge + rect.pageWidth : hinge;
            const handTravel = portrait && g.direction === -1
              ? hinge + rect.pageWidth - g.start.x
              : g.direction === 1 ? g.start.x - hinge : hinge - g.start.x;
            // The sheet crosses the binding when the hand does, even on a narrow screen.
            g.gain = Math.max(1, Math.min(3.5, rect.pageWidth / Math.max(rect.pageWidth * 0.28, handTravel)));
            g.hard = g.sourceIndex === 0 || g.targetIndex === 0 || g.sourceIndex === BACK || g.targetIndex === BACK;
            instance.getRender().finishAnimation();
            if (!controller.start(g.seed)) return;
            g.moved = true;
            startSound(g.hard, g.direction);
          }
          const now = performance.now();
          const deltaTime = Math.max(8, now - g.time) / 1000;
          const rawVelocity = -(pos.x - g.last.x) * g.direction * g.gain / (g.pageWidth * 2 * deltaTime);
          g.velocity = g.velocity * 0.35 + rawVelocity * 0.65;
          g.progress = Math.max(0, Math.min(1, -dx * g.direction * g.gain / (g.pageWidth * 2)));
          g.furthestProgress = Math.max(g.furthestProgress, g.progress);
          const across = g.direction * (g.commitX - pos.x);
          if (across >= 0) g.crossedSpine = true;
          else if (across < -12) g.crossedSpine = false;
          g.last = pos; g.time = now;
          if (!dragFrame) dragFrame = requestAnimationFrame(() => {
            dragFrame = 0;
            if (grab === g) foldAt(g, g.progress, (g.last.y - g.start.y) * (g.hard ? 0.1 : 0.5));
          });
        };
        // Capture can be handed off or lost while a mouse is still held. Track the
        // gesture at window scope so leaving the sheet cannot become a cancellation.
        window.addEventListener("pointermove", movePointer, options);

        const release = (event: PointerEvent | null) => {
          if (event) touchPoints.delete(event.pointerId); else touchPoints.clear();
          if (!grab || (event && grab.id !== event.pointerId)) return;
          const g = grab;
          // Pointer-up can carry the last movement without a preceding pointer-move.
          if (g.moved && event?.type === "pointerup") {
            const finalPoint = point(event);
            if (Math.hypot(finalPoint.x - g.last.x, finalPoint.y - g.last.y) > 0.1) movePointer(event);
          }
          cancelAnimationFrame(dragFrame); dragFrame = 0;
          if (g.moved) foldAt(g, g.progress, 0);
          grab = null;
          pointerRect = null;
          if (surface.hasPointerCapture(g.id)) surface.releasePointerCapture(g.id);
          if (g.moved) {
            // A held page has no stored flick velocity when the hand lets go.
            if (performance.now() - g.time > 100) g.velocity = 0;
            // A browser cancellation or focus loss must not undo a page already
            // carried across the spine. Before that point, return it safely.
            const interrupted = !event || event.type === "pointercancel";
            settle(g, interrupted && !g.crossedSpine && g.progress < 0.5);
          } else if (event?.type === "pointerup") {
            const now = performance.now();
            if (lastTap && now - lastTap.time < 300 && lastTap.page === g.tappedPage) {
              cancelTap.current();
              if (g.tappedPage <= TOTAL) callbacks.current.onZoom(g.tappedPage);
            } else {
              // A press alone leaves the paper still. Retain double-tap zoom.
              lastTap = { time: now, page: g.tappedPage };
            }
          }
        };
        window.addEventListener("pointerup", release, { ...options, capture: true });
        window.addEventListener("pointercancel", release, { ...options, capture: true });
        window.addEventListener("blur", () => release(null), options);
        // Compatibility mouse events can still be emitted by some input paths.
        // They must never start a second, competing drag inside the engine.
        surface.addEventListener("mousedown", event => {
          event.preventDefault();
          event.stopImmediatePropagation();
        }, { ...options, capture: true });
        // Touch and mouse share pointer capture, movement, momentum and cancellation.
        for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
          surface.addEventListener(type, event => { event.preventDefault(); event.stopImmediatePropagation(); }, { ...options, capture: true, passive: false });
        }
        root.dataset.cover = String(instance.getCurrentPageIndex() === 0 || instance.getCurrentPageIndex() === BACK);
        root.dataset.single = String(instance.getOrientation() === "portrait");
        callbacks.current.onOrientationChange(instance.getOrientation() === "portrait");
        root.dataset.ready = "true";
        observer = new ResizeObserver(() => {
          if (!disposed && !grab && !settling) { instance.update(); renderer?.invalidate(); }
        });
        observer.observe(root);
        if (pending.current !== null) { instance.turnToPage(pending.current); pending.current = null; }
      } catch (error) {
        if (!disposed) { console.error("Could not initialize the book reader", error); setFailed(true); }
      }
    };
    void initialize();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(dragFrame);
      renderer?.dispose();
      cancelAnimationFrame(turnFrame);
      clearTimeout(riffleTimer);
      riffleCommand.current = () => {};
      sounds.dispose();
      audio.current = null;
      observer?.disconnect();
      gestures.abort();
      engine.current = null;
      book?.destroy();
      root.replaceChildren();
    };
  }, []);

  useEffect(() => {
    const decorate = () => mount.current?.querySelectorAll<HTMLElement>(".physical-leaf .ribbon").forEach(ribbon => {
      const saved = bookmarks.includes(Number(ribbon.parentElement?.dataset.page));
      if (ribbon.hidden === saved) ribbon.hidden = !saved;
    });
    decorate();
    const observer = new MutationObserver(decorate);
    if (mount.current) observer.observe(mount.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [bookmarks]);

  return <div className="physical-book-shell">
    <div ref={mount} className="physical-book-mount" data-cover="true" data-state="read" role="group" aria-label="Interactive hardcover book. Grab anywhere on a page and drag to turn it. Make a short drag to turn, double-click to zoom, or use the navigation buttons."/>
    {failed && <div className="book-error">The interactive reader could not load. Please refresh to try again.</div>}
  </div>;
}
