// Added for Mistwarden on 2027-01-01.
/**
 * The Sheet tab's wide columns (brief 88): the groups stay in one order and none is cut; they fill the columns one after the
 * other. No group moves in the DOM (index.css places it in its column, this sets which and how far down), so focus and
 * opened rows stay. shortcut: CSS columns would do it without this, but WebKit loses positioned rows after the first one.
 */
import { useLayoutEffect, type RefObject } from 'react';

/** Cuts `heights` into `count` runs, in order, so that the tallest is as low as it can be and the others as even: where each further run starts. */
export function splitRuns(heights: readonly number[], count: number): number[] {
  let best = { tallest: Infinity, spread: Infinity, starts: [] as number[] };
  const cut = (from: number, left: number, starts: number[], tallest: number, spread: number) => {
    const sum = (to: number) => heights.slice(from, to).reduce((a, b) => a + b, 0);
    if (left === 1) {
      const last = sum(heights.length);
      const found = { tallest: Math.max(tallest, last), spread: spread + last * last, starts };
      if (found.tallest < best.tallest || (found.tallest === best.tallest && found.spread < best.spread)) best = found;
      return;
    }
    for (let to = from + 1; to <= heights.length - left + 1; to++) cut(to, left - 1, [...starts, to], Math.max(tallest, sum(to)), spread + sum(to) ** 2);
  };
  cut(0, Math.max(1, Math.min(count, heights.length)), [], 0, 0);
  return best.starts;
}

/**
 * A group's height with what is opened in it left out (opening a row moves no group to another column), and with the same
 * air over every head: a head's own margin goes by what stands before it and would tip a close split.
 */
const closedHeight = (group: HTMLElement) => {
  const head = group.querySelector('.group-head');
  return group.getBoundingClientRect().height - (head ? parseFloat(getComputedStyle(head).marginTop) - 16 : 0)
    - [...group.querySelectorAll<HTMLElement>('[data-unfold]')].filter((u) => !u.parentElement!.closest('[data-unfold]')).reduce((sum, u) => sum + u.offsetHeight, 0);
};

/** The groups: what stands in the boxes, dialogs and other things out of the flow left aside. */
const groupsOf = (grid: HTMLElement) => [...grid.querySelectorAll<HTMLElement>(':scope > [data-sheet-col] > *')]
  .filter((g) => g.dataset.column !== undefined || !['absolute', 'fixed'].includes(getComputedStyle(g).position));

const put = (group: HTMLElement, column: number) => {
  group.dataset.column = String(column);
  group.style.setProperty('--column', String(column));
};

/** Gives every group its column, by height. */
function assign(groups: HTMLElement[], count: number) {
  // At the column's width first, so that the heights are the ones it will have.
  groups.forEach((g) => { if (g.dataset.column === undefined) put(g, 0); });
  // Without the last columns' starts, whose heads stand otherwise: the same content gives the same columns.
  groups.forEach((g) => g.removeAttribute('data-column-start'));
  const starts = splitRuns(groups.map(closedHeight), count);
  groups.forEach((g, i) => {
    put(g, starts.filter((start) => start <= i).length);
    g.toggleAttribute('data-column-start', starts.includes(i));
  });
}

/** Stacks each column's groups and makes the box around them as high as the longest. */
function stack(grid: HTMLElement, groups: HTMLElement[]) {
  const heights: number[] = [];
  for (const g of groups) {
    const column = Number(g.dataset.column);
    g.style.top = `${heights[column] ?? 0}px`;
    heights[column] = (heights[column] ?? 0) + g.getBoundingClientRect().height;
  }
  grid.style.height = `${Math.max(0, ...heights.filter(Boolean))}px`;
}

/** Lays the groups into `count` columns (0: none): anew where the width, a group or its rows change, restacked as one grows. */
export function useColumns(ref: RefObject<HTMLElement | null>, count: number) {
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || !count) return;
    let shape = '';
    let heights = '';
    const measure = (groups: HTMLElement[]) => groups.map((g) => Math.round(closedHeight(g))).join();
    // A frame later: the box's own height changes with the stack, which an observer may not do to itself in one round.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update());
    };
    const size = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(later);
    const update = () => {
      const groups = groupsOf(grid);
      const now = `${grid.clientWidth},${groups.length}`;
      // Nothing goes to another column while a row stands open, or is on its way: its margins still move when its content is gone.
      const moving = grid.getAnimations?.({ subtree: true }).some((a) => 'transitionProperty' in a && a.playState === 'running') ?? false;
      if (moving) later();
      if (now !== shape || (!moving && !grid.querySelector('[data-open]') && measure(groups) !== heights)) {
        shape = now;
        assign(groups, count);
        heights = measure(groups);
        groups.forEach((g) => size?.observe(g));
      }
      stack(grid, groups);
    };
    size?.observe(grid);
    update();
    const rows = new MutationObserver(update);
    rows.observe(grid, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      rows.disconnect();
      size?.disconnect();
      grid.style.height = '';
      groupsOf(grid).forEach((g) => {
        delete g.dataset.column;
        g.removeAttribute('data-column-start');
        g.style.top = '';
        g.style.removeProperty('--column');
      });
    };
  }, [ref, count]);
}
