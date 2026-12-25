import { describe, it, expect } from 'vitest';
import { areaInWords, higherLevelsText, joinComponents, lineCoversHigherLevels, readTargetBase, readTargetScaling, resolveSpellByName, spellAoE, spellRangeKind, spellOnClassList, splitComponents, withFallbackArea, withoutHigherLevels } from '../spells';
import type { SpellArea } from '@/types/spells';
import type { AreaElement } from '@/constants/areaLimits';

const srd = { id: 'srd', name: 'Fireball', source: 'srd', campaignId: null };
const server = { id: 'server', name: 'fireball', source: 'custom', campaignId: null };
const campaign = { id: 'campaign', name: 'FIREBALL ', source: 'custom', campaignId: 'c1' };

describe('resolveSpellByName', () => {
  it('picks the campaign\'s own over the server\'s over the SRD\'s, in any case', () => {
    expect(resolveSpellByName([srd, server, campaign], ' Fireball')?.id).toBe('campaign');
    expect(resolveSpellByName([campaign, server, srd].slice(1), 'fireball')?.id).toBe('server');
    expect(resolveSpellByName([srd], 'FIREBALL')?.id).toBe('srd');
  });

  it('picks an imported spell over the SRD\'s, below the campaign\'s and the server\'s own, the first of two tags', () => {
    const imported = { id: 'imported', name: 'Fireball', source: 'custom:homebrew', campaignId: null };
    const other = { id: 'other', name: 'Fireball', source: 'custom:notes', campaignId: null };
    expect(resolveSpellByName([srd, imported, other], 'fireball')?.id).toBe('imported');
    expect(resolveSpellByName([imported, server], 'fireball')?.id).toBe('server');
    expect(resolveSpellByName([imported, campaign], 'fireball')?.id).toBe('campaign');
  });

  it('takes the area, and the look where it has none, of a spell of its name below it, leaving the rows as they are', () => {
    type Row = { id: string; name: string; source: string; campaignId: null; area: SpellArea | null; element: AreaElement };
    const cone: SpellArea = { shape: 'cone', sizeFt: 30 };
    const plain: Row = { id: 'imported', name: 'Glass Gale', source: 'custom:homebrew', campaignId: null, area: null, element: 'none' };
    const below: Row = { id: 'srd', name: 'glass gale', source: 'srd', campaignId: null, area: cone, element: 'cold' };
    const resolved = resolveSpellByName([plain, below], 'Glass Gale');
    expect(resolved).toMatchObject({ id: 'imported', area: cone, element: 'cold' });
    expect(plain.area).toBeNull();
    // Its own look stays; a spell above lends nothing; one with an area keeps it.
    expect(withFallbackArea<Row>({ ...plain, element: 'force' }, [below])).toMatchObject({ area: cone, element: 'force' });
    expect(withFallbackArea({ ...below, area: null }, [{ ...plain, area: cone }]).area).toBeNull();
    const own: SpellArea = { shape: 'sphere', sizeFt: 10 };
    expect(withFallbackArea({ ...plain, area: own }, [below]).area).toBe(own);
  });

  it('finds nothing for a name no spell has, or none at all', () => {
    expect(resolveSpellByName([srd], 'Fire Bolt')).toBeNull();
    expect(resolveSpellByName([srd], '  ')).toBeNull();
  });
});

describe('spellAoE', () => {
  it('fills the template, look and label from a spell with an area', () => {
    expect(spellAoE({ id: 's', name: 'Lightning Bolt', area: { shape: 'line', sizeFt: 100, widthFt: 5 }, element: 'lightning' }))
      .toEqual({
        config: { shape: 'line', sizeFt: 100, widthFt: 5 }, element: 'lightning', label: 'Lightning Bolt', spellId: 's', difficult: false,
        // Nothing in the summary about its clock, dice or save: the area keeps none of them.
        zone: { rounds: null, damage: null, damageType: null, saveAbility: null },
      });
    expect(spellAoE({ id: 's', name: 'Burning Hands', area: { shape: 'cone', sizeFt: 15 }, element: 'fire' })?.config)
      .toEqual({ shape: 'cone', sizeFt: 15 });
  });

  it('gives nothing for a spell without one', () => {
    expect(spellAoE({ id: 's', name: 'Magic Missile', area: null, element: 'none' })).toBeNull();
  });
  // Decided (backend areaZones.ts, 2026-12-19): a library row with no duration is not read as instantaneous. The area
  // keeps the spell's dice and save and gets no clock: it lasts until the DM ends it, or sets its rounds by hand.
  it('keeps the dice of a spell whose library row names no duration, with no clock', () => {
    for (const duration of [undefined, null, '']) {
      expect(spellAoE({ id: 'ip', name: 'Insect Plague', area: { shape: 'sphere', sizeFt: 20 }, element: 'none', duration, damage: '4d10 piercing', saveAbility: 'constitution' })?.zone)
        .toEqual({ rounds: null, damage: '4d10', damageType: 'piercing', saveAbility: 'con' });
    }
  });
});

describe('areaInWords', () => {
  it('names a radius, a line\'s width and the rest by their shape', () => {
    expect(areaInWords({ shape: 'sphere', sizeFt: 20 })).toBe('20 ft. radius');
    expect(areaInWords({ shape: 'line', sizeFt: 100, widthFt: 5 })).toBe('100 × 5 ft. line');
    expect(areaInWords({ shape: 'cone', sizeFt: 15 })).toBe('15 ft. cone');
  });
});

describe('spellRangeKind', () => {
  it('reads Touch and Self by how the range starts, in any case, and any other range as ranged', () => {
    expect(['Touch', ' touch ', 'Touch (see text)'].map(spellRangeKind)).toEqual(['touch', 'touch', 'touch']);
    expect(['Self', 'Self (15-foot cone)', 'self (30-foot radius)'].map(spellRangeKind)).toEqual(['self', 'self', 'self']);
    expect(['30 feet', 'Sight', 'Unlimited', 'Special', '1 mile'].map(spellRangeKind)).toEqual(['ranged', 'ranged', 'ranged', 'ranged', 'ranged']);
  });

  it('gives a spell with no range no kind', () => {
    expect([null, undefined, '', '  '].map(spellRangeKind)).toEqual([null, null, null, null]);
  });
});

describe('withoutHigherLevels', () => {
  it('cuts the higher-level paragraph, bold or plain, of SRD 5.1 and 5.2', () => {
    expect(withoutHigherLevels('It deals 8d6 fire damage.\n\n**At Higher Levels.** When you cast this spell using a slot of 4th level or higher, 1d6 more.')).toBe('It deals 8d6 fire damage.');
    expect(withoutHigherLevels('A bolt.\n\nUsing a Higher-Level Spell Slot. The damage rises by 1d6.')).toBe('A bolt.');
    expect(withoutHigherLevels('A mote of fire.\n\n_At Higher Levels._ The damage grows at 5th level.')).toBe('A mote of fire.');
    expect(withoutHigherLevels('Cantrip text. Cantrip Upgrade. Grows at 5th level.')).toBe('Cantrip text.');
  });
  it('keeps a description that only says it in passing, or not at all', () => {
    expect(withoutHigherLevels('It works at higher levels too, as it grows.')).toBe('It works at higher levels too, as it grows.');
    expect(withoutHigherLevels('')).toBe('');
  });
});

describe('higherLevelsText', () => {
  it('returns the paragraph after the heading, plain', () => {
    expect(higherLevelsText('It holds.\n\n**At Higher Levels.** When you cast this spell using a slot of 3rd level or higher, you can target one additional humanoid for each slot level above 2nd.'))
      .toBe('When you cast this spell using a slot of 3rd level or higher, you can target one additional humanoid for each slot level above 2nd.');
    expect(higherLevelsText('No heading here.')).toBeNull();
    expect(higherLevelsText(null)).toBeNull();
  });
});

describe('readTargetScaling', () => {
  it('reads one more creature per slot level, and nothing else', () => {
    expect(readTargetScaling('you can target one additional humanoid for each slot level above 2nd')).toEqual({ per: 1, kind: 'humanoid' });
    expect(readTargetScaling('you can target two additional creatures for each slot level above 1st')).toEqual({ per: 2, kind: 'creature' });
    expect(readTargetScaling('the damage increases by 1d6 for each slot level above 3rd')).toBeNull();
  });
});

describe('readTargetBase', () => {
  it('reads the count a spell starts with, and guesses none', () => {
    expect(readTargetBase('You bless up to three creatures of your choice within range.', 'creature')).toBe(3);
    expect(readTargetBase('Choose a humanoid that you can see within range.', 'humanoid')).toBe(1);
    // Acid Splash: the most it may be.
    expect(readTargetBase('Choose one creature within range, or choose two creatures within range that are within 5 feet of each other.', 'creature')).toBe(2);
    expect(readTargetBase('Creatures in a 20-foot cube must save.', 'humanoid')).toBeNull();
  });
});

describe('spellOnClassList', () => {
  it('finds a class on a spell\'s lists, in any case', () => {
    expect(spellOnClassList({ classes: ['Bard', 'Wizard'] }, 'wizard')).toBe(true);
    expect(spellOnClassList({ classes: ['Bard', 'Wizard'] }, ' Bard ')).toBe(true);
    expect(spellOnClassList({ classes: ['Bard', 'Wizard'] }, 'Cleric')).toBe(false);
  });
  it('puts a spell with no list recorded on none', () => {
    expect(spellOnClassList({}, 'Wizard')).toBe(false);
    expect(spellOnClassList({ classes: [] }, 'Wizard')).toBe(false);
  });
});

describe('lineCoversHigherLevels (a sheet line stands in for the paragraph only when it says all of it)', () => {
  const lead = 'When you cast this spell using a spell slot of 4th level or higher, ';
  it('covers a paragraph of one change that names the parsed amount', () => {
    expect(lineCoversHigherLevels(`${lead}the damage increases by 1d6 for each slot level above 3rd.`, '+1d6 fire per level above 3rd', '1d6')).toBe(true);
    expect(lineCoversHigherLevels('The Healing increases by 2d8 for each spell slot level above 1.', '+2d8 healing per level above 1st', '2d8')).toBe(true);
    expect(lineCoversHigherLevels(`${lead}the spell creates one more dart for each slot level above 1st.`, '+1 projectile per level above 1st', 1)).toBe(true);
    expect(lineCoversHigherLevels('The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).', 'Damage grows by 1d10 at levels 5, 11 and 17', '1d10')).toBe(true);
  });
  it('covers a paragraph the line repeats word for word', () => {
    const text = 'The duration grows to 8 hours with a 5th-level slot.';
    expect(lineCoversHigherLevels(text, text, null)).toBe(true);
    expect(lineCoversHigherLevels(`**${text}**`, `At higher levels: ${text}`, null)).toBe(true);
  });
  it('keeps a paragraph that says more than the line', () => {
    // Hold Person: a second sentence the Upcast line does not carry.
    expect(lineCoversHigherLevels(`${lead}you can target one additional humanoid for each slot level above 2nd. The humanoids must be within 30 feet of each other when you target them.`, '+1 target per level above 2nd', 1)).toBe(false);
    // Armor of Agathys: two things grow, the line names one.
    expect(lineCoversHigherLevels(`${lead}both the temporary hit points and the cold damage increase by 5 for each slot level above 1st.`, '+5 cold per level above 1st', '5')).toBe(false);
    // An amount the paragraph does not name, or none at all.
    expect(lineCoversHigherLevels(`${lead}the damage increases by 2d6 for each slot level above 3rd.`, '+1d6 fire per level above 3rd', '1d6')).toBe(false);
    expect(lineCoversHigherLevels(`${lead}the duration is 8 hours.`, 'no extra effect', null)).toBe(false);
  });
});

describe('splitComponents and joinComponents', () => {
  it.each([
    ['V, S, M (a pearl worth at least 100 gp)', 'V, S, M', 'a pearl worth at least 100 gp'],
    ['V, M (a pinch (or two) of salt)', 'V, M', 'a pinch (or two) of salt'],
    ['V, S', 'V, S', ''],
    ['V, S, M', 'V, S, M', ''],
    // Not the material alone: it stays as it is written.
    ['V (sung), S', 'V (sung), S', ''],
    ['S, M (a feather) or a focus', 'S, M (a feather) or a focus', ''],
  ])('reads %s and writes it back', (line, components, material) => {
    expect(splitComponents(line)).toEqual({ components, material });
    expect(joinComponents(components, material)).toBe(line);
  });

  it('gives a material the M it needs, and keeps one typed among the letters', () => {
    expect(joinComponents('V, S', ' a feather ')).toBe('V, S, M (a feather)');
    expect(joinComponents('', 'a feather')).toBe('M (a feather)');
    expect(joinComponents('V, M (salt)', 'a feather')).toBe('V, M (salt, a feather)');
    expect(splitComponents(null)).toEqual({ components: '', material: '' });
  });
});
