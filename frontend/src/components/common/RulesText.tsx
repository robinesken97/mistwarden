// Added for Mistwarden on 2026-12-16.
// ============================================
// RulesText (descriptions pilot, shown on /dev/descriptions only): the long rules text of a class, item, creature or spell as the app could set it.
//
//  - The text is never rewritten. A game element in it (a damage type, a dice expression, an ability, a skill, a condition, an action) is named by a
//    MARK beside the text: the exact words, and what they are. Marks are made by hand for the pilot (pages/dev/descriptions/marks.ts); no matcher.
//    A mark is found by searching forward through the rendered text in reading order (`skip` passes that many earlier hits), so a bare "fire" earlier
//    in a paragraph stays plain. A mark that is not found is reported, not guessed.
//  - Look A: every marked element has its symbol before its words. Look B: only the first mention of each element in a paragraph has it, later ones
//    keep the fixed style without it.
//  - 14/20 ink, at most about 70 characters a line (56ch: a prose character is about 0.8 of a "0"), 12 px of ink between blocks and 20 between paragraphs, entry names
//    bold, headings as accent sub-headers, lists and tables in the row and hairline look. Symbols sit on the cap band (LibraryRow INLINE_SYMBOL), no chips.
// ============================================

import { type ComponentProps, type JSX, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { Medal, type LucideIcon } from 'lucide-react';
import { markdownComponents, markdownPlugins } from '@/components/common/Markdown';
import AbilityIcon from '@/components/ui/AbilityIcon';
import ActionIcon from '@/components/ui/ActionIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DieIcon } from '@/components/ui/DieButton';
import StateIcon from '@/components/ui/StateIcon';
import { INLINE_SYMBOL } from '@/components/campaign/LibraryRow';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import type { DamageType } from '@/utils/rules/effects/model';
import type { Ability } from '@/utils/levelUp';
import type { DieFace } from '@/utils/rollFormula';
import { FACT_SYMBOLS, type FactSymbolName } from '@/components/common/factSymbols';
import { FactTile, FactTiles } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

export type RulesLook = 'A' | 'B';
/** dmg: a damage type, dice: a dice expression, abl: an ability, skill, cond: a condition, act: a standard action or a movement kind, num: a bonus or DC, lead: a lead-in ("Hit:"), spell: a spell's name, dist: a distance ("5 ft", a light's radius), area: an area ("20-foot-radius sphere"). */
export type MarkKind = 'dmg' | 'dice' | 'abl' | 'skill' | 'cond' | 'act' | 'num' | 'lead' | 'spell' | 'dist' | 'area';
export interface Mark {
  /** The exact words in the text. */
  find: string;
  kind: MarkKind;
  /** dmg: the type ("fire"); dice: the die ("d8"); abl: "str"; skill: the sheet's key ("animalHandling"); cond: a state icon; act: an action icon. */
  key?: string;
  /** Hits of `find` to pass over first (a bare "fire" before the damage type). */
  skip?: number;
}

/** Words centred on their cap height. */
const CAP = '[text-box:trim-both_cap_alphabetic]';
const ABILITY = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const satisfies Record<string, Ability>;

// ── The marks: found in the rendered text, in reading order ──

interface MdNode { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> }
const BLOCKS = new Set(['paragraph', 'heading', 'tableCell']);

/** Splits the marked words out of the text nodes of `tree`; the words not found are pushed to `lost`. First mentions are told per block (a paragraph, a heading, a table cell). */
export function applyMarks(tree: MdNode, marks: readonly Mark[], lost: Mark[] = []): void {
  const texts: Array<{ node: MdNode; parent: MdNode; block: MdNode }> = [];
  const walk = (node: MdNode, block: MdNode) => {
    for (const child of node.children ?? []) {
      if (child.type === 'text') texts.push({ node: child, parent: node, block });
      else walk(child, BLOCKS.has(child.type) ? child : block);
    }
  };
  walk(tree, tree);
  let at = 0;
  let from = 0;
  const hits = new Map<MdNode, Array<{ start: number; end: number; mark: Mark; first: boolean }>>();
  const seen = new Map<MdNode, Set<string>>();
  for (const mark of marks) {
    let skip = mark.skip ?? 0;
    let found = false;
    for (let i = at; i < texts.length && !found; i++) {
      const value = texts[i].node.value ?? '';
      let pos = i === at ? from : 0;
      for (;;) {
        const hit = value.indexOf(mark.find, pos);
        if (hit < 0) break;
        if (skip-- > 0) { pos = hit + mark.find.length; continue; }
        const id = `${mark.kind}:${mark.key ?? mark.find}`;
        const set = seen.get(texts[i].block) ?? seen.set(texts[i].block, new Set()).get(texts[i].block)!;
        hits.set(texts[i].node, [...(hits.get(texts[i].node) ?? []), { start: hit, end: hit + mark.find.length, mark, first: !set.has(id) }]);
        set.add(id);
        at = i; from = hit + mark.find.length; found = true;
        break;
      }
    }
    if (!found) lost.push(mark);
  }
  for (const [node, list] of hits) {
    const parent = texts.find((t) => t.node === node)!.parent;
    const value = node.value ?? '';
    const parts: MdNode[] = [];
    let pos = 0;
    for (const { start, end, mark, first } of list) {
      if (start > pos) parts.push({ type: 'text', value: value.slice(pos, start) });
      parts.push({
        type: 'rulesMark', data: { hName: 'span', hProperties: { 'data-el': mark.kind, 'data-key': mark.key ?? '', 'data-first': first ? '1' : '0' } },
        children: [{ type: 'text', value: value.slice(start, end) }],
      });
      pos = end;
    }
    if (pos < value.length) parts.push({ type: 'text', value: value.slice(pos) });
    parent.children!.splice(parent.children!.indexOf(node), 1, ...parts);
  }
}

/** The remark plugin: `options.marks` found in the tree; a lost mark is a console error in development, so a typo in a hand-made mark shows. */
function remarkMarks(options: { marks: readonly Mark[] }) {
  return (tree: MdNode) => {
    const lost: Mark[] = [];
    applyMarks(tree, options.marks, lost);
    if (lost.length > 0) console.error('RulesText: marks not found in the text:', lost.map((m) => m.find));
  };
}

// ── One element in its fixed style ──

/** The die a dice expression rolls: "7 (1d8 + 3)" is a d8, "2d6" a d6. */
const dieOf = (key: string): DieFace => Number(key.replace('d', '')) as DieFace;
const SYMBOL = cn(INLINE_SYMBOL, 'size-3.5');
function Symbol({ kind, name }: { kind: MarkKind; name: string }): ReactNode {
  switch (kind) {
    case 'dmg': return <DamageTypeIcon type={name as DamageType} size={14} className={INLINE_SYMBOL} />;
    case 'abl': return <AbilityIcon ability={ABILITY[name as keyof typeof ABILITY]} size={14} className={cn(INLINE_SYMBOL, 'text-ink-secondary')} />;
    case 'cond': return <StateIcon name={name as StateIconName} size={14} className={cn(INLINE_SYMBOL, 'text-ink-secondary')} />;
    case 'act': return <ActionIcon name={name as ActionIconName} size={14} className={cn(INLINE_SYMBOL, 'text-ink-secondary')} />;
    case 'skill': { const Icon: LucideIcon = SKILL_ICONS[name] ?? Medal; return <Icon aria-hidden="true" strokeWidth={1.6} className={cn(SYMBOL, 'text-ink-secondary')} />; }
    case 'dist': { const Distance = FACT_SYMBOLS.distance; return <Distance size={14} className={cn(SYMBOL, 'text-ink-secondary')} />; }
    case 'area': { const Area = FACT_SYMBOLS.area; return <Area size={14} className={cn(SYMBOL, 'text-ink-secondary')} />; }
    case 'dice': return <DieIcon face={dieOf(name)} size={14} className={cn(INLINE_SYMBOL, 'text-ink-secondary!')} />;
    default: return null;
  }
}

/** The element's words, nowrap so a symbol never ends a line alone and a dice expression never breaks. */
export function Element({ kind, name, first = true, look = 'A', children }: { kind: MarkKind; name: string; first?: boolean; look?: RulesLook; children: ReactNode }) {
  const symbol = look === 'A' || first ? <Symbol kind={kind} name={name} /> : null;
  if (kind === 'lead') return <span data-el={kind} className="font-semibold text-ink-secondary">{children}</span>;
  if (kind === 'spell') return <span data-el={kind} className="font-semibold text-ink">{children}</span>;
  return <span data-el={kind} className="font-semibold whitespace-nowrap text-ink [font-variant-numeric:lining-nums_tabular-nums]">{symbol}{children}</span>;
}

// ── The renderer ──

type Props<T extends keyof JSX.IntrinsicElements> = ComponentProps<T> & { node?: unknown };

function components(look: RulesLook): Components {
  return {
    ...markdownComponents,
    p: ({ node: _n, ...p }: Props<'p'>) => <p {...p} className="m-0" />,
    strong: ({ node: _n, ...p }: Props<'strong'>) => <strong {...p} className="font-bold text-ink" />,
    // The text's own emphasis (the equipment's "(a)" and "(b)") stays, upright: no italics in normal UI text.
    em: ({ node: _n, ...p }: Props<'em'>) => <span {...p} />,
    h1: Sub, h2: Sub, h3: Sub,
    h4: Name, h5: Name, h6: Name,
    ul: ({ node: _n, ...p }: Props<'ul'>) => <ul {...p} className="m-0 flex list-none flex-col p-0" />,
    ol: ({ node: _n, ...p }: Props<'ol'>) => <ol {...p} className="m-0 flex list-none flex-col p-0" />,
    li: ({ node: _n, ...p }: Props<'li'>) => <li {...p} className={cn('m-0 border-t border-(--row-rule) py-3 first:border-t-0 first:pt-0 last:pb-0', CAP)} />,
    table: ({ node: _n, ...p }: Props<'table'>) => <div className="overflow-x-auto"><table {...p} className="w-full border-collapse text-left" /></div>,
    th: ({ node: _n, ...p }: Props<'th'>) => <th {...p} className="pr-3 pb-3 align-top font-normal text-ink-muted" />,
    td: ({ node: _n, ...p }: Props<'td'>) => <td {...p} className="border-t border-(--row-rule) py-3 pr-3 align-top" />,
    span: ({ node: _n, ...p }: Props<'span'> & { 'data-el'?: MarkKind; 'data-key'?: string; 'data-first'?: string }) => {
      const kind = p['data-el'];
      if (!kind) return <span {...p} />;
      return <Element kind={kind} name={p['data-key'] ?? ''} first={p['data-first'] === '1'} look={look}>{p.children}</Element>;
    },
  };
}

/** A heading in the text: the accent sub-header. */
function Sub({ node: _n, ...p }: Props<'h3'>) {
  return <h3 {...p} className="m-0 font-body text-base leading-5 font-semibold text-brand-ink" />;
}
/** A smaller heading in the text (the options of a Fighting Style): its name in bold ink, like an entry's. */
function Name({ node: _n, ...p }: Props<'h4'>) {
  return <h4 {...p} className="m-0 font-body text-sm leading-5 font-bold text-ink" />;
}

const FLOW = [
  'flex flex-col gap-3 text-sm leading-5 text-ink max-w-[56ch] [overflow-wrap:anywhere] [font-variant-numeric:lining-nums] [text-wrap:pretty]',
  // Every block starts at its capitals and ends at its baseline, so the gaps are ink: 12 between blocks, 20 between paragraphs (a line is 10 from baseline to
  // the next capitals, a paragraph must read as more), a heading 24 from the text above and 16 from the text it heads, a bold name 24 above and 12 from its text.
  '[&>*]:[text-box:trim-both_cap_alphabetic] [&>p+p]:mt-2 [&>*+h3]:mt-3 [&>h3]:mb-1 [&>*+h4]:mt-3',
].join(' ');

export default function RulesText({ text, marks = [], look = 'A', className }: { text: string; marks?: readonly Mark[]; look?: RulesLook; className?: string }) {
  return (
    <div className={cn(FLOW, className)}>
      <ReactMarkdown remarkPlugins={[...markdownPlugins, [remarkMarks, { marks }]]} components={components(look)}>{text}</ReactMarkdown>
    </div>
  );
}

// ── Facts: the head of a description, two looks ──

/** One fact of a head: its words, its value, the symbol it has everywhere (factSymbols.tsx). */
export interface Fact { label: string; symbol: FactSymbolName; value: ReactNode; /** The value as plain text, to measure how long it is (the value is often a node with symbols). */ text: string }

/** A value or a label that does not fit half a tile of a narrow column (14 px, about 7 px a letter, 108 px inside a 132 px tile). */
const LONG_VALUE = 16;
const LONG_LABEL = 12;
const isWide = (f: Fact) => f.text.length > LONG_VALUE || f.label.length > LONG_LABEL;

/** The fixed symbol column of a head, on the label's first line: the symbol (14) on the cap band and 6 px to the words. */
const SYMBOL_SLOT = 'inline-block w-5 indent-0';
function FactLabel({ fact }: { fact: Fact }) {
  const Symbol = FACT_SYMBOLS[fact.symbol];
  return <><span className={SYMBOL_SLOT}><Symbol size={14} className={cn(INLINE_SYMBOL, 'size-3.5 text-ink-secondary')} /></span>{fact.label}</>;
}

/**
 * HEAD 1, calm rows: the symbol in a 20 px column, the label muted, the value in ink, one fact a row. The labels' column is as wide as the longest label (up to 8rem), a
 * long label wraps under its own words. A head whose labels do not all fit that column (the class's "Hit Points at Higher Levels") sets EVERY fact as a stack instead, the
 * label over its value 12 px of ink apart, the facts 24 apart: one layout in one head, never two.
 */
export function RulesFacts({ facts, labelWidth = 'fit-content(8rem)', className }: { facts: readonly Fact[]; /** Where two lists stand one above the other: one width for both, so their values line up. */ labelWidth?: string; className?: string }) {
  if (facts.length === 0) return null;
  const stacked = facts.some((f) => f.label.length > LONG_LABEL + 4);
  if (stacked) {
    return (
      <dl className={cn('m-0 flex flex-col gap-6 text-sm leading-5 [overflow-wrap:anywhere]', className)}>
        {facts.map((f) => (
          <div key={f.label} className="flex flex-col gap-3">
            <dt className={cn('pl-5 -indent-5 text-ink-muted', CAP)}><FactLabel fact={f} /></dt>
            <dd className={cn('m-0 min-w-0 pl-5 text-ink', CAP)}>{f.value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <dl style={{ gridTemplateColumns: `${labelWidth} minmax(0, 1fr)` }} className={cn('m-0 grid gap-x-3 gap-y-3 text-sm leading-5 [overflow-wrap:anywhere]', className)}>
      {facts.map((f) => (
        <div key={f.label} className="contents">
          <dt className={cn('pl-5 -indent-5 text-ink-muted', CAP)}><FactLabel fact={f} /></dt>
          <dd className={cn('m-0 min-w-0 text-ink', CAP)}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * HEAD 2, a grid of small facts (ui/Block FactTile, `compact`): the symbol and the muted label on the first line, the value in ink under it, on the sheet tiles' surface. Two
 * tiles in a narrow column, more in a wide one, the last of a row stretching so the grid is flush on both edges; a value or a label that does not fit half a tile is two tiles wide, so in a narrow
 * column it has a row to itself (components with their material, the class's long labels).
 */
export function RulesFactTiles({ facts }: { facts: readonly Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <FactTiles compact>
      {facts.map((f) => <FactTile key={f.label} compact wide={isWide(f)} icon={FACT_SYMBOLS[f.symbol]} label={f.label} value={f.value} />)}
    </FactTiles>
  );
}

/** The head of a description in the look chosen (?head=1|2 on the dev page). */
export function RulesHead({ head, facts, labelWidth }: { head: 1 | 2; facts: readonly Fact[]; labelWidth?: string }) {
  return head === 1 ? <RulesFacts facts={facts} labelWidth={labelWidth} /> : <RulesFactTiles facts={facts} />;
}

/** One entry's box in a ruled list: a row's air, 12 px of ink above and below the hairline (the text inside is cap-trimmed). */
export const ENTRY = 'border-t border-(--row-rule) py-3 first:border-t-0 first:pt-0 last:pb-0';

/**
 * The choices inside an entry (a Fighting Style's options) as its children: set in by 16 px, the hairlines too, so a line across the whole column is the next entry's. Each has its name
 * in semibold secondary ink over its text. 12 px of ink round every line, the first one under the entry's own text.
 */
export function RulesChoices({ choices }: { choices: ReadonlyArray<{ name: string; body: ReactNode }> }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0 pl-4 [overflow-wrap:anywhere]">
      {choices.map((c) => (
        <li key={c.name} className="flex flex-col gap-3 border-t border-(--row-rule) py-3 last:pb-0">
          <p className={cn('m-0 text-sm leading-5 font-semibold text-ink-secondary', CAP)}>{c.name}</p>
          {c.body}
        </li>
      ))}
    </ul>
  );
}

/**
 * Entries (a creature's traits and actions, a class's features): a bold name, an optional muted tag beside it ("Level 1"), 12 px under it its text,
 * the entries one under the other with a hairline between (12 px of ink above and below it).
 */
export function RulesEntries({ entries }: { entries: ReadonlyArray<{ name: string; tag?: string; body: ReactNode }> }) {
  return (
    <div className="flex flex-col [overflow-wrap:anywhere]">
      {entries.map((e) => (
        <div key={e.name} className={cn('flex flex-col gap-3', ENTRY)}>
          <p className={cn('m-0 text-sm leading-5 font-bold text-ink', CAP)}>
            {e.name}{e.tag && <span className="ml-2 font-normal text-ink-muted">{e.tag}</span>}
          </p>
          {e.body}
        </div>
      ))}
    </div>
  );
}
