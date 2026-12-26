// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S1 for /dev/sheet (./part.ts): the attacks of sketch bogen-final. */

import type { EffectView } from '@/types/effects';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import type { DevPart } from './part';

const part: DevPart = {
  data: {
    inventory: [{ name: 'Longsword', quantity: 1, equipped: true }, { name: 'Javelin', quantity: 3, equipped: true }],
    featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
    // One 1st-level slot used: 3 of 4 left, as the sketch says.
    spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 1 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    attacks: [{ name: 'Unarmed Strike', attackBonus: 7, damageRoll: '5', damageType: 'bludgeoning', range: 5 }],
  },
  // The table's Bless, which the page lays on Aldric without dice.
  effects: [{ id: 'Bless', targetCharacterId: 'Aldric', pending: false, hidden: false, remainingRounds: 10, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }] } } as unknown as EffectView],
};

export default part;
