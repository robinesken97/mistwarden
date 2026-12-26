// Added for Mistwarden on 2026-12-18.
/** A character in a form: the sheet opens on the form's page with the values worked out, the character's own sheet one tap beside it. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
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
const block = () => document.body;
const fact = (name: string) => document.querySelector(`[data-head-facts] [aria-label^="${name} "]`)?.getAttribute('aria-label');
const ownTab = () => screen.getByRole('button', { name: /^Tamsin, \d/ });
const formPage = () => screen.queryByRole('button', { name: /^Black Bear, \d/ });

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
    render(<WideSheet character={character(own)} form={viewOf()} onRoll={vi.fn()} />);
    expect(fact('Init.')).toBe('Init. +4');
    expect(resolveCharacterInitiative('FIFTH_EDITION', own)).toMatchObject({ expression: '1d20+4' });
  });
});

describe('the sheet of a character in a form', () => {
  it('opens on the stat block: the form in the head with Revert, its hit points over the own ones, its facts, no mark per field', async () => {
    const revert = vi.fn();
    render(<WideSheet character={character()} form={viewOf('own', revert)} onRoll={vi.fn()} />);
    expect(formPage()?.getAttribute('aria-pressed')).toBe('true');
    expect(block().textContent).toContain('You are a Black Bear.112 min leftRevert');
    expect(formPage()?.getAttribute('aria-label')).toBe('Black Bear, 14 / 19 hit points');
    expect(ownTab().getAttribute('aria-label')).toBe('Tamsin, 31 / 31 hit points');
    expect([fact('AC'), fact('Walk'), fact('Climb')]).toEqual(['AC 11', 'Walk 40', 'Climb 30']);
    expect(block().textContent).toContain('natural armor');
    expect(screen.getByText('Keen Smell')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Revert from Black Bear' }));
    expect(revert).toHaveBeenCalledOnce();
  });

  it('shows the page on a sheet that offers Print, as the table\'s own and the DM\'s do', () => {
    render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} printable />);
    expect(formPage()).toBeTruthy();
  });

  it('a form left on a sheet without a campaign locks nothing and says nothing', () => {
    render(<WideSheet character={character(druid(), null)} onRoll={vi.fn()} rollRules={{ automation: { equipSlots: 'auto' } }} />);
    expect(document.querySelector('[data-form-switch]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Black Bear|at the table|out of use/);
  });

  it('rolls the higher save, a check, a skill and the attack through the sheet\'s roll', async () => {
    const roll = vi.fn();
    render(<WideSheet character={character()} form={viewOf()} onRoll={roll} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wisdom saving throw +6, proficient' }));
    await userEvent.click(screen.getByRole('button', { name: 'Constitution saving throw +5, proficient' }));
    await userEvent.click(screen.getByRole('button', { name: /Nature/ }));
    // Not listed by the block, so it rolls the bear's Dexterity alone.
    await userEvent.click(screen.getByRole('button', { name: /Stealth/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Roll Bite: to hit +3' }));
    expect(roll.mock.calls.map(([expression]) => expression)).toEqual(['1d20+6', '1d20+5', '1d20+7', '1d20+0', '1d20+3']);
    expect(block().querySelectorAll('[data-skill-row]')).toHaveLength(18);
  });

  it('lists the creature\'s actions: the ones that are no attack written out, each attack once, nothing of the character\'s gear', () => {
    render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(block().textContent).toContain('MultiattackThe bear makes two attacks.');
    expect(block().querySelectorAll('[data-attack-entry]')).toHaveLength(1);
    expect(block().textContent).not.toContain('Unarmed Strike');
  });

  it('changes the form\'s hit points on its page only, and says on the own page where they are changed', async () => {
    const hitPoints = vi.fn();
    const live = { hitPoints, setMaxHitPoints: vi.fn(), slotsOnCast: 'manual', concentrationMode: 'manual', pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} live={live} />);
    await userEvent.click(screen.getByRole('button', { name: /^Hit points/ }));
    // The maximum is the creature's: the panel does not offer the character's own there.
    expect(screen.queryByLabelText('Max')).toBeNull();
    await userEvent.type(screen.getByLabelText('Amount'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Damage' }));
    expect(hitPoints).toHaveBeenCalledWith('damage', 7, false);
    await userEvent.click(ownTab());
    expect(screen.queryByLabelText('Amount')).toBeNull();
    expect(screen.queryByRole('button', { name: /Hit points/ })).toBeNull();
  });

  it('away from the table (no page of the form): the own sheet says the form and locks what the table locks', async () => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots: 'auto', cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    const data = { ...druid(), attacks: [{ name: 'Quarterstaff', attackBonus: 3, damageRoll: '1d6', damageType: 'bludgeoning', range: 5 }],
      spellcasting: { ability: 'wisdom', spells: [{ name: 'Entangle', level: 1, prepared: true }], slots: { 1: { total: 4, expended: 0 } } } } as unknown as FifthEditionCharacterData;
    render(<WideSheet character={character(data)} onRoll={vi.fn()} live={live} rollRules={{ automation: { equipSlots: 'auto' } }} />);
    expect(screen.getByText(/While you are a Black Bear/).textContent).toContain('Its page and hit points are at the table.');
    expect(formPage()).toBeNull();
    expect(screen.queryByRole('button', { name: /Hit points|Revert/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Roll Quarterstaff: to hit +3' })[0]).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
  });

  it('shows the character\'s own sheet one tap beside it, unchanged, saying once what is out of use', async () => {
    render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
    await userEvent.click(ownTab());
    expect(ownTab().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText(/held items are out of use until you revert from Black Bear/)).toHaveLength(1);
    expect(screen.getByText('Leather Armor')).toBeTruthy();
    // The state and its Revert stand on both pages.
    expect(block().textContent).toContain('You are a Black Bear.112 min leftRevert');
  });

  const withWeapon = (over: object = {}) => ({
    ...druid(), attacks: [{ name: 'Quarterstaff', attackBonus: 3, damageRoll: '1d6', damageType: 'bludgeoning', range: 5 }],
    spellcasting: { ability: 'wisdom', spells: [{ name: 'Entangle', level: 1, prepared: true }], slots: { 1: { total: 4, expended: 0 } } }, ...over,
  }) as unknown as FifthEditionCharacterData;
  const ownPage = async (equipSlots: string, data = withWeapon(), form = viewOf(), onRoll = vi.fn()) => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots, cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<WideSheet character={character(data)} form={form} onRoll={onRoll} live={live} rollRules={{ automation: { equipSlots } }} />);
    await userEvent.click(ownTab());
  };
  const dieOf = () => screen.getAllByRole('button', { name: 'Roll Quarterstaff: to hit +3' })[0];

  it('Auto: the own attacks, body saves, Initiative and Cast are off, the mind\'s saves still roll', async () => {
    const roll = vi.fn();
    await ownPage('auto', withWeapon(), viewOf(), roll);
    // The head still tells Initiative (a press shows its parts); the press rolls nothing.
    await userEvent.click(document.querySelector('[data-head-facts] [aria-label^="Init"]')!);
    expect(roll).not.toHaveBeenCalled();
    expect(dieOf()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Strength saving throw/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Wisdom saving throw/ })).toBeEnabled();
    expect(screen.getByText(/Your own attacks are out of use until you revert from Black Bear/)).toBeTruthy();
    expect(screen.queryByText('Opportunity Attack.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
    expect(screen.getAllByText(/You cannot cast spells as Black Bear/)).toHaveLength(1);
    // Its sentence is no Equipment slots note: the rule that turns it off is Cast's own.
    expect(screen.getByText(/You cannot cast spells as Black Bear/).parentElement?.textContent).not.toContain('Automation');
  });

  it.each(['suggest', 'manual'])('%s: the attacks and saves work, the sentences stay; Cast is off all the same (its own rule)', async (mode) => {
    await ownPage(mode);
    expect(dieOf()).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Strength saving throw/ })).toBeEnabled();
    expect(screen.getByText(/Your own attacks are out of use/)).toBeTruthy();
    expect(screen.getByText(/You cannot cast spells as Black Bear/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
  });

  it('the proficiency bonus is the form\'s by its rating, and the character\'s where the form keeps their proficiencies', () => {
    const { unmount } = render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(fact('Prof.')).toBe('Prof. +3');
    unmount();
    render(<WideSheet character={character()} form={viewOf('form')} onRoll={vi.fn()} />);
    expect(fact('Prof.')).toBe('Prof. +2');
  });

  describe('a form by a spell says who did it and when it ends', () => {
    const own = (character() as { id: string }).id;
    const under = (spell: string, form: object = {}, row: object | null = {}) => {
      const data = druid();
      Object.assign(data.hp!.form!, { source: { kind: 'spell', name: spell }, mind: 'form', effectId: 'fx', ...form });
      useGameStore.setState({
        tokens: { elowen: { id: 'elowen', name: 'Elowen', characterId: 'c-elowen' }, veiled: { id: 'veiled', name: '', characterId: null } },
        effects: row ? [{ id: 'fx', targetCharacterId: own, remainingRounds: 580, pending: false, concentration: true, canEnd: false, canAccept: false,
          effect: { name: spell, source: { kind: 'spell', name: spell }, modifiers: [], duration: { rounds: 600 }, form: true }, ...row }] : [],
      } as never);
      const { unmount } = render(<WideSheet character={character(data)} form={{ ...viewOf('form'), timeLeft: '58 min left' }} onRoll={vi.fn()} />);
      const text = document.querySelector('[data-form-switch]')!.textContent;
      unmount();
      return text!;
    };
    afterEach(() => useGameStore.setState({ tokens: {}, effects: [] } as never));

    it.each([
      ['the caster by name', under.bind(null, 'Polymorph', {}, { sourceCharacterId: 'c-elowen' }), "Polymorph by Elowen58 min leftConcentrationEnds when the beast has 0 hit points, after 1 hour or with the caster's concentration."],
      ['a caster this member is not sent', under.bind(null, 'Polymorph', {}, {}), "Polymorph58 min leftConcentrationEnds when the beast has 0 hit points, after 1 hour or with the caster's concentration."],
      ['a caster whose token is not on the map', under.bind(null, 'Polymorph', {}, { sourceTokenId: 'gone' }), "Polymorph58 min leftConcentrationEnds when the beast has 0 hit points, after 1 hour or with the caster's concentration."],
      ['a caster whose name is kept back', under.bind(null, 'Polymorph', {}, { sourceTokenId: 'veiled' }), "Polymorph58 min leftConcentrationEnds when the beast has 0 hit points, after 1 hour or with the caster's concentration."],
      ['cast on oneself', under.bind(null, 'Shapechange', {}, { sourceCharacterId: own }), 'Shapechange58 min leftConcentrationEnds when the creature has 0 hit points, after 1 hour or with your concentration.'],
      ['a day long', under.bind(null, 'Animal Shapes', {}, { sourceCharacterId: 'c-elowen' }), "Animal Shapes by Elowen58 min leftConcentrationEnds when the beast has 0 hit points, after 24 hours or with the caster's concentration."],
      ['no concentration holds it', under.bind(null, 'Polymorph', {}, { concentration: false }), 'Polymorph58 min leftEnds when the beast has 0 hit points or after 1 hour.'],
      ['permanent', under.bind(null, 'True Polymorph', { permanent: true }, null), 'True PolymorphEnds when the creature has 0 hit points or when it is dispelled.'],
    ])('%s', (_what, drawn, sentence) => {
      const text = drawn();
      // One state line with its Revert: the parts, then what ends it; the row that said the name again is gone.
      expect(text).toContain(`${sentence}Revert`);
      expect(text).not.toContain('You are');
      expect(text).not.toContain('Unknown creature');
    });

    it('only Wild Shape puts its ringed paw in the head', () => {
      const data = druid();
      const shown = (source: { kind: string; name: string }) => {
        Object.assign(data.hp!.form!, { source });
        const { unmount } = render(<WideSheet character={character(data)} form={viewOf('form')} onRoll={vi.fn()} />);
        const name = data.hp!.form!.name;
        const paw = !!screen.queryByRole('button', { name: `${source.name}: ${name}` });
        unmount();
        return paw;
      };
      expect(shown({ kind: 'feature', name: 'Wild Shape' })).toBe(true);
      expect(shown({ kind: 'spell', name: 'Polymorph' })).toBe(false);
    });

    it('a Wild Shape has no such line', () => {
      expect(under('Wild Shape', { source: { kind: 'feature', name: 'Wild Shape' } })).not.toContain('Ends ');
    });

    it('says the hit points of the page that shows once: the big figure under the switch, not its segment too', async () => {
      const data = druid();
      Object.assign(data.hp!.form!, { source: { kind: 'spell', name: 'Polymorph' }, mind: 'form' });
      render(<WideSheet character={character(data)} form={viewOf('form')} onRoll={vi.fn()} />);
      expect([formPage()!.textContent, ownTab().textContent]).toEqual(['Black Bear', 'TTamsin31 / 31']);
      expect(formPage()!.getAttribute('aria-label')).toBe('Black Bear, 14 / 19 hit points');
      await userEvent.click(ownTab());
      expect([formPage()!.textContent, ownTab().textContent]).toEqual(['Black Bear14 / 19', 'TTamsin']);
      cleanup();
      // Wild Shape keeps both, as its sketch has them.
      render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
      expect(formPage()!.textContent).toBe('Black Bear14 / 19');
    });
  });

  it('castInForm on: Cast works in every mode, without the sentence', async () => {
    const live = { slotsOnCast: 'manual', concentrationMode: 'manual', equipSlots: 'auto', cast: vi.fn(), markSlot: vi.fn(), pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<WideSheet character={character(withWeapon())} form={viewOf()} onRoll={vi.fn()} live={live} castInForm rollRules={{ automation: { equipSlots: 'auto' } }} />);
    await userEvent.click(ownTab());
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeEnabled();
    expect(screen.queryByText(/You cannot cast spells/)).toBeNull();
  });

  const withoutForm = () => { const data = druid(); delete (data.hp as { form?: unknown }).form; return data; };
  const lines = () => Array.from(document.querySelectorAll('p')).map((p) => p.textContent?.replace(/\u00a0/g, ' '));

  it('the lines under the abilities say what the form gives and what is the character\'s on the form\'s page, and what counts on the own page', async () => {
    const { unmount } = render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(lines()).toContain("STR, DEX and CON are the Black Bear's, INT, WIS and CHA are Tamsin's own.");
    await userEvent.click(ownTab());
    expect(lines().some((l) => /are Tamsin's own/.test(l ?? ''))).toBe(false);
    expect(lines()).toContain('While you are a Black Bear, its AC, Speed, Initiative, STR, DEX and CON count.');
    unmount();
    // Polymorph: all six scores are the form's, the own page names all six. The article follows the name.
    const poly = druid();
    poly.hp!.form!.mind = 'form';
    poly.hp!.form!.name = 'Owlbear';
    render(<WideSheet character={character(poly)} form={viewOf('form')} onRoll={vi.fn()} />);
    // Polymorph leaves none of the character's own scores: no line says so.
    expect(lines().some((l) => /All six abilities are/.test(l ?? ''))).toBe(false);
    await userEvent.click(ownTab());
    expect(lines()).toContain('While you are an Owlbear, its AC, Speed, Initiative and all six abilities count.');
  });

  it('no line about clicking or long-pressing under the abilities, on the form\'s page or the sheet', () => {
    const { unmount } = render(<WideSheet character={character()} form={viewOf()} onRoll={vi.fn()} />);
    expect(document.body.textContent).not.toMatch(/long-press|Click to roll/);
    unmount();
    render(<WideSheet character={character(withoutForm())} onRoll={vi.fn()} />);
    expect(document.body.textContent).not.toMatch(/long-press|Click to roll/);
  });

  it('the skills of the form\'s abilities rest on the own page, and roll nothing where the rule is Auto', async () => {
    const skilled = withWeapon({ skills: { athletics: { proficient: false }, stealth: { proficient: false }, perception: { proficient: true } } });
    await ownPage('suggest', skilled);
    const row = (name: RegExp) => document.querySelectorAll('[data-skill-row]')[Array.from(document.querySelectorAll('[data-skill-row]')).findIndex((r) => name.test(r.textContent ?? ''))] as HTMLElement;
    expect(row(/Athletics/).innerHTML).toContain('text-ink-muted');
    expect(row(/Athletics/).tagName).toBe('BUTTON');
    expect(row(/Perception/).innerHTML).toContain('text-base leading-5 text-ink"');
    cleanup();
    await ownPage('auto', skilled);
    expect(row(/Athletics/).tagName).toBe('DIV');
    expect(row(/Stealth/).tagName).toBe('DIV');
    expect(row(/Perception/).tagName).toBe('BUTTON');
  });

  it('Beast Spells casts in a Wild Shape, never in a Polymorph', async () => {
    const data = withWeapon({ features: [{ name: 'Beast Spells', description: '' }] });
    await ownPage('auto', data);
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeEnabled();
    expect(screen.getByText(/no material component/)).toBeTruthy();
    cleanup();
    const form = { ...data.hp!.form!, mind: 'form' as const };
    await ownPage('auto', { ...data, hp: { ...data.hp!, form } } as FifthEditionCharacterData, viewOf('form'));
    expect(screen.getByRole('button', { name: 'Cast Entangle' })).toBeDisabled();
    // The spell replaces the mind as well.
    expect(screen.queryByRole('button', { name: /^Wisdom saving throw/ })).toBeNull();
  });

  it('names the spell held on the form\'s page, with End', async () => {
    const endConcentration = vi.fn();
    const live = { endConcentration, slotsOnCast: 'manual', concentrationMode: 'manual', pendingHeal: null, concentrationCheck: null } as unknown as SheetLive;
    render(<WideSheet character={character(withWeapon({ concentration: { spell: 'Moonbeam' } }))} form={viewOf()} onRoll={vi.fn()} live={live} />);
    expect(screen.getAllByText('Moonbeam').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'End concentration on Moonbeam' }));
    expect(endConcentration).toHaveBeenCalledOnce();
  });

  it('the form\'s Armor Class, speed and initiative, none of the gear\'s bonuses', () => {
    const ring = { name: 'Ring', equipped: true, effects: [{ kind: 'stat', target: 'check.dex', value: 2 }] };
    render(<WideSheet character={character(withWeapon({ inventory: [ring] }))} form={viewOf()} onRoll={vi.fn()} />);
    expect([fact('AC'), fact('Init.'), fact('Walk'), fact('Climb')]).toEqual(['AC 11', 'Init. +0', 'Walk 40', 'Climb 30']);
  });

  it('what stays on the character counts in the Armor Class and stands on the form\'s page (Conditions, then Active Effects)', () => {
    const shield: EffectView = {
      id: 'fx-shield', targetCharacterId: fifthEditionCharacter().id, remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
      effect: { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } },
    };
    useGameStore.setState({ effects: [shield] });
    try {
      render(<WideSheet character={character({ ...druid(), conditions: ['Charmed'] } as FifthEditionCharacterData)} form={{ ...viewOf(), ac: 13 }} onRoll={vi.fn()} />);
      // The server's view holds the bear's 11 and the effect's 2 (services/transform.ts formViewOf): counted once, never again on the sheet.
      expect(fact('AC')).toBe('AC 13');
      expect(screen.getAllByText('Charmed').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Shield of Faith').length).toBeGreaterThan(0);
    } finally {
      useGameStore.setState({ effects: [] });
    }
  });

  it('is the character\'s own sheet without a form', () => {
    const data = druid();
    delete (data.hp as { form?: unknown }).form;
    render(<WideSheet character={character(data)} form={viewOf()} />);
    expect(screen.queryByRole('group', { name: 'Which sheet' })).toBeNull();
    expect(screen.queryByText(/out of use/)).toBeNull();
  });
});
