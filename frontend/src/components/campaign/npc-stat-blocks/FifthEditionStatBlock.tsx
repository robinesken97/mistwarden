/**
 * FifthEditionStatBlock
 * 5E-styled NPC stat block with the classic parchment/red-accent look,
 * adapted to fit CozyVTT's warm aesthetic.
 */

import type { ReactNode } from 'react';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Award, CirclePlus, Dices, Eye, Footprints, PawPrint, Shield, Sword, Target, Zap, type LucideIcon } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { RollOption } from '@/utils/characterRolls';
import { actionRolls, buildNpcRolls } from '@/utils/npcRolls';
import { formatSaveList, formatSkillList } from './statBlockProficiency';
import { ABILITY_KEYS, abilityModifier, formatModifier, skillLabel } from '@/utils/rules/fifthEdition';
import { SHEET_COLUMN } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { SheetHead } from '@/components/character-sheets/fifth-edition/components/SheetHead';
import { Fact, FactList, DamageWords, FACT_ICON, PART_ICON, SenseParts, parseSenses, speedParts } from '@/components/character-sheets/fifth-edition/components/FactList';
import ElementIcon from '@/components/ui/ElementIcon';
import { cn } from '@/utils/cn';
import type { CreatureParts, EntryList } from '@/components/campaign/map/creatureParts';

type Entry = { name: string; description: string };

interface Props {
  statBlock: NpcStatBlock;
  tokenName: string;
  /** Leaves the name out, for a card whose header names the creature. */
  headless?: boolean;
  /**
   * Given, the saves, skills and actions get buttons that roll them, as the
   * roll picker's rows do (utils/npcRolls.ts): a stat block card's.
   */
  onRoll?: (expression: string, purpose: string) => void;
  /** The GM's controls for what the creature has spent (map/creatureParts.tsx): a stat block card's. */
  creature?: CreatureParts;
  /**
   * The block as a 5E sheet's page (a character in a form): the sheet's width, type and section titles, and the sheet's own parts where
   * both have one, so a hit point, a save, a skill or an attack looks and rolls the same on either page.
   */
  sheet?: StatBlockSheetParts;
}

export interface StatBlockSheetParts {
  /** The hit points beside the facts. */
  hitPoints: ReactNode;
  /** The creature's initiative bonus. */
  initiative: string;
  /** The spell held, if one is. */
  concentration?: ReactNode;
  /** The scores with their saves. */
  abilities: ReactNode;
  skills: ReactNode;
  /** The sheet's Actions and Reactions; given the block's own, written out, to stand first in each. */
  actions: (actions: ReactNode, reactions: ReactNode) => ReactNode;
  /** The actions every creature has. */
  standard: ReactNode;
  /** What stays on the character in a form: its conditions and active effects, the sheet's own blocks. Last in the second column. */
  state: ReactNode;
  /** `standard` is the long list of a fight's turn: it has the second column to itself. Out of a fight it is one line under the traits. */
  onTurnList: boolean;
}

export interface RollButton {
  label: ReactNode;
  /** What a tap rolls through `onRoll`; a button without one only does `onClick`. */
  roll?: RollOption;
  onClick?: () => void;
  /** The dice a button without `roll` throws itself, for its symbol. */
  die?: string;
  disabled?: boolean;
  /** Read out in place of the label, where that alone does not say of what. */
  name?: string;
}

/** Buttons in two columns, under the line they belong to. */
export function RollButtons({ rolls, onRoll, className = 'grid grid-cols-2 gap-2 py-1' }: {
  rolls: RollButton[];
  onRoll: (expression: string, purpose: string) => void;
  className?: string;
}) {
  if (rolls.length === 0) return null;
  return (
    <div className={className}>
      {rolls.map(({ label, roll, onClick, die, disabled, name }, i) => {
        const dice = roll?.expression ?? die;
        return (
          <button
            key={`${i}:${roll?.purpose ?? name}`}
            type="button"
            title={dice && `Roll ${dice}`}
            aria-label={name}
            disabled={disabled}
            onClick={() => { if (roll) onRoll(roll.expression, roll.purpose); onClick?.(); }}
            className="inline-flex h-8 pointer-coarse:h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-ink/15 bg-ink/5 px-3 text-xs font-semibold text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40 disabled:hover:bg-ink/5"
          >
            {dice && <Dices className="size-3.5 shrink-0" aria-hidden="true" />}
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

const abilityMod = (score: number) => formatModifier(abilityModifier(score));

export default function FifthEditionStatBlock({ statBlock, tokenName, headless = false, onRoll, creature, sheet }: Props) {
  if (sheet) return <SheetStatBlock statBlock={statBlock} parts={sheet} />;
  // The saves and skills the block lists, each with the roll the picker offers for it.
  const rolls = onRoll ? buildNpcRolls(statBlock, 'FIFTH_EDITION') : null;
  const saveRolls = rolls ? ABILITY_KEYS.flatMap((ability, i) => {
    const bonus = statBlock.savingThrows?.[ability];
    return typeof bonus === 'number' ? [{ label: `${ability.toUpperCase()} ${formatModifier(bonus)}`, roll: rolls.savingThrows[i] }] : [];
  }) : [];
  const skillRolls = rolls ? Object.entries(statBlock.skills ?? {})
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
    .map(([key, bonus], i) => ({ label: `${skillLabel(key)} ${formatModifier(bonus)}`, roll: rolls.skills[i] })) : [];
  return (
    <div className="space-y-2 text-xs text-ink">
      {/* ── Header ── */}
      <div className="border-b-2 border-warning/40 pb-1.5">
        {!headless && <h3 className="text-sm font-bold text-warning-ink">{tokenName}</h3>}
        <div className="italic text-ink-muted">
          {statBlock.creatureType || 'Creature'}
          {statBlock.alignment && `, ${statBlock.alignment}`}
        </div>
      </div>

      {/* ── Core stats ── */}
      <div className="border-b border-warning/20 pb-1.5 space-y-0.5">
        <div><span className="font-semibold text-warning-ink">Armor Class</span> {statBlock.ac}{statBlock.armorDescription && ` (${statBlock.armorDescription})`}</div>
        {statBlock.hpMax != null && (
          <div>
            <span className="font-semibold text-warning-ink">Hit Points</span> {statBlock.hpMax}
            {statBlock.hitDice && ` (${statBlock.hitDice})`}
          </div>
        )}
        <div><span className="font-semibold text-warning-ink">Speed</span> {statBlock.speed}</div>
        {statBlock.challengeRating && (
          <div>
            <span className="font-semibold text-warning-ink">Challenge</span> {statBlock.challengeRating}
            {statBlock.xp != null && ` (${statBlock.xp.toLocaleString()} XP)`}
          </div>
        )}
      </div>

      {/* ── Ability Scores ── */}
      <div className="grid grid-cols-6 gap-1 text-center bg-warning/10 rounded-sm p-1.5 border border-warning/10">
        {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((ab) => (
          <div key={ab}>
            <div className="font-bold text-warning-ink uppercase">{ab}</div>
            <div className="font-semibold">{statBlock.abilities[ab]}</div>
            <div className="text-ink-muted">({abilityMod(statBlock.abilities[ab])})</div>
          </div>
        ))}
      </div>

      {/* ── Detail lines ── */}
      <div className="border-b border-warning/20 pb-1.5 space-y-0.5">
        {statBlock.savingThrows && Object.keys(statBlock.savingThrows).length > 0 && (
          <div>
            <span className="font-semibold text-warning-ink">Saving Throws</span>{' '}
            {!onRoll && formatSaveList(statBlock.savingThrows)}
          </div>
        )}
        {onRoll && <RollButtons rolls={saveRolls} onRoll={onRoll} />}
        {statBlock.skills && Object.keys(statBlock.skills).length > 0 && (
          <div>
            <span className="font-semibold text-warning-ink">Skills</span>{' '}
            {!onRoll && formatSkillList(statBlock.skills)}
          </div>
        )}
        {onRoll && <RollButtons rolls={skillRolls} onRoll={onRoll} />}
        {statBlock.damageVulnerabilities && (
          <div><span className="font-semibold text-warning-ink">Damage Vulnerabilities</span> {statBlock.damageVulnerabilities}</div>
        )}
        {statBlock.damageResistances && (
          <div><span className="font-semibold text-warning-ink">Damage Resistances</span> {statBlock.damageResistances}</div>
        )}
        {statBlock.damageImmunities && (
          <div><span className="font-semibold text-warning-ink">Damage Immunities</span> {statBlock.damageImmunities}</div>
        )}
        {statBlock.conditionImmunities && (
          <div><span className="font-semibold text-warning-ink">Condition Immunities</span> {statBlock.conditionImmunities}</div>
        )}
        {statBlock.senses && (
          <div><span className="font-semibold text-warning-ink">Senses</span> {statBlock.senses}</div>
        )}
        {statBlock.languages && (
          <div><span className="font-semibold text-warning-ink">Languages</span> {statBlock.languages}</div>
        )}
      </div>

      {/* ── Traits ── */}
      {statBlock.traits && statBlock.traits.length > 0 && (
        <ActionSection title="Traits" items={statBlock.traits} list="traits" creature={creature} />
      )}

      {/* ── Actions ── */}
      {statBlock.actions && statBlock.actions.length > 0 && (
        <ActionSection title="Actions" items={statBlock.actions} list="actions" kind="Action" onRoll={onRoll} creature={creature} />
      )}

      {/* ── Bonus Actions ── */}
      {statBlock.bonusActions && statBlock.bonusActions.length > 0 && (
        <ActionSection title="Bonus Actions" items={statBlock.bonusActions} list="bonusActions" kind="Bonus Action" onRoll={onRoll} creature={creature} />
      )}

      {/* ── Reactions ── */}
      {statBlock.reactions && statBlock.reactions.length > 0 && (
        <ActionSection title="Reactions" items={statBlock.reactions} list="reactions" kind="Reaction" onRoll={onRoll} creature={creature} />
      )}

      {/* ── Legendary Actions ── */}
      {statBlock.legendaryActions && statBlock.legendaryActions.length > 0 && (
        <ActionSection title="Legendary Actions" items={statBlock.legendaryActions} list="legendaryActions" kind="Legendary" onRoll={onRoll} creature={creature} />
      )}

      {/* ── Notes ── */}
      {statBlock.notes && (
        <div className="text-ink-muted italic border-t border-warning/20 pt-1.5">
          {statBlock.notes}
        </div>
      )}
    </div>
  );
}

function ActionSection({ title, items, list, kind, onRoll, creature }: {
  title: string; items: Array<{ name: string; description: string }>;
  list: EntryList;
  creature?: CreatureParts;
  /** The list's name in a roll's label ("Bonus Action"); traits roll nothing. */
  kind?: string;
  onRoll?: (expression: string, purpose: string) => void;
}) {
  // "To hit +4", then "Damage 1d6+2" for each of its dice, as the picker parses them.
  const rollsOf = (item: { name: string; description: string }) => {
    const { attack, damage } = actionRolls(item, kind);
    return [
      ...(attack ? [{ label: `To hit ${attack.expression.slice(4)}`, roll: attack }] : []),
      ...damage.map((roll) => ({ label: `Damage ${roll.expression}`, roll })),
    ];
  };
  return (
    // A note under the last entry keeps 24 px of ink to the next heading.
    <div className="not-last:has-[>div>div:last-child>[data-note]]:pb-3">
      <div className="flex items-center gap-2 font-bold text-warning-ink uppercase tracking-wide border-b border-warning/20 pb-0.5 mb-1">
        {title}
        {list === 'legendaryActions' && creature?.legendaryCount}
      </div>
      <div className="space-y-1.5">
        {list === 'legendaryActions' && creature && <RollButtons rolls={creature.legendaryButtons} onRoll={() => undefined} />}
        {items.map((item, i) => {
          // The GM's buttons stand in the same grid as the entry's rolls.
          const gm = creature?.entry(list, item);
          const buttons = [...(onRoll && kind && item.name ? rollsOf(item) : []), ...(gm?.buttons ?? [])];
          return (
            <div key={i} className="leading-snug">
              <span className={`font-semibold italic ${gm?.spent ? 'text-ink-muted' : 'text-ink'}`}>{item.name}{!gm?.spent && '.'}</span>{' '}
              {gm?.spent && <><span className="font-semibold text-warning-ink">Spent</span>.{' '}</>}
              <span className="prose-notes text-ink-secondary [&_p]:inline"><Markdown>{item.description}</Markdown></span>
              <RollButtons
                rolls={buttons}
                onRoll={(expression, purpose) => { onRoll?.(expression, purpose); creature?.rolled(list, item); }}
                // Three with the GM's among them stand in one row where they fit, so the card does not grow by a row for one.
                {...(gm?.buttons.length && buttons.length > 2 ? { className: 'flex flex-wrap gap-2 py-1 *:flex-auto *:px-2' } : {})}
              />
              {gm?.note && <div data-note className="mt-1 text-ink-muted">{gm.note}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const FACT_BOX = 'rounded-xl bg-ink/5 p-4 text-sm leading-5';

/** The block across a sheet: hit points beside the facts, the spell held, the abilities, then the actions, skills and traits, and the standard actions; one column on a phone, in that order. */
function SheetStatBlock({ statBlock: b, parts }: { statBlock: NpcStatBlock; parts: StatBlockSheetParts }) {
  // shortcut: the paw and the eye stand in until the owner has picked the symbols for type and senses.
  // As the picker's row shows them (Walk, Climb, each with its symbol); a speed that names none of them stays as printed.
  const speeds = speedParts(b.speed, cn(PART_ICON, 'text-ink-secondary'), 14);
  const facts: Array<[string, ReactNode, ReactNode]> = [
    ['Armor Class', <Shield className={FACT_ICON} />, `${b.ac}${b.armorDescription ? ` (${b.armorDescription})` : ''}`],
    ['Speed', <Footprints className={FACT_ICON} />, speeds.length ? <p className="parts-line"><span className="library-row-parts text-ink!">{speeds}</span></p> : b.speed],
    ['Initiative', <Zap className={FACT_ICON} />, parts.initiative],
    ['Senses', <Eye className={FACT_ICON} />, b.senses && <SenseParts senses={parseSenses(b.senses)} />],
    ['Vulnerabilities', <ElementIcon name="vulnerable" size={14} className={FACT_ICON} />, b.damageVulnerabilities && <DamageWords text={b.damageVulnerabilities} />],
    ['Resistances', <ElementIcon name="resisted" size={14} className={FACT_ICON} />, b.damageResistances && <DamageWords text={b.damageResistances} />],
    ['Immunities', <ElementIcon name="immune" size={14} className={FACT_ICON} />, (b.damageImmunities || b.conditionImmunities) && <>{b.damageImmunities && <DamageWords text={b.damageImmunities} />}{b.damageImmunities && b.conditionImmunities && ', '}{b.conditionImmunities}</>],
    ['Languages', <ElementIcon name="languages" size={14} className={FACT_ICON} />, b.languages],
    ['Type', <PawPrint className={FACT_ICON} />, [b.creatureType, b.alignment, b.challengeRating && `CR\u00a0${b.challengeRating}`].filter(Boolean).join(', ')],
  ];
  // A dash is the library's "none" (Languages): it says nothing.
  const shown = facts.filter((f) => !!f[2] && f[2] !== '\u2014');
  const row = ([label, icon, value]: (typeof facts)[number]) => <Fact key={label} label={label} icon={icon} parts={label === 'Senses' || (label === 'Speed' && speeds.length > 0)}>{value}</Fact>;
  const entries = (items: Entry[] | undefined) => !!items?.length && (
    <div className="flex flex-col gap-4">
      {items.map((item) => (
        <div key={item.name} className="prose-notes text-sm leading-5! text-ink-muted! [text-box:trim-both_cap_alphabetic] [&_p]:my-0! [&_p]:inline">
          <span className="font-bold text-ink">{item.name}.</span> <Markdown>{item.description}</Markdown>
        </div>
      ))}
    </div>
  );
  // The sheet's one section head, with the symbol the sheet gives the same part (Target: All skills, Award: Features & traits, the turn card's plus: a bonus action).
  const section = (title: string, icon: LucideIcon, body: ReactNode, className?: string) => body && (
    <section className={className}>
      <SheetHead icon={icon}>{title}</SheetHead>
      {body}
    </section>
  );
  const more = (
    <>
      {section('All skills', Target, parts.skills, 'sheet-ends-in-skills')}
      {section('Traits', Award, entries(b.traits))}
    </>
  );
  return (
    <div data-sheet-stat-block className="@container">
      <div className="grid gap-4 @min-[45rem]:grid-cols-2">
        {parts.hitPoints}
        <FactList className={cn(FACT_BOX, 'content-center')}>{shown.map(row)}</FactList>
      </div>
      {parts.concentration && <div className="mt-4">{parts.concentration}</div>}
      <div className="mt-4">{parts.abilities}</div>
      <div className="mt-(--sheet-gap) grid gap-x-7 gap-y-(--sheet-gap) @min-[56rem]:grid-cols-2 @min-[56rem]:items-start">
        <div className={SHEET_COLUMN}>
          {parts.actions(entries(b.actions), entries(b.reactions))}
          {section('Bonus actions', CirclePlus, entries(b.bonusActions))}
          {section('Legendary actions', Sword, entries(b.legendaryActions))}
          {parts.onTurnList && more}
        </div>
        <div className={SHEET_COLUMN}>
          {!parts.onTurnList && more}
          {parts.standard}
          {parts.state}
        </div>
      </div>
    </div>
  );
}
