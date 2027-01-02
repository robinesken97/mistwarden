// Added for Mistwarden on 2026-12-12.
/**
 * Feature re-sync (rules/effects/resync.ts): origins found from the library,
 * mappings resolved instance first, blocks written only where computed,
 * counters kept, hand-set blocks left byte for byte, a second run changing
 * nothing. SRD 5.1 names only.
 */
import { inferOrigin, mappedEntry, otherConflicts, recountedUses, resolveMapping, resyncFeatures, type MappingRow, type OriginLibrary } from '../effects';
import { featureChanceOf } from '../effects/chance';
import { featureHealOf } from '../effects/heal';
import { saveAttackOf } from '../effects/saveAttack';
import { dieChoices, namedCostAfter, namedLeft } from '../effects/dice';
import { switchableStates } from '../effects/evaluate';
import type { FeatureEntry } from '../../featureEntries';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (extra: Record<string, unknown>) => ({
  level: 5,
  proficiencyBonus: 3,
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(12), intelligence: stat(10), wisdom: stat(10), charisma: stat(16) },
  ...extra,
});

const library: OriginLibrary = {
  classes: [
    { name: 'Rogue', features: [{ name: 'Sneak Attack', level: 1 }, { name: 'Cunning Action', level: 2 }] },
    { name: 'Fighter', features: [{ name: 'Second Wind', level: 1 }, { name: 'Extra Attack', level: 5 }] },
    { name: 'Paladin', features: [{ name: 'Lay on Hands', level: 1 }, { name: 'Extra Attack', level: 5 }] },
    { name: 'Bard', features: [{ name: 'Bardic Inspiration', level: 1 }] },
    { name: 'Monk', features: [{ name: 'Ki', level: 2 }] },
    { name: 'Barbarian', features: [{ name: 'Unarmored Defense', level: 1 }] },
  ],
  subclasses: [{ name: 'Thief', features: [{ name: 'Fast Hands', level: 3 }] }],
  species: [{ name: 'Halfling', traits: ['Lucky', 'Brave'], subspecies: [{ name: 'Lightfoot', traits: ['Naturally Stealthy'] }] }],
  backgrounds: [{ name: 'Acolyte', feature: 'Shelter of the Faithful' }],
  feats: ['Grappler'],
};

describe('resolveMapping', () => {
  const rider = (count: number) => ({ rider: { dice: { count, sides: 6 as const } } });
  it('takes the instance row for the owner, then for any owner, then the SRD table', () => {
    const origin = { kind: 'class' as const, owner: 'Rogue' };
    expect(resolveMapping(origin, 'Sneak Attack (2d6)', [])).toMatchObject({ from: 'srd', key: 'class:rogue:sneak attack' });
    const any: MappingRow = { kind: 'class', owner: '*', name: 'sneak attack', mapping: rider(1) };
    const own: MappingRow = { kind: 'class', owner: 'rogue', name: 'sneak attack', mapping: rider(2) };
    expect(resolveMapping(origin, 'Sneak Attack', [any])).toMatchObject({ from: 'instance', key: 'class:*:sneak attack' });
    expect(resolveMapping(origin, 'Sneak Attack', [any, own])?.mapping).toEqual(rider(2));
    expect(resolveMapping({ kind: 'class', owner: 'Fighter' }, 'Fighting Style: Great Weapon Fighting', [])?.key).toBe('class:*:great weapon fighting');
    expect(resolveMapping({ kind: 'class', owner: 'Wizard' }, 'Spellcasting', [])).toBeUndefined();
  });
  it('finds an item by its base name, as the evaluator does, so a trailing bracket does not hide it', () => {
    const stone: MappingRow = { kind: 'item', owner: '*', name: 'stone of good luck', mapping: { effects: [] } };
    expect(resolveMapping({ kind: 'item', owner: '*' }, 'Stone of Good Luck (Luckstone)', [stone])).toMatchObject({ from: 'instance', key: 'item:*:stone of good luck' });
  });
});

describe('inferOrigin', () => {
  it('reads what is there of rows that came without their features or traits', () => {
    const s = { race: 'Halfling', classes: [{ name: 'Rogue', level: 3, subclass: 'Thief' }] };
    const bare = { classes: [{ name: 'Rogue' }], subclasses: [{ name: 'Thief' }], species: [{ name: 'Halfling' }], feats: ['Alert'] } as unknown as OriginLibrary;
    expect(inferOrigin(s, 'Sneak Attack', bare)).toEqual({ none: true });
    expect(inferOrigin(s, 'Alert', bare)).toEqual({ origin: { kind: 'feat', owner: 'Alert' } });
  });

  it('finds a class feature up to the class level, a subclass, a species, a subspecies, a background and a feat', () => {
    const s = sheet({ classes: [{ name: 'Rogue', level: 3, subclass: 'Thief' }], race: 'Lightfoot Halfling', background: 'Acolyte' });
    expect(inferOrigin(s, 'Sneak Attack (2d6)', library)).toEqual({ origin: { kind: 'class', owner: 'Rogue', level: 1 } });
    expect(inferOrigin(s, 'Fast Hands', library)).toEqual({ origin: { kind: 'subclass', owner: 'Thief', level: 3 } });
    expect(inferOrigin(s, 'Lucky', library)).toEqual({ origin: { kind: 'species', owner: 'Halfling' } });
    expect(inferOrigin(s, 'Naturally Stealthy', library)).toEqual({ origin: { kind: 'species', owner: 'Lightfoot' } });
    expect(inferOrigin({ ...s, race: 'Lightfoot' }, 'Brave', library)).toEqual({ origin: { kind: 'species', owner: 'Halfling' } });
    expect(inferOrigin(s, 'Shelter of the Faithful', library)).toEqual({ origin: { kind: 'background', owner: 'Acolyte' } });
    expect(inferOrigin(s, 'Grappler', library)).toEqual({ origin: { kind: 'feat', owner: 'Grappler' } });
    // Not yet at the level, or a class the sheet does not have.
    expect(inferOrigin({ ...s, classes: [{ name: 'Rogue', level: 1 }] }, 'Cunning Action', library)).toEqual({ none: true });
    expect(inferOrigin(s, 'Second Wind', library)).toEqual({ none: true });
  });

  it('calls a name two owners give ambiguous, and the same owner twice one hit', () => {
    const s = sheet({ classes: [{ name: 'Fighter', level: 5 }, { name: 'Paladin', level: 5 }] });
    expect(inferOrigin(s, 'Extra Attack', library)).toEqual({ ambiguous: [{ kind: 'class', owner: 'Fighter', level: 5 }, { kind: 'class', owner: 'Paladin', level: 5 }] });
    const twice: OriginLibrary = { classes: [...library.classes!, { name: 'fighter', features: [{ name: 'Second Wind', level: 1 }] }] };
    expect(inferOrigin(s, 'Second Wind', twice)).toEqual({ origin: { kind: 'class', owner: 'Fighter', level: 1 } });
  });
});

describe('resyncFeatures', () => {
  it('gives an unmapped feature its origin and the SRD blocks, computed', () => {
    const s = sheet({ classes: [{ name: 'Rogue', level: 3 }], featuresAndTraits: [{ name: 'Sneak Attack (2d6)', description: 'x' }] });
    const { sheet: out, changes } = resyncFeatures(s, [], library);
    expect(changes.map((c) => c.key)).toEqual(['origin', 'rider']);
    const entry = (out as { featuresAndTraits: Array<Record<string, unknown>> }).featuresAndTraits[0];
    expect(entry).toMatchObject({ name: 'Sneak Attack (2d6)', description: 'x', origin: { kind: 'class', owner: 'Rogue', level: 1 }, blocksMode: { rider: 'computed' } });
    expect(entry.rider).toEqual({ dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' });
  });

  it('keeps a block set by hand byte for byte, and marks it manual so a second run keeps it too', () => {
    const pool = { used: 3, recharge: 'long', max: 7 };
    const s = sheet({ classes: [{ name: 'Paladin', level: 2 }], featuresAndTraits: [{ name: 'Lay on Hands', description: '', pool }] });
    const first = resyncFeatures(s, [], library);
    const entry = (first.sheet as { featuresAndTraits: Array<Record<string, unknown>> }).featuresAndTraits[0];
    expect(JSON.stringify(entry.pool)).toBe(JSON.stringify(pool));
    expect(entry.blocksMode).toEqual({ pool: 'manual' });
    expect(first.changes.map((c) => c.key)).toEqual(['origin']);
    const second = resyncFeatures(first.sheet, [], library);
    expect(second.changes).toEqual([]);
    expect(second.sheet).toBe(first.sheet);
  });

  it('keeps an explicitly manual block, and the counters of a computed one', () => {
    const origin = (owner: string) => ({ kind: 'class', owner, level: 1 });
    const s = sheet({
      classes: [{ name: 'Bard', level: 5 }, { name: 'Monk', level: 4 }, { name: 'Rogue', level: 1 }],
      featuresAndTraits: [
        { name: 'Bardic Inspiration', origin: origin('Bard'), uses: { max: 2, used: 1, recharge: 'long' }, blocksMode: { uses: 'computed', grant: 'computed' } },
        { name: 'Ki', origin: origin('Monk'), pool: { max: 2, used: 2, recharge: 'short' }, blocksMode: { pool: 'computed' } },
        { name: 'Sneak Attack', origin: origin('Rogue'), rider: { bonus: 1 }, blocksMode: { rider: 'manual' } },
      ],
    });
    const { sheet: out } = resyncFeatures(s, [], library);
    const [bardic, ki, sneak] = (out as { featuresAndTraits: Array<Record<string, unknown>> }).featuresAndTraits;
    // Charisma +3: three uses, one still spent.
    expect(bardic.uses).toEqual({ max: 3, used: 1, recharge: 'long' });
    expect(ki.pool).toEqual({ max: { class: 'monk', fromLevel: 2 }, used: 2, recharge: 'short' });
    expect(sneak.rider).toEqual({ bonus: 1 });
  });

  it('gives a row\'s own note to the entry, and leaves a note of the SRD table to its class', () => {
    const note = { text: 'The treats are given by hand' };
    const row: MappingRow = { kind: 'feat', owner: '*', name: 'test gift', mapping: { note } };
    const s = sheet({ classes: [{ name: 'Monk', level: 5 }], featuresAndTraits: [{ name: 'Test Gift', origin: { kind: 'feat', owner: '*' } }, { name: 'Slow Fall', origin: { kind: 'class', owner: 'Monk', level: 4 } }] });
    const [gift, fall] = (resyncFeatures(s, [row], library).sheet as { featuresAndTraits: Array<Record<string, unknown>> }).featuresAndTraits;
    expect(gift).toMatchObject({ note, blocksMode: { note: 'computed' } });
    expect(fall.note).toBeUndefined();
  });

  it('gives the first entry of a tracker the blocks, counted as the highest of them, and a superseding one none', () => {
    const origin = { kind: 'class', owner: 'Fighter', level: 2 };
    const s = sheet({
      classes: [{ name: 'Fighter', level: 17 }],
      featuresAndTraits: [
        { name: 'Action Surge (one use)', origin, uses: { max: 1, used: 1, recharge: 'short' }, blocksMode: { uses: 'computed' } },
        { name: 'Action Surge (two uses)', origin: { ...origin, level: 17 } },
      ],
    });
    const first = resyncFeatures(s, [], library);
    expect(first.changes).toMatchObject([{ index: 0, key: 'uses', after: { max: 2, used: 1, recharge: 'short' } }]);
    expect((first.sheet as { featuresAndTraits: unknown[] }).featuresAndTraits[1]).toEqual({ name: 'Action Surge (two uses)', origin: { ...origin, level: 17 } });
    expect(resyncFeatures(first.sheet, [], library).changes).toEqual([]);
  });

  it('lists an ambiguous or unknown feature and leaves it alone', () => {
    const entry = { name: 'Extra Attack', description: 'kept' };
    const s = sheet({ classes: [{ name: 'Fighter', level: 5 }, { name: 'Paladin', level: 5 }], featuresAndTraits: [entry, 'A trait I made up'] });
    const result = resyncFeatures(s, [], library);
    expect(result.changes).toEqual([]);
    expect(result.sheet).toBe(s);
    expect(result.unmapped).toEqual([
      { index: 0, feature: 'Extra Attack', reason: 'ambiguous', candidates: [{ kind: 'class', owner: 'Fighter', level: 5 }, { kind: 'class', owner: 'Paladin', level: 5 }] },
      { index: 1, feature: 'A trait I made up', reason: 'none', candidates: [] },
    ]);
  });

  it('leaves a name listed twice alone: which entry is which cannot be told', () => {
    const s = sheet({ race: 'Lightfoot', featuresAndTraits: ['Lucky', { name: 'Lucky', uses: { max: 3, used: 0, recharge: 'long' } }] });
    const result = resyncFeatures(s, [], library);
    expect(result.sheet).toBe(s);
    expect(result.unmapped.map((u) => u.reason)).toEqual(['repeated', 'repeated']);
    expect(result.unmapped[0].candidates).toEqual([{ kind: 'species', owner: 'Halfling' }]);
  });

  it('copies an instance mapping\'s effects, never the SRD\'s, and is idempotent', () => {
    const effect = { name: 'Defense', source: { kind: 'feature', name: 'Defense' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] };
    const rows: MappingRow[] = [{ kind: 'feat', owner: '*', name: 'grappler', mapping: { effects: [effect] as never } }];
    const s = sheet({
      classes: [{ name: 'Barbarian', level: 1 }], race: 'Lightfoot',
      features: [{ name: 'Unarmored Defense', description: '' }, { name: 'Grappler', description: '' }, { name: 'Lucky', description: '' }],
    });
    const first = resyncFeatures(s, rows, library);
    const out = first.sheet as Record<string, unknown> & { featuresAndTraits: Array<Record<string, unknown>> };
    expect(out.features).toBeUndefined();
    expect(out.featuresAndTraits[0].effects).toBeUndefined();
    expect(out.featuresAndTraits[1].effects).toEqual([effect]);
    expect(out.featuresAndTraits[2].reroll).toEqual({ type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 });
    const second = resyncFeatures(first.sheet, rows, library);
    expect(second.changes).toEqual([]);
    expect(second.sheet).toBe(first.sheet);
  });

  it('gives an inventory row its instance mapping by the name it goes by, and one with effects of its own keeps them', () => {
    const effects = (amount: number) => [{ name: 'Mist', source: { kind: 'item' as const, name: 'Mist Belt' }, modifiers: [{ kind: 'bonus' as const, target: 'score.str' as const, amount }] }];
    const rows: MappingRow[] = [{ kind: 'item', owner: '*', name: 'mist belt', mapping: { effects: effects(1) } }, { kind: 'feat', owner: '*', name: 'rope', mapping: { effects: effects(3) } }];
    const own = { name: 'Mist Belt', effects: effects(2) };
    const inventory = [{ name: 'Rope' }, { name: 'Mist Belt (old)', quantity: 1 }, own, { name: 'Ring of Protection' }, { name: 'Grey belt' }];
    const data = sheet({ inventory, features: ['Lantern Knack'] });
    const done = resyncFeatures(data, rows, {});
    expect(done.changes).toEqual([{ item: true, index: 1, feature: 'Mist Belt (old)', key: 'effects', before: undefined, after: effects(1) }]);
    // The rest of the sheet stays as stored, the templates' older field with it.
    expect(done.sheet).toEqual({ ...data, inventory: [inventory[0], { ...inventory[1], effects: effects(1) }, own, inventory[3], inventory[4]] });
    expect(resyncFeatures(done.sheet, rows, {}).changes).toEqual([]);
  });

  it('lists a save or skill where an effect term meets a typed Other', () => {
    const s = sheet({
      inventory: [{ name: 'Ring of Protection', equipped: true, requiresAttunement: true, attuned: true }],
      savingThrows: { dexterity: { proficient: false, otherBonus: 1 }, wisdom: { proficient: false, otherBonus: 0 } },
      skills: { stealth: { proficient: false, otherBonus: 2 } },
    });
    expect(otherConflicts(s)).toEqual([{ kind: 'save', key: 'dexterity', other: 1, effects: ['Ring of Protection'] }]);
    expect(resyncFeatures(s, [], library).otherConflicts).toHaveLength(1);
  });
});

describe('uses a mapping gives only from a later level', () => {
  const uses = { max: { class: 'fighter', steps: [{ level: 10, value: 1 }, { level: 15, value: 2 }] }, recharge: 'long' as const };
  const modifiers = [
    { kind: 'heal', amount: 5, to: 'self', action: 'bonus' },
    { kind: 'saveAttack', area: { shape: 'radius', feet: 10 }, ability: 'wis', dc: 12, action: 'action' },
    { kind: 'chance', atMost: 50, action: 'action' },
  ];
  const rows = [{ kind: 'class', owner: 'fighter', name: 'stone mantle', mapping: { uses, effects: [{ name: 'Stone Mantle', source: { kind: 'feature', name: 'Stone Mantle' }, modifiers }] } }] as unknown as MappingRow[];
  const at = (level: number) => sheet({ level, classes: [{ name: 'Fighter', level }] });
  const added = mappedEntry({ name: 'Stone Mantle', description: '' }, { kind: 'class', owner: 'Fighter', level: 1 }, rows, at(1));
  const offered = (entry: FeatureEntry, level: number) => [featureHealOf(at(level), entry), saveAttackOf(at(level), entry), featureChanceOf(at(level), entry)].map(Boolean);

  it('offers no use below the first step', () => {
    expect(added.uses).toBeUndefined();
    expect(offered(added, 1)).toEqual([false, false, false]);
    expect(recountedUses(added, rows, at(9))).toBe(added);
  });

  it('counts them in full at that level, and offers the use from then on', () => {
    const counted = recountedUses(added, rows, at(10));
    expect(counted).toMatchObject({ uses: { max: 1, used: 0, recharge: 'long' }, blocksMode: { uses: 'computed' } });
    expect(offered(counted, 10)).toEqual([true, true, true]);
    const spent = { ...counted, uses: { ...counted.uses!, used: 1 } };
    expect(recountedUses(spent, rows, at(15)).uses).toMatchObject({ max: 2, used: 1 });
  });

  it('leaves a count removed or set by hand, and a later entry of the same tracker', () => {
    const removed: FeatureEntry = { ...added, blocksMode: { ...added.blocksMode, uses: 'manual' } };
    expect(recountedUses(removed, rows, at(10))).toBe(removed);
    const typed: FeatureEntry = { ...removed, uses: { max: 4, used: 3, recharge: 'short' } };
    expect(recountedUses(typed, rows, at(10))).toBe(typed);
    expect(recountedUses(added, rows, at(10), [added])).toBe(added);
  });

  it('offers and accepts nothing that spends them: a once-per-creature heal, a die, a state, a cost taken from them', () => {
    const state = { kind: 'heal', amount: 5, to: 'self', action: 'bonus', oncePerTarget: 'long' };
    const rage = { name: 'Stone Mantle', source: { kind: 'feature', name: 'Stone Mantle' }, modifiers: [state], state: { key: 'stone-mantle', action: 'bonus' } };
    const mapping = { uses, die: { do: 'add', on: ['save'], die: 6, whose: 'own' }, effects: [rage] };
    const own = [{ kind: 'class', owner: 'fighter', name: 'stone mantle', mapping }] as unknown as MappingRow[];
    const entry = mappedEntry({ name: 'Stone Mantle', description: '' }, { kind: 'class', owner: 'Fighter', level: 1 }, own, at(1));
    expect(entry.blocksMode?.uses).toBe('later');
    const spends = (e: FeatureEntry, level: number) => {
      const held = { ...at(level), featuresAndTraits: [e] };
      return {
        heal: !!featureHealOf(held, e),
        die: !dieChoices(held, 'save')[0]?.problem,
        state: switchableStates(held).some((o) => o.key === 'stone-mantle' && !o.notBegun),
        cost: 'features' in namedCostAfter([e], ['Stone Mantle'], 1, held),
        left: namedLeft([e], ['Stone Mantle'], held),
      };
    };
    expect(spends(entry, 1)).toEqual({ heal: false, die: false, state: false, cost: false, left: 0 });
    // A sheet from before the mark gets it at its next level.
    const { blocksMode, ...rest } = entry;
    expect(recountedUses({ ...rest, blocksMode: { effects: blocksMode!.effects } }, own, at(2)).blocksMode).toMatchObject({ uses: 'later' });
    expect(spends(recountedUses(entry, own, at(10)), 10)).toEqual({ heal: true, die: true, state: true, cost: true, left: 1 });
  });

  const beforeMark: FeatureEntry = { ...added, blocksMode: { effects: added.blocksMode!.effects } };
  const endless = [{ ...rows[0], mapping: { ...rows[0].mapping, uses: { ...uses, unlimitedFrom: 20 } } }] as MappingRow[];
  const synced = (entry: FeatureEntry, from: MappingRow[], level: number) => {
    const out = resyncFeatures({ ...at(level), featuresAndTraits: [entry] }, from, library);
    return { ...out, entry: (out.sheet as { featuresAndTraits: FeatureEntry[] }).featuresAndTraits[0] };
  };

  it('marks a sheet from before the mark when its features are updated, once', () => {
    const first = synced(beforeMark, rows, 1);
    expect(first.changes).toEqual([{ index: 0, feature: 'Stone Mantle', key: 'uses', before: undefined, after: 'later' }]);
    expect(first.entry.blocksMode?.uses).toBe('later');
    expect(resyncFeatures(first.sheet, rows, library).changes).toEqual([]);
  });

  it('lifts the mark where the level jumps straight to unlimited, at level-up and on update', () => {
    expect(recountedUses(added, endless, at(20)).blocksMode?.uses).toBe('computed');
    const updated = synced(added, endless, 20);
    expect(updated.changes).toEqual([{ index: 0, feature: 'Stone Mantle', key: 'uses', before: 'later', after: undefined }]);
    expect(updated.entry.blocksMode?.uses).toBe('computed');
  });
});
