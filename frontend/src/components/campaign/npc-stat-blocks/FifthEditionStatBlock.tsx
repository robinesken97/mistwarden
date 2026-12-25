/**
 * FifthEditionStatBlock
 * 5E-styled NPC stat block with the classic parchment/red-accent look,
 * adapted to fit CozyVTT's warm aesthetic.
 */

import type { ReactNode } from 'react';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Award, CirclePlus, Dices, Eye, Footprints, Heart, PawPrint, Shield, Sword, Target, Zap, type LucideIcon } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { RollOption } from '@/utils/characterRolls';
import { actionRolls, buildNpcRolls } from '@/utils/npcRolls';
import { ABILITY_KEYS, ABILITY_LABELS, abilityModifier, formatModifier, skillLabel } from '@/utils/rules/fifthEdition';
import type { Ability } from '@/utils/levelUp';
import AbilityWord from '@/components/ui/AbilityWord';
import { elementSymbol, symbolPart } from '@/components/ui/nameSymbol';
import { SAVE_ICON } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { runInName } from './buildStatBlock';
import { SHEET_COLUMN } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { SheetHead } from '@/components/character-sheets/fifth-edition/components/SheetHead';
import { xpText } from '@/utils/sheetMechanics';
import { Fact, FactList, DamageWords, FACT_ICON, PART_ICON, SenseParts, parseSenses, speedParts } from '@/components/character-sheets/fifth-edition/components/FactList';
import ElementIcon from '@/components/ui/ElementIcon';
import { cn } from '@/utils/cn';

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

type FactRow = [string, ReactNode, ReactNode];

const armorText = (b: NpcStatBlock) => b.ac != null && `${b.ac}${b.armorDescription ? ` (${b.armorDescription})` : ''}`;

/** As the picker's row shows them (Walk, Climb, each with its symbol); a speed that names none of them stays as printed. */
function speedFact(b: NpcStatBlock): FactRow {
  const speeds = speedParts(b.speed, cn(PART_ICON, 'text-ink-secondary'), 14);
  return ['Speed', <Footprints className={FACT_ICON} />, speeds.length ? <p className="parts-line"><span className="library-row-parts text-ink!">{speeds}</span></p> : b.speed];
}

/** The facts both forms of the block share, between `first` and `last`; a dash is the library's "none" (Languages): it says nothing. */
function statFacts(b: NpcStatBlock, first: FactRow[], last: FactRow[]) {
  // shortcut: the paw and the eye stand in until the owner has picked the symbols for type and senses.
  const facts: FactRow[] = [
    ...first,
    ['Senses', <Eye className={FACT_ICON} />, b.senses && <SenseParts senses={parseSenses(b.senses)} />],
    ['Vulnerabilities', <ElementIcon name="vulnerable" size={14} className={FACT_ICON} />, b.damageVulnerabilities && <DamageWords text={b.damageVulnerabilities} />],
    ['Resistances', <ElementIcon name="resisted" size={14} className={FACT_ICON} />, b.damageResistances && <DamageWords text={b.damageResistances} />],
    ['Immunities', <ElementIcon name="immune" size={14} className={FACT_ICON} />, (b.damageImmunities || b.conditionImmunities) && <>{b.damageImmunities && <DamageWords text={b.damageImmunities} />}{b.damageImmunities && b.conditionImmunities && ', '}{b.conditionImmunities}</>],
    ['Languages', <ElementIcon name="languages" size={14} className={FACT_ICON} />, b.languages],
    ...last,
  ];
  return facts.filter((f) => !!f[2] && f[2] !== '\u2014').map(([label, icon, value]) => (
    <Fact key={label} label={label} icon={icon} parts={typeof value === 'object' && (label === 'Senses' || label === 'Speed')}>{value}</Fact>
  ));
}

const abilityName = (key: (typeof ABILITY_KEYS)[number]) => ABILITY_LABELS[key].toLowerCase() as Ability;
/** A save's or a skill's bonus behind its name, the name behind its symbol. */
const saveLabel = (key: (typeof ABILITY_KEYS)[number], bonus: number) => <><AbilityWord ability={abilityName(key)} inherit /> {formatModifier(bonus)}</>;
const skillText = (key: string, bonus: number) => <>{symbolPart(skillLabel(key), skillLabel(key), 'skill')} {formatModifier(bonus)}</>;

const abilityMod = (score: number) => formatModifier(abilityModifier(score));

export default function FifthEditionStatBlock({ statBlock, tokenName, headless = false, onRoll, sheet }: Props) {
  if (sheet) return <SheetStatBlock statBlock={statBlock} parts={sheet} />;
  // The saves and skills the block lists, each with the roll the picker offers for it.
  const rolls = onRoll ? buildNpcRolls(statBlock, 'FIFTH_EDITION') : null;
  const saveRolls = rolls ? ABILITY_KEYS.flatMap((ability, i) => {
    const bonus = statBlock.savingThrows?.[ability];
    return typeof bonus === 'number' ? [{ label: saveLabel(ability, bonus), roll: rolls.savingThrows[i] }] : [];
  }) : [];
  const skillRolls = rolls ? Object.entries(statBlock.skills ?? {})
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
    .map(([key, bonus], i) => ({ label: skillText(key, bonus), roll: rolls.skills[i] })) : [];
  const saves = ABILITY_KEYS.flatMap((key) => (typeof statBlock.savingThrows?.[key] === 'number' ? [<span key={key}>{saveLabel(key, statBlock.savingThrows[key]!)}</span>] : []));
  const skills = Object.entries(statBlock.skills ?? {}).flatMap(([key, bonus]) => (typeof bonus === 'number' ? [<span key={key}>{skillText(key, bonus)}</span>] : []));
  const partsValue = (items: ReactNode[]) => <p className="parts-line"><span className="library-row-parts text-ink!">{items}</span></p>;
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

      <FactList>{statFacts(statBlock, [
        ['Armor Class', <Shield className={FACT_ICON} />, armorText(statBlock)],
        ['Hit Points', <Heart className={FACT_ICON} />, statBlock.hpMax != null && `${statBlock.hpMax}${statBlock.hitDice ? ` (${statBlock.hitDice})` : ''}`],
        speedFact(statBlock),
        ['Challenge', elementSymbol('challenge', 14, FACT_ICON), statBlock.challengeRating && (
          <>{statBlock.challengeRating}{statBlock.xp != null && <span className="ml-3">{elementSymbol('xp', 14, PART_ICON)}{xpText(statBlock.xp)} XP</span>}</>
        )],
      ], [])}</FactList>

      {/* ── Ability Scores ── */}
      <div className="grid grid-cols-3 gap-x-1 gap-y-2 text-center bg-ink/5 rounded-lg p-2 sm:grid-cols-6">
        {ABILITY_KEYS.map((ab) => (
          <div key={ab}>
            <AbilityWord ability={abilityName(ab)} className="text-xs" />
            <div className="font-semibold">{statBlock.abilities[ab]} <span className="font-normal text-ink-muted">({abilityMod(statBlock.abilities[ab])})</span></div>
          </div>
        ))}
      </div>

      {/* ── Saves and skills ── */}
      {onRoll ? (
        <>
          <RollButtons rolls={saveRolls} onRoll={onRoll} />
          <RollButtons rolls={skillRolls} onRoll={onRoll} />
        </>
      ) : (saves.length > 0 || skills.length > 0) && (
        <FactList>
          {saves.length > 0 && <Fact label="Saves" icon={<SAVE_ICON className={FACT_ICON} />} parts>{partsValue(saves)}</Fact>}
          {skills.length > 0 && <Fact label="Skills" icon={<Target className={FACT_ICON} />} parts>{partsValue(skills)}</Fact>}
        </FactList>
      )}

      {/* ── Traits ── */}
      {statBlock.traits && statBlock.traits.length > 0 && (
        <ActionSection title="Traits" items={statBlock.traits} />
      )}

      {/* ── Actions ── */}
      {statBlock.actions && statBlock.actions.length > 0 && (
        <ActionSection title="Actions" items={statBlock.actions} kind="Action" onRoll={onRoll} />
      )}

      {/* ── Bonus Actions ── */}
      {statBlock.bonusActions && statBlock.bonusActions.length > 0 && (
        <ActionSection title="Bonus Actions" items={statBlock.bonusActions} kind="Bonus Action" onRoll={onRoll} />
      )}

      {/* ── Reactions ── */}
      {statBlock.reactions && statBlock.reactions.length > 0 && (
        <ActionSection title="Reactions" items={statBlock.reactions} kind="Reaction" onRoll={onRoll} />
      )}

      {/* ── Legendary Actions ── */}
      {statBlock.legendaryActions && statBlock.legendaryActions.length > 0 && (
        <ActionSection title="Legendary Actions" items={statBlock.legendaryActions} kind="Legendary" onRoll={onRoll} />
      )}

      {/* ── Lair ── */}
      {!!statBlock.lairActions?.length && <ActionSection title="Lair Actions" items={statBlock.lairActions} />}
      {!!statBlock.regionalEffects?.length && <ActionSection title="Regional Effects" items={statBlock.regionalEffects} />}

      {/* ── Notes ── */}
      {statBlock.notes && (
        <div className="text-ink-muted italic border-t border-warning/20 pt-1.5">
          {statBlock.notes}
        </div>
      )}
    </div>
  );
}

function ActionSection({ title, items, kind, onRoll }: {
  title: string; items: Array<{ name: string; description: string }>;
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
      <div className="font-bold text-warning-ink uppercase tracking-wide border-b border-warning/20 pb-0.5 mb-1">{title}</div>
      <div className="space-y-1.5">
        {items.map((item, i) => (
          <div key={i} className="leading-snug">
            <span className="font-semibold italic text-ink">{runInName(item.name)}</span>{' '}
            <span className="prose-notes text-ink-secondary [&_p]:inline"><Markdown terms>{item.description}</Markdown></span>
            <RollButtons rolls={onRoll && kind && item.name ? rollsOf(item) : []} onRoll={(expression, purpose) => onRoll?.(expression, purpose)} />
          </div>
        ))}
      </div>
    </div>
  );
}

const FACT_BOX = 'rounded-xl bg-ink/5 p-4 text-sm leading-5';

/** The block across a sheet: hit points beside the facts, the spell held, the abilities, then the actions, skills and traits, and the standard actions; one column on a phone, in that order. */
function SheetStatBlock({ statBlock: b, parts }: { statBlock: NpcStatBlock; parts: StatBlockSheetParts }) {
  const facts = statFacts(b, [
    ['Armor Class', <Shield className={FACT_ICON} />, armorText(b)],
    speedFact(b),
    ['Initiative', <Zap className={FACT_ICON} />, parts.initiative],
  ], [['Type', <PawPrint className={FACT_ICON} />, [b.creatureType, b.alignment, b.challengeRating && `CR\u00a0${b.challengeRating}`].filter(Boolean).join(', ')]]);
  const entries = (items: Entry[] | undefined) => !!items?.length && (
    <div className="flex flex-col gap-4">
      {items.map((item) => (
        <div key={item.name} className="prose-notes text-sm leading-5! text-ink-muted! [text-box:trim-both_cap_alphabetic] [&_p]:my-0! [&_p]:inline">
          <span className="font-bold text-ink">{runInName(item.name)}</span> <Markdown terms>{item.description}</Markdown>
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
        <FactList className={cn(FACT_BOX, 'content-center')}>{facts}</FactList>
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
