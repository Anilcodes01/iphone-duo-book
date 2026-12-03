# The Jane Protocol — The Reading Room

A Next.js reader for all 125 pages of the supplied illustrated PDF. The source layout is preserved as high-resolution page images in `public/book/`.

## Reading

- Grab anywhere on a page with a mouse, finger or pen, including its middle. The sheet responds to horizontal and vertical movement.
- A short deliberate pull is enough: release and the spring completes the turn. Once the sheet or hand crosses the spine, releasing completes the turn even with a small backward wobble. Pulling back to the starting side cancels it.
- Hovering and single clicks leave the pages still. Drag to turn, or use the navigation arrows. Double-click opens zoom.
- Both covers rotate around a stationary spine, with heavier rigid settling and no horizontal recentering. Interior sheets use soft folds and damped spring settling. Desktop adds dynamic shadows; phones and lower-memory devices use lighter shading. Cloth-textured boards project beyond the paper; visible page-stack thickness shifts as you read.
- Use the toolbar to browse pages, bookmark, close the book, change the atmosphere or enter focus mode.
- Double-click/double-tap a page, pinch directly on the book, or use the zoom icon. In the viewer, pinch or use +/− to zoom from 100% to 500%, drag to pan, double-tap to toggle magnification, and reset to fit. Press Escape or × to close.
- Page sound plays once as the sheet approaches the spine (38% of its turn), using a tight 600ms trim of the supplied recording (`public/audio/page-turn-tight.wav`). The original MP3 is retained. A separate hinge creak gives the hardcover a different sound; closing either cover has no landing thud. The header sound button mutes everything.
- Turning past PDF page 125 closes the back cover. Drag it right or use Reopen book to return to the last spread. The decorative back cover is separate from the 125 original pages.
- Moving the slider riffles through several fast packets of pages with overlapping paper sounds. New slider targets replace queued destinations immediately.
- Reading position, bookmarks and the sound preference are stored in this browser's local storage.

The book uses StPageFlip (`page-flip`) for geometric paper folding, with a custom pointer controller and damped spring integration for release momentum and settling. This is a visual paper simulation, not a cloth or finite-element solver. The isolated engine in `app/components/physical-book.tsx` owns its DOM so it can move and clip pages without conflicting with React. Mouse, touch and pen share immediate pointer manipulation. Window-level move and release tracking keeps the gesture alive if pointer capture is handed off, and compatibility mouse events are blocked from starting a competing engine drag. Focus loss settles a sheet on the side it has reached. The controller maps interior grabs to a virtual fold without requiring a corner pinch. `app/lib/book-physics.ts` contains the spring and release rules. `app/lib/paper-audio.ts` predecodes the two bundled WAV clips with an offline audio context and plays them through an interactive Web Audio context after a user gesture. The page clip is trimmed after decoding to avoid MP3 seek padding. Riffles layer short, faster excerpts; cover movement uses a separate generated hinge creak without a closing impact. Sound follows actual fold progress during dragging, release settling, button turns and slider riffles; a small cancelled tug remains silent. The brown hardcover rim is attached to each rigid leaf so it shares the exact transform throughout opening and closing.

Pages preserve the PDF's artwork and typography; text is part of the page images and cannot be selected or reflowed.

## Development

Run `npm run dev` when you want to start the development server.

Checks:

```sh
npx tsc --noEmit
npm run lint
npx next build --webpack
```

Webpack can build in environments that restrict the port binding used by Turbopack's CSS worker. The default `npm run build` continues to use Turbopack.

## Page-turn regression checks

`npm run test:reader` builds the app and runs browser checks for capture handoff, release outside the sheet, compatibility mouse events, focus loss, pointer cancellation, repeated diagonal drags, audible onset, separate cover sounds, back-cover closure/reopening and slider riffles. Tests load the production files through Playwright request interception; they never start a server.

Install the test browser once with `npx playwright install chromium`, or use an existing Chrome installation with `PLAYWRIGHT_BROWSER_CHANNEL=chrome npm run test:reader`.

### Installable book

Production builds include a web app manifest, home-screen icons and an offline service worker. On iPhone, use Safari’s Share → Add to Home Screen (Open as Web App). On supported Android/desktop browsers, use the install icon or the browser’s Install app command. Deploy over HTTPS; service workers also work on localhost. The worker is intentionally disabled during development.

The newest added bookmark is the launch position. With no bookmarks, the reader resumes the last page read. Bookmarks stay on that device/browser; an installed app with separate browser storage starts its own reading history. Removing the resume bookmark falls back to another saved bookmark, then to the last reading position.

After the initial complete download (about 42 MB plus reader assets), all 125 pages and sounds are available offline. Keep the first visit open and online until the service worker finishes installing. Failed downloads can retry on a subsequent visit. Updates activate after the older app windows close. `npm run build` generates `public/sw.js` from the exact production asset list; include that generated public directory when deploying. No server is started by the build or reader tests.

### Mobile performance

Phone turns use 707×1000 WebP pages; the zoom viewer uses the original 1273×1800 images. Only the current neighborhood (and a pending slider destination) has active image sources. Thumbnails use separate 180px previews. Regenerate optimized copies with `npm run assets:book` after replacing the originals; deploy the `public/book/mobile` and `public/book/thumbnails` directories too.

The renderer adapter is tied to the pinned StPageFlip 2.0.7: it skips idle drawing and avoids rewriting already-hidden leaves. Pointer updates paint once per animation frame. Phones and devices reporting at most 4 GB RAM or four CPU cores omit the expensive moving shadow layers and book-wide blur filters. Geometry, springs, cover behavior and synchronized sounds are retained. Mobile tests include real multi-touch input, bounded image sources, idle DOM mutation checks and page turns under 6× CPU throttling. These checks do not guarantee a frame rate on every physical phone.
