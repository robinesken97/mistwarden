// Added for Mistwarden on 2026-12-25.
/**
 * Page one's features, feats and traits, each with its field to use or write
 * in and one sentence on what it does (utils/printFeatures.ts); the longer
 * rules texts stand on the later page.
 */
import { createElement, Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Feather, ShieldCheck } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import type { FeatureGroup } from '@/utils/featureGroups';
import { originSymbol } from '@/utils/optionIcons';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import { flowRows, type PrintFeature } from '@/utils/printFeatures';
import { joinSections, type Section } from './PrintPages';
import { Ability, Circles, Ico, PrintPicture } from './PrintSymbol';

/** A feature's symbol as its row in the Features tab has it: a smite's sword, its class's picture, else its origin's icon. */
export function FeatureSymbol({ name, group, fallback }: { name: string; group: FeatureGroup | undefined; fallback?: string }) {
  const Smite = smiteIcon(name);
  if (Smite) return <Ico>{createElement(Smite)}</Ico>;
  if (!group || group.kind === 'Other') return <Ico><Feather /></Ico>;
  if (group.kind === 'Class' || group.kind === 'Subclass') {
    const picture = classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? fallback ?? '' });
    if (picture) return <PrintPicture src={picture} />;
  }
  // Species and feats have drawings, printed inline (a CSS mask does not print).
  if (group.kind === 'Species') return <PrintPicture src={originSymbol('species', { name: group.name }).src} />;
  if (group.kind === 'Feat') return <PrintPicture src={originSymbol('feat', { name }).src} />;
  return <Ico>{createElement(optionIcon(group.kind === 'Background' ? 'background' : 'class', group.name))}</Ico>;
}

const MARKS = { bonus: 'Bonus action', reaction: 'Reaction' } as const;

function Mark({ slot }: { slot: keyof typeof MARKS }) {
  return <span role="img" aria-label={MARKS[slot]}><Ico><TurnSymbol slot={slot} size={16} /></Ico></span>;
}

/** Dice as the app writes them ("1d10 + 5"); any other number stands as it is. */
function Value({ text }: { text: string }) {
  return /^\d*d\d+/.test(text) ? <span className="pp-one"><DiceTerm groups={[{ expression: text.replace(/\s/g, '') }]} size={12} tap={false} /></span> : <strong>{text}</strong>;
}

function Field({ feature: f }: { feature: PrintFeature }) {
  const die = f.die as 4 | 6 | 8 | 10 | 12 | 20 | undefined;
  return (
    <span className="pp-field">
      {f.choice && <span>{f.choice}</span>}
      {f.save && <span className="pp-one"><Ico><ShieldCheck /></Ico>DC {f.save.dc} <Ability name={f.save.ability} /></span>}
      {f.dc !== undefined && <span className="pp-one"><Ico><ShieldCheck /></Ico>DC {f.dc}</span>}
      {f.levels?.map((level) => <span key={level} className="pp-one">{level} <Circles count={1} label={`use of ${level} level`} /></span>)}
      {f.value && <Value text={f.value} />}
      {die && <span className="pp-one"><Ico><DieIcon face={die} /></Ico>d{die}</span>}
      {f.circles !== undefined && <Circles count={f.circles} label="uses" />}
      {f.of !== undefined && <span className="pp-one"><i className="pp-write" />of {f.of}</span>}
      {f.rolled !== undefined && <span className="pp-one" role="img" aria-label={`${f.rolled} boxes`}>{Array.from({ length: f.rolled }, (_, i) => <i key={i} className="pp-write" />)}</span>}
      {f.per && <span className="pp-muted">{f.per}</span>}
    </span>
  );
}

type Cell = PrintFeature | undefined;

function Row({ feature: f, fallback }: { feature: PrintFeature; fallback?: string }) {
  return (
    <li>
      <span className="pp-feat-name"><FeatureSymbol name={f.name} group={f.group} fallback={fallback} /><span>{f.name}{f.mark && <Mark slot={f.mark} />}</span></span>
      <Field feature={f} />
      {f.line && <span className="pp-feat-line">{f.line}</span>}
    </li>
  );
}

type Lists = { own: PrintFeature[]; other: PrintFeature[] };
const marksOf = (rows: PrintFeature[]) => [...new Set(rows.flatMap((f) => (f.mark ? [f.mark] : [])))];

function Legend({ marks }: { marks: Array<'bonus' | 'reaction'> }) {
  if (marks.length === 0) return null;
  return <p className="pp-marks pp-marks-left" aria-hidden="true">{marks.map((slot) => <span key={slot}><Mark slot={slot} />{MARKS[slot]}</span>)}</p>;
}

/**
 * Features as blocks of one row each, class features at the left and feats and traits at the right on one grid,
 * so that a list too long for the page runs on between two rows. One column alone takes the width in two halves.
 * `fallback`: the class whose symbol a subclass without one of its own carries. `heads` stand again over the rows a
 * next page takes (PrintPages): one head a block, without the columns that have ended.
 */
function featureBlocks({ own, other }: Lists, fallback: string | undefined, marks: Array<'bonus' | 'reaction'>, ran: { own?: boolean; other?: boolean } = {}): Section<ReactNode> {
  const columns = [['Class features', own] as const, ['Feats and traits', other] as const].filter(([, rows]) => rows.length > 0);
  if (columns.length === 0) return { blocks: [], heads: new Map() };
  const only = columns.length === 1 ? columns[0]! : undefined;
  const half = only ? Math.ceil(only[1].length / 2) : 0;
  const [left, right] = only ? [only[1].slice(0, half), only[1].slice(half)] : [own, other];
  const pairs = Array.from({ length: Math.max(left.length, right.length) }, (_, i): [Cell, Cell] => [left[i], right[i]]);
  const headOver = (pair: [Cell, Cell], again: boolean) => (
    <div className="pp-columns print-heading" data-single={only ? true : undefined}>
      {columns.map(([name], side) => (only || pair[side]
        ? <h2 key={name} className="pp-h">{titled(name, again || (name === 'Class features' ? ran.own : ran.other))}</h2>
        : <span key={name} />))}
    </div>
  );
  // The head stands with two rows of each list.
  const starts = [0, ...pairs.map((_, i) => i).slice(2)];
  const heads = starts.map((from) => headOver(pairs[from]!, from > 0));
  const blocks = starts.map((from, n) => (
    <Fragment key={`features-${from}`}>
      {n === 0 && heads[0]}
      {pairs.slice(from, from === 0 ? 2 : from + 1).map((pair, i) => (
        <div key={i} className="pp-columns print-keep">
          {pair.map((f, side) => <ul key={side} className="pp-feats">{f && <Row feature={f} fallback={fallback} />}</ul>)}
        </div>
      ))}
      {n === starts.length - 1 && <Legend marks={marks} />}
    </Fragment>
  ));
  return { blocks, heads: new Map(blocks.slice(1).map((block, i) => [block, heads[i + 1]])) };
}

const titled = (name: string, continued: boolean | undefined) => (continued ? <span>{name} <span className="pp-muted pp-small">continued</span></span> : name);

/** A group head and its rows inside one of page one's columns; `part` names it for the measurement. */
function List({ title, rows, fallback, part, continued }: { title: string; rows: PrintFeature[]; fallback?: string; part?: string; continued?: boolean }) {
  if (rows.length === 0) return null;
  return (
    <div className="pp-list" data-probe={part}>
      <h2 className="pp-h print-heading">{titled(title, continued)}</h2>
      <ul className="pp-feats">{rows.map((f) => <Row key={f.index} feature={f} fallback={fallback} />)}</ul>
    </div>
  );
}

type Fit = { left: number; other: number; over: number } | null;
type Found = { flow: Fit; extra: boolean };

/**
 * Where page one's features stand. Side by side under the two columns where all of them fit on the page; else they
 * start in the columns themselves (utils/printFeatures flowRows) and what is left runs on as blocks. The heights
 * come from `probe`, a copy laid out unseen that depends on nothing measured, so the answer cannot loop.
 */
export function usePageOne({ lists, fallback, lead, skills, combat, extra }: { lists: Lists; fallback: string | undefined; lead: ReactNode[]; skills: ReactNode; combat: ReactNode; extra?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paged, setPaged] = useState(false);
  const [found, setFit] = useState<Found>({ flow: null, extra: false });
  const fit = found.flow;
  const marks = marksOf([...lists.own, ...lists.other]);
  const all = featureBlocks(lists, fallback, marks);

  // No list of dependencies: what is measured changes with the DOM. It ends because `fit` is only set when it differs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const probe = ref.current;
    if (!probe) return;
    // The page's room, which only framed pages have and only a layout can tell.
    const room = probe.closest('.pp-pages')?.querySelector<HTMLElement>('.pp-room')?.offsetHeight ?? 0;
    if (!room) return;
    if (!paged) return setPaged(true);
    const height = (part: string) => probe.querySelector<HTMLElement>(`[data-probe="${part}"]`)?.offsetHeight ?? 0;
    const rows = (part: string) => [...probe.querySelectorAll<HTMLElement>(`[data-probe="${part}"] li`)].map((li) => li.offsetHeight);
    const top = height('lead');
    const columns = height('columns');
    const [left, right] = [height('skills'), height('combat')];
    const more = height('extra');
    // What the columns' block takes besides its taller column, and 1 px against rounding.
    const rest = room - top - (columns - Math.max(left, right)) - 1;
    // What a head takes over its rows, its margin included.
    const list = probe.querySelector<HTMLElement>('[data-probe="own"], [data-probe="other"]');
    const head = list ? list.querySelector('ul')!.offsetTop - list.offsetTop : 0;
    const paired = height('paired');
    // `extra` under Combat only where it pushes no feature off the page.
    const fits = (with_: number): Fit | false => {
      if (top + columns - Math.max(left, right) + Math.max(left, right + with_) + paired <= room) return null;
      if (top + columns + paired <= room && with_ > 0) return false;
      const flow = flowRows({ left: rest - left, right: rest - right - with_ - height('marks') }, head, rows('own'), rows('own-right'), rows('other'));
      return with_ > 0 && (flow.left + flow.over < lists.own.length || flow.other < lists.other.length) ? false : flow;
    };
    const taken = more > 0 ? fits(more) : false;
    const next: Found = taken !== false ? { flow: taken, extra: true } : { flow: fits(0) as Fit, extra: false };
    setFit((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  });

  // The page's room is measured by the pages around this one, after their first render.
  useEffect(() => { void document.fonts?.ready.then(() => setPaged((ref.current?.closest('.pp-pages')?.querySelector<HTMLElement>('.pp-room')?.offsetHeight ?? 0) > 0)); }, []);

  const columns = (left: ReactNode, right: ReactNode, under?: ReactNode) => (
    <div className="pp-columns pp-fight">
      <div><div className="pp-flowroot" data-probe="skills">{skills}</div>{left}</div>
      <div><div className="pp-flowroot" data-probe="combat">{combat}</div>{under}{right}</div>
    </div>
  );
  const probe = (
    <div ref={ref}>
      {paged && (
        <>
          <div data-probe="lead">{lead.map((node, i) => <div key={i} className="pp-block">{node}</div>)}</div>
          <div className="pp-block" data-probe="columns">
            <div className="pp-columns pp-fight"><div><div className="pp-flowroot">{skills}</div></div><div><div className="pp-flowroot">{combat}</div></div></div>
          </div>
          <div className="pp-columns pp-fight"><div /><div><div className="pp-flowroot" data-probe="extra">{extra}</div></div></div>
          <div data-probe="paired">{all.blocks.map((block, i) => <div key={i} className="pp-block">{block}</div>)}</div>
          {columns(
            <List title="Class features" rows={lists.own} fallback={fallback} part="own" />,
            <>
              <List title="Feats and traits" rows={lists.other} fallback={fallback} part="other" />
              <List title="Class features" rows={lists.own} fallback={fallback} part="own-right" />
              <div className="pp-flowroot" data-probe="marks"><Legend marks={marks} /></div>
            </>,
          )}
        </>
      )}
    </div>
  );

  const under = found.extra ? <div className="pp-flowroot">{extra}</div> : null;
  if (!fit) return { probe, columns: columns(null, null, under), extraOnPage: found.extra, ...all };
  const rest = { own: lists.own.slice(fit.left + fit.over), other: lists.other.slice(fit.other) };
  const done = rest.own.length + rest.other.length === 0;
  return {
    probe,
    extraOnPage: found.extra,
    columns: columns(
      <List title="Class features" rows={lists.own.slice(0, fit.left)} fallback={fallback} />,
      <>
        <List title="Feats and traits" rows={lists.other.slice(0, fit.other)} fallback={fallback} />
        <List title="Class features" rows={lists.own.slice(fit.left, fit.left + fit.over)} fallback={fallback} continued={fit.left > 0} />
        {done && <Legend marks={marks} />}
      </>,
      under,
    ),
    ...joinSections(apart(rest).map((part, i, parts) => featureBlocks(part, fallback, i === parts.length - 1 ? marks : [], { own: fit.left + fit.over > 0, other: fit.other > 0 }))),
  };
}

/** Two lists of unlike length would leave a hole beside the longer one: each then takes the width in two halves. */
const apart = (rest: Lists): Lists[] => (rest.own.length > 0 && rest.other.length > 0 && Math.abs(rest.own.length - rest.other.length) > 1
  ? [{ own: rest.own, other: [] }, { own: [], other: rest.other }]
  : [rest]);
