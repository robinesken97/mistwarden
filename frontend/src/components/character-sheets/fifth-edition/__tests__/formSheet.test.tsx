// Added for Mistwarden on 2026-12-18.
/** A character in a form: the sheet opens on the form's stat block with the values worked out, the character's own sheet one tap beside it. */
import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { formStatBlock, withForm, type SheetForm } from '../sheetForm';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { formView } from '@/utils/rules/transform';
import { ABILITY_KEYS, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { NpcStatBlock } from '@/types';
import type { SheetLive } from '../sheetLive';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
/** SRD 5.1 Brown Bear, with a printed Wisdom save (+3, under the druid's +6) and Constitution save (+5, over the druid's) that the book's has not. */
const BEAR: NpcStatBlock = {
  ac: 11, armorDescription: 'natural armor', hpMax: 34, speed: '40 ft., climb 30 ft.', abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 },
  savingThrows: { wis: 3, con: 5 }, skills: { perception: 3, athletics: 6 }, senses: 'passive Perception 13', creatureType: 'Large beast', challengeRating: '1',
  traits: [{ name: 'Keen Smell', description: 'Advantage on checks that rely on smell.' }],
  actions: [{ name: 'Multiattack', description: 'The bear makes two attacks.' }, { name: 'Bite', description: 'Melee Weapon Attack: +6 to hit.' }],
};
const druid = (): FifthEditionCharacterData => ({
  ...(fifthEditionCharacter().data as unknown as FifthEditionCharacterData),
  characterName: 'Tamsin', level: 5, proficiencyBonus: 3, inventory: [{ name: 'Leather Armor', equipped: true }],
  stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(12), wisdom: score(17), charisma: score(9) },
  // A stored total of an older sheet (bonus, no other bonus) must not leak into the form's numbers.
  savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { proficient: k === 'wisdom', bonus: 1 }])),
  skills: { perception: { proficient: true, bonus: 6 }, nature: { proficient: true, expertise: true, bonus: 7 } },
  hp: { maximum: 31, current: 31, temporary: 5, form: {
    creatureId: 'brown-bear', name: 'Brown Bear', current: 26, maximum: 34, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [],
  } },
} as unknown as FifthEditionCharacterData);
const viewOf = (mind: 'own' | 'form' = 'own', onRevert = vi.fn()): SheetForm => ({
  ...formView(druid(), { name: 'Brown Bear', statBlock: BEAR }, { mind, keepsProficiencies: mind === 'own' }, 3),
  printed: BEAR, keepsProficiencies: mind === 'own', timeLeft: '112 min', onRevert,
  attacks: [{ name: 'Bite', attackBonus: 6, damageRoll: '1d8 + 4', damageType: 'piercing', range: 5 }],
});
const character = (data = druid()) => ({ ...fifthEditionCharacter(), data }) as never;
const block = () => document.querySelector('[data-sheet-stat-block]') as HTMLElement;

describe('the values of the form', () => {
  it('lists the druid\'s own save and skill where they beat the bear\'s, the bear\'s where they are higher', () => {
    const b = formStatBlock(viewOf());
    expect(b.abilities).toEqual({ str: 19, dex: 10, con: 16, int: 12, wis: 17, cha: 9 });
    // Wisdom 17 (+3) and proficiency (+3) over the printed +3; the printed +5 over Constitution's +3.
    expect(b.savingThrows).toEqual({ wis: 6, con: 5 });
    expect(b.skills).toEqual({ perception: 6, athletics: 6, nature: 7 });
    expect(b.senses).toBe('passive Perception 16');
    expect(b.hpMax).toBeUndefined();
  });

  it('Polymorph: the creature\'s mind and only its own proficiencies', () => {
    const b = formStatBlock(viewOf('form'));
    expect(b.abilities.wis).toBe(13);
    expect(b.savingThrows).toEqual({ wis: 3, con: 5 });
    expect(b.skills).toEqual({ perception: 3, athletics: 6 });
  });

  it.each(['own', 'form'] as const)('the sheet rolls the same totals as the server\'s view (mind: %s), and keeps the stored data', (mind) => {
    const own = druid();
    const view = viewOf(mind);
    const data = withForm(own, view);
    for (const a of ABILITY_KEYS) expect([a, fifthEditionSaveBreakdown(data, a === 'str' ? 'strength' : a === 'dex' ? 'dexterity' : a === 'con' ? 'constitution' : a === 'int' ? 'intelligence' : a === 'wis' ? 'wisdom' : 'charisma', []).total]).toEqual([a, view.saves[a].bonus]);
    for (const { key } of FIFTH_EDITION_SKILLS) expect([key, fifthEditionSkillBreakdown(data, key, []).total]).toEqual([key, view.skills[key].bonus]);
    expect(own).toEqual(druid());
  });
});

describe('the sheet of a character in a form', () => {
  it('opens on the stat block: the form in the head with Revert, its hit points over the own ones, its facts, no mark per field', async () => {
    const revert = vi.fn();
    render(<FifthEditionCharacterView character={character()} form={viewOf('own', revert)} onRoll={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Brown Bear' })).toBeTruthy();
    expect(document.querySelector('[data-sheet-header]')?.textContent).toContain('Brown BearWild Shape112 minRevert');
    expect(document.querySelector('[data-hit-points]')?.textContent).toBe('26 +5 / 34');
    expect(document.querySelector('[data-own-hit-points]')?.textContent).toBe('Tamsin 31 / 31');
    expect(block().textContent).toContain('11 (natural armor)');
    expect(block().textContent).toContain('40 ft., climb 30 ft.');
    expect(block().textContent).toContain('Keen Smell.');
    expect(block().textContent).not.toMatch(/Yours|\bForm\b/);
    await userEvent.click(screen.getByRole('button', { name: 'Revert from Brown Bear' }));
    expect(revert).toHaveBeenCalledOnce();
  });

  it('rolls the higher save, a check, a skill and the attack through the sheet\'s roll', async () => {
    const roll = vi.fn();
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={roll} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wisdom Save +6 (proficient)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Constitution Save +5 (proficient)' }));
    await userEvent.click(screen.getByRole('button', { name: /Nature/ }));
    // Not listed by the block, so it rolls the bear's Dexterity alone.
    await userEvent.click(screen.getByRole('button', { name: /Stealth/ }));
    await userEvent.click(screen.getByRole('button', { name: 'To hit +6' }));
    expect(roll.mock.calls.map(([expression]) => expression)).toEqual(['1d20+6', '1d20+5', '1d20+7', '1d20+0', '1d20+6']);
    expect(block().querySelectorAll('[data-skill-row]')).toHaveLength(18);
    expect(within(block()).getByRole('button', { name: /Athletics\s*\(proficient\)/ })).toBeTruthy();
  });

  it('lists the creature\'s actions: the ones that are no attack written out, each attack once, nothing of the character\'s gear', () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(block().textContent).toContain('Multiattack. The bear makes two attacks.');
    expect(block().querySelectorAll('[data-attack-entry]')).toHaveLength(1);
    expect(block().textContent).not.toContain('Unarmed Strike');
  });

  it('changes the form\'s hit points on its page only, and says on the own page where they are changed', async () => {
    const hitPoints = vi.fn();
    const live = { hitPoints, setMaxHitPoints: vi.fn(), slotsOnCast: 'manual', concentrationMode: 'manual', pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} live={live} />);
    await userEvent.click(screen.getByRole('button', { name: /Brown Bear Hit Points 26 of 34, Tamsin 31 \/ 31, 5 temporary/ }));
    // The maximum is the creature's: the panel does not offer the character's own there.
    expect(screen.queryByLabelText('Max')).toBeNull();
    await userEvent.type(screen.getByLabelText('Amount'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Damage' }));
    expect(hitPoints).toHaveBeenCalledWith('damage', 7, false);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(screen.queryByLabelText('Amount')).toBeNull();
    expect(screen.queryByRole('button', { name: /Hit Points/ })).toBeNull();
  });

  it('shows the character\'s own sheet one tap beside it, unchanged, saying once what is out of use', async () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(block()).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Tamsin' })).toBeTruthy();
    expect(document.querySelector('[data-hit-points]')?.textContent).toBe('31 +5 / 31');
    expect(screen.getAllByText(/held items are out of use until you revert from Brown Bear/)).toHaveLength(1);
    expect(within(document.querySelector('[data-equipment-places]') as HTMLElement).getByText('Leather Armor')).toBeTruthy();
    // The state and its Revert stand in both heads.
    expect(document.querySelector('[data-form-state]')?.textContent).toBe('Wild Shape112 minRevert');
  });

  const withWeapon = (over: object = {}) => ({
    ...druid(), attacks: [{ name: 'Quarterstaff', attackBonus: 3, damageRoll: '1d6', damageType: 'bludgeoning', range: 5 }],
    spellcasting: { ability: 'wisdom', spells: [{ name: 'Entangle', level: 1, prepared: true }], slots: { 1: { total: 4, expended: 0 } } }, ...over,
  }) as unknown as FifthEditionCharacterData;
  const ownPage = async (equipSlots: string, data = withWeapon(), form = viewOf()) => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots, cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<FifthEditionCharacterView character={character(data)} form={form} onRoll={vi.fn()} live={live} rollRules={{ automation: { equipSlots } }} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
  };
  const dieOf = (name: string) => screen.getAllByRole('button', { name })[0];

  it('Auto: the own attacks, body saves, Initiative and Cast are off, the mind\'s saves still roll', async () => {
    await ownPage('auto');
    expect(dieOf('To hit +3')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Strength Save/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Initiative/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Wisdom Save/ })).toBeEnabled();
    expect(screen.getByText(/Your own attacks are out of use until you revert from Brown Bear/)).toBeTruthy();
    expect(screen.queryByText('Opportunity Attack.')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
    expect(screen.getAllByText(/You cannot cast spells as Brown Bear/)).toHaveLength(1);
  });

  it.each(['suggest', 'manual'])('%s: they work, the sentences stay', async (mode) => {
    await ownPage(mode);
    expect(dieOf('To hit +3')).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Strength Save/ })).toBeEnabled();
    expect(screen.getByText(/Your own attacks are out of use/)).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByText(/You cannot cast spells as Brown Bear/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cast Entangle' }));
    expect(screen.queryByText(/Cast anyway/)).toBeNull();
    expect(document.querySelector('[data-cast-picker]')).toBeTruthy();
  });

  it('Beast Spells casts in a Wild Shape, never in a Polymorph', async () => {
    const data = withWeapon({ features: [{ name: 'Beast Spells', description: '' }] });
    await ownPage('auto', data);
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeEnabled();
    expect(screen.getByText(/no material component/)).toBeTruthy();
    cleanup();
    const form = { ...data.hp!.form!, mind: 'form' as const };
    await ownPage('auto', { ...data, hp: { ...data.hp!, form } } as FifthEditionCharacterData, viewOf('form'));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
    // The spell replaces the mind as well.
    expect(screen.queryByRole('button', { name: /^Wisdom Save/ })).toBeNull();
  });

  it('names the spell held on the form\'s page, with End', async () => {
    const endConcentration = vi.fn();
    const live = { endConcentration, slotsOnCast: 'manual', concentrationMode: 'manual', pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<FifthEditionCharacterView character={character(withWeapon({ concentration: { spell: 'Moonbeam' } }))} form={viewOf()} onRoll={vi.fn()} live={live} />);
    expect(within(block()).getByText('Moonbeam')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'End concentration on Moonbeam' }));
    expect(endConcentration).toHaveBeenCalledOnce();
  });

  it.each(['facts', 'tiles'] as const)('top as %s: the form\'s Armor Class, speed and initiative, none of the gear\'s bonuses', (formTop) => {
    const ring = { name: 'Ring', equipped: true, effects: [{ kind: 'stat', target: 'check.dex', value: 2 }] };
    render(<FifthEditionCharacterView character={character(withWeapon({ inventory: [ring] }))} form={viewOf()} formTop={formTop} onRoll={vi.fn()} />);
    const text = block().textContent!;
    expect(text).toContain('natural armor');
    expect(text).toMatch(formTop === 'facts' ? /Initiative\+0/ : /Initiative.*?\+0/);
    expect(text).toContain(formTop === 'facts' ? '40 ft., climb 30 ft.' : 'climb 30 ft');
    expect(document.querySelector('[data-own-hit-points]')?.textContent).toBe('Tamsin 31 / 31');
  });

  it('is the character\'s own sheet without a form', () => {
    const data = druid();
    delete (data.hp as { form?: unknown }).form;
    render(<FifthEditionCharacterView character={character(data)} form={viewOf()} />);
    expect(block()).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Sheet shown' })).toBeNull();
    expect(screen.queryByText(/out of use/)).toBeNull();
  });
});
