// Added for Mistwarden on 2026-12-25.
// /dev/attack-editor: the attack part of the sheet editor's Combat tab with the sketch's data (nacht/skizzen/bauen, editor2 A).
// The card is the sketch's (28.5rem = 456 px, 16 px at the sides). ?state=empty|own|error|full|many|long &theme=<id>. Fire Bolt is a fixture:
// deriveAttacks knows no cantrips.

import { useState } from 'react';
import AttackEditor from '@/components/character-sheets/fifth-edition/components/AttackEditor';
import { applyThemeColors, getThemeById } from '@/themes';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import type { DerivedAttack } from '@/utils/rules/effects/attacks';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const Q = new URLSearchParams(window.location.search);
const STATE = Q.get('state');
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

const worked = (name: string, attackBonus: number, damageRoll: string, damageType: string, more: Partial<DerivedAttack>): DerivedAttack => ({
  name, attackBonus, damageRoll, damageType, derivedFrom: {}, mode: 'computed', source: 'srd', toHit: {} as DerivedAttack['toHit'],
  toHitDice: [], damage: {} as DerivedAttack['damage'], range: 5, properties: [], ability: 'dex', proficient: true, riders: [], ...more,
});
const WORKED = [
  worked('Quarterstaff', 1, '1d6-1', 'bludgeoning', { derivedFrom: { inventoryIndex: 0 }, properties: ['versatile'] }),
  worked('Fire Bolt', 6, '1d10', 'fire', { derivedFrom: { feature: 'Fire Bolt' }, spellAttack: true, range: 120 }),
];

const dagger: FifthEditionAttack = {
  name: 'Dagger of the Tides', attackBonus: 5, damageRoll: '1d4 + 3', damageType: 'piercing', range: 20,
  properties: ['finesse', 'light', 'thrown'], notes: '', additionalDamage: [{ label: 'underwater', damageRoll: '1d6', damageType: 'cold' }],
};
const OWN: FifthEditionAttack[] = STATE === 'empty' ? []
  : STATE === 'error' ? [{ ...dagger, name: '' }]
    : STATE === 'full' ? [{ ...dagger, properties: Array.from({ length: 20 }, (_, i) => `rune ${i + 1}`), additionalDamage: Array.from({ length: 10 }, (_, i) => ({ ...dagger.additionalDamage![0]!, damageType: DAMAGE_TYPES[i]! })) }]
      : STATE === 'own' ? [{ ...dagger, damageType: 'piercing and fire', damageRoll: 'two dice', properties: ['finesse', 'Brine-forged'], additionalDamage: [{ label: '', damageRoll: '', damageType: '' }, { label: '', damageRoll: '1d6', damageType: 'thunderandlightningandfire' }] }]
        : STATE === 'many' ? [dagger, { ...dagger, name: 'Net', damageRoll: '', damageType: '', properties: ['thrown'], additionalDamage: [] }]
          : STATE === 'long' ? [{ ...dagger, damageType: 'bludgeoning', additionalDamage: [{ label: 'underwater', damageRoll: '1d6', damageType: 'lightning' }] }]
            : [dagger];

export default function AttackEditorDev() {
  const [data, setData] = useState({ characterName: 'Elowen Vance', attacks: OWN, inventory: [{ name: 'Quarterstaff' }] } as unknown as FifthEditionCharacterData);
  return (
    // The whole page is the editor's panel, so the sketch and the built part stand on the same ground.
    <div className="min-h-screen bg-paper sm:py-2">
      <div className="mx-auto flow-root max-w-[28.5rem] bg-paper px-4" data-attack-editor="">
        <AttackEditor data={data} worked={STATE === 'empty' ? [] : WORKED} errors={STATE === 'error' ? { 'attacks.0.name': 'Name this attack, or remove it.' } : {}}
          newRow={(row) => row}
          onChange={(path, value) => setData((now) => {
            // The same dotted paths the editor writes.
            const next = structuredClone(now) as unknown as Record<string, unknown>;
            const keys = path.split('.');
            const last = keys.pop()!;
            keys.reduce((at, key) => at[key] as Record<string, unknown>, next)[last] = value;
            return next as unknown as FifthEditionCharacterData;
          })} />
      </div>
    </div>
  );
}
