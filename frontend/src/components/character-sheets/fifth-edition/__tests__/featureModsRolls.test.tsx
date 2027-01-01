// Added for Mistwarden on 2026-12-12.
/**
 * What an SRD feature gives the read-only sheet: a term in a skill's breakdown
 * with the feature's name, advantage on the initiative roll, and the note of a
 * roll that holds only in a context the sheet cannot know.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import WideSheet from '@/test/wideSheet';
import { getCharacterRolls } from '@/utils/characterRolls';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import * as libraryLink from '../components/LibraryLink';
import { fifthEditionCharacter } from './fifthEditionFixture';

const view = (overrides: Record<string, unknown>, automation: unknown = {}) => {
  const onRoll = vi.fn();
  render(<WideSheet character={fifthEditionCharacter(overrides)} onRoll={onRoll} rollRules={{ automation, rules: {}, tokenConditions: [] }} />);
  return onRoll;
};
const bard = { class: 'Bard', level: 5, proficiencyBonus: 3, classes: [{ name: 'Bard', level: 5 }] };

describe('a skill row', () => {
  it('rolls and explains the half proficiency of Jack of All Trades by name', () => {
    view(bard);
    const row = screen.getByText('Perception', { selector: '[data-skill-row] span' }).closest('[data-roll]') as HTMLElement;
    expect(row).toHaveAttribute('data-roll', '1d20+1');
    expect(row.getAttribute('data-roll-parts')).toContain('Jack of All Trades');
  });

  it('shows no such term without the feature', () => {
    view({ ...bard, class: 'Fighter', classes: [{ name: 'Fighter', level: 5 }] });
    const row = screen.getByText('Perception', { selector: '[data-skill-row] span' }).closest('[data-roll]') as HTMLElement;
    expect(row).toHaveAttribute('data-roll', '1d20+0');
  });
});

describe('the dice effects add to a d20 test', () => {
  const die = (target: string) => ({ kind: 'bonus', target, dice: { count: 1, sides: 4 } });
  const charm = (...modifiers: unknown[]) => ({ featuresAndTraits: [{ name: 'Charm', description: '', effects: [{ name: 'Charm', source: { kind: 'feature', name: 'Charm' }, modifiers }] }] });

  it('a save rolls the die of Bless and the minus die of Bane', () => {
    const onRoll = view(charm(die('save.all'), { kind: 'minusDice', target: 'save.wis', dice: { count: 1, sides: 4 } }));
    const wis = screen.getByRole('button', { name: /^Wisdom saving throw/ });
    fireEvent.click(wis);
    expect(onRoll.mock.calls[0][0]).toMatch(/^1d20\+1d4-1d4[+-]\d+$/);
    fireEvent.click(screen.getByRole('button', { name: /^Strength saving throw/ }));
    expect(onRoll.mock.calls[1][0]).toMatch(/^1d20\+1d4[+-]\d+$/);
  });

  it('an ability check and a skill roll a die on checks, a save does not', () => {
    const onRoll = view(charm(die('check.all')));
    fireEvent.click(screen.getByText('Perception', { selector: '[data-skill-row] span' }).closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /^Wisdom check/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Wisdom saving throw/ }));
    expect(onRoll.mock.calls.map((c) => /1d4/.test(c[0]))).toEqual([true, true, false]);
  });
});

describe('a GM-only effect of the table', () => {
  const initial = useGameStore.getState();
  afterEach(() => useGameStore.setState(initial, true));
  const NOTE = 'A hidden effect is not counted, the roll is public.';
  const sheet = fifthEditionCharacter();
  /** The rolls of a check, a save, a skill and initiative, and what a save's menu says, with Hex-like dice, a flat bonus and disadvantage on them. */
  const rolled = (hidden: boolean, secret?: boolean) => {
    const dice = { count: 1, sides: 4 };
    const modifiers = [{ kind: 'minusDice', target: 'save.all', dice }, { kind: 'minusDice', target: 'check.all', dice }, { kind: 'bonus', target: 'save.wis', amount: 7 },
      { kind: 'bonus', target: 'initiative', amount: 7 }, { kind: 'roll', on: { kind: 'save' }, mode: 'dis' }];
    const effect = { id: 'e1', targetCharacterId: sheet.id, pending: false, ...(hidden && { hidden: true }), effect: { name: 'Hex', source: { kind: 'spell', name: 'Hex' }, modifiers } };
    useGameStore.setState({ effects: [effect as unknown as EffectView] });
    const onRoll = vi.fn();
    const { unmount } = render(<WideSheet character={sheet} onRoll={onRoll} rollRules={{ automation: {}, rules: {}, tokenConditions: [], secret }} />);
    const save = screen.getByRole('button', { name: /^Wisdom saving throw/ });
    fireEvent.click(screen.getByRole('button', { name: /^Wisdom check/ }));
    fireEvent.click(save);
    fireEvent.click(screen.getByText('Perception', { selector: '[data-skill-row] span' }).closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /^Init/ }));
    const said = JSON.parse(save.getAttribute('data-roll-parts')!).hints as string[];
    unmount();
    return { rolls: onRoll.mock.calls.map((c) => c.slice(0, 2).join(' ')), said };
  };

  it('is in no public roll: no dice, no bonus, no disadvantage; the GM reads that it was left out', () => {
    expect(rolled(false).rolls.join()).toMatch(/-1d4/);
    const open = rolled(true);
    expect(open.rolls.join()).not.toMatch(/1d4|2d20|Hex/);
    expect(open.rolls.join()).not.toMatch(/\+7/);
    expect(open.said).toEqual([NOTE]);
  });

  it('counts where the roll is secret, and an open one counts always; neither has the note', () => {
    expect(rolled(true, true).rolls).toEqual(rolled(false).rolls);
    expect(rolled(true, true).said).toEqual([]);
    expect(rolled(false).said).toEqual([]);
  });
});

describe('a spell on the sheet by hand that also runs on the table', () => {
  const initial = useGameStore.getState();
  afterEach(() => useGameStore.setState(initial, true));
  const modifiers = [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'ac', amount: 2 }, { kind: 'bonus', target: 'hpMax', amount: 5 }];
  /** The Wisdom save rolled, the Armor Class and the hit points as the sheet shows them. */
  const shown = (byHand: boolean, onTable: boolean) => {
    const sheet = fifthEditionCharacter({ acMode: 'computed', ...(byHand && { activeEffects: [{ id: 'a1', name: 'Bless', modifiers }] }) });
    const row = { id: 'e1', targetCharacterId: sheet.id, pending: false, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, concentration: true, modifiers } };
    useGameStore.setState({ effects: onTable ? [row as unknown as EffectView] : [] });
    const onRoll = vi.fn();
    const { unmount } = render(<WideSheet character={sheet} onRoll={onRoll} rollRules={{ automation: {}, rules: {}, tokenConditions: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Wisdom saving throw/ }));
    const tiles = [/^AC /, /^Hit points/].map((name) => (screen.queryByLabelText(name) ?? screen.getByRole('button', { name })).getAttribute('aria-label') ?? '');
    unmount();
    return [onRoll.mock.calls[0][0], ...tiles];
  };

  it('counts once in the roll, the Armor Class and the hit point maximum', () => {
    const table = shown(false, true);
    expect(table[0]).toMatch(/^1d20\+1d4[+-]\d+$/);
    shown(false, false).forEach((figure, i) => expect(figure).not.toBe(table[i]));
    expect(shown(true, false)).toEqual(table);
    expect(shown(true, true)).toEqual(table);
  });
});

describe('the roll picker', () => {
  it('rolls the same dice', () => {
    const dice = { count: 1, sides: 4 };
    const modifiers = [{ kind: 'bonus', target: 'save.all', dice }, { kind: 'minusDice', target: 'check.all', dice }];
    const { data } = fifthEditionCharacter({ featuresAndTraits: [{ name: 'Charm', description: '', effects: [{ name: 'Charm', source: { kind: 'feature', name: 'Charm' }, modifiers }] }] });
    const rolls = getCharacterRolls('FIFTH_EDITION', data);
    expect(rolls.savingThrows.length).toBeGreaterThan(0);
    expect(rolls.savingThrows.every((r) => r.expression.startsWith('1d20+1d4'))).toBe(true);
    expect([...rolls.abilities, ...rolls.skills].every((r) => r.expression.startsWith('1d20-1d4'))).toBe(true);
  });
});

describe('the dice effects add to an attack roll', () => {
  const initial = useGameStore.getState();
  // A spell's attack chip comes from its library link.
  beforeEach(() => {
    vi.spyOn(libraryLink, 'useLibraryReadable').mockReturnValue(true);
    vi.spyOn(libraryLink, 'useLinkedSpells').mockReturnValue({ linked: [{ source: 'srd', attackType: 'ranged', classes: [] }] } as unknown as ReturnType<typeof libraryLink.useLinkedSpells>);
  });
  afterEach(() => { vi.restoreAllMocks(); useGameStore.setState(initial, true); });
  const sheet = fifthEditionCharacter({
    attacks: [{ name: 'Rope', attackBonus: 4, damageRoll: '1d4', damageType: 'bludgeoning' }],
    inventory: [{ name: 'Rope', quantity: 1, equippable: true, equipped: true }, { name: 'Longbow', quantity: 1, equipped: true }],
    spellcasting: { ability: 'Intelligence', spellSaveDC: 12, spellAttackBonus: 5, slots: {}, spells: [{ name: 'Fire Bolt', level: 0, prepared: true, librarySpellId: 'fire-bolt' }] },
  });
  const die = { count: 1, sides: 4 };
  const onTable = (name: string, kind: 'bonus' | 'minusDice', hidden = false) => ({ id: name, targetCharacterId: sheet.id, pending: false, ...(hidden && { hidden: true }), effect: { name, source: { kind: 'spell', name }, modifiers: [{ kind, target: 'attack.all', dice: die }] } }) as unknown as EffectView;
  // The inventory's row offers its Attack on a sheet at the table only, which is where a sheet that rolls stands.
  const live = { slotsOnCast: 'manual', concentrationMode: 'manual', pendingHeal: null, concentrationCheck: null } as never;
  /** What the to-hit of the rows and the inventory's Attack button send. */
  const sent = (effects: EffectView[]) => {
    useGameStore.setState({ effects });
    const onRoll = vi.fn();
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><WideSheet character={sheet} onRoll={onRoll} live={live} rollRules={{ automation: {}, rules: {}, tokenConditions: [] }} /></QueryClientProvider>);
    for (const button of screen.getAllByRole('button', { name: /^Roll .*: to hit/ })) fireEvent.click(button);
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-inventory-tab]')!).getByRole('button', { name: 'Rope' }));
    fireEvent.click(screen.getByRole('button', { name: 'Attack with Rope' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fire Bolt' }));
    fireEvent.click(screen.getByRole('button', { name: /^Roll spell attack for Fire Bolt/ }));
    unmount();
    return onRoll.mock.calls.map((c) => c[0] as string);
  };

  it('rolls Bless and Bane with every attack of the sheet', () => {
    const rolls = sent([onTable('Bless', 'bonus'), onTable('Bane', 'minusDice')]);
    expect(rolls.length).toBeGreaterThanOrEqual(4);
    expect(rolls.filter((r) => !r.startsWith('1d20+1d4-1d4+'))).toEqual([]);
  });

  it('adds nothing without them, nor for a GM-only one in an open roll', () => {
    const plain = sent([]);
    expect(plain.join()).not.toMatch(/d4/);
    expect(sent([onTable('Bless', 'bonus', true)])).toEqual(plain);
  });

  it('a hidden one left out of an open roll is said in the attack\'s roll menu, as with saves', () => {
    const said = (hidden: boolean, secret?: boolean) => {
      useGameStore.setState({ effects: [onTable('Bane', 'minusDice', hidden)] });
      const { unmount } = render(<QueryClientProvider client={new QueryClient()}><WideSheet character={sheet} onRoll={vi.fn()} rollRules={{ automation: {}, rules: {}, tokenConditions: [], secret }} /></QueryClientProvider>);
      const hints = JSON.parse(screen.getAllByRole('button', { name: /^Roll .*: to hit/ })[0].getAttribute('data-roll-parts') ?? '{"hints":[]}').hints as string[];
      unmount();
      return hints;
    };
    expect(said(true)).toEqual(['A hidden effect is not counted, the roll is public.']);
    expect(said(false)).toEqual([]);
    expect(said(true, true)).toEqual([]);
  });

  it('the roll picker rolls the same', () => {
    const attacks = (effects: EffectView[]) => getCharacterRolls('FIFTH_EDITION', sheet.data, undefined, effects).combat.filter((r) => r.kind === 'attack').map((r) => r.expression);
    expect(attacks([onTable('Bless', 'bonus')])).toContain('1d20+1d4+4');
    expect(attacks([])).toContain('1d20+4');
  });
});

describe('the roll menu draws the numbers as parts', () => {
  it('a skill: its own symbol and name first, each term with its symbol, a feature with its class symbol', () => {
    view(bard);
    const row = screen.getByText('Perception', { selector: '[data-skill-row] span' }).closest('[data-roll]') as HTMLElement;
    fireEvent.contextMenu(row);
    const parts = document.querySelector('[data-roll-workings]') as HTMLElement;
    expect(parts).toBeTruthy();
    expect(parts.querySelector('[data-term="skill"] svg')).not.toBeNull();
    expect(parts.querySelector('[data-term="ability"] svg')).not.toBeNull();
    // The class feature carries its class's picture, not a bare word.
    expect(parts.querySelector('[data-term="feature"] [style*="mask-image"]')).not.toBeNull();
    expect(parts).toHaveTextContent('Jack of All Trades');
  });

  it('a save: what a feature says that the dice do not count is a feature part and its words', () => {
    view({ featuresAndTraits: [{ name: 'Brave', description: '' }] });
    const save = screen.getByRole('button', { name: /^Wisdom saving throw/ });
    expect(JSON.parse(save.getAttribute('data-roll-parts')!).notes).toEqual([{ term: { label: 'Brave', amount: 0, kind: 'feature', key: 'species' }, text: 'Advantage against being frightened' }]);
    fireEvent.contextMenu(save);
    expect(document.querySelector('[data-roll-workings]')).toHaveTextContent('BraveAdvantage against being frightened');
  });
});

describe('the rolls', () => {
  it('Initiative rolls with advantage from Feral Instinct and says so', () => {
    const onRoll = view({ class: 'Barbarian', level: 7, classes: [{ name: 'Barbarian', level: 7 }] });
    fireEvent.click(screen.getByRole('button', { name: /^Init/ }));
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+0', 'Initiative (Advantage: Feral Instinct)');
  });

  it('a save a feature helps in a context the sheet cannot know rolls as it is, and its breakdown says the "if"', () => {
    const onRoll = view({ featuresAndTraits: [{ name: 'Brave', description: '' }] });
    const save = screen.getByRole('button', { name: /^Wisdom saving throw/ });
    expect(save.getAttribute('data-roll-breakdown')).toContain('Advantage against being frightened: Brave');
    fireEvent.click(save);
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Wisdom Save');
  });
});

describe('a campaign that keeps conditions on rolls by hand (Table)', () => {
  const manual = { conditionsOnRolls: 'manual' };
  it('rolls initiative as one d20 whatever Feral Instinct says', () => {
    const onRoll = view({ class: 'Barbarian', level: 7, classes: [{ name: 'Barbarian', level: 7 }] }, manual);
    fireEvent.click(screen.getByRole('button', { name: /^Init/ }));
    expect(onRoll).toHaveBeenCalledWith('1d20+0', 'Initiative');
  });

  it('says nothing of a feature in the breakdown of a save, and still shows the number terms', () => {
    view({ featuresAndTraits: [{ name: 'Brave', description: '' }] }, manual);
    expect(screen.getByRole('button', { name: /^Wisdom saving throw/ }).getAttribute('data-roll-breakdown')).not.toContain('Brave');
  });
});
