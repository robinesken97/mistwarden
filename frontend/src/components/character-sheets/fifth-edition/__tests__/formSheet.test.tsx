// Added for Mistwarden on 2026-12-18.
/** A character in a form: the sheet shows the form's numbers, the two layers of hit points and the band; without a form it is the character's own. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { withForm, type SheetForm } from '../sheetForm';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { SKILL_NAMES } from '../components/SkillsList';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const view = (revert = vi.fn()): SheetForm => ({
  abilities: {
    str: { ...score(19), from: 'form' }, dex: { ...score(10), from: 'form' }, con: { ...score(16), from: 'form' },
    int: { ...score(12), from: 'own' }, wis: { ...score(17), from: 'own' }, cha: { ...score(9), from: 'own' },
  },
  ac: 11, speeds: { walk: 40, fly: null, swim: null, climb: 30, burrow: null }, keepsProficiencies: true, timeLeft: '112 min', onRevert: revert,
  attacks: [{ name: 'Bite', attackBonus: 6, damageRoll: '1d8 + 4', damageType: 'piercing', range: 5 }],
});
const inForm = () => {
  const c = fifthEditionCharacter({ hp: { maximum: 31, current: 31, temporary: 0, form: {
    creatureId: 'brown-bear', name: 'Brown Bear', current: 26, maximum: 34, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [],
  } } });
  (c.data as Record<string, unknown>).stats = { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(12), wisdom: score(17), charisma: score(9) };
  return c;
};
const tile = (label: string | RegExp) => screen.getByText(label, { selector: '[data-tile-label]' }).parentElement as HTMLElement;

describe('a character in a form', () => {
  it('shows the band with Revert, the form HP over the kept own HP, and the form AC and speed', async () => {
    const revert = vi.fn();
    render(<FifthEditionCharacterView character={inForm()} form={view(revert)} />);
    const band = screen.getByRole('region', { name: 'Form' });
    expect(band.textContent).toContain('Brown Bear');
    expect(band.textContent).toContain('Wild Shape');
    expect(band.textContent).toContain('112 min');
    await userEvent.click(within(band).getByRole('button', { name: 'Revert from Brown Bear' }));
    expect(revert).toHaveBeenCalledOnce();
    // Both layers are named: the form's by its name, the character's own kept.
    expect(tile('Brown Bear HP').textContent).toContain('26');
    expect(tile('Brown Bear HP').textContent).toContain('/ 34');
    expect(tile('Brown Bear HP').querySelector('[data-own-hit-points]')?.textContent).toBe('Own HP, kept 31 / 31');
    expect(tile('Brown Bear HP').querySelector('[data-tile-note]')?.textContent).toContain('carries over to your own HP');
    expect(tile('Armor Class').textContent).toContain('11');
    expect(tile('Speed').textContent).toContain('40');
    expect(tile('Speed').textContent).toContain('climb 30 ft');
    // The form's scores, the mind marked as the character's own.
    expect(document.querySelector('[data-ability-from="form"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-ability-from="own"]')).toHaveLength(3);
  });

  it('is the character\'s own sheet without a form', () => {
    const c = inForm();
    delete (c.data as { hp: { form?: unknown } }).hp.form;
    render(<FifthEditionCharacterView character={c} form={view()} />);
    expect(screen.queryByRole('region', { name: 'Form' })).toBeNull();
    expect(tile('Hit Points').querySelector('[data-own-hit-points]')).toBeNull();
    expect(tile('Hit Points').querySelector('[data-tile-note]')).toBeNull();
    expect(document.querySelector('[data-ability-from]')).toBeNull();
  });

  it('drops the own proficiencies where the rule does, and keeps the stored data untouched', () => {
    const c = inForm();
    const own = c.data as unknown as FifthEditionCharacterData;
    own.savingThrows!.wisdom.proficient = true;
    expect(withForm(own, view()).savingThrows!.wisdom.proficient).toBe(true);
    const shown = withForm(own, { ...view(), keepsProficiencies: false });
    expect(Object.values(shown.savingThrows ?? {}).some((s) => s.proficient)).toBe(false);
    expect(shown.stats.strength.score).toBe(19);
    expect(own.stats.strength.score).toBe(10);
  });

  it('lists the form\'s attacks as a title and a meta line, the roll lines saying the bonus and the damage once', () => {
    render(<FifthEditionCharacterView character={inForm()} form={view()} />);
    const entry = document.querySelector('[data-attack-entry]') as HTMLElement;
    expect(entry.textContent).toContain('Bite');
    expect(entry.textContent).toContain('Reach 5 ft');
    expect(entry.textContent).not.toContain('Hit:');
    expect(within(entry).getAllByRole('button').length).toBeGreaterThanOrEqual(2);
  });

  it('shows worn armor and held weapons as merged into the form, without the facts that would read as in force', () => {
    const c = inForm();
    (c.data as unknown as { inventory: unknown[] }).inventory = [{ name: 'Leather Armor', equipped: true }, { name: 'Quarterstaff', equipped: true }];
    const { unmount } = render(<FifthEditionCharacterView character={c} form={view()} />);
    const places = document.querySelector('[data-equipment-places]') as HTMLElement;
    expect(places.textContent).toContain('Merged into the form');
    expect(places.textContent).not.toMatch(/AC 11|1d6/);
    unmount();
    const own = inForm();
    delete (own.data as { hp: { form?: unknown } }).hp.form;
    (own.data as unknown as { inventory: unknown[] }).inventory = [{ name: 'Leather Armor', equipped: true }];
    render(<FifthEditionCharacterView character={own} form={view()} />);
    expect(document.querySelector('[data-equipment-places]')?.textContent ?? '').not.toContain('Merged into the form');
  });

  it('lists all 18 skills in a form sheet', () => {
    const c = inForm();
    (c.data as unknown as { skills: Record<string, unknown> }).skills = Object.fromEntries(Object.keys(SKILL_NAMES).map((k) => [k, { proficient: false, expertise: false }]));
    render(<FifthEditionCharacterView character={c} form={view()} />);
    for (const name of Object.values(SKILL_NAMES)) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it('Polymorph takes the creature\'s proficiency bonus and shows none of the character\'s own attacks; Wild Shape keeps both', () => {
    const poly = inForm();
    (poly.data as unknown as { hp: { form: { mind: string } }; proficiencyBonus: number }).hp.form.mind = 'form';
    (poly.data as unknown as { proficiencyBonus: number }).proficiencyBonus = 3;
    const polyView = { ...view(), keepsProficiencies: false, proficiencyBonus: 2 };
    expect(withForm(poly.data as unknown as FifthEditionCharacterData, polyView).proficiencyBonus).toBe(2);
    expect(withForm(poly.data as unknown as FifthEditionCharacterData, { ...polyView, keepsProficiencies: true }).proficiencyBonus).toBe(3);
    const { unmount } = render(<FifthEditionCharacterView character={poly} form={polyView} />);
    expect(tile('Proficiency').textContent).toContain('+2');
    expect(screen.queryByText('Unarmed Strike')).toBeNull();
    expect(screen.getByText('Bite')).toBeInTheDocument();
    unmount();
    const wild = inForm();
    (wild.data as unknown as { proficiencyBonus: number }).proficiencyBonus = 3;
    render(<FifthEditionCharacterView character={wild} form={{ ...view(), proficiencyBonus: 2 }} />);
    expect(tile('Proficiency').textContent).toContain('+3');
    expect(screen.getByText('Unarmed Strike')).toBeInTheDocument();
  });
});
