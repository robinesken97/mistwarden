// Added for Mistwarden on 2027-01-02.
/**
 * The last step of a change of class, species or background: what goes, what comes, what changes and what stays, read from
 * the plan (utils/originChange.ts) before anything is saved. A row a kind, so that twelve features are one row to read.
 */
import { useState, type ReactNode } from 'react';
import { Award, CheckCheck, CircleCheckBig, Feather, Footprints, Heart, PenLine, Shield, ShieldCheck, Sparkles, Swords } from 'lucide-react';
import { Change, ListGroup, type ListRow } from '@/components/common/ChangeList';
import { grantIcon } from '@/components/character/builder/lists';
import { firstSentence } from '@/components/character/builder/originSteps';
import { EquipmentSymbol } from '@/components/character/stepSymbols';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import RuleText from '@/components/ui/RuleText';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import { RowGroup } from '@/components/ui/Row';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { readFeatureEntries } from '@/utils/featureEntries';
import { ORDINAL } from '@/utils/featureUses';
import { abilityCode } from '@/utils/libraryRowMeta';
import type { DieFace } from '@/utils/rollFormula';
import type { ChangedKind, ChangedRow } from '@/utils/originChange';
import type { Ability } from '@/utils/levelUp';
import { CUSTOM_ORIGIN } from '@/utils/rules/scoreParts';

const glyph = (what: 'armor' | 'weapon' | 'tool' | 'language') => { const Icon = grantIcon(what, ''); return <Icon aria-hidden="true" />; };
/** The kinds that are names, in the order they are told. */
const KINDS: ReadonlyArray<readonly [ChangedKind, string, ReactNode]> = [
  ['feature', 'Features', <Feather aria-hidden="true" />],
  ['feat', 'Feats', <Award aria-hidden="true" />],
  ['ownText', 'Texts of your own', <PenLine aria-hidden="true" />],
  ['choice', 'Choices', <CheckCheck aria-hidden="true" />],
  ['save', 'Saving throws', <ShieldCheck aria-hidden="true" />],
  ['skill', 'Skills', <CircleCheckBig aria-hidden="true" />],
  ['expertise', 'Expertise', <CheckCheck aria-hidden="true" />],
  ['armor', 'Armor proficiencies', glyph('armor')],
  ['weapons', 'Weapon proficiencies', glyph('weapon')],
  ['tools', 'Tool proficiencies', glyph('tool')],
  ['languages', 'Languages', glyph('language')],
  ['spell', 'Spells', <Sparkles aria-hidden="true" />],
  ['attack', 'Attacks', <Swords aria-hidden="true" />],
  ['item', 'Equipment', <EquipmentSymbol />],
];

/** A row a kind with its names, each said once with how many there are. */
function named(rows: readonly ChangedRow[]): ListRow[] {
  return KINDS.flatMap(([kind, title, symbol]): ListRow[] => {
    const counts = new Map<string, number>();
    // The library writes a list as a sentence, cut at its commas. A choice in it stays whole: "Artisan's tools of your choice: smith's tools, brewer's supplies, or mason's tools".
    const names = rows.filter((r) => r.what === kind).map((r) => r.name).join('\n').replace(/: [^\n]+\n(?:(?!or )[^\n]+\n)*or /g, (choice) => choice.replace(/\n/g, ', ')).split('\n').filter(Boolean);
    for (const n of names) { const name = `${n.charAt(0).toUpperCase()}${n.slice(1)}`; counts.set(name, (counts.get(name) ?? 0) + 1); }
    return counts.size ? [{ id: kind, symbol, title, parts: [...counts].map(([name, n]) => (n > 1 ? `${name} × ${n}` : name)) }] : [];
  });
}

/** The rows of a group. That of its features opens and tells what each one does, as `sheet` has them. */
function NamedGroup({ name, note, rows, more = [], sheet }: { name: string; note: string; rows: readonly ChangedRow[]; more?: ListRow[]; sheet: FifthEditionCharacterData }) {
  const [open, setOpen] = useState(false);
  const texts = new Map(readFeatureEntries(sheet.featuresAndTraits).map((f) => [f.name, firstSentence(f.description)]));
  // "Cantrip" says nothing alone: it goes with the spell chosen for it, where the sheet has that on record.
  const cantrip = (feature: string) => {
    const spells = /cantrip$/i.test(feature) ? (sheet.originPicks ?? []).flatMap((p) => (p.id.startsWith('lesson:') && p.id.endsWith(`:${feature.toLowerCase()}`) ? p.names : [])) : [];
    return spells.length === 1 ? spells[0] : undefined;
  };
  const label = (feature: string) => { const spell = cantrip(feature); return spell ? `${feature} (${spell})` : feature; };
  // Said there, it is not said again under Spells.
  const said = rows.flatMap((r) => (r.what === 'feature' ? cantrip(r.name) ?? [] : []));
  const told = [...new Set(rows.flatMap((r) => (r.what === 'feature' && texts.get(r.name) ? [r.name] : [])))];
  return (
    <ListGroup name={name} note={note} rows={[...named(rows.filter((r) => !(r.what === 'spell' && said.includes(r.name))).map((r) => (r.what === 'feature' ? { ...r, name: label(r.name) } : r))).map((row) => (row.id !== 'feature' || !told.length ? row : {
      // Open, the line names only what has no head below.
      ...row, parts: open ? row.parts?.filter((p) => !told.some((n) => label(n) === p)) : row.parts, open, onToggle: () => setOpen(!open), chevron: true,
      details: { actions: <div className="flex flex-col gap-3">{told.map((n) => <p key={n}><b className="font-semibold text-ink">{label(n)}.</b> <RuleText text={texts.get(n)!} /></p>)}</div> },
    })), ...more]} />
  );
}

const figure = (r: ChangedRow): ListRow => {
  const change = (unit = '') => <Change words from={`${r.from ?? 0}${unit}`} to={`${r.to ?? 0}${unit}`} />;
  const id = `${r.what}-${r.name}`;
  if (r.what === 'score') return { id, symbol: <AbilityIcon ability={r.name.toLowerCase() as Ability} />, title: abilityCode(r.name), trailing: change() };
  if (r.what === 'hitPoints') return { id, symbol: <Heart aria-hidden="true" />, title: r.name, trailing: change() };
  if (r.what === 'hitDie') return { id, symbol: <DieIcon face={r.to as DieFace} className="text-inherit!" />, title: 'Hit Die', trailing: <Change words from={`d${r.from}`} to={`d${r.to}`} /> };
  if (r.what === 'armorClass') return { id, symbol: <Shield aria-hidden="true" />, title: r.name, trailing: change() };
  if (r.what === 'speed') return { id, symbol: <Footprints aria-hidden="true" />, title: r.name, trailing: change(' ft') };
  if (r.what === 'darkvision') return { id, symbol: <StateIcon name="eye" />, title: r.name, trailing: change(' ft') };
  const level = /^Level (\d)$/.exec(r.name)?.[1];
  return { id, symbol: <Sparkles aria-hidden="true" />, title: level ? `${ORDINAL[Number(level) - 1]}-level slots` : r.name, trailing: change() };
};

export interface WhatChangesProps {
  rows: readonly ChangedRow[];
  /** The hit point maximum with the new class's dice as chosen; the plan counts their average. */
  maximum?: number;
  /** The class, species or background that goes, and the one that comes. */
  was: string;
  now: string;
  /** The sheet as it is, and as it will be. */
  before: FifthEditionCharacterData;
  after: FifthEditionCharacterData;
}

/** Whether the gear is traded: over both columns, in sight before anything is scrolled. */
export function StartingGear({ was, now, keep, onKeep }: { was: string; now: string; keep: boolean; onKeep: (keep: boolean) => void }) {
  return (
    <RowGroup title="Starting gear" icon={<EquipmentSymbol />} as="div">
      <SettingsRow label="Keep the old starting gear" hint={keep ? 'No equipment goes and none comes.' : `Off: ${was}'s starting gear is removed and ${now}'s is added.`}>
        <OnOff label="Keep the old starting gear" checked={keep} onChange={onKeep} />
      </SettingsRow>
    </RowGroup>
  );
}

/** What goes and what comes. */
export function GoesAndComes({ rows, was, now, before, after }: WhatChangesProps) {
  const rolls = rows.filter((r) => r.what === 'hitPointRoll');
  return (
    <>
      <NamedGroup name="What goes" note={`What ${was} gave.`} sheet={before} rows={rows.filter((r) => r.group === 'taken')} more={
        rolls.length ? [{ id: 'rolls', symbol: <Heart aria-hidden="true" />, title: 'Hit points you rolled', parts: rolls.map((r) => `${r.name}: ${r.from}`) }] : []
      } />
      <NamedGroup name="What comes" note={`What ${now} gives.`} sheet={after} rows={rows.filter((r) => r.group === 'added')} />
    </>
  );
}

/** What gets another number. */
export function NewValues({ rows, maximum, was }: WhatChangesProps) {
  const changes = rows.filter((r) => r.group === 'changed').map((r) => (r.what === 'hitPoints' && maximum !== undefined ? { ...r, to: maximum } : r)).filter((r) => r.from !== r.to);
  return (
    <ListGroup name="New values" rows={changes.map(figure)}
      note={changes.some((r) => r.why === 'assumed') ? `The sheet does not say what its scores are made of. The bonuses of ${was} are taken off as the library has them.` : undefined} />
  );
}

/** What stays and why. */
export function WhatStays({ rows, was, now, before, after }: WhatChangesProps) {
  const kept = (why: ChangedRow['why']) => rows.filter((r) => r.group === 'kept' && r.why === why);
  const carried = kept('carried');
  /** Lines on scores and slots: no names, but something said. */
  const said = (why: ChangedRow['why']): ListRow[] => kept(why).flatMap((r): ListRow[] => {
    if (r.what === 'slots') return [{ id: 'slots', symbol: <Sparkles aria-hidden="true" />, title: 'Spell slots', parts: ['Their numbers were typed by hand'] }];
    if (r.what !== 'score') return [];
    return [r.name === CUSTOM_ORIGIN
      ? { id: 'custom', symbol: <PenLine aria-hidden="true" />, title: 'Custom origin', parts: ['Its ability score bonuses stay.', `Those of ${now} do not come.`] }
      : { id: r.name, symbol: <PenLine aria-hidden="true" />, title: r.name, parts: ['In the ability scores themselves'] }];
  });
  const both = kept('both');
  // Spells are said to stay only where some do.
  const spells = (sheet: FifthEditionCharacterData) => [...sheet.spellcasting?.cantrips ?? [], ...sheet.spellcasting?.spells ?? []].map((s) => (typeof s === 'string' ? s : s.name));
  const spellsStay = spells(before).some((s) => spells(after).includes(s));
  return (
    <>
      <NamedGroup name="What stays" note={spellsStay ? 'Level, gold, other spells and everything you added stay.' : 'Level, gold and everything you added stay.'} sheet={after} rows={kept('own')} more={[
        ...said('own'),
        ...(both.length ? [{ id: 'both', symbol: <CheckCheck aria-hidden="true" />, title: 'Given by both', parts: both.map((r) => (r.what === 'save' ? `${r.name} saving throw` : r.name)) }] : []),
        ...(carried.length ? [{ id: 'carried', symbol: <Award aria-hidden="true" />, title: 'Ability score improvements', parts: carried.map((r) => `Level ${r.name.split(' ').pop()}`) }] : []),
      ]} />
      <ListGroup name="Please check" note={`These stay, because the sheet does not say where they are from. Take out with Edit what came from ${was}.`} rows={[...named(kept('unsure')), ...said('unsure')]} />
    </>
  );
}
