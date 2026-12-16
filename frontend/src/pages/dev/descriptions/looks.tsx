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
import RulesText, { Element, RulesEntries, RulesHead, type Fact, type RulesLook } from '@/components/common/RulesText';
import type { FactSymbolName } from '@/components/common/factSymbols';
import { AREA_ELEMENT_STYLES } from '@/components/campaign/map/layers/drawAreas';
import { areaInWords } from '@/utils/spells';
import { itemType } from '@/utils/libraryRowContent';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import { ABILITY_KEYS, abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import type { NpcStatBlock } from '@/types';
import { FIGHTER } from './srdSamples';
import { MARKS } from './marks';
import { UNITS, classParts, featuresByLevel } from './units';

type SourceFrom = Parameters<typeof SourceHint>[0]['from'];

type Head = 1 | 2;

/** A unit of text with its hand-made marks. */
const Unit = ({ id, look }: { id: string; look: RulesLook }) => <RulesText text={UNITS[id]} marks={MARKS[id]} look={look} />;

// ── Class ──

/** The groups of a card: each under its accent sub-header, a hairline between them with 16 px of ink on both sides, the text under a head 12 px of ink, rows 16 (index.css). */
const DETAILS = 'library-row-details flex flex-col';

/** The symbol of each fact of a class's head. */
const CLASS_FACT_SYMBOL: Record<string, FactSymbolName> = {
  'Hit Dice': 'hitDice', 'Hit Points at 1st Level': 'hitPoints', 'Hit Points at Higher Levels': 'hitPoints', Armor: 'armor', Weapons: 'weapons', Tools: 'tools',
  'Saving Throws': 'savingThrows', Skills: 'skills',
};

/** A fact whose value is a unit of text with its hand-made marks. */
const marked = (label: string, symbol: FactSymbolName, id: string, look: RulesLook, text = UNITS[id]): Fact => ({ label, symbol, text, value: <RulesText text={text} marks={MARKS[id]} look={look} /> });

export function ClassLook({ look, head, from }: { look: RulesLook; head: Head; from: SourceFrom }) {
  const { facts } = classParts(FIGHTER.description);
  const features = featuresByLevel(FIGHTER.featureTexts, FIGHTER.progression.levels);
  return (
    <div className={DETAILS}>
      <RulesHead head={head} facts={facts.map(([label]) => marked(label, CLASS_FACT_SYMBOL[label], `fighter:fact:${label}`, look))} />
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
const plain = (label: string, symbol: FactSymbolName, text: string): Fact => ({ label, symbol, text, value: text });
const itemFacts = (item: ItemSummary): Fact[] => [
  ...(item.rarity ? [plain('Rarity', 'rarity', itemType(item.rarity).label)] : []),
  ...(item.requiresAttunement ? [plain('Attunement', 'attunement', item.attunementNote ? `Required (${item.attunementNote})` : 'Required')] : []),
];

export function ItemBody({ item, look, head }: { item: ItemSummary; look: RulesLook; head: Head }) {
  return (
    <>
      <RulesHead head={head} facts={itemFacts(item)} />
      <Unit id="flame-tongue" look={look} />
    </>
  );
}

export function ItemLook({ item, look, head, from }: { item: ItemSummary; look: RulesLook; head: Head; from: SourceFrom }) {
  return (
    <BlockStack className="library-row-details">
      <ItemBody item={item} look={look} head={head} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Spell ──

/** A damage type's element reads with its damage symbol ("Fire"), the others ("Water") plain. */
const elementWords = (element: string, name: string): ReactNode => (
  (DAMAGE_TYPES as readonly string[]).includes(element) ? <Element kind="dmg" name={element}>{name}</Element> : name
);

export function SpellLook({ spell, id, look, head, from }: { spell: SpellSummary; id: string; look: RulesLook; head: Head; from: SourceFrom }) {
  // The row above has the level, the school and the range, so the range is not a fact here.
  const facts: Fact[] = [
    ...(spell.castingTime ? [plain('Casting time', 'castingTime', spell.castingTime)] : []),
    ...(spell.duration ? [plain('Duration', 'duration', spell.duration)] : []),
    ...(spell.area ? [{
      label: 'Area', symbol: 'area' as const, text: `${areaInWords(spell.area)}, ${AREA_ELEMENT_STYLES[spell.element].name}`,
      value: <>{areaInWords(spell.area)}, {elementWords(spell.element, AREA_ELEMENT_STYLES[spell.element].name)}</>,
    }] : []),
    ...(spell.components ? [plain('Components', 'components', spell.components)] : []),
    ...(spell.concentration ? [plain('Concentration', 'concentration', 'Required')] : []),
    ...(spell.ritual ? [plain('Ritual', 'ritual', 'Can be cast as a ritual')] : []),
  ];
  return (
    <BlockStack className="library-row-details">
      <RulesHead head={head} facts={facts} />
      <Unit id={id} look={look} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Creature ──

/**
 * The six scores as the sheet's ability block sets them (FifthEditionCharacterView: the symbol and the short name in the accent on 13 px caps, tracked, the score and
 * its modifier under them in 18 px; three in a row, six from a container of 34rem). The sheet draws it inline, so these are its classes, not a shared component.
 */
function AbilityTiles({ abilities }: { abilities: NpcStatBlock['abilities'] }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-3 gap-x-2 gap-y-3 @min-[34rem]:grid-cols-6">
        {ABILITY_KEYS.map((key) => (
          <div key={key} className="flex min-w-0 flex-col items-center gap-0.5 py-1.5">
            <b className="flex h-[1.2em] items-center gap-1 text-[13px] font-semibold tracking-[.08em] [color:var(--sheet-accent,var(--color-brand-ink))]">
              <AbilityIcon ability={({ str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const)[key]} size={14} className="shrink-0" />
              <span className="uppercase [text-box:trim-both_cap_alphabetic]">{key}</span>
            </b>
            <span className="text-lg leading-[1.2] text-ink lining-nums tabular-nums">{abilities[key]} <span className="text-ink-secondary">({formatModifier(abilityModifier(abilities[key]))})</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CreatureLook({ statBlock, look, head, from }: { statBlock: NpcStatBlock; look: RulesLook; head: Head; from: SourceFrom }) {
  // The row above has the challenge rating, the size and the type ("Large Beast"), so the size is not a fact here.
  const unit = (label: string, symbol: FactSymbolName, id: string, text?: string) => marked(label, symbol, id, look, text);
  return (
    <div className={DETAILS}>
      <BlockStack>
        <RulesHead head={head} labelWidth="7.5rem" facts={[
          plain('Armor Class', 'armorClass', String(statBlock.ac)),
          unit('Hit Points', 'hitPoints', 'spider:fact:Hit Points'),
          unit('Speed', 'speed', 'spider:fact:Speed', statBlock.speed),
        ]} />
        <AbilityTiles abilities={statBlock.abilities} />
        <RulesHead head={head} labelWidth="7.5rem" facts={[
          unit('Skills', 'skills', 'spider:fact:Skills'),
          plain('Alignment', 'alignment', statBlock.alignment ?? ''),
          unit('Senses', 'senses', 'spider:fact:Senses', statBlock.senses ?? ''),
          plain('Experience', 'experience', `${statBlock.xp} XP`),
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
