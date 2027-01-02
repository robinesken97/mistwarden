// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * FifthEditionStatBlock
 * 5E-styled NPC stat block with the classic parchment/red-accent look,
 * adapted to fit the app's warm aesthetic.
 */

import type { ReactNode } from 'react';
import { attackPressed, useCriticalDamage } from '@/utils/critDamage';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Dices, Eye, Footprints, Heart, Shield, Target } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { RollOption } from '@/utils/characterRolls';
import { actionRolls, buildNpcRolls } from '@/utils/npcRolls';
import { ABILITY_KEYS, ABILITY_LABELS, abilityModifier, formatModifier, skillLabel } from '@/utils/rules/fifthEdition';
import type { Ability } from '@/utils/levelUp';
import AbilityWord, { VALUE_WORD } from '@/components/ui/AbilityWord';
import { elementSymbol, symbolPart } from '@/components/ui/nameSymbol';
import { SAVE_ICON } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { runInName } from './buildStatBlock';
import { xpText } from '@/utils/sheetMechanics';
import { Fact, FactList, DamageWords, FACT_ICON, PART_ICON, SenseParts, parseSenses, speedParts } from '@/components/character-sheets/fifth-edition/components/FactList';
import ElementIcon from '@/components/ui/ElementIcon';
import { cn } from '@/utils/cn';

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

/** The block's facts, `first` before them; a dash is the library's "none" (Languages): it says nothing. */
function statFacts(b: NpcStatBlock, first: FactRow[]) {
  // shortcut: the paw and the eye stand in until the owner has picked the symbols for type and senses.
  const facts: FactRow[] = [
    ...first,
    ['Senses', <Eye className={FACT_ICON} />, b.senses && <SenseParts senses={parseSenses(b.senses)} />],
    ['Vulnerabilities', <ElementIcon name="vulnerable" size={14} className={FACT_ICON} />, b.damageVulnerabilities && <DamageWords text={b.damageVulnerabilities} />],
    ['Resistances', <ElementIcon name="resisted" size={14} className={FACT_ICON} />, b.damageResistances && <DamageWords text={b.damageResistances} />],
    ['Immunities', <ElementIcon name="immune" size={14} className={FACT_ICON} />, (b.damageImmunities || b.conditionImmunities) && <>{b.damageImmunities && <DamageWords text={b.damageImmunities} />}{b.damageImmunities && b.conditionImmunities && ', '}{b.conditionImmunities}</>],
    ['Languages', <ElementIcon name="languages" size={14} className={FACT_ICON} />, b.languages],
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

export default function FifthEditionStatBlock({ statBlock, tokenName, headless = false, onRoll }: Props) {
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
          <>{statBlock.challengeRating}{statBlock.xp != null && <span className={cn('ml-3', VALUE_WORD)}>{elementSymbol('xp', 14, PART_ICON)}{xpText(statBlock.xp)} XP</span>}</>
        )],
      ])}</FactList>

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
        <ActionSection source={tokenName} title="Traits" items={statBlock.traits} />
      )}

      {/* ── Actions ── */}
      {statBlock.actions && statBlock.actions.length > 0 && (
        <ActionSection source={tokenName} title="Actions" items={statBlock.actions} kind="Action" onRoll={onRoll} />
      )}

      {/* ── Bonus Actions ── */}
      {statBlock.bonusActions && statBlock.bonusActions.length > 0 && (
        <ActionSection source={tokenName} title="Bonus Actions" items={statBlock.bonusActions} kind="Bonus Action" onRoll={onRoll} />
      )}

      {/* ── Reactions ── */}
      {statBlock.reactions && statBlock.reactions.length > 0 && (
        <ActionSection source={tokenName} title="Reactions" items={statBlock.reactions} kind="Reaction" onRoll={onRoll} />
      )}

      {/* ── Legendary Actions ── */}
      {statBlock.legendaryActions && statBlock.legendaryActions.length > 0 && (
        <ActionSection source={tokenName} title="Legendary Actions" items={statBlock.legendaryActions} kind="Legendary" onRoll={onRoll} />
      )}

      {/* ── Lair ── */}
      {!!statBlock.lairActions?.length && <ActionSection source={tokenName} title="Lair Actions" items={statBlock.lairActions} />}
      {!!statBlock.regionalEffects?.length && <ActionSection source={tokenName} title="Regional Effects" items={statBlock.regionalEffects} />}

      {/* ── Notes ── */}
      {statBlock.notes && (
        <div className="text-ink-muted italic border-t border-warning/20 pt-1.5">
          {statBlock.notes}
        </div>
      )}
    </div>
  );
}

function ActionSection({ title, items, kind, source, onRoll }: {
  /** Whose block it is, for its critical hits. */
  source: string;
  title: string; items: Array<{ name: string; description: string }>;
  /** The list's name in a roll's label ("Bonus Action"); traits roll nothing. */
  kind?: string;
  onRoll?: (expression: string, purpose: string) => void;
}) {
  const critical = useCriticalDamage(source);
  // "To hit +4", then "Damage 1d6+2" for each of its dice, as the picker parses them.
  const rollsOf = (item: { name: string; description: string }) => {
    const { attack, damage } = actionRolls(item, kind);
    return [
      ...(attack ? [{ label: `To hit ${attack.expression.slice(4)}`, roll: attack }] : []),
      ...damage.map(critical).map((roll) => ({ label: `Damage ${roll.expression}`, roll })),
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
            <RollButtons rolls={onRoll && kind && item.name ? rollsOf(item) : []} onRoll={(expression, purpose) => { attackPressed(source, purpose); onRoll?.(expression, purpose); }} />
          </div>
        ))}
      </div>
    </div>
  );
}
