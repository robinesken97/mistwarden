// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S4 for /dev/sheet (./part.ts): the sketches' casters, their library spells primed into the cache. */

import { queryKeys } from '@/hooks/queries';
import axios, { type AxiosAdapter } from 'axios';
import { queryClient } from '@/lib/queryClient';
import { api } from '@/services/api';
import type { Character } from '@/types';
import type { SpellSummary } from '@/types/spells';
import type { DevPart } from './part';

const CAMPAIGN = 'dev-spells';
const SCHOOL: Record<string, string> = { A: 'abjuration', C: 'conjuration', D: 'divination', E: 'evocation', En: 'enchantment', I: 'illusion', N: 'necromancy', T: 'transmutation' };

interface Extra extends Partial<SpellSummary> { s?: keyof typeof SCHOOL; always?: true; off?: true }
const library: SpellSummary[] = [];

/** A sheet spell and, under the same id, its library entry. */
function spell(name: string, level: number, range: string, duration: string, extra: Extra = {}) {
  const { s = 'E', always, off, ...more } = extra;
  const id = name.toLowerCase().replace(/\W+/g, '-');
  const concentration = duration.startsWith('Concentration');
  const lib = {
    id, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, level, school: SCHOOL[s], castingTime: '1 action', range, components: 'V, S', duration,
    concentration, ritual: false, area: null, updatedAt: '2026-01-01T00:00:00Z', ...more,
  } as unknown as SpellSummary;
  library.push(lib);
  return { name, level, prepared: !off, alwaysPrepared: always, ritual: !!more.ritual, concentration, librarySpellId: id, libraryAppliedId: id, librarySyncedAt: '2026-01-02T00:00:00Z' };
}
const conc = (time: string) => `Concentration, up to ${time}`;
const slots = (...counts: number[]) => Object.fromEntries(counts.map((total, i) => [i + 1, { total, expended: 0 }]));

const paladin = {
  ability: 'charisma',
  slots: { '1': { total: 4, expended: 1 }, '2': { total: 2, expended: 0 } },
  spells: [
    spell('Bless', 1, '30 feet', conc('1 minute'), { s: 'En' }),
    spell('Cure Wounds', 1, 'Touch', 'Instantaneous', { healing: '1d8+mod' }),
    spell('Shield of Faith', 1, '60 feet', conc('10 minutes'), { s: 'A', castingTime: '1 bonus action' }),
    spell('Divine Favor', 1, 'Self', conc('1 minute'), { castingTime: '1 bonus action', damage: '1d4 radiant' }),
    spell('Protection from Evil and Good', 1, 'Touch', conc('10 minutes'), { s: 'A', always: true }),
    spell('Sanctuary', 1, '30 feet', '1 minute', { s: 'A', always: true, castingTime: '1 bonus action' }),
    spell('Aid', 2, '30 feet', '8 hours', { s: 'A' }),
    spell('Lesser Restoration', 2, 'Touch', 'Instantaneous', { s: 'A', always: true }),
    spell('Zone of Truth', 2, '60 feet', '10 minutes', { s: 'En', always: true, saveAbility: 'charisma' }),
    spell('Find Steed', 2, '30 feet', 'Instantaneous', { s: 'C', off: true, castingTime: '10 minutes' }),
  ],
};

const wizard = {
  ability: 'intelligence',
  // As the sketch's: one first and one third level slot spent.
  slots: { ...slots(4, 3, 3, 3, 2, 1, 1, 1, 1), '1': { total: 4, expended: 1 }, '3': { total: 3, expended: 1 } },
  spells: [
    spell('Fire Bolt', 0, '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10' }),
    spell('Light', 0, 'Touch', '1 hour'),
    spell('Mage Hand', 0, '30 feet', '1 minute', { s: 'C' }),
    spell('Prestidigitation', 0, '10 feet', '1 hour', { s: 'T' }),
    spell('Ray of Frost', 0, '60 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d8 cold', higherLevel: 'cantrip:1d8' }),
    spell('Expeditious Retreat', 1, 'Self', conc('10 minutes'), { s: 'T', castingTime: '1 bonus action' }),
    spell('Feather Fall', 1, '60 feet', '1 minute', { s: 'T', castingTime: '1 reaction' }),
    spell('Find Familiar', 1, '10 feet', 'Instantaneous', { s: 'C', castingTime: '1 hour', ritual: true }),
    spell('Magic Missile', 1, '120 feet', 'Instantaneous', { damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 }),
    spell('Shield', 1, 'Self', '1 round', { s: 'A', castingTime: '1 reaction' }),
    spell('Misty Step', 2, 'Self', 'Instantaneous', { s: 'C', castingTime: '1 bonus action', range: '30 feet' }),
    spell('Fireball', 3, '150 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '8d6 fire', higherLevel: '1d6', components: 'V, S, M (a tiny ball of bat guano and sulfur)' }),
    spell('Counterspell', 3, '60 feet', 'Instantaneous', { s: 'A', castingTime: '1 reaction' }),
    spell('Greater Invisibility', 4, 'Touch', conc('1 minute'), { s: 'I' }),
    spell('Wall of Force', 5, '120 feet', conc('10 minutes')),
    spell('Disintegrate', 6, '60 feet', 'Instantaneous', { s: 'T', saveAbility: 'dexterity', damage: '10d6+40 force', higherLevel: '3d6' }),
    spell('Forcecage', 7, '100 feet', '1 hour'),
    spell('Power Word Stun', 8, '60 feet', 'Instantaneous', { s: 'En' }),
    spell('Wish', 9, 'Self', 'Instantaneous', { s: 'C' }),
  ],
};

const warlock = {
  ability: 'charisma',
  slots: {},
  pactSlots: { level: 3, total: 2, expended: 1 },
  spells: [
    spell('Eldritch Blast', 0, '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d10 force' }),
    spell('Hex', 1, '90 feet', conc('1 hour'), { s: 'En', castingTime: '1 bonus action', damage: '1d6 necrotic' }),
    spell('Conjure the Very Long Named Sentinels of the Northern Watch', 3, '30 feet', conc('10 minutes'), { s: 'C' }),
    spell('Hypnotic Pattern', 3, '120 feet', conc('1 minute'), { s: 'I', saveAbility: 'wisdom' }),
  ],
};
const sorcerer = {
  ability: 'charisma',
  slots: slots(4, 3, 2),
  spells: [
    spell('Burning Hands', 1, 'Self', 'Instantaneous', { saveAbility: 'dexterity', damage: '3d6 fire', higherLevel: '1d6' }),
    spell('Scorching Ray', 2, '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1 }),
    ...wizard.spells.filter((s) => ['Shield', 'Fireball', 'Counterspell'].includes(s.name)),
  ],
};
spell('Thaumaturgy', 0, '30 feet', 'Up to 1 minute', { s: 'T' });
spell('Hellish Rebuke', 1, '60 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '2d10 fire', castingTime: '1 reaction' });
spell('Darkness', 2, '60 feet', conc('10 minutes'));

// 5d S10: more than one casting class. A row names its class; one spell row per class that has it.
const of = (cls: string, rows: object[]) => rows.map((row) => ({ ...row, class: cls }));
const some = (from: { spells: { name: string }[] }, ...names: string[]) => from.spells.filter((s) => names.includes(s.name));
const sacredFlame = spell('Sacred Flame', 0, '60 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '1d8 radiant', higherLevel: 'cantrip:1d8' });
const guidingBolt = spell('Guiding Bolt', 1, '120 feet', '1 round', { attackType: 'ranged', damage: '4d6 radiant', higherLevel: '1d6' });
const spiritualWeapon = spell('Spiritual Weapon', 2, '60 feet', '1 minute', { castingTime: '1 bonus action', attackType: 'melee', damage: '1d8+mod force' });
const faerieFire = spell('Faerie Fire', 1, '60 feet', conc('1 minute'), { saveAbility: 'dexterity' });
const mockery = spell('Vicious Mockery', 0, '60 feet', 'Instantaneous', { s: 'En', saveAbility: 'wisdom', damage: '1d4 psychic' });
const hunters = spell("Hunter's Mark", 1, '90 feet', conc('1 hour'), { s: 'D', castingTime: '1 bonus action' });
const twoClasses = {
  ability: 'wisdom', class: 'Cleric', slots: slots(4, 3, 3, 2),
  spells: [
    ...of('Cleric', [sacredFlame, ...some(paladin, 'Bless', 'Cure Wounds'), { ...guidingBolt, prepared: false }, spiritualWeapon]),
    ...of('Wizard', [...some(wizard, 'Fire Bolt', 'Magic Missile', 'Shield'), ...some(wizard, 'Misty Step').map((s) => ({ ...s, prepared: false }))]),
  ],
};
const sameAbility = {
  ability: 'charisma', class: 'Paladin', slots: slots(4, 3, 2),
  spells: [...of('Paladin', some(paladin, 'Bless', 'Shield of Faith', 'Aid')), ...of('Sorcerer', sorcerer.spells)],
};
const pactAndSlots = {
  ability: 'charisma', class: 'Warlock', slots: slots(4, 3), pactSlots: { level: 2, total: 2, expended: 0 },
  spells: [...of('Warlock', some(warlock, 'Eldritch Blast', 'Hex')), ...of('Sorcerer', some(sorcerer, 'Burning Hands', 'Scorching Ray', 'Shield'))],
};
const third = { casterKind: 'third', spellcastingAbility: 'intelligence' };
/** Every class at once: 11 of the 13 cast, at total level 19 (Lamplighter is homebrew). */
const EVERY = [
  { name: 'Wizard', level: 1 }, { name: 'Cleric', level: 1 }, { name: 'Paladin', level: 2 }, { name: 'Ranger', level: 2 }, { name: 'Fighter', level: 3, subclass: 'Iron Scholar', casting: third },
  { name: 'Rogue', level: 3, subclass: 'Gloom Sleight', casting: third }, { name: 'Bard', level: 1 }, { name: 'Druid', level: 1 }, { name: 'Sorcerer', level: 1 }, { name: 'Warlock', level: 1 },
  { name: 'Lamplighter', level: 1, casting: { casterKind: 'full', spellcastingAbility: 'wisdom' } }, { name: 'Barbarian', level: 1 }, { name: 'Monk', level: 1 },
];
const everyClass = {
  ability: 'intelligence', class: 'Wizard', slots: slots(4, 3, 3, 3, 2), pactSlots: { level: 1, total: 1, expended: 0 },
  spells: [
    ...of('Wizard', some(wizard, 'Fire Bolt', 'Magic Missile')), ...of('Cleric', [sacredFlame, guidingBolt]), ...of('Paladin', some(paladin, 'Shield of Faith')),
    ...of('Ranger', [hunters]), ...of('Fighter', some(wizard, 'Shield')), ...of('Rogue', some(wizard, 'Mage Hand')), ...of('Bard', [mockery]),
    ...of('Druid', [faerieFire]), ...of('Sorcerer', some(sorcerer, 'Burning Hands')), ...of('Warlock', some(warlock, 'Eldritch Blast', 'Hex')), ...of('Lamplighter', some(wizard, 'Light')),
  ],
};
const healing = [
  sacredFlame,
  spell('Healing Word', 1, '60 feet', 'Instantaneous', { s: 'E', castingTime: '1 bonus action', components: 'V', healing: '1d4+mod', higherLevel: '1d4' }),
  guidingBolt,
];
const moonlit = { name: 'Moonlit Pact', effects: [{ name: 'Moonlit Pact', source: { kind: 'feature', name: 'Moonlit Pact' }, modifiers: [{ kind: 'spell', spell: 'Faerie Fire', level: 1, ability: 'cha', uses: { max: 1, recharge: 'long' } }, { kind: 'spell', pick: { id: 'cantrip', level: 0, list: 'druid' }, noSlot: true, ability: 'cha' }, { kind: 'spell', pick: { id: 'first', level: 1, schools: ['divination', 'enchantment'] }, noSlot: true, ability: 'cha', uses: { max: 1, recharge: 'long' } }] }] };

// Class lists for the picker of a character with two casting classes.
const LISTS: Record<string, string[]> = {
  Bless: ['Cleric', 'Paladin'], 'Cure Wounds': ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'], 'Guiding Bolt': ['Cleric'], 'Sacred Flame': ['Cleric'],
  'Fire Bolt': ['Sorcerer', 'Wizard'], 'Magic Missile': ['Sorcerer', 'Wizard'], Shield: ['Sorcerer', 'Wizard'], 'Misty Step': ['Sorcerer', 'Warlock', 'Wizard'],
};
for (const lib of library) lib.classes = LISTS[lib.name] ?? lib.classes;
queryClient.setQueryData(queryKeys.campaignSpells(CAMPAIGN), library);
for (const lib of library) {
  queryClient.setQueryData(['campaign-spell', CAMPAIGN, lib.id], {
    ...lib,
    description: lib.name === 'Fireball'
      ? 'A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.'
      : lib.name === 'Guiding Bolt'
        ? 'A flash of light streaks toward a creature of your choice within range. Make a ranged spell attack against the target. On a hit, the target takes 4d6 radiant damage, and the next attack roll made against this target before the end of your next turn has advantage.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, the damage increases by 1d6 for each slot level above 1st.'
        : lib.name === 'Healing Word'
          ? 'A creature of your choice that you can see within range regains hit points equal to 1d4 + your spellcasting ability modifier. This spell has no effect on undead or constructs.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, the healing increases by 1d4 for each slot level above 1st.'
          : 'A sample text of the spell.',
  });
}

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const SAVES: Record<string, string[]> = { Paladin: ['wisdom', 'charisma'], Wizard: ['intelligence', 'wisdom'], Warlock: ['wisdom', 'charisma'], Sorcerer: ['constitution', 'charisma'] };
function caster(id: string, cls: string, level: number, int: number, cha: number, spellcasting: object, more: object = {}): Character {
  const data = {
    characterName: id, class: cls, level, race: 'Human', classes: [{ name: cls, level }], proficiencyBonus: 2 + Math.floor((level - 1) / 4),
    stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(int), wisdom: score(10), charisma: score(cha) },
    savingThrows: Object.fromEntries((SAVES[cls] ?? []).map((key) => [key, { proficient: true, bonus: score(key === 'charisma' ? cha : key === 'intelligence' ? int : 10).modifier + 2 + Math.floor((level - 1) / 4) }])),
    skills: {}, speed: 30, inventory: [], attacks: [], conditions: [], hp: { current: 30, maximum: 40, temporary: 0 }, armorClass: 15, spellcasting, ...more,
  };
  return { id, name: id, gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN, data } as unknown as Character;
}
const aldric = () => caster('Aldric', 'Paladin', 5, 9, 16, paladin, { concentration: { spell: 'Bless' } });

const many = (id: string, classes: { name: string; level: number }[], int: number, cha: number, wis: number, spellcasting: object): Character => caster(id, classes[0].name, classes.reduce((sum, c) => sum + c.level, 0), int, cha, spellcasting, {
  classes,
  stats: { strength: score(14), dexterity: score(14), constitution: score(14), intelligence: score(int), wisdom: score(wis), charisma: score(cha) },
});

// The dev page has no server: what the tab and the sheet round it ask for is answered here.
const client = (api as unknown as { client: { defaults: { adapter: AxiosAdapter } } }).client;
const network = axios.getAdapter(client.defaults.adapter);
client.defaults.adapter = (config) => {
  const url = (config.url ?? '').replace(/\?.*$/, '');
  const data = url === '/api/auth/me' ? { user: { id: 'dev', username: 'dev' } }
    : url === '/api/auth/appearance' ? { themeId: 'mistwarden', fontId: 'mistwarden', customThemeColors: null, customLogoUrl: null, customMascotUrl: null, customFaviconUrl: null, instanceName: 'Mistwarden' }
      : /^\/api\/characters\/[^/]+\/library$/.test(url) ? { classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }
        : url.startsWith('/api/characters/') ? { character: part.cases!.find((c) => url.endsWith(`/${c.character.id}`))?.character }
        : null;
  return data ? Promise.resolve({ data, status: 200, statusText: '', headers: {}, config }) : network(config);
};

const part: DevPart = {
  data: { spellcasting: paladin },
  cases: [
    { id: 'sp-paladin', title: 'Aldric, a paladin who prepares', character: aldric() },
    { id: 'sp-wizard', title: 'A wizard of level 17', character: caster('Ilse', 'Wizard', 17, 20, 10, wizard) },
    {
      id: 'sp-recover', title: 'Spent slots and Arcane Recovery',
      character: caster('Mira', 'Wizard', 5, 18, 10, { ...wizard, slots: { '1': { total: 4, expended: 3 }, '2': { total: 3, expended: 1 }, '3': { total: 2, expended: 2 } }, spells: wizard.spells.filter((s) => s.level <= 1) }, { featuresAndTraits: [{ name: 'Arcane Recovery', source: 'Wizard', level: 1 }] }),
    },
    {
      id: 'sp-warlock', title: 'A tiefling warlock: pact slots, innate spells, a long name',
      character: caster('Vex', 'Warlock', 5, 10, 16, warlock, { race: 'Tiefling', featuresAndTraits: [{ name: 'Infernal Legacy' }], concentration: { spell: 'Fly', duration: 'Concentration, up to 10 minutes' } }),
    },
    {
      id: 'sp-sorcerer', title: 'Nyx, a sorcerer with Metamagic and sorcery points',
      character: caster('Nyx', 'Sorcerer', 5, 10, 18, sorcerer, {
        hp: { current: 32, maximum: 32, temporary: 0 },
        choices: ['quickened spell', 'subtle spell'].map((option) => ({ feature: 'class:sorcerer:metamagic', option })),
        featuresAndTraits: [{ name: 'Font of Magic', description: '', pool: { max: 5, used: 0, recharge: 'long' } }],
      }),
    },
    { id: 'sp-own', title: 'No campaign: a spell is added by hand', character: { ...caster('Ode', 'Wizard', 1, 16, 10, { ability: 'intelligence', slots: slots(2), spells: [] }), id: 'Own', campaignId: null } },
    { id: 'sp-view', title: 'View only', character: aldric(), props: { onRoll: undefined, live: undefined } },
    { id: 'sp-armor', title: 'A wizard in armour without proficiency', character: caster('Tamsin', 'Wizard', 17, 16, 10, wizard, { proficiencies: { armor: 'Light armor' }, inventory: [{ id: 'mail', name: 'Chain Mail', type: 'armor', quantity: 1, equipped: true }] }) },
    { id: 'sp-two', title: 'Sable, a cleric 5 and wizard 3', character: many('Sable', [{ name: 'Cleric', level: 5 }, { name: 'Wizard', level: 3 }], 16, 10, 16, twoClasses) },
    { id: 'sp-same', title: 'A paladin and sorcerer, one ability', character: many('Oriel', [{ name: 'Paladin', level: 6 }, { name: 'Sorcerer', level: 3 }], 10, 16, 10, sameAbility) },
    { id: 'sp-pact', title: 'A warlock and sorcerer: pact slots beside the shared ones', character: many('Corvin', [{ name: 'Warlock', level: 3 }, { name: 'Sorcerer', level: 4 }], 10, 16, 10, pactAndSlots) },
    { id: 'sp-heal', title: 'Wren, a life cleric 5', character: caster('Wren', 'Cleric', 5, 10, 10, { ability: 'wisdom', slots: slots(4, 3, 2), spells: healing }, { stats: { strength: score(10), dexterity: score(12), constitution: score(14), intelligence: score(10), wisdom: score(16), charisma: score(10) }, featuresAndTraits: [{ name: 'Disciple of Life' }] }) },
    { id: 'sp-feat', title: 'A wizard with a Charisma spell of a feat', character: caster('Lumen', 'Wizard', 3, 16, 14, { ability: 'intelligence', slots: slots(4, 2), spells: some(wizard, 'Fire Bolt', 'Magic Missile', 'Shield') }, { featuresAndTraits: [moonlit] }) },
    { id: 'sp-everyone', title: 'Every class at once, level 19', character: many('Vell', EVERY, 16, 14, 14, everyClass) },
    { id: 'sp-empty', title: 'A caster with nothing recorded', character: caster('Ode', 'Wizard', 1, 16, 10, { ability: 'intelligence' }) },
  ],
};

export default part;
