// Added for Mistwarden on 2026-12-26.
/**
 * A text of the paper over its whole width, or in two columns that end level
 * (WebKit prints no CSS columns). The text is set once unseen at a column's
 * width, the browser's own lines are read there and the two columns are cut
 * out of it at one of them. A list or a table is never cut.
 */

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import Markdown from '@/components/common/Markdown';
import { levelCut, wordStart } from '@/utils/printSpells';
import { atFullSize } from './PrintSymbol';
import type { RuleFigures } from '@/utils/ruleTerms';

/** Up to as many lines a text stays over the whole width. */
const ONE_COLUMN_LINES = 8;

type Line = { top: number; bottom: number; para: Element; atom: boolean; start: [Node, number] | null };

function linesOf(src: HTMLElement): Line[] {
  const lines: Line[] = [];
  const range = document.createRange();
  if (typeof range.getClientRects !== 'function') return lines;
  const walker = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const inside = node.parentElement!;
    const whole = inside.closest('ul, ol, table');
    const atom = !!whole && src.contains(whole);
    let para: Element = atom ? whole : inside;
    while (!atom && para !== src && getComputedStyle(para).display.startsWith('inline')) para = para.parentElement!;
    for (const word of node.textContent!.matchAll(/\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      rects.forEach((r, n) => {
        const line = lines[lines.length - 1];
        if (line && (r.top + r.bottom) / 2 < line.bottom) line.bottom = Math.max(line.bottom, r.bottom);
        // A word broken over two lines starts no line a column could start with.
        else lines.push({ top: r.top, bottom: r.bottom, para, atom, start: n === 0 ? wordStart(node!, word.index, para) : null });
      });
    }
  }
  return lines;
}

/** The columns' text from `lines[at]` on may stand at the top of the second one: between two blocks, or two lines into a paragraph with two to go. */
const cuttable = (lines: Line[], at: number) => {
  const [before, here] = [lines[at - 1]!, lines[at]!];
  if (!here.start) return false;
  if (before.para !== here.para) return true;
  return !here.atom && lines[at - 2]?.para === here.para && lines[at + 1]?.para === here.para;
};

/** The part of the source between two places, without the empty shells a cut leaves. */
function part(from: [Node, number], to: [Node, number]): HTMLElement {
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(...to);
  const column = document.createElement('div');
  column.append(range.cloneContents());
  for (const element of [...column.querySelectorAll('p, strong, em, ul, ol')].reverse()) {
    if (!element.textContent!.trim() && !element.querySelector('svg, img')) element.remove();
  }
  return column;
}

/** The columns of every text at once: each step reads all of them, then writes. Text by text, each one laid the whole document out anew. */
function lay(roots: HTMLElement[]) {
  const parts = roots.map((root) => ({ root, src: root.firstElementChild!.firstElementChild as HTMLElement, columns: root.lastElementChild! }));
  for (const { root, columns } of parts) {
    delete root.dataset.split;
    columns.replaceChildren();
  }
  // Read off the node: the pass after the fonts load keeps the first render's closure.
  const split = parts.filter(({ root, src }) => root.dataset.always !== undefined || linesOf(src).length > ONE_COLUMN_LINES);
  for (const { src } of split) src.style.width = 'calc(50% - 2mm)';
  const cut = split.map(({ root, src, columns }) => ({ root, src, columns, lines: linesOf(src) }));
  for (const { root, src, columns, lines } of cut) {
    const pitch = Math.min(...lines.slice(1).map((line, i) => line.top - lines[i]!.top).filter((step) => step > 0));
    const cuts = lines.flatMap((line, at) => (at > 0 && cuttable(lines, at)
      ? [{ at, left: lines[at - 1]!.bottom - lines[0]!.top, right: lines[lines.length - 1]!.bottom - line.top }]
      : []));
    const best = cuts[levelCut(cuts, pitch)];
    // Where a list or a table keeps them from ending level, the text stays whole.
    // Counted in lines: the air between two paragraphs makes no column a line longer.
    if (best && Math.abs(lines.length - 2 * best.at) <= 1) {
      const start = lines[best.at]!.start!;
      const first = part([src, 0], start);
      // Not where the paragraph has line breaks of its own: each of its short lines would be stretched.
      if (lines[best.at - 1]!.para === lines[best.at]!.para && !first.lastElementChild?.querySelector('br')) first.dataset.goesOn = '';
      columns.append(first, part(start, [src, src.childNodes.length]));
      root.dataset.split = '';
    }
    src.style.width = '';
  }
}

/** The texts drawn since the last pass, each with what it was laid out from. */
const waiting = new Map<HTMLElement, { current: string }>();

/** Lays out the texts that wait: called by whoever measures a page, else once everything drawn in one go is there. */
export function layFlows(): void {
  const texts = [...waiting].filter(([root]) => root.isConnected);
  waiting.clear();
  if (texts.length === 0) return;
  atFullSize(texts[0]![0], () => {
    // Only where the text or its place changed: a page is drawn many times while it is measured.
    const now = texts.map(([root]) => {
      const src = root.firstElementChild!.firstElementChild as HTMLElement;
      return `${src.offsetWidth} ${src.offsetHeight} ${root.dataset.always} ${src.innerHTML}`;
    });
    const changed = texts.filter(([, laid], i) => laid.current !== now[i]);
    texts.forEach(([, laid], i) => { laid.current = now[i]!; });
    lay(changed.map(([root]) => root));
  });
}

/** A paragraph that alone would come near a page, cut at sentence ends so that two pieces fill one; one with a table stays whole. */
const paragraphs = (part: string): string[] => (part.length <= 5000 || /^\s*\|/m.test(part) ? [part]
  : (part.match(/[\s\S]+?(?:[.!?]["')\]]*\s+|$)/g) ?? [part]).reduce<string[]>((done, sentence) => {
    const last = done[done.length - 1];
    if (last !== undefined && last.length + sentence.length < 2200) done[done.length - 1] = last + sentence;
    else done.push(sentence);
    return done;
  }, []).map((piece) => piece.trim()));

/** Whole paragraphs gathered up to `most` characters each; 2500 is about a third of a page. */
export function chunks(text: string, most = 2500): string[] {
  return text.trim().split(/\n{2,}/).reduce<string[]>((done, paragraph) => {
    paragraphs(paragraph).forEach((part, i) => {
      const last = done[done.length - 1];
      // The pieces of one paragraph stay apart: joined, they would read as two paragraphs.
      if (i === 0 && last !== undefined && last.length + part.length < most) done[done.length - 1] = `${last}\n\n${part}`;
      else done.push(part);
    });
    return done;
  }, []);
}

/** `lead`: what stands before the first words, on their line. `always`: two columns however short. `terms`, `figures`: a rule text (common/Markdown). */
export function Flow({ text, lead, always = false, terms, figures }: { text: string; lead?: ReactNode; always?: boolean; terms?: boolean; figures?: RuleFigures }) {
  const root = useRef<HTMLDivElement>(null);
  const laid = useRef('');
  const again = () => {
    if (!root.current) return;
    if (waiting.size === 0) queueMicrotask(layFlows);
    waiting.set(root.current, laid);
  };
  useLayoutEffect(again);
  useEffect(() => {
    void document.fonts?.ready.then(() => {
      laid.current = '';
      again();
    });
  }, []);
  return (
    <div ref={root} className="pp-flow" data-always={always || undefined}>
      <div className="pp-flow-src"><div>{lead}<Markdown terms={terms} figures={figures}>{text}</Markdown></div></div>
      <div className="pp-flow-cols" />
    </div>
  );
}
