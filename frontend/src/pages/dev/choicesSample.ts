// Added for Mistwarden on 2026-12-19.
// Sample sheets for the choice picker and the server's part played from memory: the same pure rules the server runs
// (utils/rules/effects/choices.ts is the one file in both projects), so the list a page shows is the list the server would send.
// Used by the dev page (/dev/choices) and the picker's tests. Names are SRD 5.1 or invented.

import { pickChoice, sheetChoices, swapChoice, unpickChoice, type ChoiceView, type MappingRow } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const stats = { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(12), charisma: score(16) };
const base = (over: Record<string, unknown>): Record<string, unknown> => ({
  characterName: 'Brann', race: 'Human', proficiencyBonus: 3, acMode: 'computed', speed: 30, hp: { maximum: 44, current: 44, temporary: 0 }, stats,
  proficiencies: { armor: 'Light armor', weapons: 'Simple weapons', tools: '', languages: 'Common' }, currency: { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 },
  inventory: [], featuresAndTraits: [], ...over,
});
const feature = (name: string, owner: string, level: number) => ({ name, description: '', origin: { kind: 'class', owner: owner.charAt(0).toUpperCase() + owner.slice(1), level } });

export interface ChoiceSample { id: string; caption: string; data: Record<string, unknown> }
export const CHOICE_SAMPLES: ChoiceSample[] = [
  {
    id: 'warlock', caption: 'Warlock 5: Eldritch Invocations 2 of 3 chosen, Pact Boon not chosen',
    data: base({
      class: 'Warlock', level: 5, classes: [{ name: 'Warlock', level: 5 }], spellcasting: { cantrips: ['Eldritch Blast'], spells: [] },
      featuresAndTraits: [feature('Eldritch Invocations', 'warlock', 2), feature('Pact Boon', 'warlock', 3), { name: 'Agonizing Blast', description: '' }, { name: 'Armor of Shadows', description: '' }],
      choices: [{ feature: 'class:warlock:eldritch invocations', option: 'agonizing blast', level: 5 }, { feature: 'class:warlock:eldritch invocations', option: 'armor of shadows', level: 5 }],
    }),
  },
  {
    id: 'fighter', caption: 'Fighter 1: Fighting Style not chosen, and no feature row for it on the sheet',
    data: base({ class: 'Fighter', level: 1, classes: [{ name: 'Fighter', level: 1 }] }),
  },
  {
    id: 'sorcerer', caption: 'Sorcerer 3: Metamagic 2 of 2 chosen (nothing left to choose)',
    data: base({
      class: 'Sorcerer', level: 3, classes: [{ name: 'Sorcerer', level: 3 }],
      featuresAndTraits: [feature('Metamagic (Careful Spell, Twinned Spell)', 'sorcerer', 3)],
      choices: [{ feature: 'class:sorcerer:metamagic', option: 'careful spell', level: 3 }, { feature: 'class:sorcerer:metamagic', option: 'twinned spell', level: 3 }],
    }),
  },
  {
    id: 'ranger', caption: 'Ranger 6: Favored Enemy 1 of 2, Natural Explorer 0 of 2 (Humanoids ask for their races)',
    data: base({
      class: 'Ranger', level: 6, classes: [{ name: 'Ranger', level: 6 }],
      featuresAndTraits: [feature('Favored Enemy (Beasts)', 'ranger', 1), feature('Natural Explorer', 'ranger', 1), feature('Fighting Style', 'ranger', 2)],
      choices: [{ feature: 'class:ranger:favored enemy', option: 'beasts', level: 6 }],
    }),
  },
];

/** The server's route from memory: the list for a sheet and each change as POST /choices answers it. A refusal throws what an API error carries. */
export function choiceServer(initial: Record<string, unknown>, rows: readonly MappingRow[] = []) {
  let sheet = initial;
  const refused = (message: string) => Object.assign(new Error(message), { response: { status: 400, data: { message } } });
  return {
    sheet: () => sheet,
    list: (): ChoiceView[] => sheetChoices(sheet, rows),
    change(change: ChoiceChange): { sheet: Record<string, unknown>; choice: ChoiceView } {
      const result = change.action === 'pick' ? pickChoice(sheet, rows, change) : change.action === 'unpick' ? unpickChoice(sheet, rows, change) : swapChoice(sheet, rows, change);
      if (!result.ok) throw refused(result.error);
      sheet = result.sheet;
      return { sheet, choice: result.view };
    },
  };
}
