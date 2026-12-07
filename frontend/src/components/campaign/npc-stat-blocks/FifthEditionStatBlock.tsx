/**
 * FifthEditionStatBlock
 * 5E-styled NPC stat block with the classic parchment/red-accent look,
 * adapted to fit CozyVTT's warm aesthetic.
 */

import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Dices } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { RollOption } from '@/utils/characterRolls';
import { actionRolls, buildNpcRolls } from '@/utils/npcRolls';
import { formatSaveList, formatSkillList } from './statBlockProficiency';
import { ABILITY_KEYS, abilityModifier, formatModifier, skillLabel } from '@/utils/rules/fifthEdition';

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

/** Roll buttons in two columns, under the line they roll from. */
function RollButtons({ rolls, onRoll }: { rolls: Array<{ label: string; roll: RollOption }>; onRoll: (expression: string, purpose: string) => void }) {
  if (rolls.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 py-1">
      {rolls.map(({ label, roll }, i) => (
        <button
          key={`${i}:${roll.purpose}`}
          type="button"
          title={`Roll ${roll.expression}`}
          onClick={() => onRoll(roll.expression, roll.purpose)}
          className="inline-flex h-8 pointer-coarse:h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-ink/15 bg-ink/5 px-3 text-xs font-semibold text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <Dices className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}

const abilityMod = (score: number) => formatModifier(abilityModifier(score));

export default function FifthEditionStatBlock({ statBlock, tokenName, headless = false, onRoll }: Props) {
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
    <div>
      <div className="font-bold text-warning-ink uppercase tracking-wide border-b border-warning/20 pb-0.5 mb-1">
        {title}
      </div>
      <div className="space-y-1.5">
        {items.map((item, i) => (
          <div key={i} className="leading-snug">
            <span className="font-semibold italic text-ink">{item.name}.</span>{' '}
            <span className="prose-notes text-ink-secondary [&_p]:inline"><Markdown>{item.description}</Markdown></span>
            {onRoll && kind && item.name && <RollButtons rolls={rollsOf(item)} onRoll={onRoll} />}
          </div>
        ))}
      </div>
    </div>
  );
}
