// Added for Mistwarden on 2026-12-05.
/**
 * A PDF drawn by PDF.js (pdfjs-dist, Apache-2.0) onto canvases, for every
 * browser whose own viewer will not show it in the reader (pdfShowsInFrame).
 *
 * The PDF is untrusted, so only its pictures reach the page: each page is
 * painted onto a <canvas>, with no text layer, no annotation layer, no forms
 * and no scripting, so nothing from inside the file becomes markup. Parsing
 * runs in PDF.js's worker.
 *
 * It runs under the app's Content-Security-Policy as it is (script-src
 * 'self', no 'wasm-unsafe-eval'):
 *
 * - The library is the legacy build, which brings its own polyfills: the
 *   iPads run Safari 17, and the build target lowers syntax only.
 * - The worker and PDF.js's JavaScript image decoders (JPEG 2000 and JBIG2,
 *   used in place of WebAssembly) are files the app serves itself, at fixed
 *   names under assets/pdfjs-<version>/ (pdfjsFiles in vite.config.ts).
 * - `useWasm: false`: PDF.js would otherwise try WebAssembly first for those
 *   decoders, for ICC colour and for PostScript functions, and every try is a
 *   CSP violation. Off, the decoders load their JavaScript versions from
 *   `wasmUrl`, ICC colour is skipped, and PostScript functions run as
 *   JavaScript (pdf.worker.mjs: WasmImage, QCMS, PDFFunctionFactory).
 * - This version has no `eval` path, so no `isEvalSupported` option exists
 *   to turn off.
 *
 * For the iPad 6's memory, only the page in view and its two neighbours are
 * drawn, one at a time, each canvas held to about 4 MP (pdfPages.ts); a page
 * that scrolls away gives its canvas back. Closing the reader cancels the
 * drawing and destroys the document.
 *
 * Anything that fails before the first page shows (the import, the worker,
 * the file, the first page) calls `onFail`, and the reader offers the PDF in
 * a new tab, as before this viewer.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Button } from '@/components/ui';
import { ZOOM_STEPS, pageAt, pagesToRender, renderScale } from './pdfPages';

/** Load PDF.js in its own chunk and start opening the document at `url`. */
async function openPdf(url: string): Promise<PDFDocumentLoadingTask> {
  // The legacy build still uses these two unpolyfilled (Safari 17.4+); before
  // that a worker error could leave the viewer loading forever, so fall back.
  if (typeof (Promise as { withResolvers?: unknown }).withResolvers !== 'function' || typeof (AbortSignal as { any?: unknown }).any !== 'function') {
    throw new Error('PDF.js needs Safari 17.4 or later');
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // The dev server serves the package's files as they are; a build copies
  // the three it needs to fixed names (vite.config.ts, pdfjsFiles).
  const base = import.meta.env.BASE_URL;
  const dir = import.meta.env.DEV ? `${base}node_modules/pdfjs-dist/` : `${base}assets/pdfjs-${pdfjs.version}/`;
  pdfjs.GlobalWorkerOptions.workerSrc = import.meta.env.DEV
    ? `${dir}legacy/build/pdf.worker.min.mjs`
    : `${dir}pdf.worker.min.js`;
  // shortcut: no cMapUrl or standardFontDataUrl, so text in a font the PDF
  // does not embed (the 14 standard fonts, CJK without its CMap) is drawn in
  // a system font or not at all. Serve pdfjs-dist/cmaps and standard_fonts
  // the same way as the decoders if a table's PDFs show missing or wrong text.
  return pdfjs.getDocument({
    url,
    // The session cookie, as the app's own fetches send it.
    withCredentials: true,
    useWasm: false,
    wasmUrl: import.meta.env.DEV ? `${dir}wasm/` : dir,
  });
}

interface PdfViewerProps {
  url: string;
  name: string;
  /** Called once if the PDF cannot be shown, before its first page is. */
  onFail: () => void;
}

/** A page's size at scale 1, in PDF points. */
interface PageSize {
  width: number;
  height: number;
}

export default function PdfViewer({ url, name, onFail }: PdfViewerProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  // Every page takes the first one's size until it is drawn.
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [shown, setShown] = useState(false);
  const [current, setCurrent] = useState(1);
  const [zoomStep, setZoomStep] = useState(ZOOM_STEPS.indexOf(1));
  const [width, setWidth] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const pageBoxes = useRef<(HTMLDivElement | null)[]>([]);
  // What each canvas holds, as "zoom@width", so a page is not drawn twice.
  const drawn = useRef(new Map<number, string>());
  const failed = useRef(onFail);
  useEffect(() => {
    failed.current = onFail;
  });
  const shownRef = useRef(false);

  // Open the document; destroy it on close or when another one is opened.
  useEffect(() => {
    let cancelled = false;
    const drawnPages = drawn.current;
    // Destroying the loading task destroys the document and its worker.
    let task: PDFDocumentLoadingTask | null = null;
    openPdf(url)
      .then(async (loading) => {
        if (cancelled) return void loading.destroy();
        task = loading;
        const pdf = await loading.promise;
        if (cancelled) return;
        const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
        if (cancelled) return;
        setSizes(Array.from({ length: pdf.numPages }, () => ({ width: first.width, height: first.height })));
        setDoc(pdf);
      })
      .catch(() => {
        if (!cancelled) failed.current();
      });
    return () => {
      cancelled = true;
      drawnPages.clear();
      void task?.destroy();
    };
  }, [url]);

  // The reader's width, which a page fits at zoom 1.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return; // jsdom
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc]);

  const zoom = ZOOM_STEPS[zoomStep];
  const wanted = doc ? pagesToRender(current, doc.numPages) : [];
  const wantedKey = wanted.join(',');

  // Draw the wanted pages, one at a time; give back every other canvas.
  useEffect(() => {
    if (!doc || width <= 0) return;
    const keep = wantedKey.split(',').map(Number);
    canvases.current.forEach((canvas, i) => {
      if (canvas && !keep.includes(i + 1) && canvas.width > 0) {
        canvas.width = 0;
        canvas.height = 0;
        // PDF.js keeps a drawn page's decoded images and drawing steps until told.
        if (drawn.current.delete(i + 1)) void doc.getPage(i + 1).then((page) => page.cleanup());
      }
    });

    const key = `${zoom}@${width}`;
    let stopped = false;
    let task: RenderTask | null = null;
    (async () => {
      for (const n of keep) {
        if (stopped) return;
        if (drawn.current.get(n) === key) continue;
        const page = await doc.getPage(n);
        if (stopped) return;
        const base = page.getViewport({ scale: 1 });
        const canvas = canvases.current[n - 1];
        if (!canvas) continue;
        const cssScale = (width / base.width) * zoom;
        const viewport = page.getViewport({
          scale: renderScale(base.width, base.height, cssScale, window.devicePixelRatio),
        });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        task = page.render({ canvas, viewport });
        await task.promise;
        task = null;
        drawn.current.set(n, key);
        setSizes((prev) =>
          prev[n - 1]?.width === base.width && prev[n - 1]?.height === base.height
            ? prev
            : prev.map((s, i) => (i === n - 1 ? { width: base.width, height: base.height } : s))
        );
        if (!shownRef.current) {
          shownRef.current = true;
          setShown(true);
        }
      }
    })().catch((err: unknown) => {
      if (stopped || (err as { name?: string })?.name === 'RenderingCancelledException') return;
      // Before anything showed, the PDF is offered in a new tab instead; a
      // later page that fails stays blank.
      if (!shownRef.current) failed.current();
    });
    return () => {
      stopped = true;
      task?.cancel();
    };
  }, [doc, wantedKey, zoom, width]);

  // A zoom step or a new width resizes every page while scrollTop stays put,
  // which would bring another page into view than the ones drawn: keep the
  // same place in the document in view instead.
  const lastScrollHeight = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (lastScrollHeight.current > 0) el.scrollTop *= el.scrollHeight / lastScrollHeight.current;
    lastScrollHeight.current = el.scrollHeight;
  }, [zoom, width]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const tops = pageBoxes.current.map((box) => box?.offsetTop ?? 0);
    setCurrent(pageAt(tops, el.scrollTop, el.clientHeight));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      {doc && (
        <div className="flex items-center gap-2">
          <p className="flex-1 text-sm text-ink-secondary" aria-live="polite">
            Page {current} of {doc.numPages}
          </p>
          <Button
            type="button"
            variant="secondary"
            iconOnly
            icon={ZoomOut}
            aria-label="Zoom out"
            className="size-11"
            disabled={zoomStep === 0}
            onClick={() => setZoomStep((s) => s - 1)}
          />
          <span className="w-12 text-center text-sm tabular-nums text-ink">{Math.round(zoom * 100)}%</span>
          <Button
            type="button"
            variant="secondary"
            iconOnly
            icon={ZoomIn}
            aria-label="Zoom in"
            className="size-11"
            disabled={zoomStep === ZOOM_STEPS.length - 1}
            onClick={() => setZoomStep((s) => s + 1)}
          />
        </div>
      )}
      <div
        ref={scroller}
        onScroll={onScroll}
        role="document"
        aria-label={name}
        aria-busy={!shown}
        className="relative flex-1 min-h-0 overflow-auto rounded-lg border border-moss-green/20 bg-parchment/60"
      >
        {!shown && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-secondary">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Loading…
          </div>
        )}
        {width > 0 &&
          sizes.map((size, i) => {
            const cssScale = (width / size.width) * zoom;
            return (
              <div
                key={i}
                ref={(el) => {
                  pageBoxes.current[i] = el;
                }}
                className="mx-auto mb-2 bg-white shadow-sm last:mb-0"
                style={{ width: size.width * cssScale, height: size.height * cssScale }}
              >
                <canvas
                  ref={(el) => {
                    canvases.current[i] = el;
                  }}
                  data-page={i + 1}
                  // Empty until drawn: a canvas is 300 by 150 by default.
                  width={0}
                  height={0}
                  className="block w-full h-full"
                  aria-hidden="true"
                />
              </div>
            );
          })}
      </div>
    </div>
  );
}
