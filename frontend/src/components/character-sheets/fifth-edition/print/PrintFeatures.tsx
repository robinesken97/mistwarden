// Added for Mistwarden on 2026-12-25.
/**
 * Page one's features, feats and traits, each with its field to use or write
 * in and one sentence on what it does (utils/printFeatures.ts); the longer
 * rules texts stand on the later page.
 */
import { createElement, Fragment, type ReactNode } from 'react';
import { Feather, ShieldCheck } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import type { FeatureGroup } from '@/utils/featureGroups';
import { originSymbol } from '@/utils/optionIcons';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import type { PrintFeature } from '@/utils/printFeatures';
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

/**
 * Page one's features as blocks of one row each, class features at the left and feats and traits at the right on one grid,
 * so that a list too long for the page runs on between two rows. One column alone takes the width in two halves.
 * `fallback`: the class whose symbol a subclass without one of its own carries. `head` stands again over the rows a
 * next page takes (PrintPages): one head a block, without the columns that have ended.
 */
export function featureBlocks({ own, other }: { own: PrintFeature[]; other: PrintFeature[] }, fallback?: string): { blocks: ReactNode[]; heads: ReactNode[] } {
  const columns = [['Class features', own] as const, ['Feats and traits', other] as const].filter(([, rows]) => rows.length > 0);
  if (columns.length === 0) return { blocks: [], heads: [] };
  const only = columns.length === 1 ? columns[0]! : undefined;
  const half = only ? Math.ceil(only[1].length / 2) : 0;
  const [left, right] = only ? [only[1].slice(0, half), only[1].slice(half)] : [own, other];
  const pairs = Array.from({ length: Math.max(left.length, right.length) }, (_, i): [Cell, Cell] => [left[i], right[i]]);
  const marks = [...new Set([...own, ...other].flatMap((f) => (f.mark ? [f.mark] : [])))];
  const headOver = (pair: [Cell, Cell]) => (
    <div className="pp-columns print-heading" data-single={only ? true : undefined}>
      {columns.map(([title], side) => (only || pair[side] ? <h2 key={title} className="pp-h">{title}</h2> : <span key={title} />))}
    </div>
  );
  const heads = pairs.map(headOver);
  const blocks = pairs.map((pair, i) => (
    <Fragment key={`features-${i}`}>
      {i === 0 && heads[0]}
      <div className="pp-columns print-keep">
        {pair.map((f, side) => <ul key={side} className="pp-feats">{f && <Row feature={f} fallback={fallback} />}</ul>)}
      </div>
      {i === pairs.length - 1 && marks.length > 0 && <p className="pp-marks pp-marks-left" aria-hidden="true">{marks.map((slot) => <span key={slot}><Mark slot={slot} />{MARKS[slot]}</span>)}</p>}
    </Fragment>
  ));
  return { blocks, heads };
}
