// Added for Mistwarden on 2027-01-02.
/**
 * The last step of a change of class, species or background: what goes, what comes, what changes and what stays, read from
 * the plan (utils/originChange.ts) before anything is saved. A row a kind, so that twelve features are one row to read.
 */
import type { ReactNode } from 'react';
import { Award, CheckCheck, CircleCheckBig, Feather, Footprints, Heart, PenLine, ShieldCheck, Sparkles, Swords } from 'lucide-react';
import { Change, ListGroup, type ListRow } from '@/components/common/ChangeList';
import { grantIcon } from '@/components/character/builder/lists';
import { EquipmentSymbol } from '@/components/character/stepSymbols';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import { RowGroup } from '@/components/ui/Row';
import { ORDINAL } from '@/utils/featureUses';
import type { DieFace } from '@/utils/rollFormula';
import type { ChangedKind, ChangedRow } from '@/utils/originChange';
import type { Ability } from '@/utils/levelUp';
import { CUSTOM_ORIGIN } from '@/utils/rules/scoreParts';

const glyph = (what: 'armor' | 'weapon' | 'tool' | 'language') => { const Icon = grantIcon(what, ''); return <Icon aria-hidden="true" />; };
/** The kinds that are names, in the order they are told. */
const KINDS: ReadonlyArray<readonly [ChangedKind, string, ReactNode]> = [
  ['feature', 'Features', <Feather aria-hidden="true" />],
  ['feat', 'Feats', <Award aria-hidden="true" />],
  ['choice', 'Choices', <CheckCheck aria-hidden="true" />],
  ['save', 'Saving throws', <ShieldCheck aria-hidden="true" />],
  ['skill', 'Skills', <CircleCheckBig aria-hidden="true" />],
  ['expertise', 'Expertise', <CheckCheck aria-hidden="true" />],
  ['armor', 'Armor', glyph('armor')],
  ['weapons', 'Weapons', glyph('weapon')],
  ['tools', 'Tools', glyph('tool')],
  ['languages', 'Languages', glyph('language')],
  ['spell', 'Spells', <Sparkles aria-hidden="true" />],
  ['attack', 'Attacks', <Swords aria-hidden="true" />],
  ['item', 'Equipment', <EquipmentSymbol />],
];

/** A row a kind with its names, each said once with how many there are. */
function named(rows: readonly ChangedRow[]): ListRow[] {
  return KINDS.flatMap(([kind, title, symbol]): ListRow[] => {
    const counts = new Map<string, number>();
    for (const r of rows) if (r.what === kind) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
    return counts.size ? [{ id: kind, symbol, title, parts: [...counts].map(([name, n]) => (n > 1 ? `${name} × ${n}` : name)) }] : [];
  });
}

const figure = (r: ChangedRow): ListRow => {
  const change = (unit = '') => <Change from={`${r.from ?? 0}${unit}`} to={`${r.to ?? 0}${unit}`} />;
  const id = `${r.what}-${r.name}`;
  if (r.what === 'score') return { id, symbol: <AbilityIcon ability={r.name.toLowerCase() as Ability} />, title: r.name, trailing: change() };
  if (r.what === 'hitPoints') return { id, symbol: <Heart aria-hidden="true" />, title: r.name, trailing: change() };
  if (r.what === 'hitDie') return { id, symbol: <DieIcon face={r.to as DieFace} className="text-inherit!" />, title: 'Hit die', trailing: <Change from={`d${r.from}`} to={`d${r.to}`} /> };
  if (r.what === 'speed') return { id, symbol: <Footprints aria-hidden="true" />, title: r.name, parts: ['In feet'], trailing: change() };
  if (r.what === 'darkvision') return { id, symbol: <StateIcon name="eye" />, title: r.name, parts: ['In feet'], trailing: change() };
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
  keepGear: boolean;
  onKeepGear: (keep: boolean) => void;
}

/** What goes and what comes. */
export function GoesAndComes({ rows, was, now }: Pick<WhatChangesProps, 'rows' | 'was' | 'now'>) {
  const rolls = rows.filter((r) => r.what === 'hitPointRoll');
  const goes = [
    ...named(rows.filter((r) => r.group === 'taken')),
    ...(rolls.length ? [{ id: 'rolls', symbol: <Heart aria-hidden="true" />, title: 'Hit points you rolled', parts: rolls.map((r) => `${r.name}: ${r.from}`) }] : []),
  ];
  return (
    <>
      <ListGroup name="What goes" note={`What ${was} gave.`} rows={goes} />
      <ListGroup name="What comes" note={`What ${now} gives.`} rows={named(rows.filter((r) => r.group === 'added'))} />
    </>
  );
}

/** What gets another number, what stays and why, and whether the gear is traded. */
export function ChangesAndStays({ rows, maximum, was, now, keepGear, onKeepGear }: WhatChangesProps) {
  const kept = (why: ChangedRow['why']) => rows.filter((r) => r.group === 'kept' && r.why === why);
  const changes = rows.filter((r) => r.group === 'changed').map((r) => (r.what === 'hitPoints' && maximum !== undefined ? { ...r, to: maximum } : r)).filter((r) => r.from !== r.to);
  const carried = kept('carried');
  /** Lines on scores and slots: no names, but something said. */
  const said = (why: ChangedRow['why']): ListRow[] => kept(why).flatMap((r): ListRow[] => {
    if (r.what === 'slots') return [{ id: 'slots', symbol: <Sparkles aria-hidden="true" />, title: 'Spell slots', parts: ['Their numbers were typed by hand'] }];
    if (r.what !== 'score') return [];
    return [r.name === CUSTOM_ORIGIN
      ? { id: 'custom', symbol: <PenLine aria-hidden="true" />, title: 'Custom origin', parts: ['Its ability score bonuses stay', `Those of ${now} do not come`] }
      : { id: r.name, symbol: <PenLine aria-hidden="true" />, title: r.name, parts: ['In the ability scores themselves'] }];
  });
  const gear = keepGear || rows.some((r) => r.what === 'item');
  return (
    <>
      <ListGroup name="New values" rows={changes.map(figure)}
        note={changes.some((r) => r.why === 'assumed') ? `The sheet does not say what its scores are made of. The bonuses of ${was} are taken off as the library has them.` : undefined} />
      {gear && (
        <RowGroup title="Starting gear" icon={<EquipmentSymbol />} as="div">
          <SettingsRow label="Keep the old starting gear" hint={keepGear ? 'No equipment goes and none comes.' : `What ${was} started with goes, as far as it is still there.`}>
            <OnOff label="Keep the old starting gear" checked={keepGear} onChange={onKeepGear} />
          </SettingsRow>
        </RowGroup>
      )}
      <ListGroup name="What stays" note="Added by hand, or from something else." rows={[
        ...(carried.length ? [{ id: 'carried', symbol: <Award aria-hidden="true" />, title: 'Ability score improvements', parts: carried.map((r) => `Level ${r.name.split(' ').pop()}`) }] : []),
        ...named(kept('own')), ...said('own'),
      ]} />
      <ListGroup name="Please check" note={`These stay, because the sheet does not say where they are from. Take out with Edit what came from ${was}.`} rows={[...named(kept('unsure')), ...said('unsure')]} />
    </>
  );
}
