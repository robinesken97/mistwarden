// Added for Mistwarden on 2026-12-25.
/**
 * Page one's features, feats and traits, each with its field to use or write
 * in (utils/printFeatures.ts); the rules texts stand on the later page.
 */
import { createElement } from 'react';
import { Feather, ShieldCheck } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import type { FeatureGroup } from '@/utils/featureGroups';
import { originSymbol } from '@/utils/optionIcons';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import { hasField, type PrintFeature } from '@/utils/printFeatures';
import { Ability, Circles, Ico, PrintPicture } from './PrintSymbol';

/** A feature's symbol as its row in the Features tab has it: a smite's sword, its class's picture, else its origin's icon. */
export function FeatureSymbol({ name, group }: { name: string; group: FeatureGroup | undefined }) {
  const Smite = smiteIcon(name);
  if (Smite) return <Ico>{createElement(Smite)}</Ico>;
  if (!group || group.kind === 'Other') return <Ico><Feather /></Ico>;
  if (group.kind === 'Class' || group.kind === 'Subclass') {
    const picture = classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? '' });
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
      {f.value && <Value text={f.value} />}
      {die && <span className="pp-one"><Ico><DieIcon face={die} /></Ico>d{die}</span>}
      {f.circles !== undefined && <Circles count={f.circles} label="uses" />}
      {f.of !== undefined && <span className="pp-one"><i className="pp-write" />of {f.of}</span>}
      {f.rolled !== undefined && <span className="pp-one" role="img" aria-label={`${f.rolled} boxes`}>{Array.from({ length: f.rolled }, (_, i) => <i key={i} className="pp-write" />)}</span>}
      {f.per && <span className="pp-muted">{f.per}</span>}
    </span>
  );
}

/** One column: the features with a field as rows, the passive ones after them as names. */
function Column({ head, rows }: { head: string; rows: PrintFeature[] }) {
  const passive = rows.filter((f) => !hasField(f));
  const name = (f: PrintFeature) => <><FeatureSymbol name={f.name} group={f.group} /><span>{f.name}{f.mark && <Mark slot={f.mark} />}</span></>;
  return (
    <div>
      <h2 className="pp-h print-heading">{head}</h2>
      <ul className="pp-feats">
        {rows.filter(hasField).map((f) => (
          <li key={f.index}>
            <span className="pp-feat-name">{name(f)}</span>
            <Field feature={f} />
            {f.line && <span className="pp-feat-line">{f.line}</span>}
          </li>
        ))}
      </ul>
      {passive.length > 0 && <ul className="pp-passive">{passive.map((f) => <li key={f.index}>{name(f)}</li>)}</ul>}
    </div>
  );
}

/** Class features at the left, feats and traits at the right; one column alone takes the width. */
export function PrintFeatures({ own, other }: { own: PrintFeature[]; other: PrintFeature[] }) {
  const columns = [['Class features', own] as const, ['Feats and traits', other] as const].filter(([, rows]) => rows.length > 0);
  const marks = [...new Set([...own, ...other].flatMap((f) => (f.mark ? [f.mark] : [])))];
  return (
    <div className="print-keep">
      <div className="pp-columns" data-single={columns.length === 1 || undefined}>
        {columns.map(([head, rows]) => <Column key={head} head={head} rows={rows} />)}
      </div>
      {marks.length > 0 && <p className="pp-marks" aria-hidden="true">{marks.map((slot) => <span key={slot}><Mark slot={slot} />{MARKS[slot]}</span>)}</p>}
    </div>
  );
}
