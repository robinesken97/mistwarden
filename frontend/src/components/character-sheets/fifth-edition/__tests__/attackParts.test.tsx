// Added for Mistwarden on 2026-12-20.
/**
 * Calculation look B (Robin 20.12.): an attack's numbers as parts on one line. The fixed parts add up to the number on the row, for a weapon
 * of the library (a +1 weapon, no proficiency, versatile), an unarmed strike, a ranged and a thrown weapon, a spell attack and a hand-typed
 * Armor Class; an attack typed in by hand has no arrow; the arrow's state is the sheet's.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttacksList } from '../components/AttacksList';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { damageTerms, optionTerm, termsTotal, toHitTerms } from '../components/attackParts';
import { fifthEditionArmorClass, fifthEditionSpellAttackBonus, fifthEditionSpellAttackBreakdown, formatModifier } from '@/utils/rules/fifthEdition';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ItemSummary } from '@/types/items';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const fighter = (over: Record<string, unknown> = {}) => fifthEditionCharacter({
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: a === 'strength' ? 16 : a === 'dexterity' ? 14 : 10 }])),
  proficiencies: { armor: '', weapons: 'Simple weapons', tools: '', languages: '' },
  inventory: [{ name: 'Longsword +1', equipped: true }, { name: 'Dagger', equipped: true }, { name: 'Shortbow', equipped: true }],
  attacks: [],
  ...over,
});
const SWORD = { kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'], bonus: 1, name: 'Longsword +1' } as unknown as ItemSummary;
const data = () => fighter().data as unknown as FifthEditionCharacterData;
const derived = () => sheetDerivedAttacks(data(), [SWORD, null, null]);
/** The flat part of a roll: "1d8+4" is 4. */
const flatOf = (roll: string) => Number(/([+-]\d+)$/.exec(roll)?.[1] ?? (/^\d+$/.test(roll) ? roll : 0));

describe('the fixed parts add up to the number on the row', () => {
  it.each(['Longsword +1', 'Dagger', 'Shortbow', 'Unarmed Strike'])('%s: to hit and every damage line', (name) => {
    const a = derived().find((d) => d.name === name)!;
    expect(termsTotal(toHitTerms(a))).toBe(a.attackBonus);
    for (const roll of [a.damageRoll, ...(a.additionalDamage ?? []).map((e) => e.damageRoll)]) {
      expect(termsTotal(damageTerms(roll, a.damage.terms))).toBe(flatOf(roll));
    }
  });

  it('a +1 weapon without proficiency: ability, Not proficient in the place of the bonus, the weapon\'s bonus; versatile has two lines', () => {
    const a = derived().find((d) => d.name === 'Longsword +1')!;
    expect(a.proficient).toBe(false);
    expect(toHitTerms(a).map((t) => t.label)).toEqual(['Strength', 'Not proficient', 'Magic weapon']);
    expect(a.additionalDamage).toHaveLength(1);
    expect(damageTerms('1d8+4', a.damage.terms).map((t) => t.label)).toEqual(['1d8', 'Strength', 'Magic weapon']);
  });

  it('an unarmed strike starts with its flat number, written without a plus', () => {
    const a = derived().find((d) => d.name === 'Unarmed Strike')!;
    const [first] = damageTerms(a.damageRoll, a.damage.terms);
    expect(first).toMatchObject({ label: 'Unarmed Strike', base: true });
  });

  it('an option that is switched on is a part of the number', () => {
    const a = derived().find((d) => d.name === 'Dagger')!;
    expect(termsTotal(toHitTerms(a, [optionTerm('Great Weapon Fighting', -5)]))).toBe(a.attackBonus - 5);
    expect(termsTotal(damageTerms(a.damageRoll, a.damage.terms, [optionTerm('Great Weapon Fighting', 10)]))).toBe(flatOf(a.damageRoll) + 10);
  });

  it('a spell attack and a hand-typed Armor Class', () => {
    const sheet = fifthEditionCharacter({ class: 'Wizard', stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: a === 'intelligence' ? 18 : 10 }])), spellcasting: { ability: 'Intelligence', slots: {}, spells: [] }, acMode: 'manual', armorClass: 19 }).data as unknown as FifthEditionCharacterData;
    expect(fifthEditionSpellAttackBreakdown(sheet).terms.reduce((n, t) => n + t.amount, 0)).toBe(fifthEditionSpellAttackBonus(sheet));
    const ac = fifthEditionArmorClass(sheet);
    expect(ac.mode).toBe('manual');
    expect(ac.computed!.terms.reduce((n, t) => n + t.amount, 0)).toBe(ac.computed!.total);
  });
});

describe('the attack rows on the sheet', () => {
  it('shows the parts on one line when the arrow is opened, and the amounts shown add up to the headline of each row', async () => {
    render(<FifthEditionCharacterView character={fighter()} onRoll={() => {}} />);
    const entry = screen.getByRole('button', { name: 'How Dagger is worked out' }).closest('[data-attack-entry]') as HTMLElement;
    expect(entry.querySelectorAll('[data-term-amount]')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'How Dagger is worked out' }));
    const [hit, damage] = [...entry.querySelectorAll('.parts-line')].filter((p) => p.querySelector('[data-term-amount]'));
    const sum = (line: Element) => [...line.querySelectorAll('[data-term-amount]')].reduce((n, el) => n + Number(el.textContent!.replace('\u2212', '-')), 0);
    const headline = (name: RegExp) => Number(within(entry).getByRole('button', { name }).getAttribute('aria-label')!.match(name)![1]);
    expect(sum(hit)).toBe(headline(/To hit \+(\d+)/));
    expect(sum(damage)).toBe(headline(/Damage 1d4\+(\d+)/));
    // One line: the parts of a row are in one parts line.
    expect(hit.querySelector('.library-row-parts')!.textContent).toBe('To hitSTR +3Proficiency +2');
  });

  it('an attack typed by hand has no arrow and the same rows', () => {
    render(<AttacksList attacks={[{ name: 'Bite', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 5 }] as never} onRollAttack={() => {}} onRollDamage={() => {}} />);
    expect(screen.getByText('Bite')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /is worked out/ })).toBeNull();
    expect(screen.getByRole('button', { name: /To hit \+4/ })).toBeInTheDocument();
  });

  it('what is opened stays open across a tab', async () => {
    render(<FifthEditionCharacterView character={fighter()} onRoll={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'How Dagger is worked out' }));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }).closest('button') ?? screen.getByText('Spells'));
    await userEvent.click(screen.getByRole('tab', { name: /Overview/ }));
    expect(screen.getByRole('button', { name: 'How Dagger is worked out' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('a save shows its parts in a styled tip on hover (no native title), and hides it again', async () => {
    render(<FifthEditionCharacterView character={fighter()} onRoll={() => {}} />);
    const save = screen.getByRole('button', { name: /^Dexterity Save/ });
    expect(save).not.toHaveAttribute('title');
    await userEvent.hover(save);
    const tip = await screen.findByRole('tooltip', undefined, { timeout: 2000 });
    expect(tip.textContent).toMatch(/^DEX save /);
    expect(tip.querySelector('[data-term-amount]')).not.toBeNull();
    await userEvent.unhover(save);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('formats a signed part', () => {
    expect(formatModifier(3)).toBe('+3');
  });
});

describe('Own values, moved into the editor', () => {
  it('writes the worked-out attack into the attacks list, to change by hand', async () => {
    const { FifthEditionCharacterEditor } = await import('../FifthEditionCharacterEditor');
    render(<FifthEditionCharacterEditor character={fighter()} onSave={async () => {}} onCancel={() => {}} />);
    await userEvent.click(screen.getByRole('radio', { name: /Attacks/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'More for Unarmed Strike' }));
    const button = await screen.findByRole('menuitem', { name: /^Own values.*change by hand\.$/ });
    const before = document.querySelectorAll('input[value="Unarmed Strike"]').length;
    await userEvent.click(button);
    expect(document.querySelectorAll('input[value="Unarmed Strike"]').length).toBe(before + 1);
  });
});
