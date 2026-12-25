// Added for Mistwarden on 2026-12-25.
/**
 * The sheet's pages. Plain: each group flows from a new page. With artwork:
 * WebKit repeats nothing on the pages a long box runs over (no fixed element,
 * table head or cloned border), so the pages are made here, each of a known
 * height, from the blocks' measured heights (utils/printSpells packPages).
 * A block taller than a page flows on unframed pages, so no frame is ever cut.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { packPages, type PaperSize } from '@/utils/printSpells';
import { PrintArt } from './PrintArt';

/** `groups`: each starts a new page; its blocks are never split. False and empty blocks are left out. */
export function PrintPages({ groups, art, paper }: { groups: ReactNode[][]; art: boolean; paper: PaperSize }) {
  const kept = groups.map((blocks) => blocks.filter(Boolean)).filter((blocks) => blocks.length > 0);
  if (!art) return kept.map((blocks, i) => <section key={i} className="print-page print-paper" data-print-part="sheet">{blocks}</section>);
  return <FramedPages groups={kept} paper={paper} />;
}

function FramedPages({ groups, paper }: { groups: ReactNode[][]; paper: PaperSize }) {
  const root = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ room: number; heights: number[] }>({ room: 0, heights: [] });
  const blocks = groups.flatMap((group) => group.map((node, i) => ({ node, starts: i === 0 })));

  const measure = useCallback(() => {
    const room = root.current?.querySelector<HTMLElement>('.pp-room')?.offsetHeight ?? 0;
    const found = [...(root.current?.querySelectorAll<HTMLElement>('[data-block]') ?? [])];
    const heights: number[] = [];
    for (const block of found) heights[Number(block.dataset.block)] = block.offsetHeight;
    setSizes((old) => (old.room === room && old.heights.join() === heights.join() ? old : { room, heights }));
  }, []);
  // After every render: what a block holds may have changed (library items, fonts).
  useLayoutEffect(measure);
  useEffect(() => { void document.fonts?.ready.then(measure); }, [measure]);

  const pages = packPages(blocks.map((_, i) => sizes.heights[i] ?? 0), blocks.map((b) => b.starts), sizes.room);
  return (
    <div ref={root} className="pp-pages">
      <div className="pp-room" aria-hidden="true" />
      {pages.map((page, i) => (
        <section key={i} className="print-page print-paper" data-print-part="sheet">
          <div className={page.framed ? 'pp-framed' : 'pp-unframed'}>
            {page.framed && <PrintArt first={i === 0} paper={paper} />}
            {page.blocks.map((at) => <div key={at} data-block={at} className="pp-block">{blocks[at]!.node}</div>)}
          </div>
        </section>
      ))}
    </div>
  );
}
