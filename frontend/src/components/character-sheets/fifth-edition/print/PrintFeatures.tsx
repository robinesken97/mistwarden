// Added for Mistwarden on 2026-12-25.
/**
 * Page one's class features, feats and traits, each with its field to use or
 * write in and one sentence on what it does (utils/printFeatures.ts); the longer
 * rules texts stand on the later page.
 */
import { createElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Feather, ShieldCheck } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import type { FeatureGroup } from '@/utils/featureGroups';
import { originSymbol } from '@/utils/optionIcons';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import type { PrintFeature } from '@/utils/printFeatures';
import type { ColumnsBlock } from './PrintPages';
import { Ability, atFullSize, Circles, Ico, PrintPicture } from './PrintSymbol';

/** A feature's symbol as its row in the Features tab has it: a smite's sword, its class's picture, else its origin's icon. */
export function FeatureSymbol({ name, group, fallback }: { name: string; group: FeatureGroup | undefined; fallback?: string }) {
  const Smite = smiteIcon(name);
  if (Smite) return <Ico>{createElement(Smite, { className: 'size-full' })}</Ico>;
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

export function Mark({ slot }: { slot: keyof typeof MARKS }) {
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

function Row({ feature: f, fallback }: { feature: PrintFeature; fallback?: string }) {
  return (
    <li>
      <span className="pp-feat-name"><FeatureSymbol name={f.name} group={f.group} fallback={fallback} /><span>{f.name}{f.mark && <Mark slot={f.mark} />}</span></span>
      <Field feature={f} />
      {f.line && <span className="pp-feat-line">{f.line}</span>}
    </li>
  );
}

export function MarkLegend({ marks }: { marks: Array<'bonus' | 'reaction'> }) {
  if (marks.length === 0) return null;
  return <p className="pp-marks pp-marks-left" aria-hidden="true">{marks.map((slot) => <span key={slot}><Mark slot={slot} />{MARKS[slot]}</span>)}</p>;
}

/**
 * "Class features" and "Feats and traits", each one head over the full width with its rows in two columns
 * (PrintPages lays them out, utils/printSpells columnLists). `fallback`: the class whose symbol a subclass without
 * one of its own carries.
 */
export function featureLists({ own, other }: { own: PrintFeature[]; other: PrintFeature[] }, fallback: string | undefined): ColumnsBlock | null {
  const lists = ([['Class features', own], ['Feats and traits', other]] as const).filter(([, rows]) => rows.length > 0).map(([title, rows]) => ({
    head: <h2 className="pp-h print-heading">{title}</h2>,
    again: <h2 className="pp-h print-heading"><span>{title} <span className="pp-muted pp-small">continued</span></span></h2>,
    items: rows.map((f) => <Row key={f.index} feature={f} fallback={fallback} />),
  }));
  const marks = [...new Set([...own, ...other].flatMap((f) => (f.mark ? [f.mark] : [])))];
  return lists.length ? { lists, tail: <MarkLegend marks={marks} /> } : null;
}

/**
 * What stands under the attacks (`extra`) wherever that takes no more of the page than under both columns at full
 * width, where a long text wraps less. The heights come from `probe`, a copy laid out unseen, so the answer cannot loop.
 */
export function useBeside({ skills, combat, extra }: { skills: ReactNode; combat: ReactNode; extra: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [beside, setBeside] = useState(true);
  const [, setLoaded] = useState(false);

  // No list of dependencies: what is measured changes with the DOM. It ends because a state only changes when it differs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!ref.current) return;
    const height = (part: string) => ref.current?.querySelector<HTMLElement>(`[data-probe="${part}"]`)?.offsetHeight ?? 0;
    const [skillsHigh, combatHigh, extraHigh, wideHigh] = atFullSize(ref.current, () => ['skills', 'combat', 'extra', 'wide'].map(height));
    setBeside(Math.max(skillsHigh, combatHigh + extraHigh) <= Math.max(skillsHigh, combatHigh) + wideHigh);
  });
  useEffect(() => { void document.fonts?.ready.then(() => setLoaded(true)); }, []);

  const probe = (
    <div ref={ref}>
      <div className="pp-columns pp-fight">
        <div><div className="pp-flowroot" data-probe="skills">{skills}</div></div>
        <div>
          <div className="pp-flowroot" data-probe="combat">{combat}</div>
          <div className="pp-flowroot" data-probe="extra">{extra}</div>
        </div>
      </div>
      <div className="pp-flowroot" data-probe="wide">{extra}</div>
    </div>
  );
  return { probe, beside };
}
