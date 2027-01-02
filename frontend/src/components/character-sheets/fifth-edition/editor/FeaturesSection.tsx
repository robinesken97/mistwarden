// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Features" section: features and traits, proficiencies and languages.

import { useRef, useState } from 'react';
import { Feather } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import { groupFeatures } from '@/utils/featureGroups';
import { classSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { Select } from '@/components/ui/Select';
import { RowGroup } from '@/components/ui/Row';
import { EditorField, EditorHead } from '@/components/campaign/EditorWindow';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { readFeatureEntriesForEditing, FEATURE_USES_MAX, FORETOLD_MAX, type FeatureRecharge, type FeatureRefill } from '@/utils/featureEntries';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { FIFTH_EDITION_PROFICIENCY_BOX_MAX } from '@/constants/sheetLimits';
import BackTo from '@/components/ui/BackTo';
import { defaultUses } from '@/utils/sheetDefaults';
import { cn } from '@/utils/cn';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import { AddRow, AreaEntry, ListRow, NoRows, NumberEntry, TextEntry, type EditorForm } from './shared';

const PROFICIENCIES = [
  ['armor', 'Armor', 'Light Armor, Medium Armor, Shields'],
  ['weapons', 'Weapons', 'Simple Weapons, Martial Weapons, or specific weapons (Daggers, Longswords, Shortbows)'],
  ['tools', 'Tools', "Thieves' Tools, Smith's Tools, Calligrapher's Supplies, Musical Instruments, Vehicles (Land/Water)"],
  ['languages', 'Languages', 'Common, Elvish, Dwarvish, Draconic'],
] as const;
// A value past the rest's name is the uses' `refill` ("long:empty").
const RECHARGE = [
  ['short', 'Short rest'], ['long', 'Long rest'], ['dawn', 'At dawn'], ['none', 'By hand'],
  ['short:empty', 'Short rest, once all are spent'], ['long:empty', 'Long rest, once all are spent'], ['dawn:empty', 'At dawn, once all are spent'],
  ['short:afterRests', 'After 1d4 short or long rests'], ['long:afterRests', 'After 1d4 long rests'],
] as const;
const rechargeOf = (uses: { recharge: FeatureRecharge; refill?: FeatureRefill }) => (uses.refill ? `${uses.recharge}:${uses.refill}` : uses.recharge);

export default function FeaturesSection({ form }: { form: EditorForm }) {
  const { data, update, opened, forgetRow, library } = form;
  const before = readFeatureEntriesForEditing(opened.featuresAndTraits);
  const [open, setOpen] = useState<number | null>(null);
  const features = readFeatureEntriesForEditing(data.featuresAndTraits);
  const groups = readProficiencyGroups(data);
  // A feature shows where it came from, as on the sheet: its class's symbol, its species', background's or feat's.
  const origin = useOriginSymbol(form.campaignId);
  const from = new Map(groupFeatures(data, features).flatMap((group) => group.items.map((item) => [item.index, group] as const)));
  const symbolOf = (index: number, name: string) => {
    const group = from.get(index);
    if (!group || group.kind === 'Other') return <Feather aria-hidden="true" />;
    const src = group.kind === 'Class' || group.kind === 'Subclass' ? classSymbol({ name: (group.kind === 'Class' ? group.name : group.ofClass) ?? '' }).src
      : group.kind === 'Species' ? origin('species', group.name).src
      : group.kind === 'Feat' ? origin('feat', name).src
      : optionSymbol('background').src;
    return <SymbolGlyph src={src} />;
  };
  type Feature = (typeof features)[number];
  /** The uses as they stood when the number was begun: each key is worked out from them, so "1" on the way to "12" cuts nothing for good. */
  const begun = useRef<Feature['uses'] | null>(null);
  const setUses = (index: number, max: number) => change(index, (f) => {
    const { uses, ...other } = f;
    const held = begun.current === null ? uses : begun.current;
    begun.current = held;
    const rest = { ...other, blocksMode: { ...f.blocksMode, uses: 'manual' as const } };
    return max > 0 ? { ...rest, uses: { ...held, max, used: Math.min(held?.used ?? 0, max), recharge: held?.recharge ?? 'long' } } : rest;
  });
  const change = (index: number, next: (f: Feature) => Feature) => update('featuresAndTraits', features.map((f, i) => (i === index ? next(f) : f)));

  return (
    <>
      <RowGroup title="Features and traits" note={`Class features, ${library.edition === '2024' ? 'species' : 'racial'} traits and feats. A description is optional: leave it blank for anything that is just a name.`}>
        {features.length === 0 && <NoRows>No features added yet.</NoRows>}
        {features.map((feature, index) => {
          const uses = feature.uses;
          const was = before[index];
          // What the library counts; for a feature it knows nothing of, what was there on opening.
          const counted = defaultUses(data, features, index, library);
          const given = counted ?? (was && { uses: was.uses });
          const sayUses = (u: typeof uses) => (u ? `${u.max}, ${RECHARGE.find(([value]) => value === rechargeOf(u))![1].toLowerCase()}` : 'no uses');
          return (
            <ListRow key={index}
              symbol={symbolOf(index, feature.name)}
              title={feature.name || 'New feature'}
              parts={[
                uses ? `${uses.max} ${uses.max === 1 ? 'use' : 'uses'}` : null,
                uses ? RECHARGE.find(([value]) => value === rechargeOf(uses))?.[1] : null,
                feature.foretold ? `${feature.foretold.count} foretold` : null,
              ].filter(Boolean)}
              open={open === index}
              onToggle={() => setOpen(open === index ? null : index)}
              removeLabel={`Remove ${feature.name || 'feature'}`}
              onRemove={() => { setOpen(null); forgetRow('featuresAndTraits', index); update('featuresAndTraits', features.filter((_, i) => i !== index)); }}
            >
              <TextEntry label="Name" id={`feature-${index}-name`} aria-label={`Feature ${index + 1} name`} placeholder="Feature name, e.g. Darkvision"
                autoFocus={!feature.name} value={feature.name} onChange={(value) => change(index, (f) => ({ ...f, name: value }))} />
              {was?.name && was.name !== feature.name && <BackTo to={was.name} label="Name" onClick={() => change(index, (f) => ({ ...f, name: was.name }))} />}
              <div className="field-row grid grid-cols-2 gap-x-2">
                <NumberEntry label="Uses" id={`feature-${index}-uses`} aria-label={`Feature ${index + 1} uses`} min={0} max={FEATURE_USES_MAX} fallback={0}
                  value={uses?.max ?? 0}
                  onChange={(max) => setUses(index, max)} onSettle={(max) => { setUses(index, max); begun.current = null; }} />
                <EditorField label="Recharge">
                  <Select aria-label={`Feature ${index + 1} recharge`} className={cn(SELECT_BOX, 'text-left')} disabled={!uses} value={uses ? rechargeOf(uses) : 'long'}
                    onChange={(e) => change(index, (f) => {
                      if (!f.uses) return f;
                      const [recharge, refill] = e.target.value.split(':') as [FeatureRecharge, FeatureRefill?];
                      const { refill: _was, restsLeft: _waited, ...held } = f.uses;
                      return { ...f, uses: { ...held, recharge, ...(refill && { refill }) }, blocksMode: { ...f.blocksMode, uses: 'manual' as const } };
                    })}>
                    {RECHARGE.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </EditorField>
              </div>
              {given && sayUses(uses) !== sayUses(given.uses) && (
                <BackTo to={sayUses(given.uses)} label="Uses" onClick={() => change(index, ({ uses: held, ...f }) => ({
                  ...f, ...(given.uses && { uses: { ...given.uses, used: Math.min(held?.used ?? given.uses.used, given.uses.max) } }),
                  blocksMode: counted ? { ...f.blocksMode, uses: 'computed' as const } : was?.blocksMode,
                }))} />
              )}
              <NumberEntry label="Foretold rolls" id={`feature-${index}-foretold`} aria-label={`Feature ${index + 1} foretold rolls`} min={0} max={FORETOLD_MAX} fallback={0}
                value={feature.foretold?.count ?? 0}
                onChange={(count) => change(index, (f) => {
                  const { foretold: _none, ...rest } = f;
                  return count > 0 ? { ...rest, foretold: { count } } : rest;
                })}>
                {was && (was.foretold?.count ?? 0) !== (feature.foretold?.count ?? 0) && (
                  <BackTo to={was.foretold?.count ?? 0} label="Foretold rolls" onClick={() => change(index, ({ foretold: _typed, ...f }) => ({ ...f, ...(was.foretold && { foretold: was.foretold }) }))} />
                )}
              </NumberEntry>
              <AreaEntry label="Description" id={`feature-${index}-description`} aria-label={`Feature ${index + 1} description`} placeholder="Description (optional)"
                value={feature.description ?? ''} onChange={(value) => change(index, (f) => ({ ...f, description: value }))} />
              {was && (was.description ?? '') !== (feature.description ?? '') && (
                <BackTo to={was.description ? 'the text from before' : 'no text'} label="Description" onClick={() => change(index, (f) => ({ ...f, description: was.description }))} />
              )}
            </ListRow>
          );
        })}
        <AddRow disabled={listIsFull(features)} onClick={() => { setOpen(features.length); update('featuresAndTraits', [...features, { name: '', description: '' }]); }}>
          Add a feature
        </AddRow>
        <ListLimitNote full={listIsFull(features)} />
      </RowGroup>

      <AreaEntry label="Additional Features & Traits" id="fifth-edition-additional-features" rows={6} hint="Detailed descriptions of features, special abilities or notes."
        value={data.additionalFeaturesAndTraits || ''} onChange={(value) => update('additionalFeaturesAndTraits', value)} />

      <EditorHead>Proficiencies and languages</EditorHead>
      {PROFICIENCIES.map(([key, label, placeholder]) => (
        <AreaEntry key={key} label={label} id={`fifth-edition-proficiencies-${key}`} rows={2} placeholder={placeholder} maxLength={FIFTH_EDITION_PROFICIENCY_BOX_MAX}
          value={groups[key] ?? ''} onChange={(value) => update(`proficiencies.${key}`, value)} />
      ))}
    </>
  );
}
