// Added for Mistwarden on 2026-12-25.
/**
 * utils/rules/creatureTraits.ts: what each trait of the table counts for and what it leaves alone, that only the exact
 * name counts, and Pack Tactics in an attack's context (targetContext.ts).
 *
 * The descriptions are short excerpts of the SRD 5.1 as api.open5e.com serves its `wotc-srd` document (CC BY 4.0,
 * GAME_CONTENT_NOTICES.md). Dwarven Resilience stands in no SRD stat block: its excerpt is the dwarf's species trait, written from memory.
 */
import { CREATURE_TRAITS, creatureTraits, fortitudeDc, traitModifiers, traitReasons, turningTrait, weaknessOf } from '../creatureTraits';
import { targetContext, type ContextToken } from '../targetContext';
import type { ContextTag, RollSelector } from '../effects/model';
import { ADULT_RED_DRAGON, TROLL } from '../../../__tests__/helpers/srdCreatures';
import { SRD_UNDEAD } from '../../../__tests__/helpers/srdUndead';

const HEADS = 'advantage on saving throws against being blinded, charmed, deafened, frightened, stunned, and knocked unconscious';
const HEAD_TAGS: ContextTag[] = ['vsBlinded', 'vsCharmed', 'vsDeafened', 'vsFrightened', 'vsStunned'];
/** Trait, whose stat block, the SRD's words, the tags that each give advantage on a save, and the abilities where not all. */
const SAVES: Array<[string, string, string, ContextTag[], string[]?]> = [
  ['Brave', 'Knight', 'advantage on saving throws against being frightened', ['vsFrightened']],
  ['Dark Devotion', 'Cultist', 'advantage on saving throws against being charmed or frightened', ['vsCharmed', 'vsFrightened']],
  ['Duergar Resilience', 'Duergar', 'advantage on saving throws against poison, spells, and illusions, as well as to resist being charmed or paralyzed', ['vsPoison', 'vsSpell', 'vsCharmed', 'vsParalyzed']],
  ['Dwarven Resilience', 'Dwarf', 'advantage on saving throws against poison', ['vsPoison']],
  ['Fey Ancestry', 'Drow', 'advantage on saving throws against being charmed', ['vsCharmed']],
  ['Gnome Cunning', 'Deep Gnome (Svirfneblin)', 'advantage on Intelligence, Wisdom, and Charisma saving throws against magic', ['vsMagic'], ['int', 'wis', 'cha']],
  ['Limited Magic Immunity', 'Rakshasa', 'advantage on saving throws against all other spells and magical effects', ['vsMagic']],
  ['Magic Resistance', 'Archmage', 'advantage on saving throws against spells and other magical effects', ['vsMagic']],
  ['Multiple Heads', 'Hydra', HEADS, HEAD_TAGS],
  ['Two Heads', 'Ettin', HEADS, HEAD_TAGS],
  ['Two-Headed', 'Death Dog', HEADS, HEAD_TAGS],
];
const ALL_TAGS: ContextTag[] = ['vsMagic', 'vsSpell', 'vsPoison', 'vsBlinded', 'vsCharmed', 'vsDeafened', 'vsFrightened', 'vsParalyzed', 'vsPetrified', 'vsPoisoned', 'vsRestrained', 'vsStunned'];
const block = (...names: string[]) => ({ traits: names.map((name) => ({ name, description: 'x' })) });
const save = (ability: string) => ({ kind: 'save', ability }) as RollSelector;

describe('the table of traits', () => {
  it.each(SAVES)('%s (%s): %s', (name, _creature, description, tags, abilities = ['str', 'dex', 'con', 'int', 'wis', 'cha']) => {
    const statBlock = { traits: [{ name, description }] };
    for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
      const counts = ALL_TAGS.filter((tag) => traitReasons(statBlock, '', save(ability), { [tag]: true }).length > 0);
      expect(counts).toEqual(abilities.includes(ability) ? ALL_TAGS.filter((t) => tags.includes(t)) : []);
    }
    // A mundane save, whatever it is against unsaid, has none.
    expect(traitReasons(statBlock, '', save('wis'), {})).toEqual([]);
    // Every tag at once is one reason, named after the trait.
    expect(traitReasons(statBlock, '', save('wis'), Object.fromEntries(ALL_TAGS.map((t) => [t, true])))).toEqual([{ label: name, effect: 'adv' }]);
  });

  it('holds no trait the tests of this file do not name', () => {
    const others = ['Pack Tactics', 'Undead Fortitude', 'Sunlight Sensitivity', 'Sunlight Weakness', 'Turn Defiance', 'Turn Resistance', 'Vampire Weaknesses'];
    expect(CREATURE_TRAITS.map((t) => t.name).sort()).toEqual([...SAVES.map(([n]) => n), ...others].sort());
  });

  it('finds a trait whatever its case and its note in brackets, once however often it is listed', () => {
    expect(creatureTraits(block('MAGIC resistance (Fiend Form Only)', ' Magic  Resistance ')).map((t) => t.name)).toEqual(['Magic Resistance']);
  });

  it('reads no other name, and never the text', () => {
    expect(creatureTraits({ traits: [{ name: 'Magic Resistance Aura', description: 'Magic Resistance' }, { name: 'Resistance', description: SAVES[7][2] }] })).toEqual([]);
    expect(traitModifiers(ADULT_RED_DRAGON, '')).toEqual([]);
    expect(traitModifiers(TROLL, '')).toEqual([]);
  });

  it.each([[null], [undefined], ['x'], [{}], [{ traits: 'Brave' }], [{ traits: [null, 'Brave', { name: 5 }, {}] }]])('takes %j for no traits', (statBlock) => {
    expect(creatureTraits(statBlock)).toEqual([]);
  });

  it('does not name a trait an effect of the same name gave already', () => {
    const have = [{ label: 'magic resistance', effect: 'adv' as const }];
    expect(traitReasons(block('Magic Resistance'), '', save('wis'), { vsMagic: true }, have)).toEqual([]);
    expect(traitReasons(block('Magic Resistance'), '', save('wis'), { vsMagic: true }, [{ ...have[0], conditional: 'against magic' }])).toHaveLength(1);
  });
});

describe('Undead Fortitude', () => {
  // "it must make a Constitution saving throw with a DC of 5+the damage taken, unless the damage is radiant or from a critical hit"
  const zombie = block('Undead Fortitude');
  it.each([
    ['fire', [{ amount: 12, type: 'fire' }], false, 17],
    ['two types', [{ amount: 12, type: 'fire' }, { amount: 3, type: null }], false, 20],
    ['radiant', [{ amount: 12, type: 'radiant' }], false, null],
    ['a radiant rider', [{ amount: 12, type: 'slashing' }, { amount: 1, type: 'radiant' }], false, null],
    ['a radiant part its immunity took away', [{ amount: 12, type: 'slashing' }, { amount: 0, type: 'radiant' }], false, 17],
    ['a critical hit', [{ amount: 12, type: 'fire' }], true, null],
    ['no damage', [{ amount: 0, type: 'fire' }], false, null],
  ])('%s', (_name, taken, critical, dc) => {
    expect(fortitudeDc(zombie, taken, critical)).toBe(dc);
    expect(fortitudeDc(block('Brave'), taken, critical)).toBeNull();
  });
});

describe('the weaknesses of SRD undead', () => {
  const dis = (on: object) => ({ kind: 'roll', on, mode: 'dis' });
  const inSun = [dis({ kind: 'attack' }), dis({ kind: 'check' })];
  const sight = dis({ kind: 'check', ability: 'wis', skill: 'perception' });

  it.each([
    ['Vampire', { damage: { amount: 20, type: 'radiant' }, modifiers: inSun }, { damage: { amount: 20, type: 'acid' } }, { modifiers: [{ kind: 'condition', condition: 'paralyzed' }] }],
    ['Vampire Spawn', { damage: { amount: 20, type: 'radiant' }, modifiers: inSun }, { damage: { amount: 20, type: 'acid' } }, { destroys: true }],
    ['Shadow', { modifiers: [...inSun, dis({ kind: 'save' })] }, null, null],
    ['Specter', { modifiers: [dis({ kind: 'attack' }), sight] }, null, null],
    ['Wight', { modifiers: [dis({ kind: 'attack' }), sight] }, null, null],
    ['Skeleton', null, null, null],
    ['Lich', null, null, null],
  ] as const)('%s', (name, sunlight, runningWater, stake) => {
    const statBlock = SRD_UNDEAD[name];
    expect([weaknessOf(statBlock, 'sunlight'), weaknessOf(statBlock, 'runningWater'), weaknessOf(statBlock, 'stake')]).toEqual([sunlight, runningWater, stake]);
  });

  it('count for no roll while nobody says it stands in sunlight', () => {
    for (const name of ['Vampire', 'Shadow', 'Specter'] as const) {
      expect(traitReasons(SRD_UNDEAD[name], '', { kind: 'attack' }, {})).toEqual([]);
      expect(traitReasons(SRD_UNDEAD[name], '', { kind: 'attack' }, { inSunlight: true })).toHaveLength(1);
    }
  });

  it('knows who has advantage against being turned', () => {
    expect(turningTrait(SRD_UNDEAD.Lich)).toMatchObject({ name: 'Turn Resistance', turning: {} });
    expect(turningTrait(SRD_UNDEAD.Ghast)).toMatchObject({ name: 'Turn Defiance', turning: { kin: { name: 'Ghoul', feet: 30 } } });
    expect(turningTrait(SRD_UNDEAD.Ghoul)).toBeUndefined();
  });
});

describe('Pack Tactics in an attack\'s context', () => {
  const tok = (id: string, x: number, extra: Partial<ContextToken> = {}): ContextToken => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], disposition: 'hostile', type: 'npc', ...extra });
  const wolf = tok('wolf', 0, { statBlock: block('Pack Tactics') });
  const target = tok('pc', 1, { disposition: 'friendly' });
  const context = (attacker: ContextToken, ally?: ContextToken) => targetContext(attacker, target, { feetPerSquare: 5, tokens: [attacker, target, ...(ally ? [ally] : [])] });

  it('gives advantage beside an able ally, in words that do not name the trait', () => {
    const ctx = context(wolf, tok('other', 2));
    expect(ctx.suggestedMode).toBe('advantage');
    expect(ctx.reasons).toEqual([{ label: 'Ally within 5 ft of the target', effect: 'adv' }]);
    expect(ctx.traits).toEqual(['Pack Tactics']);
  });

  it.each([
    ['no ally', undefined], ['an ally too far', tok('other', 3)], ['a stunned ally', tok('other', 2, { conditions: ['Stunned'] })],
    ['an ally at 0 hit points', tok('other', 2, { hp: { current: 0 } })], ['a creature of the other side', tok('other', 2, { disposition: 'friendly' })],
  ])('gives none with %s', (_name, ally) => {
    expect(context(wolf, ally)).toMatchObject({ suggestedMode: 'normal', traits: [] });
  });

  it('cancels with a disadvantage, and gives a creature without it nothing', () => {
    expect(context({ ...wolf, conditions: ['Poisoned'] }, tok('other', 2)).suggestedMode).toBe('normal');
    expect(context({ ...wolf, statBlock: undefined }, tok('other', 2)).suggestedMode).toBe('normal');
  });

  it('reads the form of a character, never the stat block of a token bound to a sheet', () => {
    expect(context({ ...wolf, characterId: 'c' }, tok('other', 2)).traits).toEqual([]);
    expect(context(tok('druid', 0, { characterId: 'c', formStatBlock: wolf.statBlock }), tok('other', 2)).traits).toEqual(['Pack Tactics']);
  });
});
