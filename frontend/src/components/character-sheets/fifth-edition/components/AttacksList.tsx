/**
 * AttacksList Component
 *
 * The sheet's Actions and Reactions, written as a stat block writes them:
 * a line of prose per attack ("Longsword. Melee Weapon Attack: +5 to hit,
 * reach 5 ft. Hit: 1d8+3 slashing damage."), and under it, where the sheet
 * rolls, chips that roll the attack, its damage and each further damage line.
 * Then the actions every creature has, and Opportunity Attack with the melee
 * attacks the character has to hand.
 *
 * Worked-out attacks (utils/rules/effects/attacks.ts: an equipped weapon, a
 * feature's attack) are drawn in the same layout after the stored ones, each
 * with an Auto tag that opens what its numbers are made of and offers Make
 * manual. After a natural 20 on an attack, its damage chips roll the
 * critical hit (every die twice), named "Critical" in the log.
 */

import React from 'react';
import type { FifthEditionAttack, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { critExpression, OFF_HAND, type DerivedAttack } from '@/utils/rules/effects';
import { derivedAttackLines, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useLibraryReadable, useLinkedItems } from './LibraryLink';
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
  /** The attacks worked out from the sheet, shown live after the stored ones. */
  derived?: DerivedAttack[];
  /** Writes a worked-out attack into the sheet's attacks as a manual row; absent, it is not offered. */
  onMakeManual?: (attack: DerivedAttack) => void;
  /** The attack whose last roll was a natural 20, by name: its damage chips roll the critical hit. */
  critFor?: string | null;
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

/** The Auto tag of a worked-out row: opens what its numbers are made of, and Make manual. */
const AutoSource: React.FC<{ attack: DerivedAttack; open: boolean; onToggle: () => void }> = ({ attack, open, onToggle }) => (
  <button type="button" className={cn(SHEET_CHIP, open && 'border-(--sheet-accent) bg-(--sheet-accent-bg)')} aria-expanded={open}
    aria-label={`Auto: how ${attack.name} is worked out`} title={derivedAttackLines(attack).join('\n')} onClick={onToggle} data-attack-auto>
    <span className={CAP}>Auto</span>
  </button>
);

const AttackEntry: React.FC<{ attack: Omit<Attack, 'mode'>; fromItem: boolean; derived?: DerivedAttack; crit?: boolean; onMakeManual?: AttacksListProps['onMakeManual']; onRollAttack?: AttacksListProps['onRollAttack']; onRollDamage?: AttacksListProps['onRollDamage'] }> = ({ attack, fromItem, derived, crit = false, onMakeManual, onRollAttack, onRollDamage }) => {
  const [open, setOpen] = React.useState(false);
  const expression = `1d20${formatBonus(attack.attackBonus)}`;
  const purpose = attackPurpose(attack.name);
  const extras = (attack.additionalDamage ?? []).filter((entry) => entry.damageRoll?.trim());
  // After a natural 20, a damage line rolls every die twice and is named "Longsword Damage (Critical)" in the log.
  const damageChip = (roll: string, label: string, key?: number) => {
    const main = label === 'Damage';
    if (crit && diceExpressionProblem(roll) === null) {
      return <DamageChip key={key} label={main ? 'Crit damage' : `Crit ${label}`} roll={critExpression(roll)} purpose={damagePurpose(attack.name, main ? 'Critical' : `${label}, critical`)} onRoll={onRollDamage!} />;
    }
    return <DamageChip key={key} label={label} roll={roll} purpose={damagePurpose(attack.name, main ? undefined : label)} onRoll={onRollDamage!} />;
  };
  const reach = attack.range == null ? '' : isMelee(attack) ? `, reach ${attack.range} ft.` : `, range ${attack.range} ft.`;
  const properties = attack.properties?.filter(Boolean) ?? [];
  return (
    <div className="mb-2.5">
      <p className={cn(SHEET_LINE, derived && 'lining-nums')}>
        <span className={ENTRY_NAME}>{attack.name}{fromItem && <span className="text-xs font-medium text-ink-secondary not-italic"> (equipped item)</span>}.</span>{' '}
        <i>{attackKind(attack)}</i> {formatBonus(attack.attackBonus)} to hit{reach}
        {attack.damageRoll && <> <i>Hit:</i> {attack.damageRoll}{attack.damageType ? ` ${attack.damageType}` : ''} damage.</>}
        {properties.length > 0 && <> <span className="text-ink-secondary">{properties.join(', ')}.</span></>}
        {attack.notes && <> <span className="text-ink-secondary">{attack.notes}</span></>}
      </p>
      {(onRollAttack || onRollDamage || derived) && (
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
          {onRollDamage && attack.damageRoll && damageChip(attack.damageRoll, 'Damage')}
          {onRollDamage && extras.map((entry, index) => damageChip(entry.damageRoll!.trim(), entry.label?.trim() || 'Alternate', index))}
          {derived && <AutoSource attack={derived} open={open} onToggle={() => setOpen(!open)} />}
        </div>
      )}
      {derived && open && (
        <div data-attack-source className="mt-1.5 rounded-xl border border-ink/15 px-3.5 py-2.5 text-[13px] leading-[1.45] text-ink-secondary lining-nums tabular-nums">
          {derivedAttackLines(derived).map((line) => <p key={line}>{line}</p>)}
          {onMakeManual && (
            <button type="button" className={cn(SHEET_CHIP, 'mt-2')} onClick={() => { setOpen(false); onMakeManual(derived); }}
              title="Write these numbers into the sheet's attacks, to change them by hand">
              <span className={CAP}>Make manual</span>
            </button>
          )}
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

export const AttacksList: React.FC<AttacksListProps> = ({ attacks, inventory, onRollAttack, onRollDamage, derived = [], onMakeManual, critFor = null }) => {
  const list = attacks ?? [];
  // The off-hand attack takes a bonus action, so it is no Opportunity Attack.
  const reactions = [...opportunityAttacks(list, inventory), ...derived.filter((d) => d.range <= 10 && d.derivedFrom.feature !== OFF_HAND).map((d) => d.name)];
  const crit = (name: string) => critFor !== null && critFor.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <>
      <section>
        <h3 className={SECTION_HEADING}>Actions</h3>
        {list.length === 0 && derived.length === 0 && <p className="mb-2.5 text-ink-muted">No attacks recorded</p>}
        {list.map((attack, index) => (
          <AttackEntry key={index} attack={attack} crit={crit(attack.name)} fromItem={(inventory ?? []).some((item) => item.equipped && item.name.trim().toLowerCase() === attack.name.trim().toLowerCase())} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
        ))}
        {derived.map((attack) => (
          <AttackEntry key={`auto-${attack.derivedFrom.inventoryIndex ?? attack.derivedFrom.feature}-${attack.name}`} attack={attack} derived={attack} crit={crit(attack.name)}
            fromItem={attack.derivedFrom.inventoryIndex !== undefined} onMakeManual={onMakeManual} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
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

type SheetAttacksProps = Omit<AttacksListProps, 'derived'> & { data: FifthEditionCharacterData; campaignId: string | null };

const LinkedAttacks: React.FC<SheetAttacksProps> = ({ data, campaignId, ...props }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  return <AttacksList {...props} derived={sheetDerivedAttacks(data, linked)} />;
};

/** Draws nothing: reads the library items of a sheet's linked weapons and reports its worked-out attacks (for the roll picker, which holds no list of its own). */
export const LinkedDerivedAttacks: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; onChange: (attacks: DerivedAttack[]) => void }> = ({ data, campaignId, onChange }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  const key = JSON.stringify(sheetDerivedAttacks(data, linked));
  React.useEffect(() => onChange(JSON.parse(key) as DerivedAttack[]), [key, onChange]);
  return null;
};

/** The list with the sheet's worked-out attacks. Reads the library links only where there are some, as the Inventory does, so a sheet without a campaign never asks the server. */
export const SheetAttacksList: React.FC<SheetAttacksProps> = (props) => {
  const { data, campaignId, ...list } = props;
  const rows = data.inventory ?? [];
  return useLibraryReadable(campaignId) && rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedAttacks {...props} />
    : <AttacksList {...list} derived={sheetDerivedAttacks(data, rows.map(() => null))} />;
};
