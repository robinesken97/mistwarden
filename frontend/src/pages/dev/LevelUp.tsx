// Added for Mistwarden on 2026-12-25.
// ============================================
// The level-up window with the approved sketch's content, for overlays,
// ui-check and pictures: a dev-only route (/dev/levelup, App.tsx, never in a
// production build). The server is played from memory, nothing is saved.
//   ?step=class|hp|features|asi|spells|summary  the step to open (default class),
//          with the choices before it made by pressing the window's own buttons
//   ?lv=4     Bard 3 to 4: the ability scores step
//   ?lv=10    Bard 9 to 10: Magical Secrets on the spells step (?lv=6: the College of Lore's)
//   ?c=multi  Fighter taken as a new class
//   ?c=split  a sheet that records no levels per class
//   ?c=pal    Paladin 2 / Sorcerer 1, a Sorcerer level (a spell can be replaced); ?c=third takes Fighter as a third class
//   ?c=plain  Fighter 1 to 2: a level without any choice
//   ?cls=Warlock&lv=3  that class up to that level, with the choices its features bring (also Fighter, Ranger, Sorcerer)
//   ?c=cleric Cleric 2 to 3: prepares from the whole list (?lv= as above)
//   ?c=half   ?lv=4 with "A feat instead": a feat that raises one of two scores
//   ?c=saving / ?c=fail  the last button pressed: the save hangs / fails
// The page marks <html data-ready> once it stands on its step.
// Names are invented.
// ============================================

import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import api from '@/services/api';
import { CLERIC_SPELLS, cleric } from './clericSample';
import { CHOICE_FEATURES, CHOICE_SUBCLASSES } from './choiceClasses';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import type { Ability } from '@/utils/levelUp';
import type { Character } from '@/types';
import type { SpellSummary } from '@/types/spells';
import type { ClassListRow } from '@/types/classes';
import type { FifthEditionCharacterData } from '@/types/game-systems';

const q = new URLSearchParams(window.location.search);
const pal = q.get('c') === 'pal' || q.get('c') === 'third';
const plain = q.get('c') === 'plain';
const asked = q.get('cls') ?? '';
const sub = CHOICE_SUBCLASSES[asked];
const from = pal || plain ? 1 : Number(q.get('lv') ?? 3) - 1;

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const STATS = { strength: score(8), dexterity: score(14), constitution: score(12), intelligence: score(13), wisdom: score(10), charisma: score(16) };
const SKILL_ABILITY: Record<string, Ability> = {
  acrobatics: 'dexterity', animalHandling: 'wisdom', arcana: 'intelligence', athletics: 'strength', deception: 'charisma', history: 'intelligence',
  insight: 'wisdom', intimidation: 'charisma', investigation: 'intelligence', medicine: 'wisdom', nature: 'intelligence', perception: 'wisdom',
  performance: 'charisma', persuasion: 'charisma', religion: 'intelligence', sleightOfHand: 'dexterity', stealth: 'dexterity', survival: 'wisdom',
};
const HELD = ['deception', 'insight', 'perception', 'performance', 'persuasion'];
const known = (name: string, level: number) => ({ name, level });
const SHEET = {
  characterName: 'Maren', class: q.get('c') === 'split' ? 'Bard / Fighter' : 'Bard', level: from, race: 'Human', proficiencyBonus: 2,
  stats: STATS,
  savingThrows: Object.fromEntries(Object.entries(STATS).map(([a, s]) => [a, { proficient: a === 'dexterity' || a === 'charisma', bonus: s.modifier + (a === 'dexterity' || a === 'charisma' ? 2 : 0) }])),
  skills: Object.fromEntries(Object.entries(SKILL_ABILITY).map(([k, a]) => [k, { proficient: HELD.includes(k), expertise: false, bonus: STATS[a].modifier + (HELD.includes(k) ? 2 : 0) }])),
  hp: { maximum: from === 2 ? 17 : 25, current: from === 2 ? 17 : 25, temporary: 0 },
  hitDice: [{ class: 'Bard', die: 'd8', maximum: from, remaining: from }],
  featuresAndTraits: [],
  ...(q.get('c') === 'split' ? {} : { classes: [{ name: 'Bard', level: from, ...(from >= 3 ? { subclass: 'College of Lore' } : {}) }] }),
  spellcasting: {
    class: 'Bard', ability: 'charisma', spellSaveDC: 13, spellAttackBonus: 5,
    slots: { '1': { total: from === 2 ? 3 : 4, used: 0 }, '2': { total: from === 2 ? 0 : 2, used: 0 } },
    cantrips: ['Vicious Mockery', 'Mage Hand'],
    spells: [known('Healing Word', 1), known('Heroism', 1), known('Faerie Fire', 1), known('Sleep', 1), known('Thunderwave', 1)],
  },
} as unknown as FifthEditionCharacterData;

/** The Paladin / Sorcerer and the Fighter 1 sheets, over the Bard's. */
const OTHER = pal ? {
  class: 'Paladin / Sorcerer', level: 3, stats: { ...STATS, strength: score(14) },
  hp: { maximum: 28, current: 28, temporary: 0 }, hitDice: [{ class: 'Paladin', die: 'd10', maximum: 2, remaining: 2 }, { class: 'Sorcerer', die: 'd6', maximum: 1, remaining: 1 }],
  classes: [{ name: 'Paladin', level: 2 }, { name: 'Sorcerer', level: 1, subclass: 'Draconic Bloodline' }],
  spellcasting: { class: 'Sorcerer', ability: 'charisma', spellSaveDC: 13, spellAttackBonus: 5, slots: { '1': { total: 3, used: 0 } }, cantrips: ['Fire Bolt', 'Mage Hand'], spells: [{ ...known('Magic Missile', 1), class: 'Sorcerer' }, { ...known('Shield', 1), class: 'Sorcerer' }] },
} : plain ? {
  class: 'Fighter', level: 1, stats: { ...STATS, strength: score(16) }, hp: { maximum: 11, current: 11, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 1, remaining: 1 }],
  classes: [{ name: 'Fighter', level: 1 }], spellcasting: undefined,
} : q.get('c') === 'cleric' ? {
  class: 'Cleric', level: from, stats: { ...STATS, wisdom: score(16) }, hitDice: [{ class: 'Cleric', die: 'd8', maximum: from, remaining: from }], classes: [{ name: 'Cleric', level: from }],
  spellcasting: { class: 'Cleric', ability: 'wisdom', spellSaveDC: 13, spellAttackBonus: 5, slots: { '1': { total: 4, used: 0 } }, cantrips: ['Guidance', 'Light', 'Sacred Flame'], spells: ['Bless', 'Cure Wounds', 'Guiding Bolt', 'Healing Word', 'Shield of Faith'].map((n) => ({ ...known(n, 1), prepared: true, class: 'Cleric' })) },
} : sub ? {
  class: asked, level: from, hitDice: [{ class: asked, die: 'd8', maximum: from, remaining: from }],
  classes: [{ name: asked, level: from, ...(from >= sub.at ? { subclass: sub.name } : {}) }],
  spellcasting: asked === 'Fighter' ? undefined : { class: asked, ability: 'charisma', spellSaveDC: 13, spellAttackBonus: 5, slots: { '1': { total: 2, used: 0 } }, cantrips: [], spells: [] },
} : {};

const CHARACTER = {
  id: 'char-1', userId: 'u1', name: 'Maren', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', tokenImageUrl: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { ...SHEET, ...OTHER },
} as unknown as Character;

const DICE: Record<string, number> = { Barbarian: 12, Bard: 8, Cleric: 8, Druid: 8, Fighter: 10, Monk: 8, Paladin: 10, Ranger: 10, Rogue: 8, Sorcerer: 6, Warlock: 8, Wizard: 6 };
const levels = (at: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: at[i + 1] ?? [] }));
const BARD_KNOWN = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22];
const CLASSES: ClassListRow[] = Object.entries(DICE).map(([name, hitDie]) => ({
  id: `cl-${name.toLowerCase()}`, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: name === asked && CHOICE_FEATURES[name]
    ? { hitDie, savingThrows: ['strength', 'constitution'], casterKind: name === 'Fighter' ? 'none' : name === 'Ranger' ? 'half' : name === 'Warlock' ? 'pact' : 'full', spellcastingAbility: name === 'Fighter' ? undefined : 'charisma', subclassLevel: CHOICE_SUBCLASSES[name].at, levels: levels(CHOICE_FEATURES[name]) }
    : name === 'Bard'
    ? {
      hitDie, savingThrows: ['dexterity', 'charisma'], casterKind: 'full', spellcastingAbility: 'charisma', subclassTitle: 'Bard College', subclassLevel: 3,
      levels: levels({ 1: ['Spellcasting', 'Bardic Inspiration'], 2: ['Jack of All Trades', 'Song of Rest'], 3: ['Bard College', 'Expertise'], 4: ['Ability Score Improvement'], 10: ['Magical Secrets'] })
        .map((l, i) => ({ ...l, cantripsKnown: i < 3 ? 2 : 3, spellsKnown: BARD_KNOWN[i] })),
    }
    : name === 'Fighter'
      ? { hitDie, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels({ 1: ['Fighting Style', 'Second Wind'], 2: ['Action Surge'] }) }
      : name === 'Paladin'
        ? { hitDie, savingThrows: ['wisdom', 'charisma'], casterKind: 'half', spellcastingAbility: 'charisma', subclassLevel: 3, levels: levels({ 1: ['Divine Sense'], 2: ['Fighting Style', 'Divine Smite'] }) }
        : name === 'Sorcerer'
          ? { hitDie, savingThrows: ['constitution', 'charisma'], casterKind: 'full', spellcastingAbility: 'charisma', subclassLevel: 1, levels: levels({ 1: ['Spellcasting'], 2: ['Font of Magic'] }).map((l, i) => ({ ...l, cantripsKnown: 4, spellsKnown: i + 2 })) }
      : { hitDie, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels({}) },
}) as ClassListRow).map((row) => (row.name === 'Cleric' && q.get('c') === 'cleric' ? cleric(row) : row));
const LORE = {
  id: 'sc-lore', name: 'College of Lore', className: 'Bard', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: '',
  progression: { features: [{ level: 3, name: 'Bonus Proficiencies' }, { level: 3, name: 'Cutting Words' }, { level: 6, name: 'Additional Magical Secrets' }] },
  featureTexts: { 'Bonus Proficiencies': 'You gain proficiency with three skills of your choice.', 'Cutting Words': 'You learn to use your wit to distract, confuse and sap the confidence of others.', 'Additional Magical Secrets': 'You learn two spells of your choice from any class.' },
};
const ABOUT: Record<string, { description: string; featureTexts: Record<string, string> }> = {
  Bard: {
    description: 'A performer whose words and music carry real magic.',
    featureTexts: {
      'Bard College': 'You delve into the advanced techniques of a bard college of your choice.',
      Expertise: 'Choose two of your skill proficiencies. Your proficiency bonus is doubled for ability checks that use them.',
      'Ability Score Improvement': 'You can increase one ability score of your choice by 2, or two ability scores of your choice by 1.',
    },
  },
  Fighter: { description: 'A master of weapons and armour who outlasts others in a fight.', featureTexts: { 'Fighting Style': 'You adopt a particular style of fighting as your specialty.', 'Second Wind': 'You can draw on your stamina to protect yourself from harm.', 'Action Surge': 'You can push yourself beyond your normal limits for a moment.' } },
  Sorcerer: { description: 'A caster whose magic comes from within.', featureTexts: { 'Font of Magic': 'You tap into a deep wellspring of magic within yourself.' } },
};

const spell = (name: string, level: number, school: string, range: string) =>
  ({ id: name.toLowerCase().replace(/ /g, '-'), name, level, school, range, classes: ['Bard'], source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, ritual: false, concentration: false, element: 'none' }) as unknown as SpellSummary;
const OWN = [spell('Burning Hands', 1, 'Evocation', 'Self'), spell('Shatter', 2, 'Evocation', '60 ft.'), spell('Invisibility', 2, 'Illusion', 'Touch'), spell('Suggestion', 2, 'Enchantment', '30 ft.'), spell('Healing Word', 1, 'Evocation', '60 ft.'), spell('Vicious Mockery', 0, 'Enchantment', '60 ft.')];
/** The Bard's SRD spells among the Cleric sample's. */
const BARDS = new Set(['Mending', 'Bane', 'Detect Magic', 'Blindness/Deafness', 'Calm Emotions', 'Enhance Ability', 'Locate Object', 'Zone of Truth', 'Faerie Fire']);
const SPELLS = [...CLERIC_SPELLS.map((s) => (BARDS.has(s.name) && !s.classes?.includes('Bard') ? { ...s, classes: [...(s.classes ?? []), 'Bard'] } : s)), ...OWN.filter((s) => !CLERIC_SPELLS.some((c) => c.name === s.name))];

// Dev only: the API answered from memory, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignClasses: async () => ({ classes: CLASSES, subclasses: [LORE, ...(sub ? [{ ...LORE, id: 'sc-asked', name: sub.name, className: asked, progression: { features: sub.features }, featureTexts: {} }] : [])] }),
  getCampaignClass: async (_c: string, id: string) => {
    const cls = CLASSES.find((c) => c.id === id)!;
    return Object.assign({ description: '', featureTexts: {} }, cls, ABOUT[cls.name], { subclasses: cls.name === 'Bard' ? [LORE] : cls.name === asked && sub ? [{ ...LORE, id: 'sc-asked', name: sub.name, className: asked, progression: { features: sub.features }, featureTexts: {} }] : [] });
  },
  getCampaignSources: async () => ({ edition: '2014', sources: [] }),
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: q.get('c') === 'half' ? [{ id: 'f-stance', name: 'Steady Stance', source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { abilityBonus: { value: 1, from: ['strength', 'dexterity'] } }, description: 'You stand your ground.', featureTexts: null }] : [] }),
  listFeatureMappings: async () => [],
  listCampaignSpells: async () => SPELLS,
  getHeldEntries: async () => ({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }),
  getCampaignSpell: async (_c: string, id: string) => ({ description: 'A sample spell.', ...SPELLS.find((s) => s.id === id)! }),
  getCharacter: async () => ({ character: CHARACTER }),
  updateCharacter: async () => {
    if (q.get('c') === 'saving') return new Promise(() => {});
    if (q.get('c') === 'fail') throw new Error('');
    return { character: CHARACTER };
  },
  getAiHelpStatus: async () => ({ serverEnabled: true, allowed: true, limit: 5, used: 0, left: 5 }),
});

const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const noop = () => {};

const nameOf = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
const buttons = () => Array.from(document.querySelectorAll('[role="dialog"] button'));
const find = (starts: string) => buttons().find((b) => nameOf(b).startsWith(starts)) as HTMLButtonElement | undefined;
const wait = () => new Promise((r) => setTimeout(r, 60));
async function until<T>(get: () => T | undefined | null): Promise<T | undefined> {
  for (let i = 0; i < 40; i++) {
    const got = get();
    if (got) return got;
    await wait();
  }
  return undefined;
}
const press = async (starts: string) => { (await until(() => find(starts)))?.click(); await wait(); };
function choose(option: string) {
  const select = Array.from(document.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === option));
  if (!select) return;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, option);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Toggles of a grant offer that are not on yet: pills or check rows. */
async function pick(...names: string[]) {
  for (const n of names) {
    const b = buttons().find((x) => nameOf(x) === n && x.getAttribute('aria-pressed') === 'false') as HTMLButtonElement | undefined;
    b?.click();
    await wait();
  }
}

const TITLES = { class: 'Class', hp: 'Hit points', features: 'New features', asi: 'Ability scores or feat', spells: 'Spells', summary: 'Summary' };
const heading = () => Array.from(document.querySelectorAll('[role="dialog"] :is(h2, h3)'), (h) => h.textContent ?? '').find((t) => Object.values(TITLES).includes(t) || t === 'Confirm the classes');

/** Makes each step's choice with the window's own buttons, up to the asked step. */
async function drive(alive: () => boolean) {
  const target = TITLES[(q.get('step') ?? 'class') as keyof typeof TITLES] ?? TITLES.class;
  const goal = q.get('c') === 'saving' || q.get('c') === 'fail' ? TITLES.summary : target;
  let last = '';
  for (let i = 0; i < 12 && alive(); i++) {
    // A level without an ability improvement has a step with no heading: passed with Next.
    const title = await until(() => { const h = heading(); return h && h !== last ? h : document.body.textContent?.includes('No ability improvement') ? 'none' : undefined; });
    if (!title) break;
    if (title === 'none') { await press('Next'); continue; }
    last = title;
    await wait();
    if (title === TITLES.class) {
      if (q.get('c') === 'multi' || q.get('c') === 'third') await press('Fighter');
      if (q.get('c') === 'pal') await press('Sorcerer');
      if (from === 2) { await until(() => document.querySelector('[role="dialog"] select')); choose(sub?.name ?? 'College of Lore'); }
    } else if (title === TITLES.hp) {
      const random = Math.random;
      Math.random = () => 6.5 / 8;
      (await until(() => buttons().find((b) => /Roll d\d/.test(nameOf(b))) as HTMLButtonElement | undefined))?.click();
      Math.random = random;
    } else if (title === TITLES.features) {
      await pick('Perception', 'Persuasion', 'Arcana', 'History', 'Stealth');
    } else if (title === TITLES.asi && q.get('c') === 'half') {
      (document.querySelector('[role="dialog"] [aria-label="A feat instead"]') as HTMLElement | null)?.click();
      await wait();
      await press('Choose a feat');
      await press('Add');
      await wait();
      choose('strength');
    } else if (title === TITLES.asi) {
      (document.querySelector('[role="dialog"] [aria-label="+2 to one score"]') as HTMLElement | null)?.click();
      await wait();
      await press('Level 4: +2 to charisma');
    } else if (title === TITLES.spells && from === 2) {
      await press(q.get('c') === 'cleric' ? 'Prepare Lesser Restoration' : 'Choose Shatter');
    }
    // ?replace=list: the known spell's row open with its candidates (spells step only); ?replace=done: one replaced.
    if (title === TITLES.spells && q.get('replace')) {
      await press('Replace a spell');
      if (q.get('replace') === 'done') {
        await press('Healing Word');
        await press('Add Bane');
      }
    }
    await wait();
    if (title === goal) break;
    await press('Next');
  }
  if (q.get('c') === 'saving' || q.get('c') === 'fail') await press(`Advance to level ${from + 1}`);
  await wait();
  if (alive()) document.documentElement.dataset.ready = 'true';
}

export default function LevelUp() {
  useEffect(() => {
    let alive = true;
    void drive(() => alive);
    return () => { alive = false; };
  }, []);
  return (
    <QueryClientProvider client={CLIENT}>
      <LevelUpWizard character={CHARACTER} onClose={noop} onApplied={noop} />
    </QueryClientProvider>
  );
}
