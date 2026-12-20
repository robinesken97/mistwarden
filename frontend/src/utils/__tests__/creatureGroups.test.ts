import { describe, expect, it } from 'vitest';
import { groupCreatures } from '../creatureGroups';

type C = { name: string; type?: string | null; disposition?: string | null };
const read = (c: C) => c;

describe('groupCreatures', () => {
  it('orders Party, Friendly, Indifferent, Hostile and names them as the rules do', () => {
    const groups = groupCreatures<C>([
      { name: 'Ogre', type: 'npc', disposition: 'hostile' },
      { name: 'Mule', type: 'npc', disposition: 'friendly' },
      { name: 'Aria', type: 'player', disposition: 'friendly' },
      { name: 'Wisp', type: 'npc', disposition: 'neutral' },
    ], read);
    expect(groups.map((g) => g.label)).toEqual(['Party', 'Friendly', 'Indifferent', 'Hostile']);
    expect(groups.map((g) => g.items.map((i) => i.name))).toEqual([['Aria'], ['Mule'], ['Wisp'], ['Ogre']]);
  });

  it('puts a player character in the party whatever its disposition says', () => {
    const [party, ...rest] = groupCreatures<C>([{ name: 'Borin', type: 'player', disposition: 'hostile' }, { name: 'Cat', type: 'npc', disposition: 'friendly' }], read);
    expect(party.key).toBe('party');
    expect(party.items).toHaveLength(1);
    expect(rest.map((g) => g.key)).toEqual(['friendly']);
  });

  it('sorts by name with numbers as numbers, inside each group', () => {
    const [group] = groupCreatures<C>(['Wolf 10', 'wolf 2', 'Wolf 1', 'Bear'].map((name) => ({ name, type: 'npc', disposition: 'hostile' })), read);
    expect(group.items.map((i) => i.name)).toEqual(['Bear', 'Wolf 1', 'wolf 2', 'Wolf 10']);
  });

  it('leaves an empty group out', () => {
    const groups = groupCreatures<C>([{ name: 'Ogre', type: 'npc', disposition: 'hostile' }, { name: 'Troll', type: 'npc', disposition: 'hostile' }], read);
    expect(groups.map((g) => g.key)).toEqual(['hostile']);
    expect(groupCreatures<C>([], read)).toEqual([]);
  });

  it('gives an object a group of its own, last, and files a creature with no disposition as Indifferent', () => {
    const groups = groupCreatures<C>([{ name: 'Crate', type: 'object', disposition: null }, { name: 'Stranger', type: 'npc' }, { name: 'Ogre', type: 'npc', disposition: 'hostile' }], read);
    expect(groups.map((g) => g.label)).toEqual(['Indifferent', 'Hostile', 'Objects']);
    expect(groups[0].items.map((i) => i.name)).toEqual(['Stranger']);
    expect(groups[2].items.map((i) => i.name)).toEqual(['Crate']);
  });

  it('keeps every item once and does not change the input', () => {
    const input: C[] = [{ name: 'B', type: 'npc', disposition: 'hostile' }, { name: 'A', type: 'player' }];
    const copy = [...input];
    const total = groupCreatures(input, read).reduce((n, g) => n + g.items.length, 0);
    expect(total).toBe(2);
    expect(input).toEqual(copy);
  });
});
