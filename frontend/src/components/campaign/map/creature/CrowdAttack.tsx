// Added for Mistwarden on 2027-01-01.
/** Under a stat block's attack, for the DM who plays crowd attacks: how many of a crowd hit, and their damage in one roll. */

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import type { RollOption } from '@/utils/characterRolls';
import { CROWD_MAX, crowdHits, mostHits, neededRoll, repeatDamage } from '@/utils/crowdAttacks';

const BOX = 'h-11 w-full min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink tabular-nums focus:outline-2 focus:-outline-offset-1 focus:outline-brand';

export default function CrowdAttack({ name, attackBonus, damage, onRoll }: {
  name: string;
  attackBonus: number;
  /** What one hit deals, riders joined, its other damage ("or ...") left out. */
  damage: RollOption;
  onRoll: (expression: string, purpose: string) => void;
}) {
  const [attackers, setAttackers] = useState('');
  const [armorClass, setArmorClass] = useState('');
  const count = Number(attackers) || 0;
  const ac = Number(armorClass) || 0;
  const ready = count > 0 && ac > 0;
  const landed = ready ? crowdHits(count, ac, attackBonus) : 0;
  const most = mostHits(damage.expression);
  const hits = Math.min(landed, most);
  const field = (label: string, value: string, set: (v: string) => void, most: (v: string) => string = (v) => v) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink-secondary">
      {label}
      <input inputMode="numeric" autoComplete="off" aria-label={`${name}: ${label}`} value={value} className={BOX}
        onChange={(e) => set(most(e.target.value.replace(/\D/g, '').slice(0, 2)))} />
    </label>
  );
  return (
    <div role="group" aria-label={`${name}: crowd attack`} className="mt-3 border-t border-hairline pt-2">
      <div className="grid grid-cols-2 gap-2">
        {field('Attackers', attackers, setAttackers, (v) => (Number(v) > CROWD_MAX ? String(CROWD_MAX) : v))}
        {field('Target AC', armorClass, setArmorClass)}
      </div>
      {ready && <Hint className="mt-2">{`${neededRoll(ac, attackBonus)} or higher hits: ${landed} of ${count} hit.`}</Hint>}
      {landed > most && <Hint>{`One roll takes the damage of ${most} hits. Roll the other ${landed - most} apart.`}</Hint>}
      <Button type="button" variant="soft" className="mt-2 w-full" disabled={hits < 1}
        onClick={() => onRoll(repeatDamage(damage.expression, hits), `${name} Crowd damage (${hits} hits)`)}>
        Roll crowd damage
      </Button>
    </div>
  );
}
