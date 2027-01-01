// Added for Mistwarden on 2026-12-23.
/**
 * The new sheet's Attacks, Actions and Reactions (sheet/tab-sheet): what the old sheet's attack list and turn card do
 * (attackOptions, attackDamageRule, riderSpend, turnCard, bonusMoves tests), held against the new rows.
 *
 * Divine Smite, where "Undead or fiend" is asked (kind unknown) and when the slot goes:
 *            | aimed (a target can be chosen)                     | by hand (no target will come)
 *  app dice  | at the hit, never at the switch (after "Without    | at the switch, in the slot window; one slot with the
 *            | target": at the damage roll). One slot, with the   | damage roll, which does not ask again
 *            | damage.                                            |
 *  real dice | cannot happen: target choice is off                | at the switch (in the slot window, else under it);
 *            |                                                    | one slot as the switch goes on, back with it off in
 *            |                                                    | the same turn, nothing rolled
 * App dice, aimed, no slot left to spend at the hit (slots by hand or "Keep slot"): the hit still asks "Undead or fiend",
 * only that, only where the viewer does not know the kind. No level, nothing spent, the answer counts for that one hit.
 * Aimed cases: target/__tests__/TargetBar.test.tsx. Slots taken off by hand (the table's rule): no slot moves in any case.
 */
import { useState, type FC } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { cancelTargets, useTargets } from '@/stores/targetStore';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { ToastProvider } from '@/contexts/ToastContext';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { recordRiderUses, takeBackRiderUse, type RiderSpend } from '@/utils/sheetMechanics';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { recklessEffect } from '@/utils/rules/effects';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { TurnEconomy } from '@/types/economy';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { attackGlyph, damageLines } from '../tab-sheet/fight/model';
import { creatureGlyph } from '../tab-sheet/fight/creatureGlyph';
import { carriedGlyph } from '@/utils/libraryRowContent';
import spear from '@/assets/library-icons/choice-barbed-spear.svg?url';
import Actions from '../tab-sheet/Actions';
import plainSword from '../tab-sheet/fight/sword.svg?url';
import horns from '../tab-sheet/fight/bull-horns.svg?raw';
import Attacks from '../tab-sheet/Attacks';
import { useHidden } from '../tab-sheet/hiding';
import Reactions from '../tab-sheet/Reactions';
import { sheetCore } from '../model/core';
import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { TabProps } from '../types';
import { bear, character } from './fixtures';

const socket = vi.hoisted(() => ({
  takeStandardAction: vi.fn(async () => ({ ok: true })), setEconomy: vi.fn(async () => ({ ok: true })), startContest: vi.fn(async () => ({ ok: true })),
  emitEffectEnd: vi.fn(), emitEffectApply: vi.fn(async () => ({ ok: true, applied: [], pending: [] })), emitEffectMark: vi.fn(async () => ({ ok: true })),
  askThrow: vi.fn(async () => ({ ok: true, expression: '1d20+1' })), rollStealth: vi.fn(async () => ({ ok: true, total: 15 })), on: vi.fn(), off: vi.fn(),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));
const showToast = vi.hoisted(() => vi.fn());
const table = vi.hoisted(() => ({ campaign: null as object | null }));
vi.mock('@/contexts/CampaignContext', async (original) => ({ ...(await original<object>()), useOptionalCampaign: () => table.campaign }));
vi.mock('@/contexts/ToastContext', async (original) => ({ ...(await original<object>()), useToast: () => ({ showToast }) }));

const stats = { strength: { score: 16 }, dexterity: { score: 12 } };
const unarmed = [{ name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning', range: 5 }];
const heavySwing = {
  name: 'Heavy Swing',
  effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [{ kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true }] }],
};
const sheetOf = (more: object) => ({ level: 5, proficiencyBonus: 3, speed: 30, stats, attacks: unarmed, ...more }) as unknown as FifthEditionCharacterData;
const fighter = sheetOf({ classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [heavySwing], inventory: [{ name: 'Greatsword', equipped: true }, { name: 'Longbow', equipped: true }] });
const paladin = sheetOf({
  classes: [{ name: 'Paladin', level: 5 }], inventory: [{ name: 'Longsword', equipped: true }], featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
  spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 0 } }, spells: [] },
});

const roll = { attack: vi.fn(), damage: vi.fn(), record: vi.fn(), cast: vi.fn() };
/** Saves a test holds open: each call answers one, `false` putting its sheet back as the real save does. */
const held: ((ok: boolean) => void)[] = [];
let picks: Record<string, { name: string; id: string }[]> = {};
type Extra = { part?: FC<TabProps>; view?: boolean; refuse?: boolean; /** Another player's character, controlled only: the sheet is not this viewer's to change. */ controlled?: boolean; rules?: TabProps['props']['rollRules']; hit?: { name: string; then: 'roll' | 'offer'; at: number } | null; crit?: string | null; kill?: string; realDice?: boolean; form?: SheetForm; hold?: () => boolean; ammo?: SheetLive['ammoCharges'] };
/** A tab as Sheet.tsx draws it, its rolls caught: the save writes the use back as the sheet's own would. */
function Tab({ start, part: Part = Attacks, view, refuse, controlled, rules, hit = null, crit = null, kill, realDice, hold, form, ammo }: Extra & { start: FifthEditionCharacterData }) {
  const [sheet, setSheet] = useState(start);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const riderPicks = useState({});
  picks = riderPicks[0];
  const props = { character: character(sheet, { campaignId: 'k1' }), onRoll: view ? undefined : roll.damage, rollRules: rules, realDice, form };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const live = { slotsOnCast: 'auto', ammoCharges: ammo, cast: roll.cast, recordRiders: async (uses: RiderSpend[]) => {
    roll.record(uses);
    if (refuse) return false;
    setSheet((now) => recordRiderUses(now, uses));
    if (!hold?.()) return true;
    const ok = await new Promise<boolean>((answer) => { held.push(answer); });
    if (!ok) setSheet((now) => uses.reduce((left, u) => takeBackRiderUse(left, u.id, u.spend), now));
    return ok;
  }, takeBackRider: (id: string, pool?: number | 'pact') => setSheet((now) => takeBackRiderUse(now, id, pool)) } as unknown as SheetLive;
  const sheetRoll = { rollAttack: roll.attack, roll: roll.damage, riderPicks, hitFor: hit, critFor: crit, killFor: kill ?? null } as unknown as TabProps['roll'];
  return <Part data={core.data} mods={core.mods} core={core} roll={sheetRoll} live={controlled ? undefined : live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />;
}
const draw = (props: React.ComponentProps<typeof Tab>) => {
  // The turn's moves read the sheet through the query, as in a session.
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('c1'), props.start);
  return render(<Tab {...props} />, { wrapper: ({ children }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  cleanup();
  for (const f of [...Object.values(socket), ...Object.values(roll)]) f.mockClear();
  useGameStore.getState().clearGameState();
  table.campaign = null;
});

describe('Attacks', () => {
  it('says on a row that its ammunition is gone, unless the table counts none', () => {
    const archer = (arrows: number) => sheetOf({ inventory: [{ name: 'Longbow', equipped: true }, { name: 'Arrows', quantity: arrows }, { name: 'Greatsword', equipped: true }] });
    draw({ start: archer(0), ammo: 'suggest' });
    expect(screen.getAllByText('No arrows left for Longbow')).toHaveLength(1);
    cleanup();
    draw({ start: archer(3), ammo: 'auto' });
    expect(screen.queryByText(/No arrows/)).toBeNull();
    cleanup();
    draw({ start: archer(0), ammo: 'manual' });
    expect(screen.queryByText(/No arrows/)).toBeNull();
  });

  it('lists the weapons first and Unarmed Strike last, unless the stored rows say their own order', () => {
    const titles = () => [...document.querySelectorAll('[data-attack-entry]')].map((e) => e.getAttribute('data-attack-entry'));
    draw({ start: fighter });
    expect(titles()).toEqual(['Greatsword', 'Longbow', 'Unarmed Strike']);
    cleanup();
    draw({ start: sheetOf({ attacks: [...unarmed, { name: 'Claw', attackBonus: 2, damageRoll: '1d4' }] }) });
    expect(titles()).toEqual(['Unarmed Strike', 'Claw']);
  });

  it('starts every roll of a stacked attack on one line: 12 after each die, 8 only beside each other', () => {
    // The gap a roll has where it stands: the stacked one once its rolls say they broke.
    const gaps = () => [...document.querySelector('[data-rolls]')!.querySelectorAll('[data-roll-line]')].map((line) =>
      (line.closest('[data-stacked]') && line.className.includes('[[data-stacked]_&]:gap-3') ? 'gap-3' : line.className.match(/(?:^| )(gap-\d)(?: |$)/)![1]));
    draw({ start: paladin });
    expect(gaps().slice(0, 2)).toEqual(['gap-3', 'gap-2']);
    cleanup();
    // jsdom lays nothing out: the damage column is put under the die to hit.
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) { return this.previousElementSibling ? 48 : 0; } });
    try {
      draw({ start: paladin });
      expect(gaps().length).toBeGreaterThan(1);
      expect(new Set(gaps())).toEqual(new Set(['gap-3']));
    } finally {
      delete (HTMLElement.prototype as { offsetTop?: number }).offsetTop;
    }
  });

  it('offers the −5 / +10 option on the heavy weapon only; on, it takes 5 from the roll and adds 10 to the damage', async () => {
    draw({ start: fighter });
    const toggle = screen.getByRole('switch', { name: 'Heavy Swing on Greatsword' });
    expect(screen.queryByRole('switch', { name: 'Heavy Swing on Longbow' })).toBeNull();
    await userEvent.click(toggle);
    await userEvent.click(button('Roll Greatsword: to hit +1'));
    expect(roll.attack).toHaveBeenLastCalledWith('1d20+1', 'Greatsword Attack');
    expect(screen.getByText('−5 to hit')).toBeInTheDocument();
    await userEvent.click(button('Roll Greatsword: damage 2d6+3+10'));
    expect(roll.damage.mock.lastCall).toEqual(['2d6+3+10', 'Greatsword Damage (slashing, Heavy Swing +10)', [{ expression: '2d6+3', type: 'slashing' }, { expression: '10', type: 'slashing' }], true]);
    // After a critical hit the dice are doubled, the 10 is not.
    cleanup();
    draw({ start: fighter, crit: 'Greatsword' });
    await userEvent.click(screen.getByRole('switch', { name: 'Heavy Swing on Greatsword' }));
    await userEvent.click(button(/^Roll Greatsword: Crit.* 4d6\+3\+10$/));
    expect(roll.damage.mock.lastCall![0]).toBe('4d6+3+10');
  });

  it('rolls the attack of a carried flask that deals no damage at once, with no damage to roll', async () => {
    draw({ start: sheetOf({ classes: [{ name: 'Fighter', level: 5 }], inventory: [{ name: "Alchemist's Fire (flask)", quantity: 1 }, { name: 'Acid (vial)' }, { name: 'Oil (flask)', quantity: 0 }] }) });
    expect([...document.querySelectorAll('[data-attack-entry]')].map((e) => e.getAttribute('data-attack-entry'))).toEqual(["Alchemist's Fire (flask)", 'Acid (vial)', 'Unarmed Strike']);
    const press = screen.getByRole('button', { name: /^Roll Alchemist's Fire \(flask\): to hit/ });
    await userEvent.click(press);
    expect(roll.attack).toHaveBeenLastCalledWith(expect.stringMatching(/^1d20[+-]\d$/), "Alchemist's Fire (flask) Attack");
    expect(screen.queryByRole('button', { name: /Alchemist's Fire \(flask\): damage/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Roll Acid (vial): damage 2d6' })).toBeInTheDocument();
  });

  it('doubles the dice after a critical hit', async () => {
    draw({ start: fighter, crit: 'Greatsword' });
    await userEvent.click(button(/^Roll Greatsword: Crit.* 4d6\+3$/));
    expect(roll.damage.mock.lastCall![0]).toBe('4d6+3');
  });

  it('rolls the damage by itself once for a hit the table settles, and not for one it only offers', () => {
    const view = draw({ start: fighter, hit: { name: 'Greatsword', then: 'offer', at: 1 } });
    expect(roll.damage).not.toHaveBeenCalled();
    expect(screen.getByText(/Roll the damage if it hits/)).toBeInTheDocument();
    expect(screen.getByText('Automation, Attack and damage')).toBeInTheDocument();
    view.rerender(<Tab start={fighter} hit={{ name: 'Greatsword', then: 'roll', at: 2 }} />);
    view.rerender(<Tab start={fighter} hit={{ name: 'Greatsword', then: 'roll', at: 2 }} />);
    expect(roll.damage).toHaveBeenCalledTimes(1);
    expect(roll.damage.mock.lastCall).toEqual(['2d6+3', 'Greatsword Damage (slashing)', [{ expression: '2d6+3', type: 'slashing' }], true]);
    expect(screen.getByText(/A hit: the app rolled the damage/)).toBeInTheDocument();
    // The next attack's hit rolls again.
    view.rerender(<Tab start={fighter} hit={{ name: 'Greatsword', then: 'roll', at: 3 }} />);
    expect(roll.damage).toHaveBeenCalledTimes(2);
  });

  it('rolls the critical damage by itself after a natural 20, and only shows the damage where no hit is told', () => {
    draw({ start: fighter });
    expect(roll.damage).not.toHaveBeenCalled();
    expect(screen.queryByText(/Roll the damage if it hits/)).toBeNull();
    button('Roll Greatsword: damage 2d6+3');
    cleanup();
    draw({ start: fighter, crit: 'Greatsword', hit: { name: 'Greatsword', then: 'roll', at: 3 } });
    expect(roll.damage.mock.lastCall![0]).toBe('4d6+3');
  });

  it('says a note waiting for a critical hit or a kill on the attack that killed, and before that among its facts', async () => {
    const cleaver = sheetOf({ classes: fighter.classes, inventory: fighter.inventory, featuresAndTraits: [{ name: 'Heavy Swing', effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [
      { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' },
    ] }] }] });
    draw({ start: cleaver, kill: 'Greatsword' });
    expect(screen.getByText('Bonus action: one melee weapon attack (Heavy Swing)')).toBeInTheDocument();
    cleanup();
    draw({ start: cleaver, crit: 'Greatsword' });
    expect(screen.getByText('Bonus action: one melee weapon attack (Heavy Swing)')).toBeInTheDocument();
    cleanup();
    draw({ start: cleaver, kill: 'Longbow' });
    expect(screen.queryByText('Bonus action: one melee weapon attack (Heavy Swing)')).toBeNull();
    await userEvent.click(button('Greatsword'));
    expect(screen.getByText(/after a critical hit or a kill \(Heavy Swing\)/)).toBeInTheDocument();
  });

  it('has Improved Divine Smite on from the start, and keeps it off once it is switched off', async () => {
    draw({ start: { ...paladin, featuresAndTraits: [{ name: 'Improved Divine Smite', description: '', ...srdFeatureBlocks('Improved Divine Smite') }] } as FifthEditionCharacterData });
    const smite = () => screen.getByRole('switch', { name: 'Improved Divine Smite on Longsword' });
    expect(smite()).toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Improved Divine Smite on Unarmed Strike' })).toBeNull();
    await userEvent.click(button('Roll Longsword: damage 1d8+3+1d8'));
    await userEvent.click(smite());
    expect(smite()).not.toBeChecked();
    await userEvent.click(button('Roll Longsword: damage 1d8+3'));
    expect(smite()).not.toBeChecked();
    await userEvent.click(smite());
    button('Roll Longsword: damage 1d8+3+1d8');
  });

  it('spends the smite slot with the damage roll, not with the switch', async () => {
    draw({ start: paladin });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement); // nothing targeted: asked
    expect(roll.record).not.toHaveBeenCalled();
    await userEvent.click(button('Roll Longsword: damage 1d8+3+2d8'));
    expect(roll.record).toHaveBeenCalledTimes(1);
  });

  it('asks about Undead or Fiend where the kind of target is not known, also with one slot level; a known kind asks nothing', async () => {
    const smite = () => screen.getByRole('switch', { name: 'Divine Smite on Longsword' });
    const versus = () => screen.queryByRole('switch', { name: 'Undead or fiend' });
    draw({ start: paladin });
    await userEvent.click(smite());
    expect(versus()!.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(versus()!);
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement);
    await userEvent.click(button('Roll Longsword: damage 1d8+3+3d8'));
    expect(roll.record).toHaveBeenCalledTimes(1);
    cleanup();
    act(() => useGameStore.setState({ tokens: { b: { id: 'b', name: 'Bandit', characterId: null, statBlock: { creatureType: 'Medium humanoid' } } as never }, selectedTokenId: 'b' }));
    draw({ start: paladin });
    await userEvent.click(smite());
    expect(versus()).toBeNull();
    button('Roll Longsword: damage 1d8+3+2d8');
  });

  it('keeps the smite\'s die for a target picked after an untouched Undead or Fiend switch', async () => {
    draw({ start: paladin });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement);
    act(() => useGameStore.setState({ tokens: { z: { id: 'z', name: 'Zombie', characterId: null, statBlock: { creatureType: 'Medium undead' } } as never }, selectedTokenId: 'z' }));
    button('Roll Longsword: damage 1d8+3+3d8');
  });

  it('opens the slot level on the pick\'s answer, not on one that was left unpicked', async () => {
    draw({ start: paladin });
    const versus = () => screen.getByRole('switch', { name: 'Undead or fiend' });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement);
    await userEvent.click(button('Slot level for Divine Smite'));
    await userEvent.click(versus());
    await userEvent.keyboard('{Escape}');
    await userEvent.click(button('Slot level for Divine Smite'));
    expect(versus().getAttribute('aria-checked')).toBe('false');
  });

  it('switches the smite off when no slot is left', () => {
    draw({ start: { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 4 } } as never } } });
    expect(screen.getByRole('switch', { name: 'Divine Smite on Longsword' })).toBeDisabled();
  });

  it('is read in view: nothing to roll, no switch, the figures stay', () => {
    draw({ start: fighter, view: true });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Roll / })).toBeNull();
    expect(screen.getByText('Greatsword')).toBeTruthy();
    expect(screen.getByText('Longbow')).toBeTruthy();
  });

  it('takes the damage type out of an old sheet\'s typed damage: the dice roll, the word is the symbol', async () => {
    draw({ start: sheetOf({ attacks: [{ name: 'Club', attackBonus: 5, damageRoll: '1d8 + 3 slashing damage', damageType: '', range: 5 }] }) });
    await userEvent.click(button(/^Roll Club: damage 1d8 ?\+ ?3$/));
    expect(roll.damage.mock.calls[0]![0]).toBe('1d8 + 3');
    expect(roll.damage.mock.calls[0]![2]).toEqual([{ expression: '1d8 + 3', type: 'slashing' }]);
    expect(screen.queryByText(/slashing damage/)).toBeNull();
    const read = (damageRoll: string, damageType = '') => damageLines({ damageRoll, damageType } as never)[0];
    expect(read('1d8 slashing', 'Slashing')).toEqual({ roll: '1d8', type: 'Slashing' });
    // What would roll something else stays text: two grips are no division, and the word must be the stored type.
    expect(read('1d8/1d10 slashing').roll).toBe('1d8/1d10 slashing');
    expect(read('1d8+3 / 1d10+3 slashing').roll).toBe('1d8+3 / 1d10+3 slashing');
    expect(read('1d10 fire', 'slashing')).toEqual({ roll: '1d10 fire', type: 'slashing' });
  });

  it('rolls every part of a transformation\'s "plus" damage from the sheet', async () => {
    draw({ start: sheetOf({ attacks: [{ name: 'Bite', attackBonus: 4, damageRoll: '1d10 + 2', damageType: 'piercing', range: 5, damageParts: [{ expression: '1d10+2', type: 'piercing' }, { expression: '1d10', type: 'poison' }] }] }) });
    await userEvent.click(button(/^Roll Bite: damage/));
    expect(roll.damage.mock.calls[0]![0]).toBe('1d10 + 2+1d10');
  });

  it('marks an off-hand attack on its ring and keeps the words off its line', () => {
    draw({ start: sheetOf({ classes: [{ name: 'Rogue', level: 3 }], inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }] }) });
    expect(screen.getByText('Dagger (Off-hand)')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Bonus action' })).toBeTruthy();
    expect(screen.queryByText('Bonus action')).toBeNull();
  });

  it('shows no row for a smite to someone who only looks', () => {
    draw({ start: paladin, view: true });
    expect(screen.getByText('Longsword')).toBeTruthy();
    expect(screen.queryByText('Divine Smite')).toBeNull();
  });

  it('has no smite under Unarmed Strike: it adds to a weapon\'s damage (SRD 5.1)', () => {
    draw({ start: paladin });
    expect(screen.getByRole('switch', { name: 'Divine Smite on Longsword' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Divine Smite on Unarmed Strike' })).toBeNull();
  });

  it('says the reach once while open, and the damage facts carry their symbols', async () => {
    draw({ start: paladin });
    const entry = document.querySelector<HTMLElement>('[data-attack-entry="Longsword"]')!;
    expect(entry.querySelector('.row')!.textContent).toContain('Melee 5 ft');
    await userEvent.click(screen.getByRole('button', { name: 'Longsword' }));
    expect(entry.querySelector('.row')!.textContent).not.toContain('Melee 5 ft');
    expect(entry.querySelector('dl')!.textContent).toContain('Reach');
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement); // nothing targeted: asked
    const damage = [...entry.querySelectorAll<HTMLElement>('p.parts-line')].find((line) => line.textContent!.includes('Damage'))!;
    expect(damage.querySelector('[data-term="die"] [role="img"][aria-label="Slashing"]')).toBeTruthy();
    expect(damage.querySelector('[role="img"][aria-label="Radiant"]')).toBeTruthy();
  });

  it('keeps the die drawing of a viewer at its own height: the air under the attack is the air above it', () => {
    draw({ start: fighter, view: true });
    expect(document.querySelector('[data-attack-entry] .h-6.w-10')).toBeTruthy();
  });
});

describe('Flurry of Blows', () => {
  // A sweep takes the whole action, so the bonus action's unarmed strikes never offer it.
  const whirlwind = { name: 'Whirlwind Attack', effects: [{ name: 'Whirlwind Attack', source: { kind: 'feature', name: 'Whirlwind Attack' }, modifiers: [{ kind: 'attackOption', on: 'melee', sweep: { ofSelf: 5 } }] }] };
  const monk = sheetOf({ classes: [{ name: 'Monk', level: 5 }], featuresAndTraits: [whirlwind, { name: 'Ki', description: '', pool: { max: 5, used: 0, recharge: 'short' } }] });

  it('is not offered to a player who only controls the character', () => {
    draw({ start: monk, controlled: true });
    const names = [...document.querySelectorAll('[data-attack-entry]')].map((e) => e.getAttribute('data-attack-entry'));
    expect(names).toContain('Unarmed Strike');
    expect(names).not.toContain('Flurry of Blows');
  });

  it('offers no switch of an attack that takes the whole action', () => {
    draw({ start: monk });
    expect([...document.querySelectorAll('[data-attack-entry]')].map((e) => e.getAttribute('data-attack-entry'))).toContain('Flurry of Blows');
    const row = (name: string) => within(document.querySelector<HTMLElement>(`[data-attack-entry="${name}"]`)!);
    expect(row('Unarmed Strike').getByRole('switch', { name: /Whirlwind/ })).toBeInTheDocument();
    expect(row('Flurry of Blows').queryByRole('switch', { name: /Whirlwind/ })).not.toBeInTheDocument();
  });
});

describe('attack symbols', () => {
  it('asks a carried item before the creature symbol in its name', () => {
    const inventory = [{ name: 'Horn Bow', equipped: true, kind: 'weapon' }] as never[];
    expect(attackGlyph('Horn Bow', 0, inventory, [])).not.toBe(creatureGlyph('Horn Bow'));
  });

  it('draws a creature\'s own attack by its name, never a named item', () => {
    const own = ['Bite', 'Claws', 'Hooves', 'Horns', 'Tail'].map(creatureGlyph);
    expect(new Set(own).size).toBe(5);
    expect(own.every(Boolean)).toBe(true);
    expect(creatureGlyph('Horn of Blasting')).toBeUndefined();
    expect(attackGlyph('Hooves', undefined, [], [])).toBe(creatureGlyph('Hooves'));
  });

  it('shows a carried weapon with the Inventory\'s own picture, a javelin with the spear', () => {
    const inventory = [{ name: 'Longsword', equipped: true, kind: 'weapon' }, { name: 'Javelin', equipped: true, kind: 'weapon' }] as never[];
    const [sword, javelin] = inventory as unknown as { name: string; kind: string }[];
    expect(attackGlyph('Longsword', undefined, inventory, [])).toBe(carriedGlyph(sword!));
    expect(attackGlyph('Javelin', undefined, inventory, [])).toBe(carriedGlyph(javelin!));
    expect(carriedGlyph(javelin!)).toBe(spear);
    expect(carriedGlyph(sword!)).not.toBe(spear);
    // The plain sword of bogen-final, on the Sheet, in the Inventory and on the Opportunity Attack.
    for (const name of ['Longsword', '+1 Longsword']) expect(carriedGlyph({ name, kind: 'weapon' } as never)).toBe(plainSword);
    expect(carriedGlyph({ name: 'Greatsword', kind: 'weapon' } as never)).not.toBe(plainSword);
    // Horn.svg is 0.7 px high by its drawing: the view box sits on its ink.
    expect(horns).toContain('viewBox="0 -14.85 512 512"');
  });
});

const fight = (economy: Partial<TurnEconomy> = {}) => act(() => useGameStore.setState({
  combat: { active: true, round: 1, currentTokenId: 't', turnId: 'r1-t', combatants: [{ tokenId: 't', mapId: 'm1', name: 'Aldric', characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...economy } }] } as never,
}));

describe('riders on a typed attack', () => {
  const typed = (name: string, more: FifthEditionCharacterData = paladin) => ({ ...more, inventory: [], attacks: [{ name, attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5 }] }) as FifthEditionCharacterData;
  const rider = (name: string) => screen.queryByRole('switch', { name });

  it('offers what the SRD weapon of that name allows, never by the typed range', () => {
    draw({ start: typed('Longsword') });
    expect(rider('Divine Smite on Longsword')).toBeTruthy();
    cleanup();
    draw({ start: typed('Rapier', rogue) });
    expect(rider('Sneak Attack on Rapier')).toBeTruthy();
    for (const name of ['Shocking Grasp', 'Longsword of Fire']) {
      cleanup();
      draw({ start: typed(name) });
      expect(rider(`Divine Smite on ${name}`)).toBeNull();
    }
  });
});

describe('Actions', () => {
  it('reads as one line out of a fight', () => {
    draw({ start: fighter, part: Actions });
    expect(screen.getByText('Use an Object')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use Dodge' })).toBeNull();
    for (const name of ['Grapple', 'Shove']) expect(screen.getByText(name)).toBeTruthy();
  });

  it('dims its buttons and rows at 0 hit points, as the attacks are', async () => {
    fight();
    draw({ start: sheetOf({ hp: { current: 0, maximum: 20, temporary: 0 } }), part: Actions });
    // The words are muted ink and stay whole; the 0.42 is the symbol's, never the button's fill.
    expect(button('Use Dodge').closest('.grid')!.className).not.toContain('opacity-[.42]');
    expect(screen.getByText('Dodge').className).toContain('text-ink-muted');
    expect(button('Use Dodge').querySelector('.opacity-\\[\\.42\\]')).toBeTruthy();
    await userEvent.click(button('More'));
    expect(button('Use Help').closest('[data-turn-action]')!.querySelector('.row')!.className).toContain('text-ink-muted');
  });

  it('takes an action, shows the others behind More, asks Ready its trigger', async () => {
    fight();
    draw({ start: fighter, part: Actions });
    await userEvent.click(button('Use Dodge'));
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'dodge' });
    expect(screen.queryByRole('button', { name: 'Use Help' })).toBeNull();
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Ready'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Trigger' }), 'the door opens{Enter}');
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'ready', trigger: 'the door opens' });
  });

  it('readies a spell of one action with its slot, and says what that takes', async () => {
    fight();
    const spell = (name: string, level: number, castingTime: string) => ({ name, level, castingTime, prepared: true, ritual: false, concentration: false });
    draw({ part: Actions, start: sheetOf({
      classes: [{ name: 'Wizard', level: 5 }], concentration: { spell: 'Haze' },
      spellcasting: { ability: 'intelligence', cantrips: [], slots: { '1': { total: 2, expended: 0 }, '2': { total: 2, expended: 0 } }, spells: [spell('Spark Volley', 1, '1 action'), spell('Quick Step', 1, '1 bonus action'), spell('Slow Rite', 1, '1 minute')] },
    }) });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Ready'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Spell to ready' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['No spell', 'Spark Volley']);
    await userEvent.click(screen.getByRole('option', { name: 'Spark Volley' }));
    expect(document.body.textContent).toContain('Its slot is spent now and it is held by concentration until your next turn. Ends the concentration on Haze.');
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot for the readied spell' }));
    await userEvent.click(screen.getByRole('option', { name: '2nd level' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Trigger' }), 'the door opens{Enter}');
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'ready', trigger: 'the door opens', spell: { name: 'Spark Volley', slotLevel: 2 }, endsConcentration: true });
  });

  const FREE = 'Test Thorn (free use)', SLOT = 'Test Thorn (spell slot)';
  it.each([
    ['from a feature, castable with slots too', { slotsToo: true }, 0, [FREE, SLOT], FREE, {}],
    ['from a feature, castable with slots too', { slotsToo: true }, 0, [FREE, SLOT], SLOT, { slotLevel: 1 }],
    ['from a feature, its use spent', { slotsToo: true }, 1, ['Test Thorn'], 'Test Thorn', { slotLevel: 1 }],
    ['from a feature only', {}, 0, ['Test Thorn'], 'Test Thorn', {}],
    ['listed and from a feature', {}, 0, [SLOT, FREE], FREE, {}, true],
    ['listed and from a feature', {}, 0, [SLOT, FREE], SLOT, { slotLevel: 1 }, true],
    ['listed and from a feature, its use spent', {}, 1, ['Test Thorn'], 'Test Thorn', { slotLevel: 1 }, true],
    ['listed only', null, 0, ['Test Thorn'], 'Test Thorn', { slotLevel: 1 }, true],
    ['listed unprepared and from a feature', {}, 0, ['Test Thorn'], 'Test Thorn', {}, true, 'Wizard', false],
    ['listed by a class that prepares none, its use spent', {}, 1, ['Test Thorn'], 'Test Thorn', { slotLevel: 1 }, true, 'Sorcerer', false],
    // No way is left: shown, not choosable.
    ['listed unprepared and from a feature, its use spent', {}, 1, ['Test Thorn (use spent)'], 'Test Thorn (use spent)', null, true, 'Wizard', false],
    ['from a feature only, its use spent', {}, 1, ['Test Thorn (use spent)'], 'Test Thorn (use spent)', null],
  ] as const)('readies a spell %s (%o, %i used): offers %o, and %s sends %o', async (_, feature, used, offered, choice, sent, listed?: true, cls: string = 'Wizard', prepared: boolean = true) => {
    fight();
    const thorn = { kind: 'spell', spell: 'Test Thorn', level: 1, noSlot: true, uses: { max: 1, recharge: 'long' }, ...feature };
    draw({ part: Actions, start: sheetOf({
      classes: [{ name: cls, level: 5 }], featuresAndTraits: feature ? [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [thorn] }] }] : [],
      spellcasting: { ability: 'intelligence', cantrips: [], slots: { '1': { total: 2, expended: 0 } }, spells: listed ? [{ name: 'Test Thorn', level: 1, prepared, castingTime: '1 action' }] : [], innate: [{ key: 'test gift|test thorn', used }] },
    }) });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Ready'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Spell to ready' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['No spell', ...offered]);
    if (!sent) return expect(screen.getByRole('option', { name: choice })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('option', { name: choice }));
    expect(screen.getByRole('combobox', { name: 'Spell to ready' }).textContent).toContain(choice);
    await userEvent.type(screen.getByRole('textbox', { name: 'Trigger' }), 'the door opens{Enter}');
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'ready', trigger: 'the door opens', spell: { name: 'Test Thorn', ...sent }, endsConcentration: true });
  });

  it('goes on with a long casting turn by turn, stops it, and says when it is done', async () => {
    const casting = { spell: { name: 'Slow Rite', slotLevel: 1 }, rounds: 10, done: 3, at: 1 };
    fight({ casting });
    draw({ start: fighter, part: Actions });
    expect(screen.getByText('3 of 10 turns')).toBeTruthy();
    await userEvent.click(button('Go on casting Slow Rite'));
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'castOn' });
    await userEvent.click(button('Stop casting Slow Rite'));
    expect(socket.setEconomy).toHaveBeenLastCalledWith({ tokenId: 't', patch: { casting: null } });
    fight({ casting: { ...casting, done: 10 } });
    expect(screen.getByText('Done, cast it now')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Go on casting Slow Rite' })).toBeNull();
  });

  it('dims the rows out of a fight too', async () => {
    draw({ start: sheetOf({ hp: { current: 0, maximum: 20, temporary: 0 } }), part: Actions });
    await userEvent.click(button('Actions: what each one does'));
    expect(screen.getByText('Use an Object').closest('.row')!.className).toContain('text-ink-muted');
  });

  it('gives every action its own row out of a fight, with the sheet’s number named, and its rule on a press', async () => {
    draw({ start: fighter, part: Actions });
    expect(document.querySelector('.row-title')).toBeNull();
    await userEvent.click(button('Actions: what each one does'));
    const titles = [...document.querySelectorAll('.row-title')].map((t) => t.textContent);
    expect(titles).toEqual(['Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready', 'Search', 'Use an Object', 'Grapple', 'Shove']);
    const row = (title: string) => button(title).closest('[data-row-item]')!;
    const value = (title: string) => row(title).querySelector('.row-trail')?.textContent;
    expect(value('Dash')).toMatch(/^Speed\+\d+ ft$/);
    expect(value('Hide')).toMatch(/^Stealth[+\u2212]\d+$/);
    expect(value('Grapple')).toMatch(/^Athletics[+\u2212]\d+$/);
    expect(value('Dodge')).toBeUndefined();
    await userEvent.click(button('Grapple'));
    expect(row('Grapple')).toHaveTextContent('Replaces one attack. Roll Athletics against its Athletics or Acrobatics.');
    // Two skills can search: the opened row says both numbers.
    await userEvent.click(button('Search'));
    expect(row('Search').textContent).toMatch(/Roll Perception \([+\u2212]\d+\) or Investigation \([+\u2212]\d+\) to find something\./);
    await userEvent.click(button('Actions: what each one does'));
    expect(document.querySelector('.row-title')).toBeNull();
  });

  it('keeps Hide\'s number window and what is typed in it as the list opens or shuts by itself', async () => {
    localStorage.setItem('sheet-view:c1', '{"realDice":true}');
    let phone = false;
    const told = new Set<() => void>();
    vi.stubGlobal('matchMedia', (media: string) => ({ media, get matches() { return media.includes('639px') && phone; }, addEventListener: (_: string, f: () => void) => told.add(f), removeEventListener: (_: string, f: () => void) => told.delete(f) }));
    const turn = (to: boolean) => act(() => { phone = to; told.forEach((f) => f()); });
    try {
      table.campaign = { campaign: {}, viewedMap: { id: 'm1' } };
      useGameStore.setState({ tokens: { t: { id: 't', characterId: 'c1' } } as never });
      draw({ start: fighter, part: Actions });
      await userEvent.click(button('Use Hide'));
      await userEvent.type(await screen.findByRole('textbox'), '14');
      turn(true);
      expect(button('Actions: what each one does').getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('textbox')).toHaveValue('14');
      turn(false);
      expect(screen.getByRole('textbox')).toHaveValue('14');
      await userEvent.keyboard('{Enter}');
      expect(socket.rollStealth).toHaveBeenCalledWith({ tokenId: 't', typed: { total: 15 } });
    } finally {
      vi.unstubAllGlobals();
      localStorage.removeItem('sheet-view:c1');
      useHidden.setState({}, true);
    }
  });

  it.each([
    ['another token', () => act(() => useGameStore.setState({ tokens: { u: { id: 'u', characterId: 'c1' } } as never }))],
    ['a fight', () => fight()],
  ])('closes Hide\'s number window for %s', async (_, change) => {
    localStorage.setItem('sheet-view:c1', '{"realDice":true}');
    try {
      table.campaign = { campaign: {}, viewedMap: { id: 'm1' } };
      useGameStore.setState({ tokens: { t: { id: 't', characterId: 'c1' } } as never });
      draw({ start: fighter, part: Actions });
      await userEvent.click(button('Use Hide'));
      await screen.findByRole('textbox');
      change();
      expect(screen.queryByRole('textbox')).toBeNull();
    } finally {
      localStorage.removeItem('sheet-view:c1');
    }
  });

  it('starts no contest without a creature selected', async () => {
    fight();
    draw({ start: fighter, part: Actions });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Grapple'));
    expect(socket.startContest).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Select the creature on the map first.', 'info');
  });

  // Robin's rule for choosing a target: the map rings who is in reach and dims the rest, which can still be pressed.
  it('chooses whom to grapple or shove on the map shown, as an attack does', async () => {
    table.campaign = { campaign: {}, viewedMap: { id: 'm1' } };
    fight();
    useGameStore.setState({ tokens: { t: { id: 't', characterId: 'c1' }, o: { id: 'o', name: 'Ogre' } } as never, selectedTokenId: 'o' });
    draw({ start: fighter, part: Actions });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Grapple'));
    expect(socket.startContest).not.toHaveBeenCalled();
    const choice = useTargets.getState().choice!;
    expect([choice.source.name, choice.actorTokenId, choice.mapId, choice.self, choice.reachFt]).toEqual(['Grapple', 't', 'm1', false, { near: 5 }]);
    await act(() => choice.send(['o']));
    expect(socket.startContest).toHaveBeenLastCalledWith({ tokenId: 't', targetTokenId: 'o', mapId: 'm1', kind: 'grapple' });
    await userEvent.click(button('Use Shove'));
    await userEvent.click(button(/prone$/));
    await act(() => useTargets.getState().choice!.send(['o']));
    expect(socket.startContest).toHaveBeenLastCalledWith({ tokenId: 't', targetTokenId: 'o', mapId: 'm1', kind: 'shove', shove: 'prone' });
    // The other way while the choice stands switches it, it does not end it.
    await userEvent.click(button('Use Shove'));
    await userEvent.click(button(/5 feet away$/));
    await act(() => useTargets.getState().choice!.send(['o']));
    expect(socket.startContest).toHaveBeenLastCalledWith({ tokenId: 't', targetTokenId: 'o', mapId: 'm1', kind: 'shove', shove: 'push' });
    cancelTargets();
  });

  it('takes a readied action back: it stands open with its Active button', async () => {
    fight({ action: true, readied: { trigger: 'x' } as never });
    draw({ start: fighter, part: Actions });
    await userEvent.click(button(/^Ready is active/));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 't', patch: { readied: null } });
  });

  it('gives a rogue Dash two ways', async () => {
    fight();
    draw({ start: sheetOf({ level: 2, classes: [{ name: 'Rogue', level: 2 }], featuresAndTraits: [{ name: 'Cunning Action', description: '', ...srdFeatureBlocks('Cunning Action') }] }), part: Actions });
    await userEvent.click(screen.getByRole('combobox', { name: 'Use Dash' }));
    expect(screen.getByRole('option', { name: /^Bonus action/ })).toBeTruthy();
  });

  it('gives Fast Hands Sleight of Hand and thieves\' tools as bonus actions, and no one else', async () => {
    fight();
    draw({ start: sheetOf({ level: 3, classes: [{ name: 'Rogue', level: 3 }], featuresAndTraits: [{ name: 'Fast Hands', description: '', ...srdFeatureBlocks('Fast Hands') }] }), part: Actions });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Sleight of Hand'));
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'sleightOfHand', slot: 'bonus' });
    await userEvent.click(button('Use Thieves\' Tools'));
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'thievesTools', slot: 'bonus' });
    cleanup();
    fight({ bonus: true });
    draw({ start: sheetOf({ level: 3, classes: [{ name: 'Rogue', level: 3 }], featuresAndTraits: [{ name: 'Fast Hands', description: '', ...srdFeatureBlocks('Fast Hands') }] }), part: Actions });
    await userEvent.click(button('More'));
    expect((button('Use Sleight of Hand') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    draw({ start: fighter, part: Actions });
    await userEvent.click(button('More'));
    expect(screen.queryByRole('button', { name: 'Use Sleight of Hand' })).toBeNull();
  });
});

const running = (name: string, over: Partial<EffectView> = {}): EffectView => ({
  id: `fx-${name}`, targetCharacterId: 'c1', pending: false, hidden: false, concentration: true, canEnd: true, canAccept: false,
  remainingRounds: 8, effect: srdSpellEffect(name)!, ...over,
} as EffectView);
const effects = (...list: EffectView[]) => act(() => useGameStore.setState({ effects: list }));
// Two weapons in hand and no stored row for them: the order, the off hand and the sheet's riders all show here.
const rogue = sheetOf({
  level: 3, classes: [{ name: 'Rogue', level: 3 }], attacks: unarmed,
  inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }],
  featuresAndTraits: [{ name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') }],
});
const stored = sheetOf({ inventory: [] });
const damageButtons = () => screen.queryAllByRole('button', { name: /^Roll .*: (Crit\w* )?(damage|Two-handed) / });

describe('a running spell on a stored row only', () => {
  it('keeps its switch and its die: the riders ride on the character, not on a worked-out attack', async () => {
    effects(running('Divine Favor'));
    draw({ start: stored });
    expect(screen.getByRole('switch', { name: 'Divine Favor on Unarmed Strike' })).toBeChecked();
    await userEvent.click(button('Roll Unarmed Strike: damage 1+1d4'));
    expect(roll.damage.mock.lastCall![0]).toBe('1+1d4');
  });

  it('switched off, leaves the die out', async () => {
    effects(running('Divine Favor'));
    draw({ start: stored });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Favor on Unarmed Strike' }));
    expect(button('Roll Unarmed Strike: damage 1')).toBeTruthy();
  });

  it('marks the creature selected from the row', async () => {
    act(() => useGameStore.setState({ tokens: { b: { id: 'b', name: 'Bandit', characterId: null } as never }, selectedTokenId: 'b' }));
    effects(running("Hunter's Mark"));
    draw({ start: stored });
    await userEvent.click(button("Mark Bandit with Hunter's Mark"));
    expect(socket.emitEffectMark).toHaveBeenLastCalledWith("fx-Hunter's Mark", { tokenId: 'b' });
  });

  it('held back as a GM-only effect, its switch is off and not to press', () => {
    effects(running('Divine Favor', { hidden: true }));
    draw({ start: stored });
    const toggle = screen.getByRole('switch', { name: 'Divine Favor on Unarmed Strike' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
  });

  it('ends a one-hit spell with the damage roll', async () => {
    effects(running('Branding Smite'));
    draw({ start: stored });
    await userEvent.click(damageButtons()[0]);
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-Branding Smite');
  });
});

describe('Reckless Attack', () => {
  const barbarian = sheetOf({ level: 2, classes: [{ name: 'Barbarian', level: 2 }], featuresAndTraits: [{ name: 'Reckless Attack', description: '', ...srdFeatureBlocks('Reckless Attack') }], inventory: [{ name: 'Greatsword', equipped: true }, { name: 'Longbow', equipped: true }] });
  const reckless = { ...running('Divine Favor'), id: 'fx-reckless', effect: recklessEffect('Reckless Attack') };

  it('is offered on the Strength melee attack only', () => {
    draw({ start: barbarian });
    expect(screen.queryByRole('switch', { name: 'Reckless Attack on Longbow' })).toBeNull();
    screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' });
  });

  it('held back as a GM-only effect, its switch is off and not to press, and says why after its facts', async () => {
    effects({ ...reckless, hidden: true });
    draw({ start: barbarian });
    const toggle = screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(toggle.closest('[data-attack-switch]')!.textContent).toMatch(/Advantage.*Attacks on you too.*Hidden, not counted in open rolls\./);
    await userEvent.click(toggle);
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
  });

  it('says on its row why the table refused it', async () => {
    socket.emitEffectApply.mockResolvedValueOnce({ ok: false, error: 'A creature carries at most 20 effects' } as never);
    draw({ start: barbarian });
    await userEvent.click(screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' }));
    expect((await screen.findAllByText('A creature carries at most 20 effects')).length).toBeGreaterThan(0);
  });

  it('puts Reckless on the character when switched on, and ends it when switched off', async () => {
    draw({ start: barbarian });
    await userEvent.click(screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' }));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith({ targets: [{ characterId: 'c1' }], effect: recklessEffect('Reckless Attack'), sourceCharacterId: 'c1' });
    cleanup();
    effects({ ...running('Divine Favor'), id: 'fx-reckless', effect: recklessEffect('Reckless Attack') });
    draw({ start: barbarian });
    const on = screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' });
    expect(on).toBeChecked();
    await userEvent.click(on);
    expect(socket.emitEffectEnd).toHaveBeenLastCalledWith('fx-reckless');
  });
});

describe('a form that locks the own attacks', () => {
  const formed = sheetOf({ hp: { current: 20, maximum: 20, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'e1', creatureId: 'm1', mind: 'own', ability: 'wis' } }, inventory: [{ name: 'Greatsword', equipped: true }] });

  it('rolls nothing, not even the damage a hit settles afterwards', () => {
    draw({ start: formed, rules: { automation: { equipSlots: 'auto' } } as never, hit: { name: 'Greatsword', then: 'roll', at: 1 } });
    expect(roll.damage).not.toHaveBeenCalled();
    expect(screen.queryByText('A hit: the app rolled the damage.')).toBeNull();
    for (const b of damageButtons()) expect(b).toBeDisabled();
  });
});

describe('uses on a damage roll', () => {
  it('keeps the pick and rolls nothing when the slot save is refused', async () => {
    draw({ start: paladin, refuse: true });
    const toggle = screen.getByRole('switch', { name: 'Divine Smite on Longsword' });
    await userEvent.click(toggle);
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement); // nothing targeted: asked
    await userEvent.click(button('Roll Longsword: damage 1d8+3+2d8'));
    expect(roll.damage).not.toHaveBeenCalled();
    expect(toggle).toBeChecked();
  });

  it('spends the slot of the level picked, not the lowest', async () => {
    const two = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } } as never } };
    draw({ start: two });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="2"]') as HTMLElement);
    await userEvent.click(button('Roll Longsword: damage 1d8+3+3d8'));
    expect(roll.record.mock.lastCall![0]).toEqual([expect.objectContaining({ name: 'Divine Smite', spend: 2 })]);
  });

  it('spends the only level left', async () => {
    const second = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 4 }, 2: { total: 2, expended: 0 } } as never } };
    draw({ start: second });
    await userEvent.click(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }));
    await userEvent.click(document.querySelector('[data-cast-row="2"]') as HTMLElement); // nothing targeted: asked
    await userEvent.click(button('Roll Longsword: damage 1d8+3+3d8'));
    expect(roll.record.mock.lastCall![0]).toEqual([expect.objectContaining({ spend: 2 })]);
  });

  it('takes Sneak Attack back with Undo, and in a fight it is used for the turn once rolled', async () => {
    fight();
    draw({ start: rogue });
    const toggle = () => screen.getByRole('switch', { name: 'Sneak Attack on Shortsword' });
    await userEvent.click(toggle());
    await userEvent.click(toggle());
    await userEvent.click(button('Roll Shortsword: damage 1d6+3'));
    expect(roll.record).not.toHaveBeenCalled();
    await userEvent.click(toggle());
    await userEvent.click(button('Roll Shortsword: damage 1d6+3+2d6'));
    expect(roll.record.mock.lastCall![0]).toEqual([expect.objectContaining({ name: 'Sneak Attack', turn: expect.any(String) })]);
    expect(button('Reset Sneak Attack on Shortsword')).toBeTruthy();
  });

  it('rolls a versatile weapon two-handed from its own line', async () => {
    draw({ start: sheetOf({ inventory: [{ name: 'Longsword', equipped: true }] }) });
    await userEvent.click(button('Roll Longsword: damage 1d8+3'));
    expect(roll.damage.mock.lastCall![3]).toBeUndefined();
    await userEvent.click(button('Roll Longsword: Two-handed 1d10+3'));
    expect(roll.damage.mock.lastCall![3]).toBe(true);
  });
});

describe('with real dice', () => {
  const smite = () => screen.getByRole('switch', { name: 'Divine Smite on Longsword' });

  it.each([[true, 1], [undefined, 0]])('says on the attack what the server does with app dice only (real dice: %s)', async (realDice, count) => {
    fight();
    const note = { kind: 'attackNote', on: 'any', damageType: 'slashing', realDice: true, text: 'Once a turn roll one damage die again' };
    draw({ start: sheetOf({ ...paladin, featuresAndTraits: [{ name: 'Test Pierce', effects: [{ name: 'Test Pierce', source: { kind: 'feature', name: 'Test Pierce' }, modifiers: [note] }] }] }), realDice });
    await userEvent.click(button('Longsword'));
    expect(screen.queryAllByText(/Once a turn roll one damage die again/)).toHaveLength(count as number);
  });

  it('spends the slot as the switch goes on, and gives it back within the same turn', async () => {
    fight();
    draw({ start: paladin, realDice: true });
    expect(damageButtons()).toEqual([]);
    await userEvent.click(smite());
    expect(roll.record.mock.lastCall![0]).toEqual([expect.objectContaining({ name: 'Divine Smite', spend: 1 })]);
    expect(screen.getByText('1st-level slot spent')).toBeTruthy();
    await userEvent.click(smite());
    expect(screen.queryByText('1st-level slot spent')).toBeNull();
    // The slot is back: switching it on again finds one of four and spends it.
    await userEvent.click(smite());
    expect(screen.getByText('1st-level slot spent')).toBeTruthy();
    expect(roll.record).toHaveBeenCalledTimes(2);
  });

  it('smites again in the same turn with one more slot, asks anew, and off gives back only that one', async () => {
    fight();
    draw({ start: paladin, realDice: true });
    const again = () => screen.queryByRole('button', { name: 'Divine Smite again on Longsword' });
    expect(again()).toBeNull();
    await userEvent.click(smite());
    await userEvent.click(screen.getByRole('switch', { name: 'Undead or fiend' }));
    expect(screen.queryByRole('button', { name: 'Slot level for Divine Smite' })).toBeNull();
    await userEvent.click(again()!);
    expect(roll.record.mock.calls.map(([uses]) => uses[0].spend)).toEqual([1, 1]);
    expect(roll.record.mock.calls[1]![0][0].id).not.toBe(roll.record.mock.calls[0]![0][0].id);
    expect(screen.getByRole('switch', { name: 'Undead or fiend' })).not.toBeChecked();
    await userEvent.click(smite());
    expect(screen.getByRole('button', { name: 'Slot level for Divine Smite' }).title).toBe('3 slots left');
  });

  it.each([['first', [0, 1]], ['last', [1, 0]]])('leaves one pick of the smite where two Agains fail to save, the %s one first', async (_, order) => {
    fight();
    let holding = false;
    held.length = 0;
    draw({ start: paladin, realDice: true, hold: () => holding });
    await userEvent.click(smite());
    holding = true;
    await userEvent.click(screen.getByRole('button', { name: 'Divine Smite again on Longsword' }));
    await userEvent.click(screen.getByRole('button', { name: 'Divine Smite again on Longsword' }));
    for (const i of order) await act(async () => { held[i]!(false); });
    const saved = roll.record.mock.calls[0]![0][0].id;
    expect(Object.values(picks).flat().map((p) => p.id)).toEqual([saved]);
  });

  it('says the slots left in the entry, and that a higher slot with the same dice has the same effect', async () => {
    fight();
    const high = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 4: { total: 1, expended: 0 }, 5: { total: 1, expended: 0 } } as never } };
    draw({ start: high });
    // In the text of the entry, which touch and a screen reader get, not only in a title.
    expect(screen.getByRole('switch', { name: 'Divine Smite on Longsword' }).closest('[data-attack-switch]')!.textContent).toContain('2 slots left');
    await userEvent.click(button('Slot level for Divine Smite'));
    expect(document.querySelector('[data-cast-row="5"]')!.textContent).toContain('same effect');
    expect(document.querySelector('[data-cast-row="4"]')!.textContent).not.toContain('same effect');
  });

  it('has no second smite where the level chosen is out of slots and no other is left', async () => {
    fight();
    const last = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 3 } } as never } };
    draw({ start: last, realDice: true });
    await userEvent.click(smite());
    expect(screen.getByRole('button', { name: 'Divine Smite again on Longsword' })).toBeDisabled();
  });

  it('opens the level window at the switch where Again finds no slot of that level left', async () => {
    fight();
    const low = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 3 }, 2: { total: 2, expended: 0 } } as never } };
    draw({ start: low, realDice: true });
    await userEvent.click(smite());
    await userEvent.click(within(await screen.findByRole('dialog')).getByText(/^1st/));
    const anchors: Element[] = [];
    const real = Element.prototype.getBoundingClientRect;
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { anchors.push(this); return real.call(this); });
    const again = screen.getByRole('button', { name: 'Divine Smite again on Longsword' });
    await userEvent.click(again);
    await screen.findByRole('dialog');
    spy.mockRestore();
    expect(anchors.some((el) => el !== document.body && el.contains(again))).toBe(true);
  });

  it('asks about Undead or Fiend under the switch, without a window, and leaves the slot as it was', async () => {
    fight();
    draw({ start: paladin, realDice: true });
    await userEvent.click(smite());
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Undead or fiend' }));
    expect(screen.getByRole('img', { name: 'Longsword: damage 1d8+3+3d8' })).toBeTruthy();
    expect(roll.record).toHaveBeenCalledTimes(1);
    await userEvent.click(smite());
    expect(screen.queryByRole('switch', { name: 'Undead or fiend' })).toBeNull();
  });

  it('asks in the level list where one comes up, and not a second time under the switch', async () => {
    fight();
    const two = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } } as never } };
    draw({ start: two, realDice: true });
    await userEvent.click(smite());
    await userEvent.click(screen.getByRole('switch', { name: 'Undead or fiend' }));
    await userEvent.click(document.querySelector('[data-cast-row="2"]') as HTMLElement);
    expect(screen.queryByRole('switch', { name: 'Undead or fiend' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Longsword: damage 1d8+3+4d8' })).toBeTruthy();
    expect(roll.record.mock.calls).toEqual([[[expect.objectContaining({ spend: 2 })]]]);
  });

  it('says in the level list that the slot goes right away, not with a damage roll', async () => {
    fight();
    const two = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 } } as never } };
    draw({ start: two, realDice: true });
    await userEvent.click(smite());
    expect(screen.getByText('The slot is spent right away.')).toBeTruthy();
    expect(screen.queryByText('The slot is spent with the damage roll.')).toBeNull();
  });

  it('keeps the slot spent where the switch is put off out of a fight', async () => {
    const last = { ...paladin, spellcasting: { ...paladin.spellcasting!, slots: { 1: { total: 4, expended: 3 } } as never } };
    draw({ start: last, realDice: true });
    await userEvent.click(smite());
    await userEvent.click(smite());
    expect(smite()).not.toBeChecked();
    expect(smite()).toBeDisabled();
  });

  // A smite never comes free and is never lost, whichever way the dice switch goes.
  const nextTurn = () => act(() => useGameStore.setState(({ combat }) => ({ combat: { ...combat!, round: 2, turnId: 'r2-t' } as never })));

  it('is off in a later turn also where real dice were turned off since: never the old slot twice', async () => {
    fight();
    const view = draw({ start: paladin, realDice: true });
    await userEvent.click(smite());
    nextTurn();
    view.rerender(<Tab start={paladin} />);
    expect(smite()).not.toBeChecked();
    expect(button('Roll Longsword: damage 1d8+3')).toBeTruthy();
  });

  it('switches off a smite that was on with app dice when real dice are turned on, nothing spent', async () => {
    fight();
    const view = draw({ start: paladin });
    await userEvent.click(smite());
    await userEvent.click(document.querySelector('[data-cast-row="1"]') as HTMLElement);
    expect(smite()).toBeChecked();
    view.rerender(<Tab start={paladin} realDice />);
    expect(smite()).not.toBeChecked();
    expect(screen.queryByText(/slot spent/)).toBeNull();
    expect(screen.getByRole('img', { name: 'Longsword: damage 1d8+3' })).toBeTruthy();
    expect(roll.record).not.toHaveBeenCalled();
  });

  it('says Sneak Attack is used for the turn once its switch is on', async () => {
    fight();
    draw({ start: rogue, realDice: true });
    await userEvent.click(screen.getByRole('switch', { name: 'Sneak Attack on Shortsword' }));
    expect(roll.record.mock.lastCall![0]).toEqual([expect.objectContaining({ name: 'Sneak Attack', turn: expect.any(String) })]);
    expect(screen.getAllByText('Used this turn').length).toBeGreaterThan(0);
  });

  it('starts the contest with real dice too: the contest card asks the typed roll', async () => {
    fight();
    useGameStore.setState({ tokens: { t: { id: 't', characterId: 'c1' }, o: { id: 'o', name: 'Ogre' } } as never, selectedTokenId: 'o' });
    draw({ start: fighter, part: Actions, realDice: true });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Grapple'));
    expect(socket.startContest).toHaveBeenLastCalledWith({ tokenId: 't', targetTokenId: 'o', mapId: 'm1', kind: 'grapple' });
    expect(socket.setEconomy).not.toHaveBeenCalled();
    await userEvent.click(button('Use Shove'));
    await userEvent.click(button(/prone$/));
    expect(socket.startContest).toHaveBeenLastCalledWith({ tokenId: 't', targetTokenId: 'o', mapId: 'm1', kind: 'shove', shove: 'prone' });
  });

  // The 2024 grapple is a saving throw: the server refuses the contest (turnEconomy.ts startContest), whoever rolls the dice.
  it.each([true, false])('says the 2024-save refusal for Grapple and Shove and marks no action (real dice: %s)', async (realDice) => {
    const error = 'This campaign uses the 2024 grapple, a saving throw: roll it by hand';
    socket.startContest.mockResolvedValueOnce({ ok: false, error } as never).mockResolvedValueOnce({ ok: false, error } as never);
    table.campaign = { campaign: { rules: { grapple: '2024-save' } } };
    showToast.mockClear();
    fight();
    useGameStore.setState({ tokens: { t: { id: 't', characterId: 'c1' }, o: { id: 'o', name: 'Ogre' } } as never, selectedTokenId: 'o' });
    draw({ start: fighter, part: Actions, realDice });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Grapple'));
    await userEvent.click(button('Use Shove'));
    await userEvent.click(button(/prone$/));
    expect(socket.startContest.mock.calls).toHaveLength(2);
    expect(showToast.mock.calls).toEqual([[error, 'error'], [error, 'error']]);
    expect(socket.setEconomy).not.toHaveBeenCalled();
  });

  it('only marks the action for a grapple by hand, with the roll beside it', async () => {
    table.campaign = { campaign: { automation: { standardActions: 'manual' } } };
    fight();
    draw({ start: fighter, part: Actions, realDice: true });
    await userEvent.click(button('More'));
    expect(screen.getAllByText(/d20 \+\d+ against Athletics or Acrobatics/)).toHaveLength(2); // Grapple and Shove
    await userEvent.click(button('Use Grapple'));
    expect(socket.setEconomy).toHaveBeenCalledWith(expect.objectContaining({ patch: { action: true } }));
    expect(socket.startContest).not.toHaveBeenCalled();
  });
});

describe('Reactions', () => {
  it('rolls the first weapon, Unarmed Strike after the weapons; the others stand in the opened row', async () => {
    draw({ start: fighter, part: Reactions });
    expect(screen.queryByText(/Unarmed Strike/)).toBeNull();
    await userEvent.click(screen.getByText('Opportunity Attack'));
    expect(screen.getByText(/Greatsword or Unarmed Strike/)).toBeTruthy();
    await userEvent.click(button('Opportunity Attack with Greatsword'));
    expect(roll.attack).toHaveBeenLastCalledWith('1d20+6', 'Greatsword Attack');
  });

  it('keeps the off hand out', async () => {
    draw({ start: rogue, part: Reactions });
    await userEvent.click(screen.getByText('Opportunity Attack'));
    expect(screen.queryByText(/Off hand/)).toBeNull();
    expect(screen.getByText(/Shortsword/)).toBeTruthy();
  });

  it('hands the roll the reach and the Sneak Attack of the weapon, as its own row does', () => {
    const data = (el: HTMLElement) => Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('data-roll')).map((a) => [a.name, a.value]));
    draw({ start: rogue });
    const row = data(screen.getByRole('button', { name: /^Roll Shortsword: to hit/ }));
    cleanup();
    draw({ start: rogue, part: Reactions });
    expect(data(button('Opportunity Attack with Shortsword'))).toEqual(row);
    expect(Object.keys(row).length).toBeGreaterThan(0);
  });

  it('has nothing to press in view', () => {
    draw({ start: fighter, part: Reactions, view: true });
    expect(screen.getByText('Opportunity Attack')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Opportunity Attack with/ })).toBeNull();
  });
});

describe('a running spell in a form', () => {
  const formed = (mind: 'own' | 'form') => sheetOf({
    classes: [{ name: 'Cleric', level: 5 }], stats: { wisdom: { score: 16 } }, spellcasting: { ability: 'wisdom', slots: {}, spells: [] },
    hp: { current: 20, maximum: 20, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'e1', creatureId: 'm1', mind } },
  });
  const row = () => screen.queryByRole('button', { name: /^Roll Spiritual Weapon: to hit/ });

  it('keeps its attack row in a form with a mind of its own, and makes no Opportunity Attack with it', () => {
    effects(running('Spiritual Weapon'));
    draw({ start: formed('own'), form: bear });
    expect(row()).not.toBeNull();
    cleanup();
    draw({ start: formed('own'), form: bear, part: Reactions });
    expect(screen.queryByText('Opportunity Attack')).toBeNull();
  });

  it('has none after Polymorph', () => {
    effects(running('Spiritual Weapon'));
    draw({ start: formed('form'), form: bear });
    expect(row()).toBeNull();
  });
});

describe('a weapon spell cast from its attack', () => {
  const favored = sheetOf({
    classes: [{ name: 'Paladin', level: 5 }], inventory: [{ name: 'Longsword', equipped: true }],
    spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 0 } }, spells: [{ name: 'Divine Favor', level: 1, prepared: true }] },
  });

  it('has its Cast under each weapon, and a reader has none', async () => {
    draw({ start: favored });
    const casts = screen.getAllByRole('button', { name: 'Cast Divine Favor' });
    expect(casts).toHaveLength(2);
    await userEvent.click(casts[0]);
    expect(roll.cast).toHaveBeenCalledWith(expect.objectContaining({ name: 'Divine Favor', slotLevel: 1 }));
    cleanup();
    draw({ start: favored, view: true });
    expect(screen.queryByRole('button', { name: 'Cast Divine Favor' })).toBeNull();
  });
});
