// Added for Mistwarden on 2026-12-25.
/** What the head flags and shows beside its figures, for /dev/sheet (./part.ts): ?only=head-typed,head-missing,head-speeds,head-advantage,head-saves. */

import { aldric } from '@/components/sheet/__tests__/fixtures';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { DevCase, DevPart } from './part';

const armor = [{ name: 'Chain Mail', equipped: true, armor: { kind: 'heavy', base: 16 } }, { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } }];
const worked = { inventory: armor, acMode: 'computed', baseSpeed: 30, speedMode: 'computed', conditions: [] };

const sheet = (id: string, title: string, over: object): DevCase => ({
  id, title, character: { id, name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { ...aldric, ...worked, ...over } } as unknown as Character,
});

const speed = (kind: 'fly' | 'swim', value: number, name: string) => ({
  id: `head-speeds-${kind}`, targetCharacterId: 'head-speeds', pending: false, hidden: false, remainingRounds: null,
  effect: { name, source: { kind: 'spell', name }, modifiers: [{ kind: 'set', target: `speed.${kind}`, value }] },
}) as unknown as EffectView;

// The die the card lists under its own source (bogen-final/saves-3x.png).
const bless = {
  id: 'head-saves-bless', targetCharacterId: 'head-saves', pending: false, hidden: false, remainingRounds: null,
  effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] },
} as unknown as EffectView;

const part: DevPart = {
  effects: [speed('fly', 60, 'Fly'), speed('swim', 30, 'Alter Self'), bless],
  cases: [
    sheet('head-typed', 'Typed by hand', { acMode: undefined, armorClass: 17, speedMode: undefined, speed: 25 }),
    sheet('head-missing', 'Armor without data', { inventory: [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16, Heavy Armor' }] }),
    sheet('head-speeds', 'Flies and swims', {}),
    sheet('head-advantage', 'Advantage on initiative', { initiativeAdvantage: true }),
    sheet('head-saves', 'A save with Bless', { acMode: undefined, armorClass: 18,
      skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map(({ key }) => [key, { proficient: key === 'perception' }])) }),
  ],
};

export default part;
