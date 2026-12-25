// Added for Mistwarden on 2026-12-25.
import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import StatBlockEditor from '../StatBlockEditor';
import { readChecks, withDistance, writeChecks } from '../checks';
import type { NpcStatBlock } from '@/types';

afterEach(cleanup);

// Three SRD 5.1 blocks, shortened, with fields the editor has no box for (armorDescription, legendaryDescription).
const dragon: NpcStatBlock = {
  gameSystem: 'FIFTH_EDITION', ac: 19, armorDescription: 'natural armor', hpMax: 195, hitDice: '17d12 + 85', speed: '40 ft., fly 80 ft., swim 40 ft.',
  abilities: { str: 23, dex: 14, con: 21, int: 14, wis: 13, cha: 17 }, savingThrows: { dex: 7, con: 10 }, skills: { perception: 11 },
  damageImmunities: 'acid', senses: 'blindsight 60 ft., darkvision 120 ft., passive Perception 21', languages: 'Common, Draconic', challengeRating: '14', xp: 11500,
  traits: [{ name: 'Amphibious', description: 'The dragon can breathe air and water.' }],
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +11 to hit, reach 10 ft. Hit: 17 (2d10 + 6) piercing damage plus 4 (1d8) acid damage.' }],
  legendaryDescription: 'The dragon can take 3 legendary actions.', legendaryActions: [{ name: 'Detect', description: 'The dragon makes a Wisdom (Perception) check.' }],
  lairActions: [{ name: 'Pools of water', description: 'Pools of water surge upward.' }], regionalEffects: [{ name: 'Fog', description: 'Fog surrounds the lair.' }],
  description: 'Lairs in swamps.', notes: 'Flees below 40 hit points.',
} as NpcStatBlock;

const mage: NpcStatBlock = {
  ac: 12, armorDescription: '15 with mage armor', hpMax: 40, hitDice: '9d8', speed: '30 ft.',
  abilities: { str: 9, dex: 14, con: 11, int: 17, wis: 12, cha: 11 }, savingThrows: { int: 6, wis: 4 }, skills: { arcana: 6, history: 6 },
  conditionImmunities: 'charmed', languages: 'any four languages', challengeRating: '6',
  traits: [{ name: 'Spellcasting', description: 'The mage is a 9th-level spellcaster. Cantrips (at will): fire bolt, light. 1st level (4 slots): mage armor, shield.' }],
  actions: [{ name: 'Dagger', description: 'Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft. Hit: 4 (1d4 + 2) piercing damage.' }],
} as NpcStatBlock;

const bandit: NpcStatBlock = {
  ac: 12, speed: '30 ft.', abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, senses: 'passive Perception 10', languages: 'any one language',
  actions: [{ name: 'Scimitar', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft. Hit: 4 (1d6 + 1) slashing damage.' }],
} as NpcStatBlock;

/** The editor over its own state, as a host holds it; `last` is what the host would save. */
function host(start: NpcStatBlock) {
  const saved: { last: NpcStatBlock | null } = { last: null };
  function Host() {
    const [block, setBlock] = useState(start);
    return <StatBlockEditor statBlock={block} onChange={(next) => { saved.last = next; setBlock(next); }} />;
  }
  render(<Host />);
  return saved;
}

const section = (name: string) => userEvent.click(screen.getByRole('radio', { name }));

describe('StatBlockEditor keeps what it is given', () => {
  it.each([['lair and legendary actions', dragon], ['a spellcaster', mage], ['a plain block', bandit]])(
    'changes nothing by being read and only the field typed (%s)',
    async (_, block) => {
      const saved = host(block);
      for (const name of ['Skills', 'Actions', 'Details', 'Stats']) {
        await section(name);
        // Every entry opens to its fields without a change.
        if (name === 'Actions') for (const row of screen.getAllByRole('button', { expanded: false })) await userEvent.click(row);
        await userEvent.tab();
      }
      expect(saved.last).toBeNull();
      const ac = screen.getByLabelText('AC');
      await userEvent.clear(ac);
      await userEvent.type(ac, '18');
      expect(saved.last).toEqual({ ...block, ac: 18, gameSystem: 'FIFTH_EDITION' });
    },
  );

  it('adds an entry open and removes it again, leaving the other lists alone', async () => {
    const saved = host(dragon);
    await section('Actions');
    await userEvent.click(screen.getByRole('button', { name: 'Add a reaction' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Tail');
    expect(saved.last?.reactions).toEqual([{ name: 'Tail', description: '' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove reaction' }));
    expect(saved.last).toEqual({ ...dragon, reactions: [] });
  });

  it('checks a damage type beside the stored one and keeps a typed phrase whole', async () => {
    const phrase = 'bludgeoning, piercing, and slashing from nonmagical attacks';
    const saved = host({ ...dragon, damageResistances: phrase });
    await section('Details');
    await userEvent.click(screen.getByRole('combobox', { name: 'Damage resistances' }));
    await userEvent.click(screen.getByRole('option', { name: 'Fire' }));
    expect(saved.last?.damageResistances).toBe(`${phrase}; Fire`);
    await userEvent.click(screen.getByRole('option', { name: 'Fire' }));
    expect(saved.last?.damageResistances).toBe(phrase);
  });

  it('rewrites one sense’s distance only', async () => {
    const saved = host(dragon);
    const distance = screen.getByLabelText('Darkvision distance in feet');
    await userEvent.clear(distance);
    await userEvent.type(distance, '90');
    expect(saved.last?.senses).toBe('blindsight 60 ft., darkvision 90 ft., passive Perception 21');
  });
});

describe('checks', () => {
  it('reads words apart and leaves a phrase whole', () => {
    expect(readChecks('fire, cold; piercing from nonmagical attacks')).toEqual(['fire', 'cold', 'piercing from nonmagical attacks']);
    expect(writeChecks(['fire', 'piercing from nonmagical attacks'])).toBe('fire; piercing from nonmagical attacks');
    expect(writeChecks([])).toBeUndefined();
  });

  it('sets, changes and empties a distance', () => {
    expect(withDistance('darkvision', '60')).toBe('darkvision 60 ft.');
    expect(withDistance('blindsight 10 ft. (blind beyond this radius)', '30')).toBe('blindsight 30 ft. (blind beyond this radius)');
    expect(withDistance('darkvision 60 ft.', '')).toBe('darkvision');
  });
});
