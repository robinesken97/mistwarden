// Added for Mistwarden on 2027-01-01.
/** Under a stat block's attack, for the DM who plays mob attacks: how many of a crowd hit, and their damage in one roll. */

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import type { RollOption } from '@/utils/characterRolls';
import { MOB_MAX, mobHits, neededRoll, repeatDamage } from '@/utils/mobAttacks';

const BOX = 'h-11 w-full min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink tabular-nums focus:outline-2 focus:-outline-offset-1 focus:outline-brand';

export default function MobAttack({ name, attackBonus, damage, onRoll }: {
  name: string;
  attackBonus: number;
  /** One roll for each kind of damage the hit deals. */
  damage: readonly RollOption[];
  onRoll: (expression: string, purpose: string) => void;
}) {
  const [attackers, setAttackers] = useState('');
  const [armorClass, setArmorClass] = useState('');
  const count = Number(attackers) || 0;
  const ac = Number(armorClass) || 0;
  const ready = count > 0 && ac > 0;
  const hits = ready ? mobHits(count, ac, attackBonus) : 0;
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink-secondary">
      {label}
      <input inputMode="numeric" autoComplete="off" aria-label={`${name}: ${label}`} value={value} className={BOX}
        onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 2))} />
    </label>
  );
  return (
    <div role="group" aria-label={`${name}: mob attack`} className="mt-3 border-t border-hairline pt-2">
      <div className="grid grid-cols-2 gap-2">
        {field('Attackers', attackers, setAttackers)}
        {field('Target AC', armorClass, setArmorClass)}
      </div>
      {ready && <Hint className="mt-2">{`${neededRoll(ac, attackBonus)} or higher hits: ${hits} of ${Math.min(MOB_MAX, count)} hit.`}</Hint>}
      <Button type="button" variant="soft" className="mt-2 w-full" disabled={hits < 1}
        onClick={() => damage.forEach((roll) => onRoll(repeatDamage(roll.expression, hits), `${name} Mob damage (${hits} hits)`))}>
        Roll mob damage
      </Button>
    </div>
  );
}
