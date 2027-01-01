// Added for Mistwarden on 2027-01-01.
/**
 * The Sheet tab's wide columns (brief 88): the groups stay in one order and none is cut; they fill the columns one after the
 * other, the Skills alone (data-fills) go where they leave the longest column shortest. No group moves in the DOM (index.css places it in its column, this sets which and how far down), so focus and
 * opened rows stay. shortcut: CSS columns would do it without this, but WebKit loses positioned rows after the first one.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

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

/** Each group's column. Those in `fillers` go together to the place among the others where the longest column is the shortest; their own, if it is as good. */
export function columnsOf(heights: readonly number[], count: number, fillers: readonly number[] = []): number[] {
  const all = heights.map((_, i) => i);
  const rest = all.filter((i) => !fillers.includes(i));
  const orders = fillers.length ? [all, ...rest.map((_, at) => [...rest.slice(0, at + 1), ...fillers, ...rest.slice(at + 1)])] : [all];
  let best = { tallest: Infinity, columns: [] as number[] };
  for (const order of orders) {
    const starts = splitRuns(order.map((i) => heights[i]!), count);
    const columns: number[] = [];
    const sums: number[] = [];
    order.forEach((group, at) => {
      const column = starts.filter((start) => start <= at).length;
      columns[group] = column;
      sums[column] = (sums[column] ?? 0) + heights[group]!;
    });
    const tallest = Math.max(0, ...sums);
    if (tallest < best.tallest) best = { tallest, columns };
  }
  return best.columns;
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

/** The groups: dialogs and other things out of the flow left aside. */
const groupsOf = (grid: HTMLElement) => ([...grid.children] as HTMLElement[])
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
  const columns = columnsOf(groups.map(closedHeight), count, groups.flatMap((g, i) => (g.dataset.fills === undefined ? [] : [i])));
  groups.forEach((g, i) => {
    put(g, columns[i]!);
    g.toggleAttribute('data-column-start', columns.indexOf(columns[i]!) === i);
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
  /** What a hidden tab could not measure: done as it is shown again, before it is painted and its scroll position is put back. */
  const missed = useRef<(() => void) | undefined>(undefined);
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
      // In a hidden tab everything is 0 high: the layout stays as it was.
      missed.current = grid.clientWidth ? undefined : update;
      if (missed.current) return;
      const groups = groupsOf(grid);
      const now = `${grid.clientWidth},${groups.length}`;
      // Nothing goes to another column while a row stands open, once the list of actions was opened or shut by hand (data-toggled), or is on its way: its margins still move when its content is gone.
      const moving = grid.getAnimations?.({ subtree: true }).some((a) => 'transitionProperty' in a && a.playState === 'running') ?? false;
      if (moving) later();
      if (now !== shape || groups.some((g) => g.dataset.column === undefined) || (!moving && !grid.querySelector('[data-open], [data-toggled]') && measure(groups) !== heights)) {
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
      missed.current = undefined;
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
  useLayoutEffect(() => missed.current?.());
}
