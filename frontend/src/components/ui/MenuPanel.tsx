// Added for Mistwarden on 2026-12-13.
// ============================================
// MenuPanel: the app's one open menu (Robin 13.12., mock B in
// .claude/mock-selectcmp, `.xmenu`/`.xmi`), used by Select. A rounded panel (radius 12, card surface, 1 px line,
// shadow, 6 px inside) 8 px under its trigger, at least as wide as it, at
// most 20 rem (or the trigger), never past the panel it sits in or the screen
// less 16 px a side, long names wrapping (balanced); rows of 32 px (44 on a touch screen),
// 12 px in from the sides, radius 8, the row under the pointer or the keys and
// the chosen one filled, a check in the brand colour at the right of the
// chosen one, a long name wrapping inside its row. No heading and no lines;
// group names are muted labels. It scrolls inside past 20 rem, flips above
// the trigger where there is no room below, and is drawn on <body>
// (FloatingLayer), so a dialog or a scroll box never clips it.
//
// A press inside it reaches nothing below it (not a dialog's or a menu's
// "press outside"), and keeps the focus where it was.
// ============================================

import { forwardRef, Fragment, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { SearchBox } from '@/components/ui/SearchBox';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { MAX_REM, placeByAnchor } from '@/components/ui/anchorPanel';

import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import { useScrollMore, type ScrollMore } from '@/components/ui/ScrollCue';

/** A tight menu (the saved rolls) carries a name and a formula in one line: wider than the others. */
const TIGHT_MAX_REM = 32;

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A lone mixed-case word beside a dot sits on its x-height band (ui rules), its centre on the dot's. */
const EX = '[text-box:trim-both_ex_alphabetic]';

export interface MenuItem {
  label: string;
  selected: boolean;
  disabled?: boolean;
  /** A group label shown above this row (an optgroup's). */
  group?: string;
  /** A colour for the row's dot (a rarity's); a menu with any dot gives every row the dot column. */
  color?: string;
  /** A short muted word at the row's right, before the check (a book's tag). */
  hint?: string;
  /** In the hint's column instead of words: a symbol and its value, each row's centred in the column (a Select's optionValue). */
  value?: React.ReactNode;
  /** A symbol before the words (a damage type's). */
  icon?: React.ReactNode;
  /** A muted second line under the words: what this way does besides. */
  line?: string;
  /** Words the search field also finds, never drawn (a book's tag, when the row shows only its title). */
  match?: string;
  /** A row that stands for its whole group (the source filter's "2014 books"): drawn as the sub-header, under the group's hairline. */
  head?: boolean;
  /** The menu's last row when it does something instead of being a choice ("Add or edit rolls"): under a hairline, and kept whatever is searched. */
  action?: boolean;
  /** A hairline over this row: it starts another kind of choice (the saved rolls after the fixed one). */
  rule?: boolean;
}

export interface MenuPanelProps {
  id: string;
  anchor: React.RefObject<HTMLElement | null>;
  items: MenuItem[];
  /** The row the pointer or the keys are on. */
  active: number;
  onActive: (index: number) => void;
  onChoose: (index: number) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Several rows may be chosen (Select's `multiple`): only the row under the pointer or the keys is filled, a chosen row shows its check. */
  'aria-multiselectable'?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /**
   * Two columns (mock ride 10, the damage types): the rows side by side, 4 px inside the panel and 2 px between rows,
   * each its symbol, its words and, on the chosen one, the check at its right. No groups, dots or tags.
   */
  columns?: 2;
  /** A field or button of the menu's own under the rows (two columns only): an own weapon property. */
  footer?: React.ReactNode;
  /** A muted line under the rows (no hairline: ROWS allows none besides the row lines and group breaks): what the menu cannot say in its rows. One column only. */
  note?: string;
  /** Exactly as wide as its trigger, a whole list row (Select `row`): long names wrap, and no margin to the screen is kept where the row has none. */
  fit?: boolean;
  /** Opt-in looks under review (pilot page, /dev/pilot); left out, the menu is as above. */
  look?: MenuLook;
}

/**
 * The pilot's menu (ui-design-rules "Selects" and ROWS, Robin 14.12.): a group break as every list's (a hairline with 16 px of ink on both sides, then 12 px of ink from the sub-header to the first row's
 * words), a search field from 8 rows. Open values the rules do not give yet: the menu's width and the air around the
 * search field.
 */
export interface MenuLook {
  /** Groups as every list's: a hairline over the sub-header (GROUP_HEAD). */
  compact?: boolean;
  /** Drawn in the page's flow, not floating (a sample beside another). */
  inline?: boolean;
  /** Inline only: as wide as its words (up to MAX_REM), or as wide as the box it sits in (a menu under a whole filter bar). */
  width?: 'words' | 'wide';
  /**
   * A search field over the rows once there are 8 or more; the air above and beside it, from the frame's ink (open value).
   * The rows' highlights and the hairlines keep the panel's 6 px.
   */
  search?: { label: string; air: 12 | 16 };
  /** Two highlighted rows (hover beside the chosen one) 4 px apart: each highlight 2 px inside its row, the row's height unchanged. */
  apart?: boolean;
  /** Ink from a group's sub-header to its first row's words (follows the headings' gap, pilot H); left out, 12. */
  subGap?: 16;
  /** One inset (the source filter): the search field, the hairlines and the rows' highlights all 12 px inside the frame (the panel's padding). */
  inset?: 12;
  /** The menu's right edge on the trigger's (a filter at a row's right end), still kept inside the screen. */
  align?: 'end';
  /** The log's Saved menu (sketch leiste-neu): 240 px wide, 4 px inside, the hints 14 px, a rule 4 px from the rows. */
  tight?: boolean;
  /** The log's Send to menu (same sketch): 232 px wide, 4 px inside, each group's name in 14 px muted words under such a rule. */
  captions?: boolean;
}

/** The search field's air from the frame (the panel's 6 px padding pulled back). */
const SEARCH_AIR = { 12: '-mx-1.5 -mt-1.5 px-3 pt-3', 16: '-mx-1.5 -mt-1.5 px-4 pt-4' } as const;
/**
 * A compact group's head: the hairline (its border) 16 px of ink under the row above (a centred 32 px row carries
 * (2rem - 1cap) / 2 of air under its words, a 44 px row on a touch screen (2.75rem - 1cap) / 2) or under the search
 * field's frame, 16 px of ink to the sub-header (a box of exactly its capitals), then 12 (or subGap) to the first row's words.
 */
const GROUP_HEAD = 'col-span-full flex px-3';
const SUB_TO_ROW = {
  12: 'mb-[calc(var(--row-air)_-_(2rem_-_1cap)_/_2)] pointer-coarse:mb-[calc(var(--row-air)_-_(2.75rem_-_1cap)_/_2)]',
  16: 'mb-[calc(var(--grp-line)_-_(2rem_-_1cap)_/_2)] pointer-coarse:mb-[calc(var(--grp-line)_-_(2.75rem_-_1cap)_/_2)]',
} as const;
const GROUP_LINE = 'border-t border-(--row-rule) pt-(--grp-line)';
/** 'apart': a row's highlight 2 px inside it (a transparent border), so two highlighted rows stand 4 px apart; the row stays 32 (44) px. */
const APART = 'border-y-2 border-transparent bg-clip-padding';
/**
 * A menu with group heads, on a touch screen: a 44 px row's highlight 6 px inside it, so it starts under the head's words and
 * not on them; the row stays 44 and its corners 8.
 */
const UNDER_HEADS = 'pointer-coarse:border-y-6 pointer-coarse:border-transparent pointer-coarse:bg-clip-padding pointer-coarse:py-0 pointer-coarse:rounded-[8px_/_14px]';
const AFTER_ROW = 'mt-[calc(var(--grp-line)_-_(2rem_-_1cap)_/_2)] pointer-coarse:mt-[calc(var(--grp-line)_-_(2.75rem_-_1cap)_/_2)]';

/** A row right under the search field with more rows after it (the scene menu): its highlight 8 px from the field. With a line after it (the source filter's All sources) its words stand as far from the field as from that line (AFTER_ROW). */
const UNDER_SEARCH = 'mt-2';
/** The break over a `head` or an `action` row: the hairline 16 px of ink under the words above and 16 px over its own (its own air counts), so 12 from a 20 px symbol beside them. */
const ROW_BREAK = 'col-span-full border-t border-(--row-rule) mb-[calc(var(--grp-line)_-_(2rem_-_1cap)_/_2)] pointer-coarse:mb-[calc(var(--grp-line)_-_(2.75rem_-_1cap)_/_2)]';

/** The chosen row's check, 16 px. Its ink runs from 5 to 18 of the icon's 24: the drawing area moved by the half it is off, so its ink is centred on the words. */
const RowCheck = ({ className }: { className?: string }) => <Check aria-hidden="true" viewBox="0 -0.5 24 24" className={cn('size-4 shrink-0 text-brand-ink', className)} />;

/**
 * "There is more" on a floating menu: the surface fading in over the rows at a cut end. A mask on the panel (scrollFade) would fade its
 * own surface too, and the page behind would read through the last row. Laid over the panel from outside, so it stays put while the rows scroll.
 */
function MenuFade({ panel, more }: { panel: React.RefObject<HTMLDivElement | null>; more: ScrollMore }) {
  const start = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // useEffect, not layout: it must run (and subscribe) after the panel's own placeByAnchor, which moves what this follows.
  useEffect(() => {
    const place = () => {
      const r = panel.current?.getBoundingClientRect();
      if (!r) return;
      // Its place, not where its own movement (slideAway.ts) has it now.
      const top = parseFloat(panel.current!.style.top) || r.top;
      for (const [el, atEnd] of [[start.current, false], [end.current, true]] as const) {
        if (!el) continue;
        // Inside the panel's 1 px border.
        Object.assign(el.style, { left: `${r.left + 1}px`, width: `${r.width - 2}px`, top: atEnd ? `${top + r.height - 1 - el.offsetHeight}px` : `${top + 1}px` });
      }
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  });
  const fade = 'pointer-events-none fixed z-100 h-12 from-surface to-transparent';
  return (
    <>
      {(more === 'start' || more === 'both') && <div ref={start} aria-hidden="true" data-menu-fade="start" className={cn(fade, 'rounded-t-[11px] bg-linear-to-b')} />}
      {(more === 'end' || more === 'both') && <div ref={end} aria-hidden="true" data-menu-fade="end" className={cn(fade, 'rounded-b-[11px] bg-linear-to-t')} />}
    </>
  );
}

export const MenuPanel = forwardRef<HTMLDivElement, MenuPanelProps>(function MenuPanel(
  { id, anchor, items, active, onActive, onChoose, onKeyDown, columns, footer, note, fit, look, ...label },
  ref
) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Cut under a whole row the menu looks complete: a fade says there is more.
  const { ref: scrollRef, more } = useScrollMore(panelRef, 'y');
  useImperativeHandle(ref, () => panelRef.current as HTMLDivElement);
  const [query, setQuery] = useState('');
  const inline = look?.inline === true;
  const end = look?.align === 'end';
  // An end-aligned menu is placed again when the search narrows it (null: never, any other menu).
  const endQuery = end ? query : null;

  // Under the trigger, at least as wide, flipped above where there is no room, on the screen.
  useLayoutEffect(() => {
    if (inline) return undefined;
    const place = () => {
      if (anchor.current && panelRef.current) placeByAnchor(anchor.current, panelRef.current, { fit, end, max: look?.tight ? TIGHT_MAX_REM : undefined });
    };
    place();
    // The page scrolling moves the trigger; the panel's own scrolling does not.
    const onScroll = (e: Event) => { if (e.target !== panelRef.current) place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [anchor, items, inline, fit, end, endQuery, look?.tight]);

  // The row the keys are on stays in view.
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, id]);

  if (columns === 2) {
    return (
      <FloatingLayer>
        <div
          ref={scrollRef}
          id={id}
          role="listbox"
          data-select-menu=""
          {...label}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); // the focus stays on the trigger (not a footer's field)
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          className={cn('fixed left-0 top-0 z-100 grid scroll-py-12 grid-cols-2 content-start gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-float-edge bg-surface p-1 text-base text-ink shadow-[0_12px_32px_rgba(0,0,0,.45)]')}
        >
          {items.map((it, i) => (
            <div
              key={i}
              id={`${id}-${i}`}
              role="option"
              aria-selected={it.selected}
              aria-disabled={it.disabled || undefined}
              onPointerMove={() => !it.disabled && i !== active && onActive(i)}
              onClick={() => !it.disabled && onChoose(i)}
              className={cn(
                'flex min-h-8 pointer-coarse:min-h-11 min-w-0 cursor-pointer select-none items-center gap-2 rounded-md px-3 py-1.5 outline-none',
                (i === active || it.selected) && 'bg-fill',
                it.disabled && 'cursor-not-allowed opacity-50'
              )}
            >
              {it.icon}
              {/* A name too long for its column wraps and makes the row taller, never runs over the check. */}
              <span className={cn(CAP, 'min-w-0 [overflow-wrap:anywhere]')}>{it.label}</span>
              {it.selected && <RowCheck className="ml-auto" />}
            </div>
          ))}
          {footer && <div className="col-span-full">{footer}</div>}
        </div>
        <MenuFade panel={panelRef} more={more} />
      </FloatingLayer>
    );
  }

  const dots = items.some((it) => it.color);
  const hints = items.some((it) => it.hint || it.value);
  // A menu no row of which is checked while it is open (one choice closes it) keeps no column for the check: its values end at the rows' inset.
  const checks = !!label['aria-multiselectable'] || items.some((it) => it.selected);
  const compact = look?.compact === true;
  const search = look?.search && items.filter((it) => !it.action).length >= 8 ? look.search : undefined;
  const q = query.trim().toLowerCase();
  const matches = (it: MenuItem) => !q || it.label.toLowerCase().includes(q) || !!it.match?.toLowerCase().includes(q);
  /** A head stays while the search leaves any row of its group (the rows up to the next head or the action), an action always. */
  const shown = (it: MenuItem, i: number) => {
    if (!it.head) return !!it.action || matches(it);
    const next = items.findIndex((other, j) => j > i && (other.head || other.action));
    return items.slice(i + 1, next < 0 ? undefined : next).some(matches);
  };
  // The search field's own keys: the arrows move over the rows it leaves, Enter chooses the one they are on.
  const onSearchKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step && e.key !== 'Enter') return;
    e.preventDefault();
    const open = items.flatMap((it, i) => (shown(it, i) && !it.disabled ? [i] : []));
    const at = open.indexOf(active);
    if (!step) { if (at >= 0) onChoose(active); return; }
    const to = at < 0 ? (step > 0 ? 0 : open.length - 1) : Math.min(Math.max(at + step, 0), open.length - 1);
    if (open.length) onActive(open[to]);
  };
  const inset = look?.inset === 12;
  const tight = look?.tight === true;
  const grouped = compact && items.some((it) => it.group !== undefined);
  const firstShown = items.findIndex(shown);
  /** What follows the first row stands under a line: a group's head, a head row, an action or a ruled row. */
  const second = items.find((it, i) => i > firstShown && shown(it, i));
  const lineAfterFirst = !!second && (!!second.head || !!second.action || !!second.rule || (second.group !== undefined && second.group !== items[firstShown]?.group));
  let lastGroup: string | undefined;
  const panel = (
      <div
        ref={scrollRef}
        id={id}
        role="listbox"
        data-select-menu=""
        {...label}
        style={{
          // Empty first and last tracks plus the 12 px gaps are the rows' side padding (a subgrid row's own padding is not kept).
          gridTemplateColumns: ['0', dots && '8px', 'minmax(0, 1fr)', hints && 'auto', checks && '1rem', '0'].filter(Boolean).join(' '),
          ...(inline && look?.width === 'words' && { maxWidth: `min(100%, ${MAX_REM}rem)` }),
        }}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          if (!(search && e.target instanceof HTMLInputElement)) e.preventDefault(); // the focus stays on the trigger or the row (not the search field)
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        // One set of columns for every row (subgrid): dot, words, tag, check line up down the menu.
        className={cn(
          inline ? cn('relative', look?.width === 'words' && 'w-max') : 'fixed left-0 top-0 z-100',
          'grid content-start gap-x-3 overflow-y-auto overscroll-contain rounded-xl border border-float-edge bg-surface text-base text-ink',
          look?.captions ? 'w-max min-w-58! p-1 shadow-[0_12px_32px_rgba(0,0,0,.6)]' : tight ? cn(items.some((it) => it.icon) ? 'w-max min-w-72!' : 'w-max min-w-60!', 'p-1 shadow-[0_12px_32px_rgba(0,0,0,.6)]') : cn('shadow-[0_12px_32px_rgba(0,0,0,.45)]', inset ? 'p-3' : 'p-1.5'),
          // Clear of the 48 px fade a floating menu draws at an end with more past it.
          inline ? (inset ? 'scroll-py-3' : 'scroll-py-1.5') : 'scroll-py-12'
        )}
      >
        {search && (
          <div className={cn('col-span-full', !inset && SEARCH_AIR[search.air])}>
            <SearchBox sync value={query} onChange={(next) => { setQuery(next); onActive(-1); }} onKeyDown={onSearchKey} placeholder={search.label} aria-label={search.label}
              aria-controls={id} aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} />
          </div>
        )}
        {items.map((it, i) => {
          if (!shown(it, i)) return null;
          const heading = it.group !== undefined && it.group !== lastGroup ? it.group : undefined;
          lastGroup = it.group;
          const lone = dots && !it.hint && !it.icon;
          // A plain name with no tag of its own runs on through the tags' column before it wraps.
          const untagged = hints && !it.hint && !it.value && !it.icon && !it.line;
          return (
            <Fragment key={i}>
              {heading !== undefined && (look?.captions ? (
                <div aria-hidden="true" className="col-span-full">
                  {i !== firstShown && <div className="my-1 border-t border-(--row-rule)" />}
                  <p className="px-3 pt-1.5 pb-0.5 text-sm leading-5 text-ink-muted">{heading}</p>
                </div>
              ) : compact ? (
                // The group break (GROUP_HEAD).
                <div aria-hidden="true" className={cn(GROUP_HEAD, SUB_TO_ROW[look?.subGap ?? 12], i === firstShown ? (search ? cn(GROUP_LINE, 'mt-4') : 'pt-1.5') : cn(GROUP_LINE, AFTER_ROW))}>
                  <BlockHeader as="div" tone="menu" size={16}>{heading}</BlockHeader>
                </div>
              ) : (
                // A group's name, the sub-header (ui/Block); its 32 px height is the gap above the group.
                <div aria-hidden="true" className="col-span-full flex h-8 items-end px-3 pb-2">
                  <BlockHeader as="div" tone="menu">{heading}</BlockHeader>
                </div>
              ))}
              {(it.head ? search || i !== firstShown : (it.action || it.rule) && i !== firstShown) && <div aria-hidden="true" className={tight ? 'col-span-full my-1 border-t border-(--row-rule)' : cn(ROW_BREAK, i === firstShown ? 'mt-4' : AFTER_ROW)} />}
              <div
                id={`${id}-${i}`}
                role="option"
                aria-selected={it.selected}
                aria-disabled={it.disabled || undefined}
                // Several chosen: a touch is no hover, so a tapped row is toggled but never left filled.
                onPointerMove={(e) => !it.disabled && i !== active && !(label['aria-multiselectable'] && e.pointerType === 'touch') && onActive(i)}
                onClick={() => !it.disabled && onChoose(i)}
                className={cn(
                  'col-span-full grid min-h-8 cursor-pointer select-none grid-cols-subgrid content-center rounded-lg outline-none pointer-coarse:min-h-11 *:first:col-start-2',
                  // Two lines (both trimmed to their ink) keep the air a one-line row has over and under its words, which a break counts on.
                  // In the captioned list 8 px hold a name that wraps inside the fill; one line stays 32 (44) px.
                  it.line ? 'py-3 pointer-coarse:py-4' : look?.captions ? 'py-2' : 'py-1.5',
                  // shortcut: the group break assumes one line of words in a 32 (44) px row; under a name that wraps, the next hairline sits about 13.6 px from its last line, not 16. Upgrade if a live menu's names wrap.
                  look?.apart && APART,
                  grouped && UNDER_HEADS,
                  // A lone word by a dot: word, dot and check stand on the baseline, each as tall as what it is centred on (x-height, x-height, capitals).
                  lone ? 'items-end' : 'items-center',
                  search && heading === undefined && !it.head && i === firstShown && (lineAfterFirst ? AFTER_ROW : UNDER_SEARCH),
                  // Several chosen: only the active row is filled, so it stays visible among chosen ones and two fills never meet.
                  (i === active || (it.selected && !label['aria-multiselectable'])) && 'bg-ink/[.08]',
                  it.head && 'font-semibold text-ink-secondary',
                  it.disabled && 'cursor-not-allowed opacity-50'
                )}
              >
                {dots && <span aria-hidden="true" className={cn('flex items-center', lone && 'h-[1ex]')}><i className="size-2 rounded-full" style={{ background: it.color ?? 'transparent' }} /></span>}
                {/* The row's words on their cap band (x-height beside a dot); a long name wraps inside the row. */}
                {it.icon ? (
                  // A symbol before the words (a Select's optionIcon): the words on their cap band, centred on it.
                  // With a second line that stands under the words, not under the symbol.
                  <span className={cn('min-w-0 items-center gap-x-2', it.line ? 'grid grid-cols-[auto_minmax(0,1fr)] gap-y-3 [&>:first-child]:row-span-2' : 'flex')}>
                    {it.icon}
                    <span className={cn('min-w-0 [overflow-wrap:anywhere] [text-wrap:balance]', CAP)}>{it.label}</span>
                    {it.line && <span className={cn('col-start-2 text-sm text-ink-muted', CAP)}>{it.line}</span>}
                  </span>
                ) : it.line ? (
                  <span className="flex min-w-0 flex-col gap-3">
                    <span className={CAP}>{it.label}</span>
                    <span className={cn('text-sm text-ink-muted', CAP)}>{it.line}</span>
                  </span>
                ) : (
                  // Beside a tag the words are one of two text parts: the cap band, as the tag's (x-height only for a lone word by a dot).
                  <span className={cn('min-w-0 [overflow-wrap:anywhere] [text-wrap:balance]', lone ? EX : CAP, untagged && 'col-span-2')}>{it.label}</span>
                )}
                {/*
                  The tag in the words' size, muted: two text parts share baseline and cap top (Robin 14.12.; a 13 px tag sat 2.5 px low at
                  the top). At the top of the row's track, which is the words' box (content-center, the check no taller than a capital), so it
                  stays on the first line of a title that wraps.
                */}
                {hints && it.value ? <span aria-hidden="true" className={cn('flex items-center whitespace-nowrap text-ink-muted [font-variant-numeric:lining-nums_tabular-nums]', tight ? 'justify-end' : 'justify-center')}>{it.value}</span> : hints && !untagged && (
                  // Tight: the hint is smaller than the words, so the two share the middle of their capitals.
                  <span className={cn('justify-self-end whitespace-nowrap', tight ? 'text-sm' : !it.icon && 'self-start', CAP)}>
                    {it.hint && <span aria-hidden="true" className="text-ink-muted [font-variant-numeric:lining-nums]">{it.hint}</span>}
                  </span>
                )}
                {/* As tall as a capital, the 16 px check centred on it, so a one-line row's track is the words' box. */}
                {checks && <span className="flex h-[1cap] w-4 items-center">{it.selected && <RowCheck />}</span>}
              </div>
            </Fragment>
          );
        })}
        {note && <div aria-hidden="true" className="col-span-full px-3 pt-4 pb-2.5 text-[13px] leading-[18px] text-ink-muted"><span className={CAP}>{note}</span></div>}
      </div>
  );
  return inline ? panel : <FloatingLayer>{panel}<MenuFade panel={panelRef} more={more} /></FloatingLayer>;
});
