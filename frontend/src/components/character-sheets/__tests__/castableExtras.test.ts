// Added for Mistwarden on 2026-12-25.
/** The spells offered to cast on a weapon attack (Divine Favor), for a character of several classes: each by its own class's way of having spells. */
import { expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { castableExtras } from '../fifth-edition/components/attackParts';

const offered = (spell: { name: string; class?: string; prepared?: boolean }, classes = [{ name: 'Paladin', level: 3 }, { name: 'Ranger', level: 5 }]) => castableExtras({
  level: 8, proficiencyBonus: 3, stats: {}, classes, spellcasting: { spells: [{ level: 1, prepared: false, ...spell }] },
} as unknown as FifthEditionCharacterData, []).map((x) => x.name);

it("offers a ranger's known spell beside paladin levels, and a paladin's only once it is prepared", () => {
  expect(offered({ name: "Hunter's Mark", class: 'Ranger' })).toEqual(["Hunter's Mark"]);
  expect(offered({ name: 'Divine Favor', class: 'Paladin' })).toEqual([]);
  expect(offered({ name: 'Divine Favor', class: 'Paladin', prepared: true })).toEqual(['Divine Favor']);
});

it('does not offer an unprepared spell of a paladin beside a class that casts nothing, also where its row names no class', () => {
  const classes = [{ name: 'Paladin', level: 5 }, { name: 'Fighter', level: 2 }];
  expect(offered({ name: 'Divine Favor' }, classes)).toEqual([]);
  expect(offered({ name: 'Divine Favor', prepared: true }, classes)).toEqual(['Divine Favor']);
});
