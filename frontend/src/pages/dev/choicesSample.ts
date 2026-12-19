// Added for Mistwarden on 2026-12-19.
// Sample sheets for the choice picker and the server's part played from memory: the same pure rules the server runs
// (utils/rules/effects/choices.ts is the one file in both projects), so the list a page shows is the list the server would send.
// Used by the dev page (/dev/choices) and the picker's tests. Names are SRD 5.1 or invented.

import { forgetChoiceSpell, learnChoiceSpell, pickChoice, sheetChoices, swapChoice, unpickChoice, type ChoiceResult, type ChoiceView, type MappingRow } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import type { SpellSummary } from '@/types/spells';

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
    id: 'tome', caption: 'Warlock 5: Pact of the Tome 1 of 3 cantrips chosen; Invocations 3 of 3, picked at lower levels (Replace one is offered)',
    data: base({
      class: 'Warlock', level: 5, classes: [{ name: 'Warlock', level: 5 }], spellcasting: {
        cantrips: ['Eldritch Blast'],
        // The Tome's cantrip: a row of its own, marked with the pick that wrote it.
        spells: [{ level: 0, name: 'Guidance', prepared: false, ritual: false, concentration: false, librarySpellId: 'spell-guidance', fromChoice: { feature: 'class:warlock:pact boon', option: 'pact of the tome' } }],
      },
      featuresAndTraits: [
        feature('Eldritch Invocations', 'warlock', 2), feature('Pact Boon', 'warlock', 3), { name: 'Agonizing Blast', description: '' },
        { name: 'Armor of Shadows', description: '' }, { name: 'Beast Speech', description: '' }, { name: 'Pact of the Tome', description: '' },
      ],
      choices: [
        { feature: 'class:warlock:eldritch invocations', option: 'agonizing blast', level: 2 },
        { feature: 'class:warlock:eldritch invocations', option: 'armor of shadows', level: 2 },
        { feature: 'class:warlock:pact boon', option: 'pact of the tome', level: 3, spells: ['Guidance'] },
        { feature: 'class:warlock:eldritch invocations', option: 'beast speech', level: 5 },
      ],
    }),
  },
  {
    id: 'tomefull', caption: 'Warlock 5: Pact of the Tome 3 of 3 cantrips chosen (the rest of the list is off, with its reason)',
    data: base({
      class: 'Warlock', level: 5, classes: [{ name: 'Warlock', level: 5 }], spellcasting: {
        cantrips: ['Eldritch Blast'],
        spells: ['Guidance', 'Light', 'Mage Hand'].map((name) => ({ level: 0, name, prepared: false, ritual: false, concentration: false, librarySpellId: `spell-${name.toLowerCase().replace(/\W+/g, '-')}`, fromChoice: { feature: 'class:warlock:pact boon', option: 'pact of the tome' } })),
      },
      featuresAndTraits: [feature('Eldritch Invocations', 'warlock', 2), feature('Pact Boon', 'warlock', 3), { name: 'Pact of the Tome', description: '' }],
      choices: [{ feature: 'class:warlock:pact boon', option: 'pact of the tome', level: 3, spells: ['Guidance', 'Light', 'Mage Hand'] }],
    }),
  },
  {
    id: 'fighter', caption: 'Fighter 1: Fighting Style not chosen, and no feature row for it on the sheet',
    data: base({ class: 'Fighter', level: 1, classes: [{ name: 'Fighter', level: 1 }] }),
  },
  {
    id: 'champion', caption: 'Champion 10: Fighting Style Archery chosen; the second style (Additional Fighting Style) offers the rest, Archery as taken already',
    data: base({
      class: 'Fighter', level: 10, classes: [{ name: 'Fighter', level: 10, subclass: 'Champion' }],
      choices: [{ feature: 'class:fighter:fighting style', option: 'archery', level: 10 }],
    }),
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
  {
    id: 'dragonborn', caption: 'Dragonborn Fighter 1: Draconic Ancestry not chosen (ten dragons, each its colour with its damage symbol)',
    data: base({
      race: 'Dragonborn', class: 'Fighter', level: 1, classes: [{ name: 'Fighter', level: 1 }],
      featuresAndTraits: [{ name: 'Draconic Ancestry', description: '', origin: { kind: 'species', owner: 'Dragonborn' } }],
    }),
  },
  {
    id: 'dragonred', caption: 'Dragonborn Fighter 1: Draconic Ancestry Red chosen (the row carries the dragon)',
    data: base({
      race: 'Dragonborn', class: 'Fighter', level: 1, classes: [{ name: 'Fighter', level: 1 }],
      featuresAndTraits: [{ name: 'Draconic Ancestry (Red)', description: '', origin: { kind: 'species', owner: 'Dragonborn' } }],
      choices: [{ feature: 'species:dragonborn:draconic ancestry', option: 'red' }],
    }),
  },
];

/** SRD 5.1 cantrips and two 1st-level spells, as the library lists them (the SRD's casting time, range, components and duration): what the Tome's picker shows (its filter keeps the cantrips). */
const spell = (name: string, level: number, school: string, classes: string[], castingTime: string, range: string, components: string, duration: string): SpellSummary => ({
  id: `spell-${name.toLowerCase().replace(/\W+/g, '-')}`, name, source: 'srd', gameSystem: null, campaignId: null, level, school,
  castingTime, range, components, duration, concentration: duration.startsWith('Concentration'), ritual: false,
  area: null, element: 'none', classes, updatedAt: '2026-12-19T00:00:00.000Z',
});
export const SAMPLE_SPELLS: SpellSummary[] = [
  spell('Acid Splash', 0, 'Conjuration', ['Sorcerer', 'Wizard'], '1 action', '60 feet', 'V, S', 'Instantaneous'),
  spell('Chill Touch', 0, 'Necromancy', ['Sorcerer', 'Warlock', 'Wizard'], '1 action', '120 feet', 'V, S', '1 round'),
  spell('Druidcraft', 0, 'Transmutation', ['Druid'], '1 action', '30 feet', 'V, S', 'Instantaneous'),
  spell('Eldritch Blast', 0, 'Evocation', ['Warlock'], '1 action', '120 feet', 'V, S', 'Instantaneous'),
  spell('Fire Bolt', 0, 'Evocation', ['Sorcerer', 'Wizard'], '1 action', '120 feet', 'V, S', 'Instantaneous'),
  spell('Guidance', 0, 'Divination', ['Cleric', 'Druid'], '1 action', 'Touch', 'V, S', 'Concentration, up to 1 minute'),
  spell('Light', 0, 'Evocation', ['Bard', 'Cleric', 'Sorcerer', 'Wizard'], '1 action', 'Touch', 'V, M', '1 hour'),
  spell('Mage Hand', 0, 'Conjuration', ['Bard', 'Sorcerer', 'Warlock', 'Wizard'], '1 action', '30 feet', 'V, S', '1 minute'),
  spell('Sacred Flame', 0, 'Evocation', ['Cleric'], '1 action', '60 feet', 'V, S', 'Instantaneous'),
  spell('Shillelagh', 0, 'Transmutation', ['Druid'], '1 bonus action', 'Touch', 'V, S, M', '1 minute'),
  spell('Thaumaturgy', 0, 'Transmutation', ['Cleric'], '1 action', '30 feet', 'V', 'Up to 1 minute'),
  spell('Vicious Mockery', 0, 'Enchantment', ['Bard'], '1 action', '60 feet', 'V', 'Instantaneous'),
  spell('Hex', 1, 'Enchantment', ['Warlock'], '1 bonus action', '90 feet', 'V, S, M', 'Concentration, up to 1 hour'),
  spell('Magic Missile', 1, 'Evocation', ['Sorcerer', 'Wizard'], '1 action', '120 feet', 'V, S', 'Instantaneous'),
];

/** The server's route from memory: the list for a sheet and each change as POST /choices answers it. A refusal throws what an API error carries. */
export function choiceServer(initial: Record<string, unknown>, rows: readonly MappingRow[] = [], library: readonly SpellSummary[] = SAMPLE_SPELLS) {
  let sheet = initial;
  const refused = (message: string) => Object.assign(new Error(message), { response: { status: 400, data: { message } } });
  return {
    sheet: () => sheet,
    list: (): ChoiceView[] => sheetChoices(sheet, rows),
    change(change: ChoiceChange): { sheet: Record<string, unknown>; choice: ChoiceView } {
      const result = ((): ChoiceResult => {
        if (change.action === 'pick') return pickChoice(sheet, rows, change);
        if (change.action === 'unpick') return unpickChoice(sheet, rows, change);
        if (change.action === 'swap') return swapChoice(sheet, rows, change);
        if (change.action === 'forget') return forgetChoiceSpell(sheet, rows, change);
        // The route reads the spell from the campaign's library by its id.
        const found = library.find((s) => s.id === change.spellId);
        if (!found) return { ok: false, error: 'That spell is not in the library.' };
        return learnChoiceSpell(sheet, rows, { feature: change.feature, option: change.option, spell: { name: found.name, level: found.level, classes: found.classes, librarySpellId: found.id } });
      })();
      if (!result.ok) throw refused(result.error);
      sheet = result.sheet;
      return { sheet, choice: result.view };
    },
  };
}
