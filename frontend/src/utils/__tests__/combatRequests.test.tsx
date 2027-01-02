// Added for Mistwarden on 2026-12-19.
/// <reference types="node" />
/**
 * utils/combatRequests: the requests carry what the sheet's own roll path rolls. The weapon attack is compared with the
 * arguments the sheet's attack row hands to its roll callbacks, the spell with the cast the real Spells tab hands to the
 * sheet, a creature's action with npcRolls' actionRolls. The built requests are kept as JSON beside the backend's tests,
 * which reads them and sends them through the server's schema (backend validators/__tests__/combatRequestFixtures.test.ts).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AttackBlock, { type AttackBlockProps } from '@/components/sheet/tab-sheet/fight/AttackBlock';
import { SpellsSheet, openSpells } from '@/components/character-sheets/fifth-edition/__tests__/spellsSheet';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useGameStore } from '@/stores/gameStore';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { attackOptions, sheetModifiers, type AttackOptionOffer, type DerivedAttack } from '@/utils/rules/effects';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { actionRolls } from '@/utils/npcRolls';
import { applyRollMode } from '@/utils/rollModes';
import { equipSlotUse } from '@/utils/rules/fifthEdition';
import { formAttacks } from '@/utils/rules/transform';
import { weaponInput } from '@/components/sheet/tab-sheet/fight/model';
import { creatureActionRequest, spellRequests, weaponAttackRequest, type RequestContext, type SpellCastInput } from '@/utils/combatRequests';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import type { EffectView } from '@/types/effects';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import fixtures from './fixtures/combatRequests.json';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */

const socket = { emitEffectEnd: vi.fn(), emitEffectApply: vi.fn() };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));
vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }) }));
let linkedSpell: unknown = null;
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({
  ...await original<object>(),
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: unknown[]) => ({ linked: rows.map(() => ({ source: 'srd', ...(linkedSpell as object) })) }),
}));

const ctx: RequestContext = { mapId: 'map-1', actorTokenId: 'tok-pc', gm: false, secret: false };
const gm: RequestContext = { ...ctx, actorTokenId: 'tok-boss', gm: true };

// ---- A weapon attack, against the sheet's attack row and its own callbacks ----

const stats = { strength: { score: 16 }, dexterity: { score: 18 } };
const FIST = { name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' };
const heavySwing = {
  name: 'Heavy Swing',
  effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [{ kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true }] }],
};
const fighter = {
  level: 5, proficiencyBonus: 3, stats, classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [heavySwing],
  inventory: [{ name: 'Greatsword', equipped: true }, { name: 'Longbow', equipped: true }], attacks: [FIST],
} as unknown as FifthEditionCharacterData;

const markRow = (): EffectView => ({
  id: 'fx-1', remainingRounds: 600, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-1',
  effect: { ...srdSpellEffect("Hunter's Mark")!, markTargetId: 'tok-wight' },
});

function offersOf(attack: DerivedAttack, data: FifthEditionCharacterData, applied?: EffectView[]): AttackOptionOffer[] {
  return attackOptions({ range: attack.range, properties: attack.properties, ability: attack.ability, proficient: attack.proficient }, sheetAttackModifiers(data, applied));
}

/** The sheet's attack row of one worked-out attack, as the Attacks tab draws it. */
function Row({ attack, ...props }: { attack: DerivedAttack } & Pick<AttackBlockProps, 'mods' | 'onRollAttack' | 'onRollDamage'>) {
  const [added, setAdded] = useState<AttackBlockProps['added']>([]);
  return (
    <AttackBlock attack={attack} derived={attack} riders={attack.riders ?? []} heldRiders={[]} riderContext={{ viewOf: () => undefined, nameOf: () => undefined }}
      added={added} setAdded={setAdded} glyph="" rowKey="row" openRow={{ key: null, toggle: () => {} }} crit={false} kill={false} hit={null}
      turnKey={null} othersTurn={false} dim={false} locked={false} quiet={false} {...props} />
  );
}

/** The arguments the sheet's attack row rolls with: a click on to hit, then on the damage. */
async function rolledByList(data: FifthEditionCharacterData, name: string, opts: { applied?: EffectView[]; target?: { tokenId: string }; switchOn?: string } = {}) {
  const onRollAttack = vi.fn();
  const onRollDamage = vi.fn();
  const [attack] = sheetDerivedAttacks(data, [], { applied: opts.applied, target: opts.target }).filter((a) => a.name === name);
  render(<Row attack={attack} mods={sheetAttackModifiers(data, opts.applied)} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />);
  if (opts.switchOn) await userEvent.click(screen.getByRole('switch', { name: `${opts.switchOn} on ${name}` }));
  await userEvent.click(screen.getByRole('button', { name: /: to hit / }));
  await userEvent.click(screen.getByRole('button', { name: /: damage / }));
  return { attack, roll: onRollAttack.mock.calls[0] as [string, string], damage: onRollDamage.mock.calls[0] as [string, string, Array<{ expression: string; type: string | null }>] };
}

beforeEach(() => {
  cleanup();
  useGameStore.getState().clearGameState();
});

describe('what a repeated attack is worked out from', () => {
  it('the attacker\'s own part of the mode goes with the d20', () => {
    const built = weaponAttackRequest(ctx, 't', { name: 'Blade', attackBonus: 2 }, { situation: { mode: 'disadvantage', own: { dis: true } } });
    expect(built.ok && built.request.roll).toEqual({ expression: '2d20kl1+2', own: { dis: true } });
  });
  it('the reach goes with an attack that rolls no damage', () => {
    const built = weaponAttackRequest(ctx, 't', { name: 'Glaive', attackBonus: 2, range: 10, properties: ['reach'] });
    expect(built.ok && [built.request.damage, built.request.weaponAttack]).toEqual([undefined, { range: 10, properties: ['reach'] }]);
  });
});

describe('weaponAttackRequest carries what the attack row rolls', () => {
  it("takes every part of a transformation's \"plus\" damage, not the first alone", () => {
    const [bite] = formAttacks({ actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (1d10 + 2) piercing damage plus 5 (1d10) poison damage.' }] });
    expect(weaponAttackRequest(ctx, 't', weaponInput(bite, undefined, []))).toMatchObject({
      ok: true, request: { damage: { expression: '1d10 + 2+1d10', parts: [{ expression: '1d10 + 2', type: 'piercing' }, { expression: '1d10', type: 'poison' }] } },
    });
  });

  it('reads a type typed behind the dice, as the sheet does', () => {
    for (const row of [{ damageRoll: '1d8 + 3 slashing' }, { additionalDamage: [{ label: 'Blade', damageRoll: '1d8 + 3 slashing damage' }] }]) {
      expect(weaponAttackRequest(ctx, 't', { name: 'Blade', attackBonus: 2, ...row }))
        .toMatchObject({ ok: true, request: { damage: { expression: '1d8 + 3', parts: [{ expression: '1d8 + 3', type: 'slashing' }] } } });
    }
  });

  it('a Greatsword: the same bonus, dice and types', async () => {
    const { attack, roll, damage } = await rolledByList(fighter, 'Greatsword');
    const built = weaponAttackRequest(ctx, 'tok-orc', attack);
    expect(built.ok && built.request).toMatchObject({ kind: 'attack', mapId: 'map-1', actorTokenId: 'tok-pc', targetTokenId: 'tok-orc', roll: { expression: roll[0] }, damage: { expression: damage[0], parts: damage[2], weapon: true } });
    expect(roll[0]).toBe('1d20+6');
    expect(damage[2]).toEqual([{ expression: '2d6+3', type: 'slashing' }]);
  });

  it('with an option switched on: the option\'s to-hit and flat damage as the list adds them', async () => {
    const { attack, roll, damage } = await rolledByList(fighter, 'Greatsword', { switchOn: 'Heavy Swing' });
    const heavy = offersOf(attack, fighter).filter((o) => o.name === 'Heavy Swing');
    const built = weaponAttackRequest(ctx, 'tok-orc', attack, { options: heavy });
    expect(built.ok && built.request.roll.expression).toBe(roll[0]);
    // What the option adds, for the log: the sheet's own terms join it where it is sent (sheetRollTerms.ts requestWithTerms).
    expect(built.ok && built.request.roll.terms).toMatchObject([{ label: 'Heavy Swing', amount: -5 }]);
    expect(built.ok && built.request.damage).toEqual({ expression: damage[0], parts: damage[2], weapon: true, terms: [expect.objectContaining({ label: 'Heavy Swing', amount: 10 })] });
    expect(roll[0]).toBe('1d20+1');
    expect(damage[0]).toBe('2d6+3+10');
  });

  it('with a running spell\'s rider: its dice and type, and the one-hit riders to end come back beside the request', async () => {
    const applied = [markRow()];
    const { attack, roll, damage } = await rolledByList(fighter, 'Longbow', { applied, target: { tokenId: 'tok-wight' } });
    const built = weaponAttackRequest(ctx, 'tok-wight', attack);
    expect(built.ok && built.request.roll.expression).toBe(roll[0]);
    expect(built.ok && built.request.damage).toEqual({ expression: damage[0], parts: damage[2], terms: [expect.objectContaining({ amount: 0, dice: '1d6' })] });
    expect(damage[0]).toBe('1d8+4+1d6');
    expect(built.ok && built.spent).toEqual([]);
    // Switched off by the player: the dice are not in the request.
    const off = weaponAttackRequest(ctx, 'tok-wight', attack, { on: { "Hunter's Mark": false } });
    expect(off.ok && off.request.damage?.expression).toBe('1d8+4');
  });

  it('a ranged weapon names its range and properties for the critical hit\'s extra dice; no item, no traits', async () => {
    const { attack } = await rolledByList(fighter, 'Longbow');
    const built = weaponAttackRequest(ctx, 'tok-orc', attack);
    expect(built.ok && built.request.weaponAttack).toMatchObject({ range: 150, ability: 'dex' });
    expect(built.ok && built.request.traits).toBeUndefined();
  });

  it('a magic item makes the hit magical; a silvered one silvered', () => {
    const row = { name: 'Shortsword', attackBonus: 5, damageRoll: '1d6+3', damageType: 'piercing', range: 5, properties: ['finesse'] };
    expect(weaponAttackRequest(ctx, 't', row, { item: { rarity: 'rare' } })).toMatchObject({ ok: true, request: { traits: { magical: true } } });
    expect(weaponAttackRequest(ctx, 't', row, { item: { material: 'silvered' } })).toMatchObject({ ok: true, request: { traits: { silvered: true } } });
  });

  it('a stored row works as a worked-out one, and a row with no damage dice asks for the roll alone', () => {
    const stored = { name: 'Club', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 5 };
    expect(weaponAttackRequest(ctx, 't', stored)).toMatchObject({ ok: true, request: { roll: { expression: '1d20+4' }, damage: { expression: '1d4+2', parts: [{ expression: '1d4+2', type: 'bludgeoning' }] } } });
    expect(weaponAttackRequest(ctx, 't', { name: 'Stone', attackBonus: 2 })).toMatchObject({ ok: true, request: { roll: { expression: '1d20+2' } } });
    expect((weaponAttackRequest(ctx, 't', { name: 'Stone', attackBonus: 2 }) as { request: object }).request).not.toHaveProperty('damage');
  });

  it('the roll mode, cover, an automatic critical hit and a knock-out as the roll menu worked them out', () => {
    const club = { name: 'Club', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 5 };
    const adv = weaponAttackRequest(ctx, 't', club, { situation: { mode: 'advantage' } });
    expect(adv.ok && adv.request.roll.expression).toBe(applyRollMode('1d20+4', '', 'advantage', 'FIFTH_EDITION').expression);
    expect(adv.ok && adv.request.roll.expression).toBe('2d20kh1+4');
    expect(weaponAttackRequest(ctx, 't', club, { situation: { mode: 'disadvantage' } })).toMatchObject({ request: { roll: { expression: '2d20kl1+4' } } });
    expect(weaponAttackRequest(ctx, 't', club, { situation: { cover: 'half', autoCrit: true, knockOut: true } })).toMatchObject({ request: { cover: 'half', autoCrit: true, knockOut: true } });
    expect(weaponAttackRequest(ctx, 't', club, { situation: { cover: 'threeQuarters' } })).toMatchObject({ request: { cover: 'threeQuarters' } });
    // Cover a feature ignores, and no cover: nothing sent. Total cover: no attack.
    expect((weaponAttackRequest(ctx, 't', club, { situation: { cover: 'half', ignoresCover: true } }) as { request: object }).request).not.toHaveProperty('cover');
    expect((weaponAttackRequest(ctx, 't', club, { situation: { cover: 'none' } }) as { request: object }).request).not.toHaveProperty('cover');
    expect(weaponAttackRequest(ctx, 't', club, { situation: { cover: 'total' } })).toEqual({ ok: false, reason: 'Total cover: it cannot be targeted' });
  });

  it('says what it leaves out, a feature\'s rider added from the roll menu, but not the dice the server adds by itself (Bless)', () => {
    const club = {
      name: 'Club', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 5, toHitDice: [{ label: 'Bless', dice: '+1d4' }],
      riders: [{ name: 'Sneak Attack', damage: { expression: '+3d6', dice: 3, sides: 6, bonus: 0, label: 'Sneak Attack' }, effectName: 'Sneak Attack', on: false, type: null }],
    };
    const built = weaponAttackRequest(ctx, 't', club, { on: { 'Sneak Attack': true } });
    expect(built.ok && built.notCarried).toEqual(['Sneak Attack is added from the roll menu, which spends its use']);
    expect(built.ok && built.request.damage?.expression).toBe('1d4+2');
  });
});

describe('`secret` is as the table\'s own roll path sends it', () => {
  const club = { name: 'Club', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 5 };
  const dragon = { name: 'Fire Breath', description: 'The dragon exhales fire in a 60-foot cone. Each creature in that area must make a DC 17 Dexterity saving throw, taking 56 (16d6) fire damage on a failed save, or half as much damage on a successful one.' };
  const bite = { name: 'Bite', description: 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 9 (1d10 + 4) piercing damage.' };
  const fireBolt: SpellSummary = { id: 'fb', name: 'Fire Bolt', level: 0, attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10', school: 'Evocation' } as SpellSummary;
  const cast = (over: Partial<SpellCastInput> = {}): SpellCastInput => ({ spell: { name: 'Fire Bolt', level: 0 }, linked: fireBolt, slotLevel: null, characterLevel: 5, mods: [], attackBonus: 7, targets: ['tok-orc'], ...over });

  it('a context must say it: one without `secret` is refused by the type, so no caller forgets the table\'s source', () => {
    // @ts-expect-error `secret` is required (it was optional, and a caller that left it out sent a hidden token's roll as the token says).
    const unsaid: RequestContext = { mapId: 'map-1', actorTokenId: 'tok-pc' };
    expect(unsaid).not.toHaveProperty('secret');
  });

  it('true is in the request; false leaves the key out so the server reads the token', () => {
    const asked = [
      (c: RequestContext) => weaponAttackRequest(c, 't', club),
      (c: RequestContext) => creatureActionRequest({ ...c, gm: true }, bite, ['t']),
      (c: RequestContext) => creatureActionRequest({ ...c, gm: true }, dragon, ['t']),
      (c: RequestContext) => spellRequests(c, cast()),
    ];
    for (const build of asked) {
      const requestOf = (c: RequestContext): CombatRequest => {
        const built = build(c);
        if (!built.ok) throw new Error(built.reason);
        return 'requests' in built ? built.requests[0] : built.request;
      };
      expect(requestOf({ ...ctx, secret: true }).secret).toBe(true);
      // Not `secret: false` nor an undefined key: the server reads a missing flag from the token (`request.secret ?? actor.visible === false`).
      expect(Object.keys(requestOf({ ...ctx, secret: false }))).not.toContain('secret');
    }
  });
});

describe('`damage.weapon` marks a melee weapon (a critical hit\'s extra dice), `weaponAttack.twoHanded` the grip (Great Weapon Fighting)', () => {
  const row = { name: 'Greatsword', attackBonus: 6, damageRoll: '2d6+3', damageType: 'slashing', range: 5, properties: ['heavy', 'two-handed'], ability: 'str' as const, hands: 2 as const };
  const sentOf = (attack: Parameters<typeof weaponAttackRequest>[2], o?: Parameters<typeof weaponAttackRequest>[3]) => {
    const built = weaponAttackRequest(ctx, 't', attack, o);
    if (!built.ok) throw new Error(built.reason);
    return { weapon: built.request.damage?.weapon, twoHanded: built.request.weaponAttack?.twoHanded, range: built.request.weaponAttack?.range, notCarried: built.notCarried };
  };
  const vest = (expression: string, label = 'Divine Smite') => ({ name: label, damage: { expression, dice: 2, sides: 8, bonus: 0, label }, effectName: label, on: true, type: 'radiant' as const, effectId: 'fx-1' });

  it('an advantage given up goes by its feature with the attack', () => {
    const offer = { name: 'Test Extra', toHit: 0, damage: 0, reckless: false, forgo: true } as AttackOptionOffer;
    const [plain, forgone] = [{}, { options: [offer] }].map((o) => weaponAttackRequest(ctx, 'tok-orc', { name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5 }, o));
    if (!plain.ok || !forgone.ok) throw new Error('not built');
    expect(forgone.request).toEqual({ ...plain.request, forgo: 'Test Extra' });
  });

  it('a sweep switched on goes by its name with the attack; the option changes no number', () => {
    const sweep = { name: 'Whirlwind Attack', toHit: 0, damage: 0, reckless: false, sweep: { ofSelf: 5 } } as AttackOptionOffer;
    const [plain, swept] = [{}, { options: [sweep] }].map((o) => weaponAttackRequest(ctx, 'tok-orc', { name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5 }, o));
    if (!plain.ok || !swept.ok) throw new Error('not built');
    expect(plain.request).not.toHaveProperty('sweep');
    expect(swept.request).toEqual({ ...plain.request, sweep: 'Whirlwind Attack' });
  });

  const heavySwingOn = { options: [{ name: 'Heavy Swing', toHit: -5, damage: 10 } as AttackOptionOffer] };

  it('a two-handed melee weapon: both, also with a flat option beside it; a one-handed melee weapon with the same option keeps its crit dice', () => {
    expect(sentOf(row)).toEqual({ weapon: true, twoHanded: true, range: 5, notCarried: [] });
    expect(sentOf(row, heavySwingOn)).toMatchObject({ weapon: true, twoHanded: true });
    // The grip is the only thing between these two: a one-handed weapon is still a melee weapon for Brutal Critical and Savage Attacks.
    const sword = { ...row, name: 'Longsword', damageRoll: '1d8+3', properties: ['versatile (1d10)'], hands: 1 as const };
    expect(sentOf(sword, heavySwingOn)).toEqual({ weapon: true, twoHanded: undefined, range: 5, notCarried: [] });
  });

  it('a ranged weapon is no melee weapon, although a longbow is held in two hands; an unarmed strike is a melee one in no grip', () => {
    expect(sentOf({ ...row, name: 'Longbow', range: 150, properties: ['ammunition', 'heavy', 'two-handed', 'range 150/600'] })).toMatchObject({ weapon: undefined, twoHanded: undefined, range: 150 });
    expect(sentOf({ ...row, name: 'Unarmed Strike', damageRoll: '1', properties: [], hands: undefined })).toMatchObject({ weapon: true, twoHanded: undefined });
  });

  it('the grip is the sheet\'s hand use, never read from a property: a row that does not say both hands is held in one', () => {
    const { hands: _hands, ...noHands } = row;
    expect(sentOf(noHands)).toMatchObject({ weapon: true, twoHanded: undefined });
    const sword = { ...row, name: 'Longsword', damageRoll: '1d8+3', properties: ['versatile (1d10)'] };
    expect(sentOf({ ...sword, hands: 1 }).twoHanded).toBeUndefined();
    expect(sentOf({ ...sword, hands: 2 }).twoHanded).toBe(true);
    // Two hands on a weapon that is neither two-handed nor versatile give Great Weapon Fighting nothing.
    expect(sentOf({ ...sword, properties: ['finesse'], hands: 2 }).twoHanded).toBeUndefined();
  });

  it('a rider\'s dice beside the weapon\'s keep both flags: the server rerolls the weapon\'s own part only', () => {
    expect(sentOf({ ...row, riders: [vest('+2d8')] })).toEqual({ weapon: true, twoHanded: true, range: 5, notCarried: [] });
  });
});

describe('a versatile weapon\'s damage line is the one for the sheet\'s hand use', () => {
  // A stored row as the sheet keeps it (the Longsword template, a worked-out row made manual): the one-handed dice first, the two-handed line after.
  const longsword = {
    name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5, properties: ['versatile (1d10)'], ability: 'str' as const,
    additionalDamage: [{ label: 'Two-handed', damageRoll: '1d10+3', damageType: 'slashing' }],
  };
  const sent = (attack: Parameters<typeof weaponAttackRequest>[2], o?: Parameters<typeof weaponAttackRequest>[3]) => {
    const built = weaponAttackRequest(ctx, 't', attack, o);
    if (!built.ok) throw new Error(built.reason);
    return built.request;
  };

  it('both hands: the two-handed line, with the melee weapon\'s critical dice and the grip Great Weapon Fighting reads', () => {
    expect(sent({ ...longsword, hands: 2 })).toMatchObject({
      damage: { expression: '1d10+3', parts: [{ expression: '1d10+3', type: 'slashing' }], weapon: true },
      weaponAttack: { range: 5, twoHanded: true },
    });
  });

  it('one hand, or a row that does not say: the one-handed dice; the grip is never read from a property', () => {
    for (const hands of [1, undefined] as const) {
      const request = sent({ ...longsword, hands });
      expect(request.damage).toEqual({ expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'slashing' }], weapon: true });
      expect(request.weaponAttack).not.toHaveProperty('twoHanded');
    }
  });

  it('in one hand the two-handed line is never taken, also where it is the only one', () => {
    const { damageRoll: _roll, ...onlyTwo } = longsword;
    expect(sent({ ...onlyTwo, hands: 1 })).not.toHaveProperty('damage');
    expect(sent({ ...onlyTwo, hands: 2 }).damage).toMatchObject({ expression: '1d10+3', weapon: true });
  });

  it('a worked-out row in both hands already rolls the two-handed dice and has no second line: it stays as it is', async () => {
    const data = { ...fighter, inventory: [{ name: 'Longsword', equipped: true, hands: 2 }] } as unknown as FifthEditionCharacterData;
    const { attack, damage } = await rolledByList(data, 'Longsword');
    expect(attack.additionalDamage).toBeUndefined();
    const request = sent({ ...attack, hands: 2 });
    expect(request.damage).toMatchObject({ expression: damage[0], weapon: true });
    expect(request.damage?.expression).toMatch(/^1d10/);
  });

  it('names the other damage lines that are not rolled, never one grip of the pair', () => {
    const notes = (attack: Parameters<typeof weaponAttackRequest>[2]) => {
      const built = weaponAttackRequest(ctx, 't', attack);
      if (!built.ok) throw new Error(built.reason);
      return built.notCarried;
    };
    const cold = { label: 'underwater', damageRoll: '1d6', damageType: 'cold' };
    const more = [...longsword.additionalDamage, cold, { damageRoll: '2d6 fire' }, { label: 'by the table', damageRoll: 'two dice' }, { label: 'empty', damageRoll: ' ' }];
    for (const hands of [1, 2] as const) {
      expect(notes({ ...longsword, hands })).toEqual([]);
      expect(notes({ ...longsword, hands, additionalDamage: [{ ...longsword.additionalDamage[0]!, label: 'One-handed' }] })).toEqual([]);
      expect(notes({ ...longsword, hands, additionalDamage: more })).toEqual(['Not rolled: 1d6 cold (underwater), 2d6 fire, two dice (by the table)']);
    }
    // The line that is rolled is not named, also where the sheet has made it the row's own (weaponInput).
    const { damageRoll: _roll, ...noMain } = longsword;
    expect(notes({ ...noMain, additionalDamage: more })).toEqual(['Not rolled: 2d6 fire, two dice (by the table)']);
    expect(notes({ ...longsword, damageRoll: '1d6', damageType: 'cold', additionalDamage: more })).toEqual(['Not rolled: 2d6 fire, two dice (by the table)']);
  });

  it('a line typed "Versatile" or "2H" is the two-handed grip: rolled in both hands, never named as not rolled', () => {
    for (const label of ['Versatile', '2H']) {
      const attack = { ...longsword, additionalDamage: [{ ...longsword.additionalDamage[0]!, label }] };
      for (const hands of [1, 2] as const) {
        const built = weaponAttackRequest(ctx, 't', { ...attack, hands });
        if (!built.ok) throw new Error(built.reason);
        expect(built.notCarried).toEqual([]);
        expect(built.request.damage?.expression).toBe(hands === 2 ? '1d10+3' : '1d8+3');
      }
    }
  });

  it('a versatile weapon thrown from both hands is a ranged attack: the one-handed dice, no grip', () => {
    const spear = { ...longsword, name: 'Spear', damageRoll: '1d6+3', damageType: 'piercing', properties: ['thrown (20/60)', 'versatile (1d8)'], additionalDamage: [{ label: 'Two-handed', damageRoll: '1d8+3', damageType: 'piercing' }], hands: 2 as const };
    const request = sent(spear, { situation: { thrownRange: 20 } });
    expect(request.damage).toEqual({ expression: '1d6+3', parts: [{ expression: '1d6+3', type: 'piercing' }] });
    expect(request.weaponAttack).toEqual({ range: 20, properties: spear.properties, ability: 'str', thrown: true });
    // The same spear in melee is not.
    expect(sent(spear).weaponAttack).not.toHaveProperty('thrown');
  });

  it('a rider\'s dice ride on the two-handed line as on the first: the weapon\'s own dice stay the first part', () => {
    const smite = { name: 'Divine Smite', damage: { expression: '+2d8', dice: 2, sides: 8, bonus: 0, label: 'Divine Smite' }, effectName: 'Divine Smite', on: true, type: 'radiant' as const, effectId: 'fx-1' };
    expect(sent({ ...longsword, hands: 2, riders: [smite] }).damage).toEqual({
      expression: '1d10+3+2d8', parts: [{ expression: '1d10+3', type: 'slashing' }, { expression: '2d8', type: 'radiant' }], weapon: true,
      terms: [expect.objectContaining({ label: 'Divine Smite', amount: 0, dice: '2d8' })],
    });
  });
});

describe('a bonus for thrown weapons alone', () => {
  const javelin = { name: 'Javelin', attackBonus: 5, damageRoll: '1d6+3', damageType: 'piercing', range: 5, properties: ['thrown (30/120)'], whenThrown: [{ name: 'Test Drill', toHit: 1, damage: 2, reckless: false }] };
  it('joins the roll and the damage of a throw, and no blow with the same weapon', () => {
    const [far, near] = [{ situation: { thrownRange: 30 } }, {}].map((o) => weaponAttackRequest(ctx, 't', javelin, o));
    expect(far).toMatchObject({ ok: true, request: { roll: { expression: '1d20+6' }, damage: { expression: '1d6+3+2' } } });
    expect(near).toMatchObject({ ok: true, request: { roll: { expression: '1d20+5' }, damage: { expression: '1d6+3' } } });
  });
});

describe('a thrown weapon, as the sheet calls the builder: the attack row, the inventory row\'s hand use, the throw\'s range', () => {
  const holding = (name: string) => ({ ...fighter, inventory: [{ name, equipped: true, hands: 2 }] }) as unknown as FifthEditionCharacterData;
  it.each(['Spear', 'Trident'])('a %s held in both hands and thrown is a ranged weapon attack: no melee flag, no grip, the throw\'s range', async (name) => {
    const data = holding(name);
    const { attack } = await rolledByList(data, name);
    const hands = equipSlotUse(data.inventory![0]).hands as 1 | 2;
    expect(hands).toBe(2);
    const input = { ...attack, hands };
    const thrown = weaponAttackRequest(ctx, 't', input, { situation: { thrownRange: 20 } });
    expect(thrown.ok && thrown.request.damage?.weapon).toBeUndefined();
    expect(thrown.ok && thrown.request.weaponAttack).toMatchObject({ range: 20 });
    expect(thrown.ok && thrown.request.weaponAttack).not.toHaveProperty('twoHanded');
    // The same row in melee: a melee weapon in both hands.
    const struck = weaponAttackRequest(ctx, 't', input);
    expect(struck.ok && struck.request).toMatchObject({ damage: { weapon: true }, weaponAttack: { range: 5, twoHanded: true } });
  });
});

describe('a versatile weapon held in both hands: the two-handed dice in melee, the one-handed dice when thrown (SRD 5.1, Versatile)', () => {
  const holding = (name: string, hands: 1 | 2) => ({ ...fighter, inventory: [{ name, equipped: true, hands }] }) as unknown as FifthEditionCharacterData;
  const vest = { name: 'Divine Smite', damage: { expression: '+2d8', dice: 2, sides: 8, bonus: 0, label: 'Divine Smite' }, effectName: 'Divine Smite', on: true, type: 'radiant' as const, effectId: 'fx-1' };
  const sent = (built: ReturnType<typeof weaponAttackRequest>) => {
    if (!built.ok) throw new Error(built.reason);
    return built.request;
  };

  it.each(['Spear', 'Trident'])('a %s thrown from both hands rolls its one-handed die, with the same bonus', async (name) => {
    const { attack } = await rolledByList(holding(name, 2), name);
    const thrown = sent(weaponAttackRequest(ctx, 't', { ...attack, hands: 2 }, { situation: { thrownRange: 20 } }));
    expect(thrown.damage).toEqual({ expression: '1d6+3', parts: [{ expression: '1d6+3', type: 'piercing' }] });
    expect(thrown.weaponAttack).toMatchObject({ range: 20 });
    expect(thrown.weaponAttack).not.toHaveProperty('twoHanded');
  });

  it('in melee the attack row shows it as before: one damage line, one press rolls the two-handed die', async () => {
    const { attack, damage } = await rolledByList(holding('Spear', 2), 'Spear');
    expect(attack.damageRoll).toBe('1d8+3');
    expect(attack.additionalDamage).toBeUndefined();
    expect(damage[0]).toBe('1d8+3');
    expect(screen.getAllByRole('button', { name: /: damage / })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /two-handed|one-handed/i })).toBeNull();
  });

  it('in melee the request keeps the two-handed die: critical dice, Great Weapon Fighting, a rider, an opportunity attack by hand', async () => {
    const { attack } = await rolledByList(holding('Spear', 2), 'Spear');
    const input = { ...attack, hands: 2 as const };
    expect(sent(weaponAttackRequest(ctx, 't', input))).toMatchObject({ damage: { expression: '1d8+3', weapon: true }, weaponAttack: { range: 5, twoHanded: true } });
    expect(sent(weaponAttackRequest(ctx, 't', { ...input, riders: [vest] })).damage).toEqual({
      expression: '1d8+3+2d8', parts: [{ expression: '1d8+3', type: 'piercing' }, { expression: '2d8', type: 'radiant' }], weapon: true,
      terms: [expect.objectContaining({ label: 'Divine Smite', dice: '2d8' })],
    });
    expect(sent(weaponAttackRequest(ctx, 't', input, { reaction: true }))).toMatchObject({ reaction: true, damage: { expression: '1d8+3', weapon: true }, weaponAttack: { twoHanded: true } });
  });

  it('a row held in one hand is as before: its one-handed dice first, the two-handed line after, the same thrown', async () => {
    const { attack } = await rolledByList(holding('Spear', 1), 'Spear');
    expect(attack).toMatchObject({ damageRoll: '1d6+3', additionalDamage: [{ label: 'Two-handed', damageRoll: '1d8+3', damageType: 'piercing' }] });
    expect(attack).not.toHaveProperty('oneHandedDamageRoll');
    expect(sent(weaponAttackRequest(ctx, 't', { ...attack, hands: 1 }, { situation: { thrownRange: 20 } })).damage?.expression).toBe('1d6+3');
    expect(sent(weaponAttackRequest(ctx, 't', { ...attack, hands: 1 })).damage).toMatchObject({ expression: '1d6+3', weapon: true });
  });
});

describe('the weapon\'s name', () => {
  it('goes with a weapon attack for the log, as the sheet names the row; a spell carries none', async () => {
    const { attack } = await rolledByList(fighter, 'Greatsword');
    const built = weaponAttackRequest(ctx, 't', attack);
    expect(built.ok && built.request.weapon).toEqual({ name: 'Greatsword' });
    expect(weaponAttackRequest(ctx, 't', { name: '  ', attackBonus: 2 })).toMatchObject({ ok: true, request: expect.not.objectContaining({ weapon: expect.anything() }) });
    expect(weaponAttackRequest(ctx, 't', { name: 'x'.repeat(201), attackBonus: 2 })).toMatchObject({ ok: true, request: expect.not.objectContaining({ weapon: expect.anything() }) });
  });

  it('goes with a creature\'s attack action as the stat block names it, as a weapon attack\'s does; a save action carries none', () => {
    const hit = 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.';
    const built = creatureActionRequest(gm, { name: ' Scimitar ', description: hit }, ['tok-pc']);
    expect(built.ok && built.request.kind === 'attack' && built.request.weapon).toEqual({ name: 'Scimitar' });
    // A player's creature too: the name is the log's, not the DM's.
    const theirs = creatureActionRequest(ctx, { name: 'Bite', description: hit }, ['tok-orc']);
    expect(theirs.ok && theirs.request.kind === 'attack' && theirs.request.weapon).toEqual({ name: 'Bite' });
    // The same limits as a weapon attack's: no empty name, none over the validator's length.
    for (const name of ['  ', 'x'.repeat(201)]) {
      expect(creatureActionRequest(gm, { name, description: hit }, ['tok-pc'])).toMatchObject({ ok: true, request: expect.not.objectContaining({ weapon: expect.anything() }) });
    }
    const breath = { name: 'Fire Breath', description: 'Each creature must make a DC 17 Dexterity saving throw, taking 56 (16d6) fire damage on a failed save, or half as much damage on a successful one.' };
    expect(creatureActionRequest(gm, breath, ['a'])).toMatchObject({ ok: true, request: expect.not.objectContaining({ weapon: expect.anything() }) });
  });
});

// ---- A creature's action, against npcRolls ----

describe('creatureActionRequest', () => {
  const handaxe = { name: 'Handaxe', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft. Hit: 4 (1d6 + 1) slashing damage.' };
  const dragonBite = { name: 'Bite', description: 'Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage plus 3 (1d6) fire damage.' };
  const sword = { name: 'Longsword', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage if used with two hands.' };
  const spider = { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one.' };
  const breath = { name: 'Fire Breath', description: 'The dragon exhales fire in a 60-foot cone. Each creature in that area must make a DC 17 Dexterity saving throw, taking 56 (16d6) fire damage on a failed save, or half as much damage on a successful one.' };

  it('an attack: the bonus and the dice npcRolls offers, with their types', () => {
    const rolls = actionRolls(handaxe);
    const built = creatureActionRequest(gm, handaxe, ['tok-pc']);
    expect(built).toMatchObject({ ok: true, request: { kind: 'attack', roll: { expression: rolls.attack!.expression }, damage: { expression: rolls.damage[0].expression, parts: [{ expression: '1d6+1', type: 'slashing' }] } } });
    const two = creatureActionRequest(gm, dragonBite, ['tok-pc']);
    expect(two.ok && two.request).toMatchObject({ roll: { expression: '1d20+10' }, damage: { expression: '2d10+6+1d6', parts: [{ expression: '2d10+6', type: 'piercing' }, { expression: '1d6', type: 'fire' }] } });
    expect(actionRolls(dragonBite).damage.map((d) => d.expression)).toEqual(['2d10+6', '1d6']);
  });

  it('takes the first damage of a two-handed alternative and says so', () => {
    const built = creatureActionRequest(gm, sword, ['tok-pc']);
    expect(built.ok && built.request).toMatchObject({ damage: { expression: '1d8+2' } });
    expect(built.ok && built.notCarried).toEqual(['The alternative damage (two hands) is not carried']);
  });

  it('a save after the hit is not carried', () => {
    const built = creatureActionRequest(gm, spider, ['tok-pc']);
    expect(built.ok && built.request).toMatchObject({ kind: 'attack', damage: { expression: '1d8+3' } });
    expect(built.ok && built.notCarried).toEqual(['A saving throw after the hit (DC 11 Constitution saving throw) is not carried', 'Further dice in the text (damage after the hit, healing) are not carried']);
  });

  it('a save: the DC, the ability, the dice and half on a success, for all targets', () => {
    const built = creatureActionRequest(gm, breath, ['a', 'b']);
    expect(built).toEqual({
      ok: true, notCarried: [],
      request: { kind: 'save', mapId: 'map-1', actorTokenId: 'tok-boss', targetTokenIds: ['a', 'b'], ability: 'dex', dc: 17, damage: { expression: '16d6', parts: [{ expression: '16d6', type: 'fire' }] }, onSuccess: 'half', action: { name: breath.name } },
    });
    const stun = creatureActionRequest(gm, { name: 'Gaze', description: 'One creature must succeed on a DC 13 Wisdom saving throw or be frightened until the end of its next turn.' }, ['a']);
    expect(stun).toMatchObject({ ok: true, request: { ability: 'wis', dc: 13 }, notCarried: ['What a failed save does besides damage (frightened) is not carried'] });
    expect(stun.ok && stun.request).not.toHaveProperty('damage');
  });

  it('refuses what it cannot read, a player, a second target for an attack, no target for a save', () => {
    expect(creatureActionRequest(gm, { name: 'Multiattack', description: 'The creature makes two attacks.' }, ['a'])).toMatchObject({ ok: false });
    expect(creatureActionRequest({ ...ctx, gm: false }, breath, ['a'])).toMatchObject({ ok: false });
    // An attack with a creature a player controls is one the server takes; only a DC is the GM's.
    expect(creatureActionRequest({ ...ctx, gm: false }, handaxe, ['a'])).toMatchObject({ ok: true, request: { kind: 'attack' } });
    expect(creatureActionRequest(gm, handaxe, ['a', 'b'])).toMatchObject({ ok: false });
    expect(creatureActionRequest(gm, breath, [])).toMatchObject({ ok: false });
  });
});

// ---- The stat block reader is never wrong silently: one synthetic sentence per class of mistake ----

describe('creatureActionRequest reads the plain forms and refuses the rest', () => {
  const run = (description: string, c: RequestContext = gm, targets: string[] = ['t']) => creatureActionRequest(c, { name: 'Action', description }, targets);
  const atk = (hit: string) => `Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: ${hit}`;
  const refusal = (description: string) => {
    const built = run(description);
    return built.ok ? null : built.reason;
  };

  it('a flat hit: the number, the type, one die-less part the server rolls', () => {
    const built = run(atk('1 piercing damage.'));
    expect(built).toEqual({ ok: true, notCarried: [], request: expect.objectContaining({ kind: 'attack', damage: { expression: '1', parts: [{ expression: '1', type: 'piercing' }] } }) });
  });

  it('a hit that names damage the reader did not read says so, or is refused', () => {
    expect(run('Melee Weapon Attack: +3 to hit, reach 5 ft., one target. The target takes damage.')).toMatchObject({ ok: true, notCarried: ['The damage the text names is not carried'] });
    expect(refusal(atk('The target takes 4 (1d8) fire damage.'))).toMatch(/not in a form/);
    expect(refusal(atk('5 damage.'))).toMatch(/not in a form|alternatives/);
  });

  it('a swarm\'s lower damage is the server\'s: the request carries the full one, with nothing said to be missing', () => {
    for (const ends of ['the swarm has half of its hit points or fewer', 'the swarm is bloodied']) {
      const built = run(atk(`10 (4d4) piercing damage plus 7 (2d6) poison damage, or 5 (2d4) piercing damage plus 3 (1d6) poison damage if ${ends}.`));
      expect(built).toMatchObject({ ok: true, notCarried: [], request: { damage: { expression: '4d4+2d6', parts: [{ expression: '4d4', type: 'piercing' }, { expression: '2d6', type: 'poison' }] } } });
    }
  });
  it('what the server would not lower is refused as ever: another\'s hit points, halves that do not match, a save, an attack the server cannot find by its name', () => {
    const full = '10 (4d4) piercing damage';
    for (const who of ['the target is bloodied', 'the creature has half of its hit points or fewer', 'the knight is bloodied']) expect(refusal(atk(`${full}, or 5 (2d4) piercing damage if ${who}.`))).toMatch(/alternatives/);
    expect(refusal(atk(`${full} plus 7 (2d6) poison damage, or 5 (2d4) piercing damage if the swarm is bloodied.`))).toMatch(/alternatives/);
    expect(refusal(atk(`${full}, or 5 (2d4) cold damage if the swarm is bloodied.`))).toMatch(/alternatives/);
    const save = `Each creature in the swarm's space must make a DC 12 Constitution saving throw or take ${full}, or 5 (2d4) piercing damage if the swarm is bloodied.`;
    expect(creatureActionRequest(ctx, { name: 'Cloud', description: save }, ['t']).ok).toBe(false);
    const swarm = atk(`${full}, or 5 (2d4) piercing damage if the swarm is bloodied.`);
    expect(creatureActionRequest(ctx, { name: 'x'.repeat(400), description: swarm }, ['t'])).toMatchObject({ ok: false });
    expect(creatureActionRequest(ctx, { name: 'Bites', description: swarm, spell: 'Cloud of Bites' }, ['t'])).toMatchObject({ ok: false });
  });


  it('versatile with a rider part after it: the plus part stays', () => {
    const built = run(atk('7 (1d8 + 3) bludgeoning damage, or 8 (1d10 + 3) bludgeoning damage if used with two hands, plus 3 (1d6) fire damage.'));
    expect(built).toMatchObject({
      ok: true, notCarried: ['The alternative damage (two hands) is not carried'],
      request: { damage: { expression: '1d8+3+1d6', parts: [{ expression: '1d8+3', type: 'bludgeoning' }, { expression: '1d6', type: 'fire' }] } },
    });
  });

  it('refuses what is not certain: "or" types, damage by place or condition, a second part that is not "plus"', () => {
    expect(refusal(atk('5 (1d6 + 2) lightning or thunder damage.'))).toMatch(/not in a form/);
    expect(refusal(atk('9 (2d6 + 2) piercing damage in melee or 5 (1d6 + 2) piercing damage at range.'))).toMatch(/alternatives/);
    expect(refusal(atk('7 (2d6) piercing damage, or 3 (1d6) piercing damage if the target is in water.'))).toMatch(/alternatives/);
    expect(refusal(atk('5 (1d6 + 2) piercing damage and 4 (1d8) fire damage.'))).toMatch(/alternatives/);
    expect(refusal(atk('5 (1d6 + 2) magical damage.'))).toMatch(/type/);
    expect(refusal(`${atk('5 (1d6) cold damage.')} Ranged Weapon Attack: +4 to hit, range 30 ft. Hit: 3 (1d4) cold damage.`)).toMatch(/several attacks/);
  });

  it('damage after the hit is named, not added', () => {
    const built = run(atk('7 (1d8 + 3) piercing damage. The target takes 5 (2d4) poison damage at the start of each of its turns.'));
    expect(built).toMatchObject({ ok: true, notCarried: ['Further dice in the text (damage after the hit, healing) are not carried'], request: { damage: { expression: '1d8+3' } } });
  });

  it('a save: half, none, a plus part, and a save with no damage', () => {
    const half = 'Each creature in that area must make a DC 15 Dexterity saving throw, taking 22 (5d8) fire damage plus 7 (2d6) cold damage on a failed save, or half as much damage on a successful one.';
    expect(run(half)).toMatchObject({ ok: true, request: { ability: 'dex', dc: 15, onSuccess: 'half', damage: { expression: '5d8+2d6', parts: [{ expression: '5d8', type: 'fire' }, { expression: '2d6', type: 'cold' }] } } });
    expect(run('Each creature within 10 feet must succeed on a DC 14 Strength saving throw or take 15 (2d6 + 8) bludgeoning damage and be knocked prone.')).toMatchObject({ ok: true, request: { onSuccess: 'none', damage: { expression: '2d6+8' } } });
    expect(run('The creature must succeed on a DC 12 Wisdom saving throw or take the same damage and be frightened.')).toMatchObject({ ok: true, notCarried: expect.arrayContaining(['The damage the text names is not carried']) });
  });

  it('a save the text says twice, or in other words, is refused: several saves, several breaths, per-turn damage, another half', () => {
    expect(refusal('The dragon uses one of the following breath weapons. Fire Breath. Each creature must make a DC 15 Dexterity saving throw, taking 22 (5d8) fire damage on a failed save, or half as much damage on a successful one. Cold Breath. Each creature must make a DC 15 Constitution saving throw, taking 22 (5d8) cold damage on a failed save, or half as much damage on a successful one.')).toMatch(/several saving throws/);
    expect(refusal('A creature must make a DC 15 Strength saving throw. On a failure, the target takes 13 (2d8 + 4) bludgeoning damage and is grappled. At the start of each of its turns it takes 13 (2d8 + 4) bludgeoning damage.')).toMatch(/outside|not in a plain/);
    expect(refusal('Whenever it enters a space, a creature there must make a DC 12 Dexterity saving throw, taking 10 (3d6) acid damage on a failed save, or half as much damage on a successful one.')).toMatch(/plain form/);
    expect(refusal('A creature must make a DC 14 Dexterity saving throw, taking 10 (3d6) acid damage on a failed save, or half the acid damage on a successful one.')).toMatch(/plain form|words/);
    expect(refusal('A creature must make a DC 14 Constitution saving throw, taking 10 (3d6) acid damage on a failed save. It takes half the damage on a success.')).toMatch(/plain form|words/);
    expect(refusal('A creature must succeed on a DC 13 Strength or Dexterity saving throw or fall.')).toMatch(/not in the form/);
    expect(refusal('If a rock is hurled at it, the creature can, with a successful DC 10 Dexterity saving throw, catch the missile.')).toMatch(/not one the targets roll/);
    expect(refusal('A creature must make a DC 14 Dexterity saving throw, taking 10 (3d6) acid damage or 7 (2d6) fire damage on a failed save.')).toMatch(/plain form/);
  });
});

// ---- A spell, against the Spells tab's cast ----

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const wizard = (features: string[]) => ({
  level: 10, proficiencyBonus: 4, class: 'Wizard', classes: [{ name: 'Wizard', level: 10 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(20), wisdom: stat(10), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
  spellcasting: { ability: 'Intelligence', slots: { 3: { total: 3, expended: 0 }, 4: { total: 3, expended: 0 } }, spells: [{ name: 'Fireball', level: 3, prepared: true, librarySpellId: 'f' }] },
}) as unknown as FifthEditionCharacterData;
const FIREBALL: SpellSummary = { id: 'f', name: 'Fireball', level: 3, school: 'Evocation', classes: ['Sorcerer', 'Wizard'], damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity' } as SpellSummary;

describe('spellRequests', () => {
  it('Fireball at the 4th slot with Empowered Evocation: the damage the Spells tab casts, one save for every target', () => {
    linkedSpell = FIREBALL;
    const data = wizard(['Empowered Evocation']);
    const cast = vi.fn();
    const live = { cast, slotsOnCast: 'manual', concentrationMode: 'manual' } as unknown as SheetLive;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SpellsSheet spellcasting={(data as unknown as { spellcasting: never }).spellcasting} character={data as never} campaignId="c" live={live} />
      </QueryClientProvider>,
    );
    openSpells();
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    fireEvent.click(document.querySelector('[data-cast-row="4"]') as HTMLElement);
    const sent = cast.mock.calls[0][0].damage as { expression: string; damageParts: Array<{ expression: string; type: string }> };

    const built = spellRequests(ctx, { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 4, characterLevel: 10, sheet: data, mods: sheetModifiers(data), attackBonus: 0, targets: ['a', 'b', 'c'] });
    expect(built).toEqual({
      ok: true, notCarried: [],
      requests: [{
        kind: 'save', mapId: 'map-1', actorTokenId: 'tok-pc', targetTokenIds: ['a', 'b', 'c'], ability: 'dex',
        damage: { expression: sent.expression, parts: sent.damageParts, terms: [expect.objectContaining({ label: 'Empowered Evocation', amount: 5 })] }, spell: { id: 'f', name: 'Fireball', slotLevel: 4 },
      }],
    });
    expect(sent.expression).toBe('9d6+5');
  });

  it('a save with an area and no creature named: the server adds the creatures in it', () => {
    const area = { shape: 'sphere' as const, anchorX: 300, anchorY: 450, sizeFt: 20 };
    const input: SpellCastInput = { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 3, characterLevel: 10, mods: [], attackBonus: 0, targets: [], area };
    expect(spellRequests(ctx, input)).toMatchObject({ ok: true, requests: [{ kind: 'save', targetTokenIds: [], area }] });
    expect(spellRequests(ctx, { ...input, area: undefined })).toEqual({ ok: false, reason: 'Pick a target first' });
  });

  it('sends damage a feature adds as a typed part of its own, and dice it counts at their highest as that number', () => {
    const own = (mod: object) => ({ source: { kind: 'feature', name: 'Test Surge' }, modifier: { kind: 'spellMod', mod } }) as never;
    const mods = [own({ do: 'damage', amount: 3, as: 'force' }), own({ do: 'maximize', on: 'damage', types: ['fire'] })];
    expect(spellRequests(ctx, { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 3, characterLevel: 10, mods, attackBonus: 0, targets: ['a'] })).toMatchObject({ ok: true, requests: [{ damage: {
      expression: '48+3', parts: [{ expression: '48', type: 'fire' }, { expression: '3', type: 'force' }], terms: [{ label: 'Test Surge', amount: 48 }, { label: 'Test Surge', amount: 3 }],
    } }] });
  });

  it('a player\'s save carries no DC; the GM\'s may', () => {
    const input: SpellCastInput = { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 3, characterLevel: 10, mods: [], attackBonus: 0, targets: ['a'], dc: 15 };
    expect(spellRequests(ctx, input)).toMatchObject({ requests: [expect.not.objectContaining({ dc: 15 })] });
    expect(spellRequests(gm, input)).toMatchObject({ requests: [expect.objectContaining({ dc: 15 })] });
    expect(spellRequests(ctx, { ...input, innate: true })).toMatchObject({ ok: false });
  });

  const scorching: SpellSummary = { id: 'sr', name: 'Scorching Ray', level: 2, school: 'Evocation', attackType: 'ranged', damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1 } as SpellSummary;
  const ray = (over: Partial<SpellCastInput> = {}): SpellCastInput => ({ spell: { name: 'Scorching Ray', level: 2 }, linked: scorching, slotLevel: 2, characterLevel: 5, mods: [], attackBonus: 7, targets: ['a', 'a', 'b'], ...over });

  it('Scorching Ray: one attack per ray, each with its own cover and mode; one more ray per slot above', () => {
    const built = spellRequests(ctx, ray({ situations: { a: { cover: 'half' }, b: { mode: 'disadvantage' } } }));
    expect(built.ok && built.requests.map((r) => r.kind === 'attack' && [r.targetTokenId, r.roll.expression, r.cover, r.damage?.expression, r.spell?.slotLevel])).toEqual([
      ['a', '1d20+7', 'half', '2d6', 2], ['a', '1d20+7', 'half', '2d6', 2], ['b', '2d20kl1+7', undefined, '2d6', 2],
    ]);
    expect(built.ok && built.requests.some((r) => 'groupId' in r)).toBe(false);
    expect(spellRequests(ctx, ray({ targets: ['a', 'a', 'b'], slotLevel: 3 }))).toEqual({ ok: false, reason: 'Name a target for each of the 4 attacks' });
    expect(spellRequests(ctx, ray({ targets: ['a', 'a', 'b', 'b'], slotLevel: 3 })).ok).toBe(true);
  });

  it('what a feature adds once a cast rides on the first ray alone, anything else on each', () => {
    const own = (once?: true) => ({ source: { kind: 'feature' as const, name: 'Test Spark' }, effectName: 'Test Spark', modifier: { kind: 'spellMod' as const, mod: { do: 'damage' as const, dice: { count: 1, sides: 8 as const }, ...(once && { once }) } } });
    const dice = (once?: true) => { const built = spellRequests(ctx, ray({ mods: [own(once)] })); return built.ok && built.requests.map((r) => r.kind === 'attack' && r.damage?.expression); };
    expect(dice(true)).toEqual(['2d6+1d8', '2d6', '2d6']);
    expect(dice()).toEqual(['2d6+1d8', '2d6+1d8', '2d6+1d8']);
  });

  it('a feature that counts dice at their highest leaves an attack its dice, which a critical hit doubles on the server', () => {
    const most = { source: { kind: 'feature' as const, name: 'Test Fury' }, effectName: 'Test Fury', modifier: { kind: 'spellMod' as const, mod: { do: 'maximize' as const, on: 'damage' as const, types: ['fire' as const] } } };
    const attack = spellRequests(ctx, ray({ mods: [most] }));
    expect(attack.ok && attack.requests[0]).toMatchObject({ damage: { expression: '2d6' } });
    const save = spellRequests(ctx, { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 3, characterLevel: 10, mods: [most], attackBonus: 0, targets: ['a'] });
    expect(save.ok && save.requests[0]).toMatchObject({ damage: { expression: '48' } });
  });

  it('a cantrip sends no slot level, and its dice grow with the character', () => {
    const bolt: SpellSummary = { id: 'fb', name: 'Fire Bolt', level: 0, school: 'Evocation', attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10' } as SpellSummary;
    const built = spellRequests(ctx, { spell: { name: 'Fire Bolt', level: 0 }, linked: bolt, slotLevel: null, characterLevel: 11, mods: [], attackBonus: 7, targets: ['a'] });
    expect(built.ok && built.requests[0]).toMatchObject({ damage: { expression: '3d10', parts: [{ expression: '3d10', type: 'fire' }] }, spell: { id: 'fb', name: 'Fire Bolt' } });
    expect(built.ok && (built.requests[0] as { spell: object }).spell).not.toHaveProperty('slotLevel');
  });

  it('Flame Strike, Ice Storm and Meteor Swarm add their entries up in one save; a higher slot says what is missing', () => {
    const row = (name: string, level: number, damage: string, higherLevel?: string) => ({ id: name, name, level, school: 'Evocation', saveAbility: 'dexterity', damage, ...(higherLevel && { higherLevel }) } as SpellSummary);
    const cast = (name: string, level: number, damage: string, slotLevel = level, higherLevel?: string) => spellRequests(ctx, { spell: { name, level }, linked: row(name, level, damage, higherLevel), slotLevel, characterLevel: 17, mods: [], attackBonus: 0, targets: ['a'] });
    const strike = cast('Flame Strike', 5, '4d6 fire; 4d6 radiant');
    expect(strike).toMatchObject({ ok: true, notCarried: [], requests: [{ kind: 'save', damage: { expression: '4d6+4d6', parts: [{ expression: '4d6', type: 'fire' }, { expression: '4d6', type: 'radiant' }] } }] });
    expect(cast('Ice Storm', 4, '2d8 bludgeoning; 4d6 cold')).toMatchObject({ ok: true, requests: [{ damage: { parts: [{ type: 'bludgeoning' }, { type: 'cold' }] } }] });
    expect(cast('Meteor Swarm', 9, '20d6 fire; 20d6 bludgeoning')).toMatchObject({ ok: true, requests: [{ damage: { expression: '20d6+20d6' } }] });
    expect(cast('Flame Strike', 5, '4d6 fire; 4d6 radiant', 6)).toMatchObject({ ok: true, notCarried: ['The dice a higher slot adds are not in the library row and not added'] });
  });

  it('Flame Strike and Ice Storm at a higher slot: the dice their library row reads from "At Higher Levels" go on the part that grows', () => {
    // The rows as the SRD seed stores them: services/spellMechanics.ts reads "increases by 1d6 for each slot level above 5th" as 1d6.
    const row = (name: string, level: number, damage: string, higherLevel: string) => ({ id: name, name, level, school: 'Evocation', saveAbility: 'dexterity', damage, higherLevel } as SpellSummary);
    const cast = (linked: SpellSummary, slotLevel: number) => spellRequests(ctx, { spell: { name: linked.name, level: linked.level }, linked, slotLevel, characterLevel: 17, mods: [], attackBonus: 0, targets: ['a'] });
    const strike = row('Flame Strike', 5, '4d6 fire; 4d6 radiant', '1d6');
    expect(cast(strike, 7)).toEqual({ ok: true, notCarried: [], requests: [expect.objectContaining({ damage: { expression: '6d6+4d6', parts: [{ expression: '6d6', type: 'fire' }, { expression: '4d6', type: 'radiant' }] }, spell: { id: 'Flame Strike', name: 'Flame Strike', slotLevel: 7 } })] });
    const storm = row('Ice Storm', 4, '2d8 bludgeoning; 4d6 cold', '1d8');
    expect(cast(storm, 6)).toEqual({ ok: true, notCarried: [], requests: [expect.objectContaining({ damage: { expression: '4d8+4d6', parts: [{ expression: '4d8', type: 'bludgeoning' }, { expression: '4d6', type: 'cold' }] } })] });
    // A row whose entries stand in another order would grow the wrong part (the cold): refused rather than guessed.
    expect(cast(row('Ice Storm', 4, '4d6 cold; 2d8 bludgeoning', '1d8'), 6)).toEqual({ ok: false, reason: 'The dice a higher slot adds would go on the wrong damage entry' });
    expect(cast(row('Ice Storm', 4, '4d6 cold; 2d8 bludgeoning', '1d8'), 4)).toMatchObject({ ok: true, notCarried: [] });
  });

  it('a row\'s own flags say that entries add up and which of them a higher slot grows', () => {
    const linked = (extra: Partial<SpellSummary>) => ({ id: 'tb', name: 'Twin Blast', level: 2, school: 'Evocation', saveAbility: 'dexterity', damage: '2d8 fire; 4d6 cold', higherLevel: '1d8', ...extra } as SpellSummary);
    const cast = (row: SpellSummary) => spellRequests(ctx, { spell: { name: row.name, level: 2 }, linked: row, slotLevel: 3, characterLevel: 9, mods: [], attackBonus: 0, targets: ['a'] });
    expect(cast(linked({ damageAddsUp: true, scaledDamage: 'cold' }))).toMatchObject({ ok: true, notCarried: [], requests: [{ damage: { expression: '2d8+4d6+1d8' } }] });
    expect(cast(linked({ name: 'Flame Strike', damageAddsUp: false }))).toMatchObject({ ok: false, reason: expect.stringMatching(/several damage entries/) });
  });

  it('Eldritch Blast: one beam, and the request says so from level 5', () => {
    const blast: SpellSummary = { id: 'eb', name: 'Eldritch Blast', level: 0, school: 'Evocation', attackType: 'ranged', damage: '1d10 force' } as SpellSummary;
    const at = (characterLevel: number) => spellRequests(ctx, { spell: { name: 'Eldritch Blast', level: 0 }, linked: blast, slotLevel: null, characterLevel, mods: [], attackBonus: 7, targets: ['a'] });
    expect(at(4)).toMatchObject({ ok: true, notCarried: [] });
    expect(at(5)).toMatchObject({ ok: true, notCarried: ['Eldritch Blast: the row has no beam count, one beam is requested (two from level 5, three from 11, four from 17)'] });
  });

  it('casting options go with every request', () => {
    const casting = { metamagic: ['Empowered Spell' as const] };
    const built = spellRequests(ctx, ray({ casting }));
    expect(built.ok && built.requests.every((r) => r.casting === casting)).toBe(true);
  });

  it('what a request cannot say is a reason, not a guess', () => {
    const base: SpellCastInput = { spell: { name: 'x', level: 2 }, linked: null, slotLevel: 2, characterLevel: 5, mods: [], attackBonus: 5, targets: ['a'] };
    const reason = (name: string, linked: Partial<SpellSummary> | null) => {
      const built = spellRequests(ctx, { ...base, spell: { name, level: 2 }, linked: linked && ({ id: 'x', name, level: 2, ...linked } as SpellSummary) });
      return built.ok ? null : built.reason;
    };
    expect(reason('Blindness/Deafness', { saveAbility: 'constitution' })).toMatch(/several effects/);
    expect(reason('Magic Missile', { damage: '1d4+1 force', projectiles: 3 })).toMatch(/each of the 3 darts/);
    expect(reason('Magic Missile', { projectiles: 3 })).toMatch(/no damage for a dart/);
    expect(reason('Acid Arrow', { attackType: 'ranged', damage: '4d4 acid', delayedDamage: '2d4 acid', missEffect: 'half' })).toMatch(/missed/);
    expect(reason('Acid Arrow', { attackType: 'ranged', damage: '4d4 acid', delayedDamage: '2d4 acid' })).toMatch(/next turn/);
    expect(reason('Sleep', { saveAbility: null, hpPool: '5d8' })).toMatch(/pool/);
    expect(reason('Chromatic Orb', { attackType: 'ranged', damage: '3d8 acid; 3d8 cold' })).toMatch(/several damage entries/);
    expect(reason('Prismatic Spray', { saveAbility: 'dexterity', damage: '10d6 fire; 10d6 cold' })).toMatch(/several damage entries/);
    expect(reason('Bless', {})).toMatch(/no attack/);
    expect(reason('Fireball', null)).toMatch(/no library row/);
    expect(spellRequests(ctx, { ...base, linked: { ...FIREBALL, saveAbility: 'dexterity' }, targets: [] })).toEqual({ ok: false, reason: 'Pick a target first' });
  });
});

// ---- The requests the server's schema is tested with ----

describe('the stored requests', () => {
  const club = { name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5, properties: ['versatile (1d10)'], ability: 'str' as const };
  const built: Record<string, unknown> = {};
  const keep = (name: string, b: { ok: boolean; request?: CombatRequest; requests?: CombatRequest[] }) => {
    if (!b.ok) throw new Error(name);
    built[name] = b.requests ?? b.request;
  };
  keep('weaponAttack', weaponAttackRequest(ctx, 'tok-orc', club, { situation: { mode: 'advantage', cover: 'half' }, item: { rarity: 'uncommon' } }));
  keep('weaponAttackSecret', weaponAttackRequest({ ...ctx, secret: true }, 'tok-orc', club));
  keep('weaponAttackCrit', weaponAttackRequest(ctx, 'tok-orc', club, { situation: { autoCrit: true, knockOut: true } }));
  keep('creatureBite', creatureActionRequest(gm, { name: 'Bite', description: 'Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage plus 3 (1d6) fire damage.' }, ['tok-pc']));
  keep('weaponAttackTwoHanded', weaponAttackRequest(ctx, 'tok-orc', { name: 'Greatsword', attackBonus: 6, damageRoll: '2d6+3', damageType: 'slashing', range: 5, properties: ['heavy', 'two-handed'], ability: 'str', hands: 2 }));
  keep('weaponAttackOpportunity', weaponAttackRequest(ctx, 'tok-orc', club, { reaction: true }));
  keep('creatureFlatBite', creatureActionRequest(gm, { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage.' }, ['tok-pc']));
  keep('creatureBreath', creatureActionRequest(gm, { name: 'Fire Breath', description: 'Each creature must make a DC 17 Dexterity saving throw, taking 56 (16d6) fire damage on a failed save, or half as much damage on a successful one.' }, ['tok-pc', 'tok-orc']));
  keep('spellSave', spellRequests(ctx, { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 4, characterLevel: 10, mods: [], attackBonus: 0, targets: ['tok-orc', 'tok-goblin'], casting: { metamagic: ['Heightened Spell'], heightened: 'tok-orc' } }));
  keep('spellSaveTwoParts', spellRequests(ctx, { spell: { name: 'Flame Strike', level: 5 }, linked: { id: 'fs', name: 'Flame Strike', level: 5, school: 'Evocation', saveAbility: 'dexterity', damage: '4d6 fire; 4d6 radiant' } as SpellSummary, slotLevel: 5, characterLevel: 10, mods: [], attackBonus: 0, targets: ['tok-orc'] }));
  keep('spellSaveArea', spellRequests(ctx, { spell: { name: 'Fireball', level: 3 }, linked: FIREBALL, slotLevel: 3, characterLevel: 10, mods: [], attackBonus: 0, targets: ['tok-goblin'], area: { shape: 'sphere', anchorX: 300, anchorY: 450, sizeFt: 20 } }));
  keep('spellRays', spellRequests(ctx, {
    spell: { name: 'Scorching Ray', level: 2 }, linked: { id: 'sr', name: 'Scorching Ray', level: 2, school: 'Evocation', attackType: 'ranged', damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1 } as SpellSummary,
    slotLevel: 2, characterLevel: 5, mods: [], attackBonus: 7, targets: ['tok-orc', 'tok-orc', 'tok-goblin'], situations: { 'tok-goblin': { cover: 'threeQuarters' } },
  }));

  it('are the ones the builders build now (UPDATE_COMBAT_FIXTURES=1 rewrites the file)', () => {
    if (process.env.UPDATE_COMBAT_FIXTURES) {
      writeFileSync(resolve(process.cwd(), 'src/utils/__tests__/fixtures/combatRequests.json'), `${JSON.stringify(built, null, 2)}\n`);
    }
    expect(fixtures).toEqual(JSON.parse(JSON.stringify(built)));
  });
});

describe('a creature with magic weapons', () => {
  const weapon = { name: 'Fork', description: 'Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 15 (2d10 + 4) piercing damage.' };
  const traits = (magicWeapons?: boolean) => {
    const built = creatureActionRequest({ ...gm, ...(magicWeapons && { magicWeapons }) }, weapon, ['tok-pc']);
    return built.ok && built.request.kind === 'attack' ? built.request.traits : 'refused';
  };

  it('hits as magical, and only where its stat block says so', () => {
    expect(traits(true)).toEqual({ magical: true });
    expect(traits()).toBeUndefined();
  });
});
