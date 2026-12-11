/**
 * AttacksList Component
 *
 * The sheet's Actions and Reactions, written as a stat block writes them:
 * a line of prose per attack ("Longsword. Melee Weapon Attack: +5 to hit,
 * reach 5 ft. Hit: 1d8+3 slashing damage."), and under it, where the sheet
 * rolls, chips that roll the attack, its damage and each further damage line.
 * Then the actions every creature has, and Opportunity Attack with the melee
 * attacks the character has to hand.
 */

import React from 'react';
import type { FifthEditionAttack, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { cn } from '@/utils/cn';
import { notARoll, rollTarget, sheetRoll } from '../../useSheetRolls';
import { ENTRY_NAME, SECTION_HEADING, SHEET_CHIP, SHEET_LINE, CAP } from '../sheetStyle';

type Attack = FifthEditionAttack;

interface AttacksListProps {
  attacks: Attack[];
  /** For Opportunity Attack: a melee attack named as an item counts while that item is equipped. */
  inventory?: FifthEditionInventoryItem[];
  /**
   * Rolls the attack, a d20 test the sheet's Roll mode applies to. Omit
   * outside campaign context; the chips are then left out.
   */
  onRollAttack?: (expression: string, purpose: string) => void;
  /** Rolls a damage line as written. */
  onRollDamage?: (expression: string, purpose: string) => void;
}

const formatBonus = (bonus: number): string => (bonus >= 0 ? `+${bonus}` : `${bonus}`);

/** Up to 10 ft (a reach weapon) or no range given: melee. */
const isMelee = (attack: Attack) => attack.range == null || attack.range <= 10;

function attackKind(attack: Attack): string {
  if (attack.range == null) return 'Weapon Attack:';
  return isMelee(attack) ? 'Melee Weapon Attack:' : 'Ranged Weapon Attack:';
}

const DamageChip: React.FC<{ label: string; roll: string; purpose: string; onRoll: (expression: string, purpose: string) => void }> = ({ label, roll, purpose, onRoll }) => {
  // Damage the dice cannot roll ("1d8 slashing") is shown and not offered as
  // a roll: its title gives the parser's reason. The click is handed to the
  // table, which says why it cannot roll it and sends nothing (useTableRoll).
  const problem = diceExpressionProblem(roll);
  return problem === null ? (
    <button type="button" className={SHEET_CHIP} onClick={() => onRoll(roll, purpose)} title={label === 'Damage' ? `Click to roll damage: ${roll}` : `Click to roll ${label}: ${roll}`} {...sheetRoll}>
      <span className={CAP}>{label} <span className="tabular-nums">{roll}</span></span>
    </button>
  ) : (
    <span className={cn(SHEET_CHIP.replace('hover:bg-(--sheet-accent-bg) ', ''), 'cursor-default')} onClick={() => onRoll(roll, purpose)} {...notARoll(problem)}>
      <span className={CAP}>{label} <span>{roll}</span></span>
    </span>
  );
};

const AttackEntry: React.FC<{ attack: Attack; fromItem: boolean; onRollAttack?: AttacksListProps['onRollAttack']; onRollDamage?: AttacksListProps['onRollDamage'] }> = ({ attack, fromItem, onRollAttack, onRollDamage }) => {
  const expression = `1d20${formatBonus(attack.attackBonus)}`;
  const purpose = attackPurpose(attack.name);
  const extras = (attack.additionalDamage ?? []).filter((entry) => entry.damageRoll?.trim());
  const reach = attack.range == null ? '' : isMelee(attack) ? `, reach ${attack.range} ft.` : `, range ${attack.range} ft.`;
  const properties = attack.properties?.filter(Boolean) ?? [];
  return (
    <div className="mb-2.5">
      <p className={SHEET_LINE}>
        <span className={ENTRY_NAME}>{attack.name}{fromItem && <span className="text-xs font-medium text-ink-secondary not-italic"> (equipped item)</span>}.</span>{' '}
        <i>{attackKind(attack)}</i> {formatBonus(attack.attackBonus)} to hit{reach}
        {attack.damageRoll && <> <i>Hit:</i> {attack.damageRoll}{attack.damageType ? ` ${attack.damageType}` : ''} damage.</>}
        {properties.length > 0 && <> <span className="text-ink-secondary">{properties.join(', ')}.</span></>}
        {attack.notes && <> <span className="text-ink-secondary">{attack.notes}</span></>}
      </p>
      {(onRollAttack || onRollDamage) && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {onRollAttack && (
            <button
              type="button"
              className={cn(SHEET_CHIP, 'select-none [-webkit-touch-callout:none]')}
              onClick={() => onRollAttack(expression, purpose)}
              {...rollTarget(expression, purpose, 'FIFTH_EDITION')}
            >
              <span className={CAP}>To hit <span className="tabular-nums">{formatBonus(attack.attackBonus)}</span></span>
            </button>
          )}
          {onRollDamage && attack.damageRoll && <DamageChip label="Damage" roll={attack.damageRoll} purpose={damagePurpose(attack.name)} onRoll={onRollDamage} />}
          {onRollDamage && extras.map((entry, index) => {
            const label = entry.label?.trim() || 'Alternate';
            return <DamageChip key={index} label={label} roll={entry.damageRoll!.trim()} purpose={damagePurpose(attack.name, label)} onRoll={onRollDamage} />;
          })}
        </div>
      )}
    </div>
  );
};

/** The melee attacks to hand: an attack named as an inventory item counts while it is equipped; one named as none (a fist, a bite) always. */
export function opportunityAttacks(attacks: readonly Attack[], inventory: readonly FifthEditionInventoryItem[] = []): string[] {
  const named = (attack: Attack) => inventory.filter((item) => item.name.trim().toLowerCase() === attack.name.trim().toLowerCase());
  return attacks.filter((attack) => isMelee(attack) && (named(attack).length === 0 || named(attack).some((item) => item.equipped))).map((attack) => attack.name);
}

export const AttacksList: React.FC<AttacksListProps> = ({ attacks, inventory, onRollAttack, onRollDamage }) => {
  const list = attacks ?? [];
  const reactions = opportunityAttacks(list, inventory);
  return (
    <>
      <section>
        <h3 className={SECTION_HEADING}>Actions</h3>
        {list.length === 0 && <p className="mb-2.5 text-ink-muted">No attacks recorded</p>}
        {list.map((attack, index) => (
          <AttackEntry key={index} attack={attack} fromItem={(inventory ?? []).some((item) => item.equipped && item.name.trim().toLowerCase() === attack.name.trim().toLowerCase())} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
        ))}
        <p className={SHEET_LINE}><span className={ENTRY_NAME}>Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an Object.</span></p>
      </section>
      {reactions.length > 0 && (
        <section>
          <h3 className={SECTION_HEADING}>Reactions</h3>
          <p className={SHEET_LINE}>
            <span className={ENTRY_NAME}>Opportunity Attack.</span> {reactions.join(', ')}, when a creature you can see leaves your reach.
          </p>
          <p className={cn(SHEET_LINE, 'mt-1.5 text-ink-secondary')}>Spells with their cost (action, bonus, reaction) are on the Spells tab.</p>
        </section>
      )}
    </>
  );
};
