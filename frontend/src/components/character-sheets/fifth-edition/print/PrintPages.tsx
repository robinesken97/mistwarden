// Added for Mistwarden on 2026-12-25.
/**
 * The sheet's pages, with the artwork or without: WebKit repeats nothing on the pages a long box runs over (no fixed element,
 * table head or cloned border), so the pages are made here, each of a known
 * height, from the blocks' measured heights (utils/printSpells packPages).
 * A block taller than a page flows on unframed pages, so no frame is ever cut.
 * A level of spell cards is a `Deck`: each card is measured at every width it
 * can take, and the rows are chosen from those heights (utils/printSpells
 * deckRows), so a card's size never depends on where it lands.
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CARD_WIDTHS, columnLists, deckRows, packPages, type CardWidth, type PaperSize } from '@/utils/printSpells';
import { PrintArt } from './PrintArt';
import { evenSymbols } from './PrintSymbol';

/** Cards that stand in rows: `head` over the first row, `again` over the rows a next page takes, a card drawn at a width. */
export type Deck = { head: ReactNode; again: ReactNode; cards: ReadonlyArray<(width: CardWidth) => ReactNode> };
/** Lists under each other, each in two columns over the full width (utils/printSpells columnLists); `tail` under the last row of all. */
export type ColumnsBlock = { lists: ReadonlyArray<{ head: ReactNode; again: ReactNode; items: readonly ReactNode[] }>; tail: ReactNode };
/** An empty row to write in, as often as it fits on the page after what stands before and behind it. */
export type Fill = { fill: ReactNode };
/** A head alone, which never opens a page. */
export type Bare = { bare: ReactNode };
export type PrintBlock = ReactNode | Deck | Bare | ColumnsBlock | Fill;
export type Section<B = PrintBlock> = { blocks: B[]; heads: Map<B, ReactNode> };

const isDeck = (block: PrintBlock): block is Deck => !!block && typeof block === 'object' && 'cards' in block;
const isBare = (block: PrintBlock): block is Bare => !!block && typeof block === 'object' && 'bare' in block;
const isFill = (block: PrintBlock): block is Fill => !!block && typeof block === 'object' && 'fill' in block;
const isColumns = (block: PrintBlock): block is ColumnsBlock => !!block && typeof block === 'object' && 'lists' in block;
const half = (left: readonly ReactNode[], right: readonly ReactNode[]) => <div className="pp-columns"><ul className="pp-feats">{left}</ul><ul className="pp-feats">{right}</ul></div>;
/** The space under a row of cards (styles/print.css .pp-card-row), in px, rounded up. */
const ROW_GAP = 12;

/**
 * A group as blocks of one row each, so that it runs on a next page between two rows: its head stays with `keep` rows (two; one of tall ones),
 * and stands again, "continued", over the rows a next page takes. `columns`: a table's column heads, under both.
 * `lead`: what stands over the column heads, once. `listed`: how many rows are the table's; the ones after it run on without the column heads.
 */
export function section(key: string, title: ReactNode, rows: readonly ReactNode[], columns?: ReactNode, keep = 2, { lead, listed }: { lead?: ReactNode; listed?: number } = {}): Section<ReactNode> {
  const kept = rows.filter(Boolean);
  if (kept.length === 0) return { blocks: [], heads: new Map() };
  const head = (continued: boolean, cols = true) => (
    <>
      <h2 className="pp-h print-heading">{continued ? <span>{title} <span className="pp-muted pp-small">continued</span></span> : title}</h2>
      {!continued && lead}
      {cols && columns}
    </>
  );
  const blocks: ReactNode[] = [
    <div key={key} className="print-keep pp-flowroot">{head(false)}{kept.slice(0, keep)}</div>,
    ...kept.slice(keep).map((row, i) => <Fragment key={`${key}-${i}`}>{row}</Fragment>),
  ];
  const [again, after] = [head(true), head(true, false)];
  return { blocks, heads: new Map(blocks.slice(1).map((block, i) => [block, listed !== undefined && keep + i >= listed ? after : again])) };
}

export const joinSections = <B,>(sections: ReadonlyArray<Section<B>>): Section<B> => ({
  blocks: sections.flatMap((s) => s.blocks),
  heads: new Map(sections.flatMap((s) => [...s.heads])),
});

/**
 * `offFirst`: a block that never stands on the first page (the spells' part); `part` names the pages.
 * `groups`: each starts a new page; its blocks are never split. False and empty blocks are left out.
 * `heads`: what stands over a block when the page before is full and it opens the next (`section` makes them).
 * `probe`: laid out unseen at a page's width, for a caller that measures (PrintFeatures useBeside).
 */
export function PrintPages({ groups, art, paper, heads, probe, offFirst, part = 'sheet' }: { groups: PrintBlock[][]; art: boolean; paper: PaperSize; heads?: ReadonlyMap<PrintBlock, ReactNode>; probe?: ReactNode; offFirst?: PrintBlock; part?: 'sheet' | 'spells' }) {
  const root = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ room: number; of: Record<string, number> }>({ room: 0, of: {} });
  const blocks = groups.map((group) => group.filter(Boolean)).flatMap((group) => group.map((node, i) => ({ node, starts: i === 0, head: heads?.get(node) })));

  const measure = useCallback(() => {
    if (root.current) evenSymbols(root.current);
    const room = root.current?.querySelector<HTMLElement>('.pp-room')?.offsetHeight ?? 0;
    const of: Record<string, number> = {};
    for (const node of root.current?.querySelectorAll<HTMLElement>('[data-measure]') ?? []) of[node.dataset.measure!] = node.offsetHeight;
    setSizes((old) => (old.room === room && JSON.stringify(old.of) === JSON.stringify(of) ? old : { room, of }));
  }, []);
  // After every render: what a block holds may have changed (library items, fonts).
  useLayoutEffect(measure);
  useEffect(() => { void document.fonts?.ready.then(measure); }, [measure]);

  const { room, of } = sizes;
  const size = (name: string) => of[name] ?? 0;
  // What goes onto the pages: a block as it is, a deck as its rows. A row's height comes from its cards, never from where it stands.
  type Piece = { at: string; node: ReactNode; height: number; starts: boolean; lead: number; offFirst: boolean; bare: boolean; again: ReactNode };
  const pieces: Piece[] = [];
  const pack = () => packPages(pieces.map((p) => p.height), pieces.map((p) => p.starts), room, pieces.map((p) => p.lead), pieces.map((p) => p.offFirst), pieces.map((p) => p.bare));
  blocks.forEach(({ node, starts, head }, at) => {
    const off = !!offFirst && node === offFirst;
    // What the last page so far holds.
    const soFar = () => {
      const pages = pack();
      const used = (pages[pages.length - 1]?.blocks ?? []).reduce((sum, i, n) => sum + pieces[i]!.height + (n === 0 && !pieces[i]!.starts ? pieces[i]!.lead : 0), 0);
      return { pages: pages.length, used };
    };
    if (isColumns(node)) {
      const lists = node.lists.map((list, l) => ({ heights: list.items.map((_, i) => size(`item-${at}-${l}-${i}`)), head: size(`head-${at}-${l}`), again: size(`again-${at}-${l}`) }));
      const before = soFar();
      const chunks = columnLists(lists, { used: before.used, room, tail: size(`tail-${at}`), firstPage: before.pages <= 1 });
      chunks.forEach((c, n) => {
        const list = node.lists[c.list]!;
        pieces.push({
          at: `list-${at}-${n}`, height: c.height, starts: (starts && n === 0) || c.breaks, lead: 0, offFirst: false, bare: false, again: undefined,
          node: (
            <div className="print-keep pp-flowroot">
              {c.from ? list.again : list.head}
              {half(list.items.slice(c.from, c.cut), list.items.slice(c.cut, c.to))}
              {n === chunks.length - 1 && node.tail}
            </div>
          ),
        });
      });
      return;
    }
    if (isFill(node)) {
      const height = size(`fill-${at}`);
      // What follows in its group keeps its place under the rows.
      let behind = 0;
      for (let j = at + 1; j < blocks.length && !blocks[j]!.starts; j++) behind += size(`block-${j}`);
      const left = room - soFar().used;
      const count = height ? Math.max(0, Math.floor((left - (behind <= left ? behind : 0)) / height)) : 0;
      for (let n = 0; n < count; n++) pieces.push({ at: `filled-${at}-${n}`, node: node.fill, height, starts: false, lead: 0, offFirst: false, bare: false, again: head });
      return;
    }
    if (!isDeck(node)) {
      pieces.push({ at: `block-${at}`, node: isBare(node) ? node.bare : node, height: size(`block-${at}`), starts, lead: size(`lead-${at}`), offFirst: off, bare: isBare(node), again: head });
      return;
    }
    const before = soFar();
    const used = off && before.pages === 1 ? room : before.used;
    const cards = node.cards.map((_, c) => Object.fromEntries(CARD_WIDTHS.map((w) => [w, size(`card-${at}-${c}-${w}`)])));
    const headHeight = size(`head-${at}`);
    deckRows(cards, { used, room, head: headHeight, again: size(`again-${at}`), gap: ROW_GAP }).forEach((row, r) => {
      const height = row.height + ROW_GAP + (r === 0 ? headHeight : 0);
      pieces.push({
        at: `row-${at}-${r}`, height, starts: false, lead: r === 0 ? size(`lead-${at}`) : size(`again-${at}`), offFirst: off && r === 0, bare: false, again: r === 0 ? head : node.again,
        node: (
          <>
            {r === 0 && node.head}
            {/* A card higher than a page stands loose, so that it can break between two lines. */}
            <div className={room && height > room ? 'pp-card-row' : 'pp-card-row print-keep'}>{row.cards.map((c, i) => <Fragment key={c}>{node.cards[c]!(row.widths[i]!)}</Fragment>)}</div>
          </>
        ),
      });
    });
  });
  const pages = pack();
  // What the blocks of a page leave free at its foot, for the art to stand in; unmeasured, the whole tower.
  const free = (at: number[]) => (room ? room - at.reduce((sum, i) => sum + pieces[i]!.height, 0) : undefined);
  const measured = (name: string, node: ReactNode, className = 'pp-block') => <div key={name} className={className} data-measure={name}>{node}</div>;
  return (
    <div ref={root} className="pp-pages">
      <div className="pp-room" aria-hidden="true" />
      <div className="pp-framed pp-lead-room" aria-hidden="true">
        {room > 0 && blocks.map(({ node, head }, at) => (isColumns(node) ? (
          <Fragment key={at}>
            {node.lists.map((list, l) => (
              <Fragment key={l}>
                {measured(`head-${at}-${l}`, list.head)}
                {measured(`again-${at}-${l}`, list.again)}
                {list.items.map((item, i) => measured(`item-${at}-${l}-${i}`, half([item], [])))}
              </Fragment>
            ))}
            {measured(`tail-${at}`, node.tail)}
          </Fragment>
        ) : isDeck(node) ? (
          <Fragment key={at}>
            {head && measured(`lead-${at}`, head)}
            {measured(`head-${at}`, node.head)}
            {measured(`again-${at}`, node.again)}
            {node.cards.flatMap((card, c) => CARD_WIDTHS.map((w) => measured(`card-${at}-${c}-${w}`, card(w), 'pp-card-row pp-card-probe')))}
          </Fragment>
        ) : isFill(node) ? measured(`fill-${at}`, node.fill) : head && measured(`lead-${at}`, head)))}
        {room > 0 && probe}
      </div>
      {pages.map((page, i) => (
        <section key={i} className="print-page print-paper" data-print-part={part}>
          <div className={page.framed ? 'pp-framed' : 'pp-unframed'}>
            {art && page.framed && <PrintArt first={i === 0} paper={paper} free={free(page.blocks)} />}
            {!pieces[page.blocks[0]!]!.starts && pieces[page.blocks[0]!]!.again}
            {page.blocks.map((n) => {
              const piece = pieces[n]!;
              // Only a block is measured where it stands.
              return <div key={piece.at} data-measure={piece.at.startsWith('block-') ? piece.at : undefined} className="pp-block">{piece.node}</div>;
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
