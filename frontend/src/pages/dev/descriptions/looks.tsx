// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// ============================================
// The pilot's detail compositions: what goes inside the real opened rows (pages/dev/Descriptions.tsx has the shells) in look A or B. Facts first
// (RulesFacts), then the text (RulesText); what the row above already says (its line, its ring, its pill) is not said again. Every group is a Block
// (parts 12 px apart), the groups 24 apart (BlockStack).
// ============================================

import { type ReactNode } from 'react';
import { BlockStack } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SourceHint } from '@/components/campaign/LibraryRow';
import RulesText, { RulesEntries, RulesFacts, type RulesLook } from '@/components/common/RulesText';
import { AREA_ELEMENT_STYLES } from '@/components/campaign/map/layers/drawAreas';
import { areaInWords } from '@/utils/spells';
import { itemType } from '@/utils/libraryRowContent';
import { ABILITY_KEYS, abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import type { NpcStatBlock } from '@/types';
import { FIGHTER } from './srdSamples';
import { MARKS } from './marks';
import { UNITS, classParts, featuresByLevel } from './units';

type SourceFrom = Parameters<typeof SourceHint>[0]['from'];

/** A unit of text with its hand-made marks. */
const Unit = ({ id, look }: { id: string; look: RulesLook }) => <RulesText text={UNITS[id]} marks={MARKS[id]} look={look} />;

// ── Class ──

/** The groups of a card: each under its accent sub-header, a hairline between them with 16 px of ink on both sides, the text under a head 12 px of ink, rows 16 (index.css). */
const DETAILS = 'library-row-details flex flex-col';

export function ClassLook({ look, from }: { look: RulesLook; from: SourceFrom }) {
  const { facts } = classParts(FIGHTER.description);
  const features = featuresByLevel(FIGHTER.featureTexts, FIGHTER.progression.levels);
  return (
    <div className={DETAILS}>
      <RulesFacts rows={facts.map(([label, value]) => [label, <RulesText key={label} text={value} marks={MARKS[`fighter:fact:${label}`]} look={look} />, value.length > 40] as const)} />
      {/* A text under its head: 12 px of ink (a list of rows under one is 16). */}
      <RowGroup as="div" headAs="h4" title="Equipment" className="row-group-ruled [--sub-gap:.75rem]">
        <Unit id="fighter:equipment" look={look} />
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Features">
        <RulesEntries entries={features.map((f) => ({ name: f.name, tag: `Level ${f.level}`, body: <Unit id={`fighter:feature:${f.name}`} look={look} /> }))} />
      </RowGroup>
      <div className="mt-6"><SourceHint from={from} /></div>
    </div>
  );
}

// ── Item ──

/** What the row above does not say: the rarity (its ring only has the colour) and the attunement. */
const itemFacts = (item: ItemSummary): Array<readonly [string, ReactNode]> => [
  ...(item.rarity ? [['Rarity', itemType(item.rarity).label] as const] : []),
  ...(item.requiresAttunement ? [['Attunement', item.attunementNote ? `Required (${item.attunementNote})` : 'Required'] as const] : []),
];

export function ItemBody({ item, look }: { item: ItemSummary; look: RulesLook }) {
  return (
    <>
      <RulesFacts rows={itemFacts(item)} />
      <Unit id="flame-tongue" look={look} />
    </>
  );
}

export function ItemLook({ item, look, from }: { item: ItemSummary; look: RulesLook; from: SourceFrom }) {
  return (
    <BlockStack className="library-row-details">
      <ItemBody item={item} look={look} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Spell ──

export function SpellLook({ spell, id, look, from }: { spell: SpellSummary; id: string; look: RulesLook; from: SourceFrom }) {
  // The row above has the level, the school and the range.
  const all: Array<readonly [string, string | null]> = [
    ['Casting time', spell.castingTime],
    ['Components', spell.components],
    ['Duration', spell.duration],
    ['Area', spell.area ? `${areaInWords(spell.area)}, ${AREA_ELEMENT_STYLES[spell.element].name}` : null],
    ['Also', [spell.concentration && 'Concentration', spell.ritual && 'Ritual'].filter(Boolean).join(', ') || null],
  ];
  const rows = all.filter((r): r is readonly [string, string] => !!r[1]);
  return (
    <BlockStack className="library-row-details">
      <RulesFacts rows={rows} />
      <Unit id={id} look={look} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Creature ──

/** The six scores as tiles: symbol over the short name, the score, its modifier. */
function AbilityTiles({ abilities }: { abilities: NpcStatBlock['abilities'] }) {
  return (
    <div className="grid grid-cols-6 text-center">
      {ABILITY_KEYS.map((key) => (
        <div key={key} className="flex flex-col items-center gap-1">
          <AbilityIcon ability={({ str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const)[key]} size={14} className="text-ink-secondary" />
          <span className="text-xs leading-4 font-bold tracking-[.05em] text-ink-secondary uppercase [text-box:trim-both_cap_alphabetic]">{key}</span>
          <span className="text-base leading-5 font-semibold text-ink [font-variant-numeric:lining-nums] [text-box:trim-both_cap_alphabetic]">{abilities[key]}</span>
          <span className="text-sm leading-5 text-ink-muted [font-variant-numeric:lining-nums] [text-box:trim-both_cap_alphabetic]">{formatModifier(abilityModifier(abilities[key]))}</span>
        </div>
      ))}
    </div>
  );
}

export function CreatureLook({ statBlock, look, from }: { statBlock: NpcStatBlock; look: RulesLook; from: SourceFrom }) {
  const text = (id: string) => <RulesText text={UNITS[id]} marks={MARKS[id]} look={look} />;
  const [size] = (statBlock.creatureType ?? '').split(' ');
  return (
    <div className={DETAILS}>
      <BlockStack>
        <RulesFacts labelWidth="5.5rem" rows={[
          ['Armor Class', String(statBlock.ac)],
          ['Hit Points', text('spider:fact:Hit Points')],
          ['Speed', statBlock.speed],
        ]} />
        <AbilityTiles abilities={statBlock.abilities} />
        <RulesFacts labelWidth="5.5rem" rows={[
          ['Skills', text('spider:fact:Skills')],
          ['Senses', <RulesText key="senses" text={statBlock.senses ?? ''} marks={MARKS['spider:fact:Senses']} look={look} />],
          ['Size', size],
          ['Alignment', statBlock.alignment ?? ''],
          ['Experience', `${statBlock.xp} XP`],
        ]} />
      </BlockStack>
      <RowGroup as="div" headAs="h4" title="Traits" className="row-group-ruled">
        <RulesEntries entries={(statBlock.traits ?? []).map((t) => ({ name: t.name, body: <Unit id={`spider:trait:${t.name}`} look={look} /> }))} />
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Actions">
        <RulesEntries entries={(statBlock.actions ?? []).map((a) => ({ name: a.name, body: <Unit id={`spider:action:${a.name}`} look={look} /> }))} />
      </RowGroup>
      <div className="mt-6"><SourceHint from={from} /></div>
    </div>
  );
}
