// Added for Mistwarden on 2026-12-25.
/** What the DM is offered of a summoning cast: the server's choices in its order, its library rows, and the log's line of the cast. */
import { describe, it, expect } from 'vitest';
import type { CreatureTemplate } from '@/types';
import { castText } from '../sheetMechanics';
import { creaturesFor, saidSummon, summonOptions, summonSpell, SUMMON_SPELLS } from '../summoning';

const row = (name: string, challengeRating: string | null, creatureType: string | null, statBlock: object = {}) => ({ id: name, name, challengeRating, creatureType, statBlock }) as unknown as CreatureTemplate;

describe('the choices of a cast', () => {
  it('every spell has some from its own level on, and none below', () => {
    for (const { name, level } of SUMMON_SPELLS) {
      expect(summonOptions(name, level).length).toBeGreaterThan(0);
      expect(summonOptions(name, level - 1)).toEqual([]);
    }
  });

  it('keeps the server\'s order, since option is a place in the list', () => {
    expect(summonOptions('Conjure Animals', 5).map((o) => o.count)).toEqual([2, 4, 8, 16]);
    expect(summonOptions('Animate Dead', 4)).toEqual([{ count: 3, forms: ['skeleton', 'zombie'] }]);
    expect(summonOptions('Create Undead', 8).map((o) => o.forms)).toEqual([['ghoul'], ['ghast', 'wight']]);
    expect(summonOptions('Fireball', 3)).toEqual([]);
  });

  it('takes creatures by type and rating as the server reads them, the strongest first, and one of two alike', () => {
    const library = [
      row('Wolf', '1/4', 'Medium beast'), row('Brown Bear', '1', 'Large beast'), row('Sprite', '1/4', 'Tiny fey'), row('Odd Beast', null, 'Medium beast'),
      row('Rat', '0', 'Tiny beast'), row('Black Bear', null, null, { creatureType: 'Medium beast', challengeRating: '1/2' }), { ...row('Wolf', '1/4', 'Medium beast'), id: 'wolf-2' },
    ];
    expect(creaturesFor(summonSpell('Conjure Animals')!, { count: 4, maxCr: 0.5 }, library).map((c) => c.id)).toEqual(['Black Bear', 'Wolf', 'Rat']);
  });

  it('takes a raising spell\'s forms by their whole name', () => {
    const library = [row('Warhorse Skeleton', '1/2', 'Large undead'), row('Skeleton', '1/4', 'Medium undead'), row('Zombie', '1/4', 'Medium undead')];
    expect(creaturesFor(summonSpell('Animate Dead')!, summonOptions('Animate Dead', 3)[0], library).map((c) => c.name)).toEqual(['Skeleton', 'Zombie']);
  });
});

describe('the log\'s line of a cast', () => {
  it('reads what the sheet says, with the slot and whatever follows it', () => {
    expect(saidSummon(`Maren ${castText('Conjure Animals', { level: 3 })}`)).toEqual({ caster: 'Maren', spell: 'Conjure Animals', slotLevel: 3 });
    expect(saidSummon(`Old Tom ${castText('Create Undead', { level: 8 }, null, ['Subtle Spell'])}`)).toEqual({ caster: 'Old Tom', spell: 'Create Undead', slotLevel: 8 });
  });

  it('is none for another spell, a slot the spell cannot use, or no slot', () => {
    expect(saidSummon('Maren casts Fireball (3rd level)')).toBeNull();
    expect(saidSummon('Maren casts Conjure Fey (3rd level)')).toBeNull();
    expect(saidSummon('Maren casts Conjure Animals')).toBeNull();
    expect(saidSummon('Maren ends concentration on Conjure Animals')).toBeNull();
  });
});
