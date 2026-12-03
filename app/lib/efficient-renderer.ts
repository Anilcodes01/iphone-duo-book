import type { PageFlip } from "page-flip";

type Sheet = {
  getElement(): HTMLElement;
  getTemporaryCopy(): Sheet | null;
  hideTemporaryCopy(): void;
};
type HTMLRenderer = {
  drawFrame(): void;
  clear(): void;
  leftPage: Sheet | null;
  rightPage: Sheet | null;
  flippingPage: Sheet | null;
  bottomPage: Sheet | null;
};

/** Adapter for the installed StPageFlip 2.0.7 HTML renderer. Geometry stays native. */
export function makeRendererEfficient(book: PageFlip) {
  const render = book.getRender() as unknown as HTMLRenderer;
  const collection = book as unknown as { getPageCollection(): { getPages(): Sheet[] } };
  const draw = render.drawFrame.bind(render);
  const clear = render.clear.bind(render);
  let dirty = true;
  let stopped = false;
  render.drawFrame = () => {
    if (stopped || document.hidden) return;
    if (!dirty && book.getState() === "read") return;
    dirty = false;
    draw();
  };
  render.clear = () => {
    const active = new Set([render.leftPage, render.rightPage, render.flippingPage, render.bottomPage]);
    for (const page of collection.getPageCollection().getPages()) {
      const element = page.getElement();
      // The upstream renderer writes display:none on all 126 leaves every frame.
      // Only change leaves that actually became hidden; keep clone cleanup intact.
      if (!active.has(page) && element.style.display !== "none") element.style.cssText = "display: none";
      if (page.getTemporaryCopy() !== render.flippingPage) page.hideTemporaryCopy();
    }
  };
  return {
    invalidate() { dirty = true; },
    dispose() { stopped = true; render.clear = clear; },
  };
}
