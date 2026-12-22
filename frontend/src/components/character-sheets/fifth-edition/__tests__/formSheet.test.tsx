// Added for Mistwarden on 2026-12-18.
/** A character in a form: the sheet opens on the form's stat block with the values worked out, the character's own sheet one tap beside it. */
import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { formStatBlock, withForm, type SheetForm } from '../sheetForm';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { formView } from '@/utils/rules/transform';
import { fifthEditionInitiativeModifier, resolveCharacterInitiative } from '@/utils/rules/initiative';
import { ABILITY_KEYS, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { NpcStatBlock } from '@/types';
import type { SheetLive } from '../sheetLive';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
/** SRD 5.1 Black Bear (CR 1/2, the most a 5th-level druid may take in Wild Shape), with a printed Wisdom save (+3, under the druid's +6) and Constitution save (+5, over the druid's) that the book's has not. */
const BEAR: NpcStatBlock = {
  ac: 11, armorDescription: 'natural armor', hpMax: 19, speed: '40 ft., climb 30 ft.', abilities: { str: 15, dex: 10, con: 14, int: 2, wis: 12, cha: 7 },
  savingThrows: { wis: 3, con: 5 }, skills: { perception: 3, athletics: 6 }, senses: 'passive Perception 13', creatureType: 'Medium beast', challengeRating: '1/2',
  traits: [{ name: 'Keen Smell', description: 'Advantage on checks that rely on smell.' }],
  actions: [{ name: 'Multiattack', description: 'The bear makes two attacks.' }, { name: 'Bite', description: 'Melee Weapon Attack: +3 to hit.' }],
};
const druid = (): FifthEditionCharacterData => ({
  ...(fifthEditionCharacter().data as unknown as FifthEditionCharacterData),
  characterName: 'Tamsin', level: 5, proficiencyBonus: 3, inventory: [{ name: 'Leather Armor', equipped: true }],
  stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(12), wisdom: score(17), charisma: score(9) },
  // A stored total of an older sheet (bonus, no other bonus) must not leak into the form's numbers.
  savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { proficient: k === 'wisdom', bonus: 1 }])),
  skills: { perception: { proficient: true, bonus: 6 }, nature: { proficient: true, expertise: true, bonus: 7 } },
  hp: { maximum: 31, current: 31, temporary: 5, form: {
    creatureId: 'black-bear', name: 'Black Bear', current: 14, maximum: 19, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [],
  } },
} as unknown as FifthEditionCharacterData);
const viewOf = (mind: 'own' | 'form' = 'own', onRevert = vi.fn()): SheetForm => ({
  ...formView(druid(), { name: 'Black Bear', statBlock: BEAR }, { mind, keepsProficiencies: mind === 'own' }, 3),
  printed: BEAR, keepsProficiencies: mind === 'own', timeLeft: '112 min left', onRevert,
  attacks: [{ name: 'Bite', attackBonus: 3, damageRoll: '1d6 + 2', damageType: 'piercing', range: 5 }],
});
const character = (data = druid(), campaignId: string | null = 'camp') => ({ ...fifthEditionCharacter(), campaignId, data }) as never;
const block = () => document.querySelector('[data-sheet-stat-block]') as HTMLElement;

describe('the values of the form', () => {
  it('lists the druid\'s own save and skill where they beat the bear\'s, the bear\'s where they are higher', () => {
    const b = formStatBlock(viewOf());
    expect(b.abilities).toEqual({ str: 15, dex: 10, con: 14, int: 12, wis: 17, cha: 9 });
    // Wisdom 17 (+3) and proficiency (+3) over the printed +3; the printed +5 over Constitution's +3.
    expect(b.savingThrows).toEqual({ wis: 6, con: 5 });
    expect(b.skills).toEqual({ perception: 6, athletics: 6, nature: 7 });
    expect(b.senses).toBe('passive Perception 16');
    expect(b.hpMax).toBeUndefined();
  });

  it('Polymorph: the creature\'s mind and only its own proficiencies', () => {
    const b = formStatBlock(viewOf('form'));
    expect(b.abilities.wis).toBe(12);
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

describe('initiative in a form', () => {
  const bonus = (data: unknown) => fifthEditionInitiativeModifier(data, []);
  const inMind = (mind: 'own' | 'form', more: object) => {
    const d = druid();
    // The fixture ships `initiativeBonus: 0`: an older sheet has a total alone.
    return { ...d, initiativeBonus: undefined, ...more, hp: { ...d.hp, form: { ...d.hp!.form!, mind, creature: { statBlock: BEAR } } } } as FifthEditionCharacterData;
  };

  it('is the form\'s Dexterity and what stays with the character, never the total stored for the own shape, which is there again after', () => {
    // Dexterity 14 and a typed 7, no `initiativeBonus`; the bear's Dexterity is 10.
    const own = inMind('own', { initiative: 7 });
    expect(bonus(withForm(own, viewOf()))).toBe(0);
    expect(bonus(withForm(inMind('own', { initiative: 7, initiativeBonus: 4 }), viewOf()))).toBe(4);
    expect(bonus(withForm(inMind('form', { initiative: 7, initiativeBonus: 4 }), viewOf('form')))).toBe(0);
    // Reverted: the sheet as stored.
    expect([own.initiative, bonus({ ...own, hp: { maximum: 31, current: 31, temporary: 0 } })]).toEqual([7, 7]);
  });

  it('says the same on the form\'s page and in the roll menu (the kept copy of the creature)', () => {
    const own = inMind('own', { initiative: 7, initiativeBonus: 4 });
    render(<FifthEditionCharacterView character={character(own)} form={viewOf()} onRoll={vi.fn()} />);
    expect(block().textContent).toMatch(/Initiative\s*\+4/);
    expect(resolveCharacterInitiative('FIFTH_EDITION', own)).toMatchObject({ expression: '1d20+4' });
  });
});

describe('the sheet of a character in a form', () => {
  it('opens on the stat block: the form in the head with Revert, its hit points over the own ones, its facts, no mark per field', async () => {
    const revert = vi.fn();
    render(<FifthEditionCharacterView character={character()} form={viewOf('own', revert)} onRoll={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Black Bear' })).toBeTruthy();
    expect(document.querySelector('[data-sheet-header]')?.textContent).toContain('Black BearWild Shape112 min leftRevert');
    expect(document.querySelector('[data-hit-points]')?.textContent).toBe('14 +5 / 19');
    expect(document.querySelector('[data-own-hit-points]')?.textContent).toBe('Tamsin 31 / 31');
    expect(block().textContent).toContain('11 (natural armor)');
    expect(block().textContent).toContain('Walk 40 ft.Climb 30 ft.');
    expect(block().textContent).toContain('Keen Smell.');
    expect(block().textContent).not.toMatch(/Yours|\bForm\b/);
    await userEvent.click(screen.getByRole('button', { name: 'Revert from Black Bear' }));
    expect(revert).toHaveBeenCalledOnce();
  });

  it('shows the page on a sheet that offers Print, as the table\'s own and the DM\'s do', () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} printable />);
    expect(screen.getByRole('heading', { level: 2, name: 'Black Bear' })).toBeTruthy();
  });

  it('without the form\'s page the head still says the form and ends it', async () => {
    const revert = vi.fn();
    render(<FifthEditionCharacterView character={character()} onRevertForm={revert} onRoll={vi.fn()} />);
    expect(document.querySelector('[data-form-state]')?.textContent).toBe('Wild Shape');
    await userEvent.click(screen.getByRole('button', { name: 'Revert from Black Bear' }));
    expect(revert).toHaveBeenCalledTimes(1);
  });

  it('a form left on a sheet without a campaign locks nothing and says nothing', () => {
    render(<FifthEditionCharacterView character={character(druid(), null)} onRoll={vi.fn()} rollRules={{ automation: { equipSlots: 'auto' } }} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Tamsin' })).toBeTruthy();
    expect(document.querySelector('[data-form-state]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Black Bear|at the table|out of use/);
  });

  it('rolls the higher save, a check, a skill and the attack through the sheet\'s roll', async () => {
    const roll = vi.fn();
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={roll} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wisdom Save +6 (proficient)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Constitution Save +5 (proficient)' }));
    await userEvent.click(screen.getByRole('button', { name: /Nature/ }));
    // Not listed by the block, so it rolls the bear's Dexterity alone.
    await userEvent.click(screen.getByRole('button', { name: /Stealth/ }));
    await userEvent.click(screen.getByRole('button', { name: 'To hit +3' }));
    expect(roll.mock.calls.map(([expression]) => expression)).toEqual(['1d20+6', '1d20+5', '1d20+7', '1d20+0', '1d20+3']);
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
    await userEvent.click(screen.getByRole('button', { name: /Black Bear Hit Points 14 of 19, Tamsin 31 \/ 31, 5 temporary/ }));
    // The maximum is the creature's: the panel does not offer the character's own there.
    expect(screen.queryByLabelText('Max')).toBeNull();
    await userEvent.type(screen.getByLabelText('Amount'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Damage' }));
    expect(hitPoints).toHaveBeenCalledWith('damage', 7, false);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(screen.queryByLabelText('Amount')).toBeNull();
    expect(screen.queryByRole('button', { name: /Hit Points/ })).toBeNull();
  });

  it('away from the table (no page of the form): the own sheet says the form and locks what the table locks', async () => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots: 'auto', cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    const data = { ...druid(), attacks: [{ name: 'Quarterstaff', attackBonus: 3, damageRoll: '1d6', damageType: 'bludgeoning', range: 5 }],
      spellcasting: { ability: 'wisdom', spells: [{ name: 'Entangle', level: 1, prepared: true }], slots: { 1: { total: 4, expended: 0 } } } } as unknown as FifthEditionCharacterData;
    render(<FifthEditionCharacterView character={character(data)} onRoll={vi.fn()} live={live} rollRules={{ automation: { equipSlots: 'auto' } }} />);
    expect(screen.getByText(/While you are a Black Bear/).textContent).toContain('Its page and hit points are at the table.');
    expect(screen.queryByRole('radio', { name: 'Black Bear' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Hit Points|Revert/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'To hit +3' })[0]).toBeDisabled();
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
  });

  it('shows the character\'s own sheet one tap beside it, unchanged, saying once what is out of use', async () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(block()).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Tamsin' })).toBeTruthy();
    expect(document.querySelector('[data-hit-points]')?.textContent).toBe('31 +5 / 31');
    expect(screen.getAllByText(/held items are out of use until you revert from Black Bear/)).toHaveLength(1);
    expect(within(document.querySelector('[data-equipment-places]') as HTMLElement).getByText('Leather Armor')).toBeTruthy();
    // The state and its Revert stand in both heads.
    expect(document.querySelector('[data-form-state]')?.textContent).toBe('Wild Shape112 min left');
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
    expect(screen.getByText(/Your own attacks are out of use until you revert from Black Bear/)).toBeTruthy();
    expect(screen.queryByText('Opportunity Attack.')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
    expect(screen.getAllByText(/You cannot cast spells as Black Bear/)).toHaveLength(1);
    // Its sentence is no Equipment slots note: the rule that turns it off is Cast's own.
    expect(screen.getByText(/You cannot cast spells as Black Bear/).closest('p')?.textContent).not.toContain('Automation');
  });

  it.each(['suggest', 'manual'])('%s: the attacks and saves work, the sentences stay; Cast is off all the same (its own rule)', async (mode) => {
    await ownPage(mode);
    expect(dieOf('To hit +3')).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Strength Save/ })).toBeEnabled();
    expect(screen.getByText(/Your own attacks are out of use/)).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByText(/You cannot cast spells as Black Bear/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
  });

  it('castInForm on: Cast works in every mode, without the sentence', async () => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots: 'auto', cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<FifthEditionCharacterView character={character(withWeapon())} form={viewOf()} onRoll={vi.fn()} live={live} castInForm rollRules={{ automation: { equipSlots: 'auto' } }} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeEnabled();
    expect(screen.queryByText(/You cannot cast spells/)).toBeNull();
  });

  const withoutForm = () => { const data = druid(); delete (data.hp as { form?: unknown }).form; return data; };
  const lines = () => Array.from(document.querySelectorAll('[data-sheet-root] p')).map((p) => p.textContent?.replace(/\u00a0/g, ' '));

  it('the lines under the abilities say what the form gives and what is the character\'s on the form\'s page, and what counts on the own page', async () => {
    const { unmount } = render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(lines()).toContain("STR, DEX and CON (marked) are the Black Bear's, INT, WIS and CHA are Tamsin's own.");
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(lines().some((l) => /are Tamsin's own/.test(l ?? ''))).toBe(false);
    expect(lines()).toContain('While you are a Black Bear, its AC, Speed, Initiative, STR, DEX and CON count.');
    // Every stat named in it has its symbol: AC, Speed, Initiative, STR, DEX, CON.
    expect(Array.from(document.querySelectorAll('[data-sheet-root] p')).find((p) => /^While you are/.test(p.textContent ?? ''))!.querySelectorAll('svg')).toHaveLength(6);
    unmount();
    // Polymorph: all six scores are the form's, the line says so and the own page names all six. The article follows the name.
    const poly = druid();
    poly.hp!.form!.mind = 'form';
    poly.hp!.form!.name = 'Owlbear';
    render(<FifthEditionCharacterView character={character(poly)} form={viewOf('form')} onRoll={vi.fn()} />);
    expect(lines()).toContain("All six abilities (marked) are the Owlbear's, none are Tamsin's own.");
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(lines()).toContain('While you are an Owlbear, its AC, Speed, Initiative and all six abilities count.');
  });

  it('no line about clicking or long-pressing under the abilities, on the form\'s page or the sheet', () => {
    const { unmount } = render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(document.body.textContent).not.toMatch(/long-press|Click to roll/);
    unmount();
    render(<FifthEditionCharacterView character={character(withoutForm())} onRoll={vi.fn()} />);
    expect(document.body.textContent).not.toMatch(/long-press|Click to roll/);
  });

  const cells = () => Array.from(document.querySelectorAll<HTMLElement>('[data-taken]'));
  const coloured = () => Array.from(document.querySelectorAll('[data-sheet-root] .text-check-ink')).map((e) => e.textContent!.slice(0, 3));

  it('Wild Shape: only symbol, short name and score of the abilities the form gives are in the colour, the character\'s own are not', () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(cells().map((c) => c.dataset.taken)).toEqual(['form', 'form', 'form', 'own', 'own', 'own']);
    expect(cells().some((c) => /bg-check-ink/.test(c.className))).toBe(false);
    expect(coloured()).toEqual(['STR', '15 ', 'DEX', '10 ', 'CON', '14 ']);
  });

  it('Polymorph: all six abilities are marked', () => {
    const poly = druid();
    poly.hp!.form!.mind = 'form';
    render(<FifthEditionCharacterView character={character(poly)} form={viewOf('form')} onRoll={vi.fn()} />);
    expect(coloured().filter((t) => /^[A-Z]{3}$/.test(t))).toEqual(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
  });

  it('the own page and a sheet without a form mark nothing', async () => {
    render(<FifthEditionCharacterView character={character()} form={viewOf()} onRoll={vi.fn()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tamsin' }));
    expect(cells()).toHaveLength(0);
  });

  it('the skills of the form\'s abilities rest on the own page, and roll nothing where the rule is Auto', async () => {
    const skilled = withWeapon({ skills: { athletics: { proficient: false }, stealth: { proficient: false }, perception: { proficient: true } } });
    await ownPage('suggest', skilled);
    const row = (name: RegExp) => document.querySelectorAll('[data-skill-row]')[Array.from(document.querySelectorAll('[data-skill-row]')).findIndex((r) => name.test(r.textContent ?? ''))] as HTMLElement;
    expect(row(/Athletics/).className).toContain('--color-ink');
    expect(row(/Athletics/).tagName).toBe('BUTTON');
    expect(row(/Perception/).className).not.toContain('--color-ink');
    cleanup();
    await ownPage('auto', skilled);
    expect(row(/Athletics/).tagName).toBe('DIV');
    expect(row(/Stealth/).tagName).toBe('DIV');
    expect(row(/Perception/).tagName).toBe('BUTTON');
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

  it('the form\'s Armor Class, speed and initiative, none of the gear\'s bonuses', () => {
    const ring = { name: 'Ring', equipped: true, effects: [{ kind: 'stat', target: 'check.dex', value: 2 }] };
    render(<FifthEditionCharacterView character={character(withWeapon({ inventory: [ring] }))} form={viewOf()} onRoll={vi.fn()} />);
    const text = block().textContent!;
    expect(text).toContain('natural armor');
    expect(text).toMatch(/Initiative\+0/);
    expect(text).toContain('Walk 40 ft.Climb 30 ft.');
    expect(document.querySelector('[data-own-hit-points]')?.textContent).toBe('Tamsin 31 / 31');
  });

  it('what stays on the character counts in the Armor Class and stands on the form\'s page (Conditions, then Active Effects)', () => {
    const shield: EffectView = {
      id: 'fx-shield', targetCharacterId: fifthEditionCharacter().id, remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
      effect: { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } },
    };
    useGameStore.setState({ effects: [shield] });
    try {
      render(<FifthEditionCharacterView character={character({ ...druid(), conditions: ['Charmed'] } as FifthEditionCharacterData)} form={{ ...viewOf(), ac: 13 }} onRoll={vi.fn()} />);
      // The server's view holds the bear's 11 and the effect's 2 (services/transform.ts formViewOf): counted once, never again on the sheet.
      expect(block().textContent).toMatch(/Armor Class13 \(natural armor\)/);
      const heads = Array.from(block().querySelectorAll('h3')).map((h) => h.textContent);
      expect(heads.indexOf('Conditions')).toBeGreaterThan(-1);
      expect(heads.indexOf('Active effects')).toBe(heads.indexOf('Conditions') + 1);
      expect(block().textContent).toContain('Charmed');
      expect(within(block()).getByText('Shield of Faith')).toBeTruthy();
    } finally {
      useGameStore.setState({ effects: [] });
    }
  });

  it('Conditions under its head has no label or symbol of its own, Exhaustion keeps both', () => {
    render(<FifthEditionCharacterView character={character({ ...druid(), conditions: ['Charmed'] } as FifthEditionCharacterData)} form={viewOf()} onRoll={vi.fn()} />);
    const conditions = block().querySelector('[data-fact=Conditions]')!;
    expect(conditions.querySelector('dt')!.className).toContain('sr-only');
    expect(conditions.querySelector('dt svg')).toBeNull();
    expect(conditions.querySelector('dd')!.className).toContain('col-span-2');
    expect(conditions.textContent).toContain('Charmed');
    const exhaustion = block().querySelector('[data-fact=Exhaustion]')!;
    expect(exhaustion.querySelector('dt')!.className).not.toContain('sr-only');
    expect(exhaustion.querySelector('dt svg')).not.toBeNull();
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
