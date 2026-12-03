declare module "page-flip" {
  type Point = { x: number; y: number };
  export type FlipState = "read" | "user_fold" | "fold_corner" | "flipping";
  export class PageFlip {
    constructor(element: HTMLElement, settings: Record<string, number | boolean | string>);
    on(event: string, callback: (event: { data: unknown }) => void): PageFlip;
    loadFromHTML(pages: HTMLElement[]): void;
    flip(page: number, corner?: "top" | "bottom"): void;
    flipNext(corner?: "top" | "bottom"): void;
    flipPrev(corner?: "top" | "bottom"): void;
    turnToPage(page: number): void;
    getCurrentPageIndex(): number;
    getOrientation(): "portrait" | "landscape";
    getState(): FlipState;
    getSettings(): { flippingTime: number };
    getBoundsRect(): { left: number; top: number; width: number; height: number; pageWidth: number };
    getFlipController(): {
      getCalculation(): { getFlippingProgress(): number } | null;
      start(point: Point): boolean;
      fold(point: Point): void;
      stopMove(): void;
    };
    getRender(): { finishAnimation(): void };
    update(): void;
    destroy(): void;
  }
}
