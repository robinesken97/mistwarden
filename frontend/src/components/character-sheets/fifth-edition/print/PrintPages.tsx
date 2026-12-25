// Added for Mistwarden on 2026-12-25.
/**
 * The sheet's pages. Plain: each group flows from a new page. With artwork:
 * WebKit repeats nothing on the pages a long box runs over (no fixed element,
 * table head or cloned border), so the pages are made here, each of a known
 * height, from the blocks' measured heights (utils/printSpells packPages).
 * A block taller than a page flows on unframed pages, so no frame is ever cut.
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { packPages, type PaperSize } from '@/utils/printSpells';
import { PrintArt } from './PrintArt';

export type Section = { blocks: ReactNode[]; heads: Map<ReactNode, ReactNode> };

/**
 * A group as blocks of one row each, so that it runs on a next page between two rows: its head stays with `keep` rows (two; one of tall ones),
 * and stands again, "continued", over the rows a next page takes. `columns`: a table's column heads, under both.
 */
export function section(key: string, title: ReactNode, rows: readonly ReactNode[], columns?: ReactNode, keep = 2): Section {
  const kept = rows.filter(Boolean);
  if (kept.length === 0) return { blocks: [], heads: new Map() };
  const head = (continued: boolean) => (
    <>
      <h2 className="pp-h print-heading">{continued ? <span>{title} <span className="pp-muted pp-small">continued</span></span> : title}</h2>
      {columns}
    </>
  );
  const blocks: ReactNode[] = [
    <div key={key} className="print-keep pp-flowroot">{head(false)}{kept.slice(0, keep)}</div>,
    ...kept.slice(keep).map((row, i) => <Fragment key={`${key}-${i}`}>{row}</Fragment>),
  ];
  const again = head(true);
  return { blocks, heads: new Map(blocks.slice(1).map((block) => [block, again])) };
}

export const joinSections = (sections: readonly Section[]): Section => ({
  blocks: sections.flatMap((s) => s.blocks),
  heads: new Map(sections.flatMap((s) => [...s.heads])),
});

/**
 * `offFirst`: a block that never stands on the first page (the spells' part); `part` names the pages.
 * `groups`: each starts a new page; its blocks are never split. False and empty blocks are left out.
 * `heads`: what stands over a block when the page before is full and it opens the next (`section` makes them).
 * `probe`: laid out unseen at a page's width, for a caller that measures (PrintFeatures usePageOne).
 */
export function PrintPages({ groups, art, paper, heads, probe, offFirst, part = 'sheet' }: { groups: ReactNode[][]; art: boolean; paper: PaperSize; heads?: ReadonlyMap<ReactNode, ReactNode>; probe?: ReactNode; offFirst?: ReactNode; part?: 'sheet' | 'spells' }) {
  const kept = groups.map((blocks) => blocks.filter(Boolean)).filter((blocks) => blocks.length > 0);
  if (!art) return kept.map((blocks, i) => <section key={i} className="print-page print-paper" data-print-part={part}>{blocks}</section>);
  return <FramedPages groups={kept} paper={paper} heads={heads} probe={probe} offFirst={offFirst} part={part} />;
}

function FramedPages({ groups, paper, heads, probe, offFirst, part }: { groups: ReactNode[][]; paper: PaperSize; heads?: ReadonlyMap<ReactNode, ReactNode>; probe?: ReactNode; offFirst?: ReactNode; part: 'sheet' | 'spells' }) {
  const root = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ room: number; leads: number[]; heights: number[] }>({ room: 0, leads: [], heights: [] });
  const blocks = groups.flatMap((group) => group.map((node, i) => ({ node, starts: i === 0, head: heads?.get(node) })));

  const measure = useCallback(() => {
    const room = root.current?.querySelector<HTMLElement>('.pp-room')?.offsetHeight ?? 0;
    const leads: number[] = [];
    for (const lead of root.current?.querySelectorAll<HTMLElement>('[data-lead]') ?? []) leads[Number(lead.dataset.lead)] = lead.offsetHeight;
    const found = [...(root.current?.querySelectorAll<HTMLElement>('[data-block]') ?? [])];
    const heights: number[] = [];
    for (const block of found) heights[Number(block.dataset.block)] = block.offsetHeight;
    setSizes((old) => (old.room === room && old.leads.join() === leads.join() && old.heights.join() === heights.join() ? old : { room, leads, heights }));
  }, []);
  // After every render: what a block holds may have changed (library items, fonts).
  useLayoutEffect(measure);
  useEffect(() => { void document.fonts?.ready.then(measure); }, [measure]);

  const pages = packPages(blocks.map((_, i) => sizes.heights[i] ?? 0), blocks.map((b) => b.starts), sizes.room, blocks.map((_, i) => sizes.leads[i] ?? 0), blocks.map((b) => !!offFirst && b.node === offFirst));
  // What the blocks of a page leave free at its foot, for the art to stand in; unmeasured, the whole tower.
  const free = (at: number[]) => (sizes.room ? sizes.room - at.reduce((sum, i) => sum + (sizes.heights[i] ?? 0), 0) : undefined);
  return (
    <div ref={root} className="pp-pages">
      <div className="pp-room" aria-hidden="true" />
      <div className="pp-framed pp-lead-room" aria-hidden="true">
        {sizes.room > 0 && blocks.map((b, i) => b.head && <div key={i} className="pp-block" data-lead={i}>{b.head}</div>)}
        {probe}
      </div>
      {pages.map((page, i) => (
        <section key={i} className="print-page print-paper" data-print-part={part}>
          <div className={page.framed ? 'pp-framed' : 'pp-unframed'}>
            {page.framed && <PrintArt first={i === 0} paper={paper} free={free(page.blocks)} />}
            {!blocks[page.blocks[0]!]!.starts && blocks[page.blocks[0]!]!.head}
            {page.blocks.map((at) => <div key={at} data-block={at} className="pp-block">{blocks[at]!.node}</div>)}
          </div>
        </section>
      ))}
    </div>
  );
}
