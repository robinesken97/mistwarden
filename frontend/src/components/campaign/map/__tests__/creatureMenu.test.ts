// Added for Mistwarden on 2026-12-25.
/** Which of the DM's rare actions apply to a token: by the rule the server answers each by, so none is offered to be refused. */
import { describe, it, expect } from 'vitest';
import { TokenLayer, TokenType, type CombatantEntry, type NpcStatBlock, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { creatureMenuView, type CreatureMenuTable } from '../creatureMenu';

const token = (id: string, extra: Partial<Token> = {}) => ({ id, name: id, type: TokenType.NPC, layer: TokenLayer.TOKEN, characterId: null, ...extra }) as unknown as Token;
const block = (extra: Record<string, unknown>) => ({ abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 }, ...extra }) as unknown as NpcStatBlock;
const trait = (name: string) => ({ name, description: '' });

const dragon = token('dragon', { statBlock: block({ lairActions: [{ name: 'Pools', description: '' }] }) });
const spawn = token('spawn', { statBlock: block({ traits: [trait('Vampire Weaknesses')] }) });
const ogre = token('ogre', { statBlock: block({}) });

const table = (extra: Partial<CreatureMenuTable> = {}, active = true, lairs?: Record<string, object>): CreatureMenuTable => ({
  combat: { active, combatants: [dragon, spawn, ogre].map((t) => ({ tokenId: t.id }) as CombatantEntry), lairs },
  effects: [], selected: [], fifthEdition: true, ...extra,
});

describe('creatureMenuView', () => {
  it('groups the selected creatures the token is one of, objects left out', () => {
    const crate = token('crate', { type: TokenType.OBJECT });
    expect(creatureMenuView(ogre, table({ selected: [ogre, crate, spawn] })).groupIds).toEqual(['ogre', 'spawn']);
    expect(creatureMenuView(ogre, table({ selected: [ogre, crate] })).groupIds).toBeUndefined();
    expect(creatureMenuView(dragon, table({ selected: [ogre, spawn] })).groupIds).toBeUndefined();
  });

  it('knows who is in the order, in every game system', () => {
    for (const fifthEdition of [true, false]) {
      expect(creatureMenuView(ogre, table({ fifthEdition })).inOrder).toBe(true);
      expect(creatureMenuView({ ...ogre, id: 'other' }, table({ fifthEdition })).inOrder).toBe(false);
    }
  });

  it('knows a lair of a creature with lair actions or regional effects, in the order or not, and whether it is marked', () => {
    expect(creatureMenuView(dragon, table()).inLair).toBe(false);
    expect(creatureMenuView(dragon, table({}, true, { dragon: {} })).inLair).toBe(true);
    expect(creatureMenuView(ogre, table()).inLair).toBeUndefined();
    expect(creatureMenuView({ ...dragon, id: 'other' }, table()).inLair).toBe(false);
    expect(creatureMenuView({ ...dragon, id: 'other', creatureState: { lair: true } }, table()).inLair).toBe(true);
    expect(creatureMenuView({ ...ogre, statBlock: block({ regionalEffects: [{ name: 'Fouled water', description: '' }] }) }, table()).inLair).toBe(false);
    expect(creatureMenuView({ ...dragon, characterId: 'c' }, table()).inLair).toBeUndefined();
  });

  it('offers a reckless attack by the trait\'s text, and knows whether it is on', () => {
    const berserker = token('berserker', { statBlock: block({ traits: [{ name: 'Reckless', description: 'At the start of its turn, the berserker can gain advantage on all melee weapon attack rolls during that turn, but attack rolls against it have advantage until the start of its next turn.' }] }) });
    expect(creatureMenuView(berserker, table()).reckless).toEqual({ trait: 'Reckless' });
    const on = { id: 'e1', targetTokenId: 'berserker', pending: false, effect: { name: 'Reckless', source: { kind: 'feature', name: 'Reckless' }, modifiers: [] } } as unknown as EffectView;
    expect(creatureMenuView(berserker, table({ effects: [on] })).reckless).toEqual({ trait: 'Reckless', effectId: 'e1' });
    expect(creatureMenuView(ogre, table()).reckless).toBeUndefined();
  });

  it('lets a creature run out of breath in a running fight, once, and only with a Constitution known', () => {
    const suffocating = { targetTokenId: 'ogre', pending: false, effect: { suffocating: true } } as unknown as EffectView;
    expect(creatureMenuView(ogre, table()).mayRunOutOfBreath).toBe(true);
    expect(creatureMenuView(ogre, table({}, false)).mayRunOutOfBreath).toBe(false);
    expect(creatureMenuView(ogre, table({ effects: [suffocating] })).mayRunOutOfBreath).toBe(false);
    expect(creatureMenuView({ ...ogre, statBlock: null }, table()).mayRunOutOfBreath).toBe(false);
    expect(creatureMenuView({ ...ogre, statBlock: null, characterId: 'c' }, table()).mayRunOutOfBreath).toBe(true);
    expect(creatureMenuView({ ...ogre, id: 'elsewhere' }, table()).mayRunOutOfBreath).toBe(false);
  });

  it('names what does something to the creature, and nothing for the rest', () => {
    expect(creatureMenuView(spawn, table()).weaknesses).toEqual(['sunlight', 'runningWater', 'stake']);
    expect(creatureMenuView(token('drow', { statBlock: block({ traits: [trait('Sunlight Sensitivity')] }) }), table()).weaknesses).toEqual(['sunlight']);
    expect(creatureMenuView(ogre, table()).weaknesses).toEqual([]);
    expect(creatureMenuView({ ...spawn, characterId: 'c' }, table()).weaknesses).toEqual([]);
  });

  it('offers an object nothing, and a table of another system the group roll alone', () => {
    expect(creatureMenuView({ ...dragon, type: TokenType.OBJECT }, table({ selected: [dragon, ogre] }))).toEqual({ inOrder: true });
    expect(creatureMenuView(dragon, table({ fifthEdition: false, selected: [dragon, ogre] }))).toEqual({ groupIds: ['dragon', 'ogre'], inOrder: true });
  });
});
