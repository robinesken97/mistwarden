// Added for Mistwarden on 2026-12-21.
// ============================================
// The 5E sheet's Spells tab with sample casters, for ui-check and measuring at the check widths: a dev-only route
// (/dev/spells, App.tsx, never in a production build). The real sheet over the real useSheetActions, the API answered
// here from memory, so every cast and pick runs the sheet's own save.
//   ?who=cleric (default, level 9, 25 spells), paladin (two spells), wizard (level 20), warlock (pact slots, innate spells),
//   multi (Paladin and Warlock: ordinary and pact slots, two of them at the 2nd level; Divine Smite asks for the same slots on the Sheet tab), states (unprepared, always prepared, typed spells without data, a very long name), none (no spell at all)
//   &reader     the read-only sheet
//   &map        a map is open, so a spell with an area has Place area in its row's menu
//   &spent=1,2  those slot levels used up, for the Cast menu without them
//   &cast=Aid   that spell's Cast menu open
//   &pact=0 | &ordinary=0  (multi) one kind of the 2nd level's slots used up
//   &slots=suggest|manual  the campaign's Spell slots on cast, for the window's questions
// Spell names are SRD 5.1 (the typed ones invented), the texts short and in own words.
// ============================================

import { useEffect, useState } from 'react';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary, SpellTemplate } from '@/types/spells';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { useSheetActions } from '@/components/character/useSheetActions';
import Sheet from '@/components/sheet/Sheet';
import { SpellAreaCampaign } from '@/utils/spells';
import { CLERIC_SPELLS } from './clericSample';

const CAMPAIGN = 'dev-campaign';
const QUERY = new URLSearchParams(window.location.search);
// A built page opened as a file has no query: it says whose sheet it is in a global.
const WHO = (window as { spellsSample?: string }).spellsSample ?? QUERY.get('who') ?? 'cleric';

type Entry = Partial<SpellSummary> & { name: string; level: number; school: string };
const spell = (name: string, level: number, school: string, range: string, duration: string, over: Partial<SpellSummary> = {}): Entry =>
  ({ name, level, school, castingTime: '1 action', range, duration: over.concentration ? `Concentration, up to ${duration}` : duration, ...over }) as Entry;
const B = { castingTime: '1 bonus action' };
const R = { castingTime: '1 reaction' };
const C = { concentration: true };
const SPELLS: Entry[] = [
  spell('Guidance', 0, 'Divination', 'Touch', '1 minute', C),
  spell('Light', 0, 'Evocation', 'Touch', '1 hour'),
  spell('Sacred Flame', 0, 'Evocation', '60 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '1d8 radiant', higherLevel: 'cantrip:1d8' }),
  spell('Spare the Dying', 0, 'Necromancy', 'Touch', 'Instantaneous'),
  spell('Fire Bolt', 0, 'Evocation', '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10' }),
  spell('Mage Hand', 0, 'Conjuration', '30 feet', '1 minute'),
  spell('Ray of Frost', 0, 'Evocation', '60 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d8 cold', higherLevel: 'cantrip:1d8' }),
  spell('Eldritch Blast', 0, 'Evocation', '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d10 force' }),
  spell('Minor Illusion', 0, 'Illusion', '30 feet', '1 minute'),
  spell('Thaumaturgy', 0, 'Transmutation', '30 feet', '1 minute'),
  spell('Bless', 1, 'Enchantment', '30 feet', '1 minute', C),
  spell('Cure Wounds', 1, 'Evocation', 'Touch', 'Instantaneous', { healing: '1d8+mod', higherLevel: '1d8' }),
  spell('Detect Magic', 1, 'Divination', 'Self', '10 minutes', { ...C, ritual: true }),
  spell('Divine Favor', 1, 'Evocation', 'Self', '1 minute', { ...B, ...C }),
  spell('Guiding Bolt', 1, 'Evocation', '120 feet', '1 round', { attackType: 'ranged', damage: '4d6 radiant', higherLevel: '1d6' }),
  spell('Healing Word', 1, 'Evocation', '60 feet', 'Instantaneous', { ...B, healing: '1d4+mod', higherLevel: '1d4' }),
  spell('Magic Missile', 1, 'Evocation', '120 feet', 'Instantaneous', { damage: '1d4+1 force' }),
  spell('Shield', 1, 'Abjuration', 'Self', '1 round', R),
  spell('Shield of Faith', 1, 'Abjuration', '60 feet', '10 minutes', { ...B, ...C }),
  spell('Hellish Rebuke', 1, 'Evocation', '60 feet', 'Instantaneous', { ...R, saveAbility: 'dexterity', damage: '2d10 fire', higherLevel: '1d10' }),
  spell('Aid', 2, 'Abjuration', '30 feet', '8 hours'),
  spell('Darkness', 2, 'Evocation', '60 feet', '10 minutes', C),
  spell('Hold Person', 2, 'Enchantment', '60 feet', '1 minute', { ...C, saveAbility: 'wisdom' }),
  spell('Lesser Restoration', 2, 'Abjuration', 'Touch', 'Instantaneous'),
  spell('Misty Step', 2, 'Conjuration', 'Self', 'Instantaneous', B),
  spell('Prayer of Healing', 2, 'Evocation', '30 feet', 'Instantaneous', { castingTime: '10 minutes', healing: '2d8+mod', higherLevel: '1d8' }),
  spell('Spiritual Weapon', 2, 'Evocation', '60 feet', '1 minute', { ...B, attackType: 'melee', damage: '1d8 force', higherLevel: '1d8/2' }),
  spell('Beacon of Hope', 3, 'Abjuration', '30 feet', '1 minute', C),
  spell('Counterspell', 3, 'Abjuration', '60 feet', 'Instantaneous', R),
  spell('Dispel Magic', 3, 'Abjuration', '120 feet', 'Instantaneous'),
  spell('Fireball', 3, 'Evocation', '150 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '8d6 fire', higherLevel: '1d6', area: { shape: 'sphere', sizeFt: 20 }, element: 'fire' }),
  spell('Mass Healing Word', 3, 'Evocation', '60 feet', 'Instantaneous', { ...B, healing: '1d4+mod', higherLevel: '1d4' }),
  spell('Revivify', 3, 'Necromancy', 'Touch', 'Instantaneous'),
  spell('Spirit Guardians', 3, 'Conjuration', 'Self (15-foot radius)', '10 minutes', { ...C, saveAbility: 'wisdom', damage: '3d8 radiant', higherLevel: '1d8' }),
  spell('Banishment', 4, 'Abjuration', '60 feet', '1 minute', { ...C, saveAbility: 'charisma' }),
  spell('Death Ward', 4, 'Abjuration', 'Touch', '8 hours'),
  spell('Guardian of Faith', 4, 'Conjuration', '30 feet', '8 hours', { saveAbility: 'dexterity', damage: '20 radiant' }),
  spell('Ice Storm', 4, 'Evocation', '300 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '2d8 bludgeoning; 4d6 cold', higherLevel: '1d8' }),
  spell('Flame Strike', 5, 'Evocation', '60 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '4d6 fire; 4d6 radiant', higherLevel: '1d6' }),
  spell('Mass Cure Wounds', 5, 'Evocation', '60 feet', 'Instantaneous', { healing: '3d8+mod', higherLevel: '1d8' }),
  spell('Cone of Cold', 5, 'Evocation', 'Self (60-foot cone)', 'Instantaneous', { saveAbility: 'constitution', damage: '8d8 cold', higherLevel: '1d8' }),
  spell('Chain Lightning', 6, 'Evocation', '150 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '10d8 lightning' }),
  spell('Disintegrate', 6, 'Transmutation', '60 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '10d6+40 force', higherLevel: '3d6' }),
  spell('Finger of Death', 7, 'Necromancy', '60 feet', 'Instantaneous', { saveAbility: 'constitution', damage: '7d8+30 necrotic' }),
  spell('Teleport', 7, 'Conjuration', '10 feet', 'Instantaneous'),
  spell('Power Word Stun', 8, 'Enchantment', '60 feet', 'Instantaneous'),
  spell('Sunburst', 8, 'Evocation', '150 feet', 'Instantaneous', { saveAbility: 'constitution', damage: '12d6 radiant' }),
  spell('Meteor Swarm', 9, 'Evocation', '1 mile', 'Instantaneous', { saveAbility: 'dexterity', damage: '20d6 fire; 20d6 bludgeoning' }),
  spell('Wish', 9, 'Conjuration', 'Self', 'Instantaneous'),
];
// Whose lists they stand on, as far as this page's casters read them: a Cleric and a Paladin prepare from the whole list.
const LISTS: Record<string, string[]> = {
  Cleric: ['Guidance', 'Light', 'Sacred Flame', 'Spare the Dying', 'Thaumaturgy', 'Bless', 'Cure Wounds', 'Detect Magic', 'Guiding Bolt', 'Healing Word', 'Shield of Faith', 'Aid', 'Hold Person', 'Lesser Restoration', 'Prayer of Healing',
    'Spiritual Weapon', 'Beacon of Hope', 'Dispel Magic', 'Mass Healing Word', 'Revivify', 'Spirit Guardians', 'Banishment', 'Death Ward', 'Guardian of Faith', 'Flame Strike', 'Mass Cure Wounds'],
  Paladin: ['Bless', 'Cure Wounds', 'Detect Magic', 'Divine Favor', 'Shield of Faith', 'Aid', 'Lesser Restoration', 'Command', 'Detect Evil and Good', 'Detect Poison and Disease', 'Protection from Evil and Good', 'Purify Food and Drink', 'Locate Object', 'Protection from Poison', 'Zone of Truth'],
};
const listsOf = (name: string, more: readonly string[] = []) => [...new Set([...more, ...Object.keys(LISTS).filter((c) => LISTS[c].includes(name))])];
const LIBRARY = [...SPELLS, ...CLERIC_SPELLS.filter((c) => !SPELLS.some((s) => s.name === c.name))].map((s) => ({
  source: 'srd', gameSystem: null, campaignId: null, components: 'V, S', concentration: false, ritual: false, area: null, element: null, updatedAt: '2026-12-01T00:00:00.000Z', ...s, id: s.name, classes: listsOf(s.name, s.classes),
})) as unknown as SpellSummary[];

type Row = NonNullable<NonNullable<FifthEditionCharacterData['spellcasting']>['spells']>[number];
const linked = (names: string[], over: (name: string) => Partial<Row> = () => ({})): Row[] => names.map((name) => {
  const lib = LIBRARY.find((s) => s.name === name)!;
  return { name, level: lib.level, concentration: lib.concentration, ritual: lib.ritual, prepared: true, librarySpellId: lib.id, libraryAppliedId: lib.id, librarySyncedAt: '2026-12-02T00:00:00.000Z', ...over(name) } as Row;
});

const DOMAIN = ['Bless', 'Cure Wounds', 'Lesser Restoration', 'Spiritual Weapon', 'Beacon of Hope', 'Revivify', 'Death Ward', 'Guardian of Faith', 'Mass Cure Wounds'];
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const stats = (over: Record<string, number>) => Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, score(over[k] ?? 10)]));
const slots = (totals: number[], used: number[] = []) => Object.fromEntries(totals.map((total, i) => [i + 1, { total, expended: used[i] ?? 0 }]));
const SHEETS: Record<string, Record<string, unknown>> = {
  cleric: {
    class: 'Cleric', level: 9, classes: [{ name: 'Cleric', level: 9, subclass: 'Life' }], proficiencyBonus: 4, stats: stats({ wisdom: 18 }),
    spellcasting: {
      ability: 'Wisdom', slots: slots([4, 3, 3, 3, 1], [1, 0, 1, 0, 1]),
      spells: linked(['Guidance', 'Light', 'Sacred Flame', 'Spare the Dying', 'Bless', 'Cure Wounds', 'Detect Magic', 'Guiding Bolt', 'Healing Word', 'Shield of Faith', 'Aid', 'Hold Person', 'Lesser Restoration', 'Prayer of Healing', 'Spiritual Weapon',
        'Beacon of Hope', 'Dispel Magic', 'Mass Healing Word', 'Revivify', 'Spirit Guardians', 'Banishment', 'Death Ward', 'Guardian of Faith', 'Flame Strike', 'Mass Cure Wounds'], (name) => (DOMAIN.includes(name) ? { alwaysPrepared: true } : {})),
    },
  },
  paladin: {
    class: 'Paladin', level: 5, classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3, stats: stats({ strength: 16, charisma: 14 }),
    spellcasting: { ability: 'Charisma', slots: slots([4, 2]), spells: linked(['Cure Wounds', 'Divine Favor']) },
  },
  wizard: {
    class: 'Wizard', level: 20, classes: [{ name: 'Wizard', level: 20 }], proficiencyBonus: 6, stats: stats({ intelligence: 20 }),
    spellcasting: {
      ability: 'Intelligence', slots: slots([4, 3, 3, 3, 3, 2, 2, 1, 1], [1, 0, 2]),
      spells: linked(['Fire Bolt', 'Light', 'Mage Hand', 'Minor Illusion', 'Ray of Frost', 'Detect Magic', 'Magic Missile', 'Shield', 'Darkness', 'Misty Step', 'Counterspell', 'Dispel Magic', 'Fireball', 'Banishment', 'Ice Storm',
        'Cone of Cold', 'Chain Lightning', 'Disintegrate', 'Finger of Death', 'Teleport', 'Power Word Stun', 'Sunburst', 'Meteor Swarm', 'Wish']),
    },
  },
  warlock: {
    class: 'Warlock', level: 9, race: 'Tiefling', classes: [{ name: 'Warlock', level: 9 }], proficiencyBonus: 4, stats: stats({ charisma: 18 }), featuresAndTraits: [{ name: 'Infernal Legacy' }],
    spellcasting: { ability: 'Charisma', pactSlots: { level: 5, total: 2, expended: 1 }, spells: linked(['Eldritch Blast', 'Mage Hand', 'Hellish Rebuke', 'Misty Step', 'Hold Person', 'Counterspell', 'Fireball', 'Banishment', 'Cone of Cold']) },
  },
  multi: {
    class: 'Paladin', level: 8, classes: [{ name: 'Paladin', level: 5 }, { name: 'Warlock', level: 3 }], proficiencyBonus: 3, stats: stats({ strength: 16, charisma: 16 }),
    inventory: [{ name: 'Longsword', equipped: true }], featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
    spellcasting: {
      ability: 'Charisma', slots: slots([4, 2], [1, QUERY.get('ordinary') === '0' ? 2 : 1]), pactSlots: { level: 2, total: 2, expended: QUERY.get('pact') === '0' ? 2 : 0 },
      spells: linked(['Eldritch Blast', 'Bless', 'Cure Wounds', 'Hellish Rebuke', 'Aid', 'Hold Person', 'Lesser Restoration']),
    },
  },
  states: {
    class: 'Cleric', level: 5, race: 'Tiefling', classes: [{ name: 'Cleric', level: 5 }], proficiencyBonus: 3, stats: stats({ wisdom: 16 }), featuresAndTraits: [{ name: 'Infernal Legacy' }],
    spellcasting: {
      ability: 'Wisdom', slots: slots([4, 3, 2], [0, 3]), cantrips: ['Druidcraft'],
      spells: [
        ...linked(['Bless', 'Cure Wounds', 'Guiding Bolt', 'Detect Magic'], (name) => (name === 'Bless' ? { alwaysPrepared: true } : name === 'Guiding Bolt' || name === 'Detect Magic' ? { prepared: false } : {})),
        { name: 'Song of the Seven Silver Bells Beneath the Drowned Chapel', level: 1, prepared: true, concentration: true, ritual: true, castingTime: '1 minute', range: '120 feet', duration: '8 hours' },
        { name: 'Grandmother’s Lantern', level: 2, prepared: true },
      ],
    },
  },
  none: { class: 'Wizard', level: 1, classes: [{ name: 'Wizard', level: 1 }], proficiencyBonus: 2, stats: stats({ intelligence: 16 }), spellcasting: { ability: 'Intelligence', slots: {}, spells: [] } },
};
const data = { characterName: 'Brann', race: 'Human', speed: 30, hp: { maximum: 66, current: 66, temporary: 0 }, ...(SHEETS[WHO] ?? SHEETS.cleric) } as unknown as FifthEditionCharacterData;
let stored = { id: 'brann', name: 'Brann', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN, updatedAt: '1', data } as unknown as Character;

for (const level of (QUERY.get('spent') ?? '').split(',')) {
  const slot = (data.spellcasting?.slots as Record<string, { total: number; expended: number }> | undefined)?.[level];
  if (slot) slot.expended = slot.total;
}

// What a higher slot adds where the library's own fields do not say: targets in words, else dice by the fields, else nothing.
const HIGHER: Record<string, string> = {
  Bless: 'you can target one additional creature for each slot level above 1st',
  'Hold Person': 'you can target one additional humanoid for each slot level above 2nd',
};
const higherText = (s: SpellSummary) => (HIGHER[s.name] ?? (s.higherLevel ? 'a higher slot adds to it' : undefined));

// Dev only: the API answered from the sample data.
Object.assign(api, {
  listCampaignItems: async () => [],
  listCampaignSpells: async () => LIBRARY,
  getCampaignSpell: async (_c: string | null, id: string): Promise<SpellTemplate> => {
    const found = LIBRARY.find((s) => s.id === id)!;
    const higher = higherText(found);
    const text = 'Pale figures circle you out to 15 feet and slow every enemy inside to half speed. A creature that enters the area or starts its turn there makes a Wisdom saving throw, taking 3d8 radiant damage on a failure and half as much on a success.';
    return { ...found, description: higher ? `${text}\n\n**At Higher Levels.** When you cast this with a higher slot, ${higher}.` : text } as SpellTemplate;
  },
  getCharacter: async () => ({ character: stored }),
  updateCharacter: async (_id: string, patch: { data: Character['data'] }) => { stored = { ...stored, data: patch.data, updatedAt: String(Number(stored.updatedAt) + 1) } as Character; return { character: stored }; },
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
  listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
});

export default function SpellsTab() {
  const [character, setCharacter] = useState(stored);
  const [campaign] = useState(() => ({ id: CAMPAIGN, automation: QUERY.has('slots') ? { slotsOnCast: QUERY.get('slots') } : {} }) as never);
  const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, campaign, canEdit: !QUERY.has('reader'), isGm: false, socket: null });
  // The sheet opens on its first tab; this page is about the Spells tab.
  useEffect(() => {
    [...document.querySelectorAll<HTMLElement>('[role=tab]')].find((tab) => tab.textContent?.startsWith('Spells'))?.click();
    const spellToCast = QUERY.get('cast');
    if (!spellToCast) return undefined;
    const timer = window.setTimeout(() => document.querySelector<HTMLElement>(`[aria-label="Cast ${CSS.escape(spellToCast)}"]`)?.click(), 400);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <main className="min-h-page bg-canvas pb-4 text-ink sm:px-4">
      <div className="mx-auto h-[calc(100dvh-5rem)] min-h-[32rem] max-w-[30rem] overflow-hidden rounded-2xl border border-float-edge">
        <SpellAreaCampaign.Provider value={QUERY.has('map') ? CAMPAIGN : null}>
          <Sheet character={character} onRoll={QUERY.has('reader') ? undefined : () => {}} {...sheetProps} />
        </SpellAreaCampaign.Provider>
      </div>
      {dialogs}
    </main>
  );
}
