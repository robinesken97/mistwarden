import { npcStatValue, npcWalkSpeed } from '../effects/npcStat';
import type { SourcedModifier } from '../effects/evaluate';

const bless: SourcedModifier = { source: { kind: 'spell', name: 'Shield of Faith' }, effectName: 'Shield of Faith', modifier: { kind: 'bonus', target: 'ac', amount: 2 } };
const protection: SourcedModifier = { source: { kind: 'item', name: 'Ring of Protection' }, effectName: 'Ring of Protection', modifier: { kind: 'bonus', target: 'save.all', amount: 1 } };
const haste: SourcedModifier = { source: { kind: 'spell', name: 'Haste' }, effectName: 'Haste', modifier: { kind: 'bonus', target: 'speed.walk', amount: 30 } };
const goblin = { ac: 15, speed: '30 ft.', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, savingThrows: { wis: 3 } };

describe('npcStatValue', () => {
  it('adds the bonuses to the stored Armor Class, each a term named after its source', () => {
    expect(npcStatValue(goblin, 'ac', [bless])).toEqual({ value: 17, terms: [expect.objectContaining({ label: 'Stat block', amount: 15 }), expect.objectContaining({ label: 'Shield of Faith', amount: 2 })] });
  });

  it('takes a listed save as stored and derives one that is not listed from the score', () => {
    expect(npcStatValue(goblin, 'save.wis', [protection])?.value).toBe(4);
    expect(npcStatValue(goblin, 'save.dex', [protection])?.value).toBe(3);
    expect(npcStatValue(goblin, 'save.dex', [])).toEqual({ value: 2, terms: [{ label: 'Stat block', amount: 2 }] });
  });

  it('reads the walking speed out of the speed text', () => {
    expect(npcStatValue(goblin, 'speed', [haste])?.value).toBe(60);
    expect(npcWalkSpeed('30 ft., fly 60 ft.')).toBe(30);
    expect(npcWalkSpeed('walk 40 ft., swim 40 ft.')).toBe(40);
    expect(npcWalkSpeed('fly 60 ft.')).toBeNull();
    expect(npcWalkSpeed(undefined)).toBeNull();
  });

  it('gives null where the stat block has no number, never 0', () => {
    expect(npcStatValue({}, 'ac', [bless])).toBeNull();
    expect(npcStatValue(null, 'save.str', [])).toBeNull();
    expect(npcStatValue({ ac: 'high' }, 'ac', [])).toBeNull();
  });
});
