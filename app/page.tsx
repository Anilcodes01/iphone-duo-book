"use client";

import InstallBook from "./components/install-book";
import PhysicalBook, { type PhysicalBookHandle } from "./components/physical-book";
import { useCallback, useEffect, useRef, useState } from "react";

const TOTAL = 125;
const source = (page: number) => `/book/page-${String(page).padStart(3, "0")}.jpg`;

function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/></>,
    bookmark: <path d="M6 3h12v18l-6-4-6 4V3Z"/>,
    expand: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
    left: <path d="m14 6-6 6 6 6"/>,
    right: <path d="m10 6 6 6-6 6"/>,
    book: <><path d="M12 5v16M3 3c4 0 7 1 9 3 2-2 5-3 9-3v15c-4 0-7 1-9 3-2-2-5-3-9-3V3Z"/></>,
    zoom: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M8 10.5h5m-2.5-2.5v5"/></>,
    sound: <><path d="m11 4-5 4H3v8h3l5 4V4Z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
    muted: <><path d="m11 4-5 4H3v8h3l5 4V4Z"/><path d="m16 9 5 6m0-6-5 6"/></>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></>,
  };
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function Home() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [backCover, setBackCover] = useState(false);
  const [sliderPage, setSliderPage] = useState<number | null>(null);
  const [single, setSingle] = useState(false);
  const [panel, setPanel] = useState(false);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [onlySaved, setOnlySaved] = useState(false);
  const [night, setNight] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [focus, setFocus] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [zoomPage, setZoomPage] = useState(1);
  const [initialPage, setInitialPage] = useState(1);
  const [resumeBookmark, setResumeBookmark] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const book = useRef<PhysicalBookHandle>(null);
  const step = single ? 1 : 2;

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const resize = () => setSingle(media.matches);
    resize(); media.addEventListener("change", resize);
    const restore = requestAnimationFrame(() => {
    try {
      const sound = localStorage.getItem("jane-sound");
      if (sound !== null) setSoundEnabled(sound !== "off");
      const saved = JSON.parse(localStorage.getItem("jane-reading") || "null");
      if (saved) {
        const valid = (p: unknown): p is number => Number.isInteger(p) && Number(p) >= 1 && Number(p) <= TOTAL;
        const marks: number[] = Array.isArray(saved.bookmarks) ? [...new Set<number>(saved.bookmarks.filter(valid))] : [];
        const bookmark = marks.includes(saved.resumeBookmark) ? saved.resumeBookmark : marks.at(-1) ?? null;
        const restored = bookmark ?? (valid(saved.page) ? saved.page : 1);
        setPage(restored); setInitialPage(restored); setBookmarks(marks); setResumeBookmark(bookmark);
      }
    } catch { /* A fresh reading session is still available without storage. */ }
    setReady(true);
    });
    return () => { cancelAnimationFrame(restore); media.removeEventListener("change", resize); };
  }, []);

  useEffect(() => {
    if (ready) { try { localStorage.setItem("jane-reading", JSON.stringify({ page, bookmarks, resumeBookmark })); } catch {} }
  }, [page, bookmarks, resumeBookmark, ready]);

  useEffect(() => {
    if (ready) { try { localStorage.setItem("jane-sound", soundEnabled ? "on" : "off"); } catch {} }
  }, [soundEnabled, ready]);

  const navigate = useCallback((target: number, animate = true) => {
    setZoom(false);
    book.current?.goTo(Math.max(1, Math.min(TOTAL + 1, target)), animate);
  }, []);

  const onPageChange = useCallback((current: number) => {
    setBackCover(current === TOTAL + 1);
    setOpen(current > 1 && current <= TOTAL);
    if (current > 1) setPage(Math.min(TOTAL, current));
  }, []);

  const onRiffleChange = useCallback((running: boolean) => { if (!running) setSliderPage(null); }, []);

  const onZoom = useCallback((current: number) => {
    setZoomPage(current);
    setZoom(true);
  }, []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).matches("input, textarea, select")) return;
      if (event.key === "ArrowRight" && !backCover) { event.preventDefault(); navigate(open ? (page + step > TOTAL ? TOTAL + 1 : page + step) : page === 1 ? 2 : page); }
      if (event.key === "ArrowLeft" && (open || backCover)) { event.preventDefault(); navigate(backCover ? TOTAL : page - step); }
      if (event.key === "Escape") { setPanel(false); setFocus(false); setZoom(false); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate, open, backCover, page, step]);

  useEffect(() => {
    if (!open) return;
    // Warm the next spread without downloading the entire book.
    for (const next of [page + step, page + step + 1]) {
      if (next <= TOTAL) { const image = new window.Image(); image.src = source(next); }
    }
  }, [page, step, open]);

  const toggleBookmark = () => {
    const removing = bookmarks.includes(page);
    const next = removing ? bookmarks.filter(p => p !== page) : [...bookmarks, page].sort((a,b) => a-b);
    setBookmarks(next);
    setResumeBookmark(removing ? (resumeBookmark === page ? next.at(-1) ?? null : resumeBookmark) : page);
  };
  const last = Math.min(TOTAL, page + (single ? 0 : 1));

  return (
    <main className={`reading-room ${night ? "night" : ""} ${focus ? "focused" : ""}`}>
      <header className="topbar">
        <div className="header-actions">
          <InstallBook/>
          <button className="icon-button" onClick={() => setSoundEnabled(!soundEnabled)} aria-label={soundEnabled ? "Mute page sounds" : "Enable page sounds"} aria-pressed={soundEnabled} title={soundEnabled ? "Page sounds on" : "Page sounds off"}><Icon name={soundEnabled ? "sound" : "muted"}/></button>
          <button className="icon-button" onClick={() => setNight(!night)} aria-label={night ? "Use daylight theme" : "Use evening theme"} title="Change atmosphere"><Icon name="sun"/></button>
          <button className="icon-button" onClick={() => setFocus(!focus)} aria-label="Enter focus mode" title="Focus mode"><Icon name="expand"/></button>
        </div>
      </header>

      <section className={`stage ${open ? "is-open" : "is-closed"}`} aria-label="Book reader">
        <div className="book-area">
          {open && <button className="page-arrow previous" onClick={() => navigate(page - step)} disabled={page <= 1} aria-label="Previous pages"><Icon name="left"/></button>}
          {ready && <PhysicalBook initialPage={initialPage} ref={book} bookmarks={bookmarks} soundEnabled={soundEnabled} onPageChange={onPageChange} onOrientationChange={setSingle} onZoom={onZoom} onRiffleChange={onRiffleChange}/>}
          {open && <button className="page-arrow next" onClick={() => navigate(last >= TOTAL ? TOTAL + 1 : page + step)} aria-label={last >= TOTAL ? "Close back cover" : "Next pages"}><Icon name="right"/></button>}
        </div>
      </section>

      <footer className="reader-footer">
        <div className="toolbar">
          <button className="tool" aria-label="Pages" title="Browse pages" onClick={() => { setOnlySaved(false); setPanel(true); }}><Icon name="grid"/></button>
          <button className={`tool ${bookmarks.includes(page) ? "active" : ""}`} onClick={toggleBookmark} aria-label={bookmarks.includes(page) ? "Saved" : "Bookmark"} title={bookmarks.includes(page) ? "Remove bookmark" : "Bookmark this page"} aria-pressed={bookmarks.includes(page)}><Icon name="bookmark"/></button>
          <div className="page-counter" aria-live="polite" aria-label={open ? `Pages ${page} to ${last} of ${TOTAL}` : backCover ? "Back cover" : "Front cover"}>{open ? `${page}${last !== page ? `–${last}` : ""}` : backCover ? TOTAL : 1}<span> / {TOTAL}</span></div>
          <button className="tool zoom-tool" disabled={backCover} onClick={() => onZoom(open ? page : 1)} aria-label="Zoom current page" title="Zoom current page"><Icon name="zoom"/></button>
          <button className="tool close-book" aria-label={open ? "Close book" : backCover ? "Reopen book" : "Read book"} title={open ? "Close book" : backCover ? "Reopen book" : "Read book"} onClick={() => navigate(open ? (last >= TOTAL ? TOTAL + 1 : 1) : backCover ? TOTAL : page > 1 ? page : 2)}><Icon name="book"/></button>
        </div>
        <div className="progress-row"><input aria-label="Jump to page" type="range" min="1" max={TOTAL} value={sliderPage ?? page} onChange={e => { const target = Number(e.target.value); setSliderPage(target); setZoom(false); book.current?.riffleTo(target); }} style={{ "--progress": `${(page - 1)/(TOTAL - 1)*100}%` } as React.CSSProperties}/></div>
      </footer>
      {zoom && <div className="zoom-backdrop" role="dialog" aria-modal="true" aria-label={`Enlarged page ${zoomPage}`} onClick={() => setZoom(false)}>
        <button autoFocus className="zoom-close" aria-label="Close zoom" title="Close zoom" onClick={() => setZoom(false)}><Icon name="close"/></button>
        <div className="zoom-scroll">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={source(zoomPage)} alt={`The Jane Protocol, page ${zoomPage}, enlarged`} onClick={e => e.stopPropagation()}/>
        </div>
      </div>}
      {focus && <button className="exit-focus" aria-label="Exit focus" title="Exit focus" onClick={() => setFocus(false)}><Icon name="close"/></button>}
      {panel && <div className="panel-backdrop" onClick={() => setPanel(false)}><section className="page-panel" role="dialog" aria-modal="true" aria-label="Browse book pages" onClick={e => e.stopPropagation()} onKeyDown={e => { if(e.key === "Tab") { const nodes = e.currentTarget.querySelectorAll<HTMLElement>('button, input'); const first = nodes[0]; const last = nodes[nodes.length - 1]; if(e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if(!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } } }}>
        <div className="panel-heading"><h2>Pages</h2><button className="icon-button" aria-label="Close page browser" onClick={() => setPanel(false)} autoFocus><Icon name="close"/></button></div>
        <div className="panel-tabs"><button className={!onlySaved ? "selected" : ""} onClick={() => setOnlySaved(false)} aria-label="All pages">All</button><button className={onlySaved ? "selected" : ""} onClick={() => setOnlySaved(true)} aria-label="Bookmarked pages">Saved · {bookmarks.length}</button></div>
        <div className="thumbnails">{Array.from({ length: TOTAL }, (_, i) => i + 1).filter(p => !onlySaved || bookmarks.includes(p)).map(p => <button key={p} aria-label={`Go to page ${p}`} className={p === page ? "selected-page" : ""} onClick={() => { navigate(p); setPanel(false); }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={source(p)} alt={`Preview of page ${p}`} loading="lazy"/><span>{p}{bookmarks.includes(p) && <Icon name="bookmark"/>}</span>
        </button>)}{onlySaved && !bookmarks.length && <p className="empty-state">No bookmarks</p>}</div>
      </section></div>}
    </main>
  );
}
