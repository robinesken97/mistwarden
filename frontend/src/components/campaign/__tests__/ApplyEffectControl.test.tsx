// Added for Mistwarden on 2026-12-14.
/**
 * Control and Dominate (page p06): the Apply effect dialog's request, the
 * dialog sending it from the token card, the controller's Controlling block
 * with Give back, the effect row naming the controller, and the initiative
 * badge.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CampaignRole, TokenLayer, TokenType, type CombatantEntry, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { SpellSummary } from '@/types/spells';
import { useGameStore } from '@/stores/gameStore';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import ApplyEffectDialog, { applyRequest, spanOf, spellEffect } from '../ApplyEffectDialog';
import TokenDetailsCard from '../TokenDetailsCard';
import InitiativeTracker from '../InitiativeTracker';

// The token card's hit points block listens for hits (token.damaged).
const io = vi.hoisted(() => ({ emitEffectApply: vi.fn(), emitEffectGiveBack: vi.fn(), onTokenDamaged: vi.fn(), off: vi.fn() }));
vi.mock('@/services/socket', () => ({ default: io }));

const member = (userId: string, displayName: string, role: CampaignRole) => ({ id: `m-${userId}`, userId, campaignId: 'c', role, characterIds: [], joinedAt: '', user: { id: userId, displayName } });
const table = vi.hoisted(() => ({ role: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => {
  const value = () => ({
    campaign: { id: 'c', memberships: [member('u-dm', 'Dungeon Master', CampaignRole.GM), member('u-ilse', 'Ilse', CampaignRole.PLAYER), member('u-odo', 'Odo', CampaignRole.PLAYER)] },
    userRole: table.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' },
  });
  return { useCampaign: value, useOptionalCampaign: value };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-dm', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() }, isConnected: true }) }));

const token = (id: string, name: string, extra: Partial<Token> = {}) => ({
  id, name, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: 'hostile', conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const ilse = token('ilse', 'Ilse', { type: TokenType.PLAYER, disposition: 'friendly', controlledBy: 'u-ilse', characterId: 'char-ilse' } as Partial<Token>);
const captain = token('captain', 'Bandit Captain');

const DOMINATE = { id: 'dp', name: 'Dominate Person', level: 5, school: 'Enchantment', duration: 'Concentration, up to 1 minute', concentration: true, saveAbility: 'wisdom' } as unknown as SpellSummary;
const dominated = (extra: Partial<EffectView> = {}): EffectView => ({
  id: 'dom', targetTokenId: 'captain', remainingRounds: 9, pending: false, concentration: true, canEnd: true, canAccept: false,
  effect: srdSpellEffect('Dominate Person')!, control: { controlledBy: 'u-odo', remainingRounds: 3, endsOnDamage: true }, canGiveBack: true, ...extra,
});

beforeEach(() => {
  cleanup();
  table.role = 'GM';
  io.emitEffectApply.mockReset();
  io.emitEffectGiveBack.mockReset();
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([ilse, captain]);
});

describe('applyRequest', () => {
  const base = { effect: spellEffect(DOMINATE), source: ilse, duration: spanOf(10), concentration: true, hidden: false, control: null };

  it('names each target once, by its character where it has one, the source token, and the clock and concentration on the effect', () => {
    const request = applyRequest({ ...base, targets: [captain, captain, ilse] });
    expect(request.targets).toEqual([{ tokenId: 'captain' }, { characterId: 'char-ilse' }]);
    expect(request.sourceTokenId).toBe('ilse');
    expect(request.effect).toMatchObject({ name: 'Dominate Person', duration: { rounds: 10 }, concentration: true, modifiers: [{ kind: 'condition', condition: 'charmed' }] });
    expect(request.concentration).toBe(true);
    expect(request).not.toHaveProperty('control');
    expect(request).not.toHaveProperty('hidden');
  });

  it('drops the spell’s concentration when switched off, and reads Until ended as a hand-ended effect', () => {
    const request = applyRequest({ ...base, targets: [captain], concentration: false, duration: { unit: 'none', count: 1 }, hidden: true });
    expect(request.effect.concentration).toBeUndefined();
    expect(request.effect.duration).toEqual({ until: 'manual' });
    expect(request.hidden).toBe(true);
  });

  it('sends the control: its rounds only where it has its own, never past a day', () => {
    const control = { controlledBy: 'u-odo', returnsTo: null, time: { unit: 'rounds' as const, count: 3 }, endsOnDamage: true };
    expect(applyRequest({ ...base, targets: [captain], control }).control).toEqual({ controlledBy: 'u-odo', returnsTo: null, rounds: 3, endsOnDamage: true });
    expect(applyRequest({ ...base, targets: [captain], control: { ...control, time: { unit: 'none', count: 3 } } }).control).toEqual({ controlledBy: 'u-odo', returnsTo: null, endsOnDamage: true });
    // Returns to left as it came: each token goes back to whoever controls it now (the server's default).
    expect(applyRequest({ ...base, targets: [captain], control: { controlledBy: null, time: { unit: 'none', count: 1 }, endsOnDamage: false } }).control).toEqual({ controlledBy: null, endsOnDamage: false });
    expect(applyRequest({ ...base, targets: [captain], control: { ...control, time: { unit: 'hours', count: 99 } } }).control?.rounds).toBe(14400);
  });

  it('puts rounds in the unit that reads best', () => {
    expect(spanOf(10)).toEqual({ unit: 'rounds', count: 10 });
    expect(spanOf(100)).toEqual({ unit: 'minutes', count: 10 });
    expect(spanOf(600)).toEqual({ unit: 'hours', count: 1 });
    expect(spanOf(null)).toEqual({ unit: 'none', count: 1 });
  });
});

describe('the Apply effect dialog', () => {
  it('fills Control from a Dominate spell and sends one effect.apply, then closes', async () => {
    io.emitEffectApply.mockResolvedValue({ ok: true, applied: ['r1'], pending: [] });
    const onClose = vi.fn();
    render(<ApplyEffectDialog source={ilse} onClose={onClose} initialSpell={DOMINATE} initialTargetIds={['captain']} />);
    expect(screen.getByRole('switch', { name: 'Hands over control' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Ends when it takes damage' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Charmed by Ilse')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Apply Dominate Person to 1 creature' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(io.emitEffectApply).toHaveBeenCalledWith(expect.objectContaining({
      targets: [{ tokenId: 'captain' }], sourceTokenId: 'ilse',
      // The caster's player commands it; Returns to untouched, so the server gives it back to whoever controls it now.
      control: { controlledBy: 'u-ilse', endsOnDamage: true },
    }));
  });

  it('the target picker: Done keeps the targets added, Cancel takes them back', async () => {
    render(<ApplyEffectDialog source={ilse} onClose={() => {}} initialSpell={DOMINATE} initialTargetIds={[]} />);
    const picker = async () => { await userEvent.click(screen.getByRole('button', { name: 'Add target' })); return within(screen.getByRole('dialog', { name: 'Add targets' })); };
    let dialog = await picker();
    await userEvent.click(dialog.getByRole('button', { name: 'Add Bandit Captain' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Apply Dominate Person to 1 creature' })).toBeInTheDocument();
    dialog = await picker();
    await userEvent.click(dialog.getByRole('button', { name: 'Add Ilse' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Apply Dominate Person to 1 creature' })).toBeInTheDocument();
  });

  it('says a refusal and stays open', async () => {
    io.emitEffectApply.mockResolvedValue({ ok: false, error: 'That creature is already controlled' });
    const onClose = vi.fn();
    render(<ApplyEffectDialog source={ilse} onClose={onClose} initialSpell={DOMINATE} initialTargetIds={['captain']} />);
    await userEvent.click(screen.getByRole('button', { name: /^Apply Dominate Person/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That creature is already controlled');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('casts with a higher slot: the rider\'s dice grow, and the slot is kept for Dispel Magic', async () => {
    io.emitEffectApply.mockResolvedValue({ ok: true, applied: ['x'], pending: [] });
    const SMITE = { id: 'bs', name: 'Branding Smite', level: 2, school: 'Evocation', duration: 'Concentration, up to 1 minute', concentration: true } as unknown as SpellSummary;
    render(<ApplyEffectDialog source={ilse} onClose={vi.fn()} initialSpell={SMITE} initialTargetIds={['ilse']} />);
    // The focus trap focuses its first field a frame after opening; a click before that loses the menu to the blur.
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot level' }));
    await userEvent.click(screen.getByRole('option', { name: 'Level 4' }));
    await userEvent.click(screen.getByRole('button', { name: /^Apply Branding Smite/ }));
    const sent = io.emitEffectApply.mock.calls[0][0];
    expect(sent.effect.spellLevel).toBe(4);
    expect(sent.effect.modifiers[0]).toMatchObject({ kind: 'rider', rider: { dice: { count: 4, sides: 6 } } });
  });

  it('offers the options of a spell of several effects as segments, and applies the one picked (Blindness/Deafness)', async () => {
    io.emitEffectApply.mockResolvedValue({ ok: true, applied: ['x'], pending: [] });
    const BLINDNESS = { id: 'bd', name: 'Blindness/Deafness', level: 2, school: 'Necromancy', duration: '1 minute', concentration: false, saveAbility: 'constitution' } as unknown as SpellSummary;
    render(<ApplyEffectDialog source={ilse} onClose={vi.fn()} initialSpell={BLINDNESS} initialTargetIds={['captain']} />);
    const options = screen.getByRole('radiogroup', { name: 'Option' });
    expect(within(options).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Blinded', 'Deafened']);
    expect(within(options).getByRole('radio', { name: 'Blinded' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Blinded by Ilse')).toBeInTheDocument();
    await userEvent.click(within(options).getByRole('radio', { name: 'Deafened' }));
    expect(screen.getByText('Deafened by Ilse')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Apply Blindness\/Deafness \(deafened\)/ }));
    const sent = io.emitEffectApply.mock.calls[0][0];
    expect(sent.effect).toMatchObject({ name: 'Blindness/Deafness (deafened)', modifiers: [{ kind: 'condition', condition: 'deafened' }] });
    expect(sent.effect.hooks).toEqual([expect.objectContaining({ at: 'turnEnd', action: { save: { ability: 'con', dc: 'sourceSpellDC' }, onSuccess: 'end' } })]);
  });

  it('offers six options as a select, and keeps the pick through a higher slot (Bestow Curse)', async () => {
    io.emitEffectApply.mockResolvedValue({ ok: true, applied: ['x'], pending: [] });
    const CURSE = { id: 'bc', name: 'Bestow Curse', level: 3, school: 'Necromancy', duration: 'Concentration, up to 1 minute', concentration: true, saveAbility: 'wisdom' } as unknown as SpellSummary;
    render(<ApplyEffectDialog source={ilse} onClose={vi.fn()} initialSpell={CURSE} initialTargetIds={['captain']} />);
    expect(screen.queryByRole('radiogroup', { name: 'Option' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
    await userEvent.click(screen.getByRole('combobox', { name: 'Option' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']);
    await userEvent.click(screen.getByRole('option', { name: 'Wisdom' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Slot level' }));
    await userEvent.click(screen.getByRole('option', { name: 'Level 5' }));
    await userEvent.click(screen.getByRole('button', { name: /^Apply Bestow Curse \(Wisdom\)/ }));
    const sent = io.emitEffectApply.mock.calls[0][0];
    expect(sent.effect).toMatchObject({ name: 'Bestow Curse (Wisdom)', spellLevel: 5, duration: { rounds: 4800 } });
    expect(sent.effect.modifiers).toEqual([{ kind: 'roll', on: { kind: 'check', ability: 'wis' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'dis' }]);
  });

  it('offers no slot for a cantrip or a 9th-level spell', () => {
    render(<ApplyEffectDialog source={ilse} onClose={vi.fn()} initialSpell={{ ...DOMINATE, level: 9 } as SpellSummary} />);
    expect(screen.queryByRole('combobox', { name: 'Slot level' })).toBeNull();
  });

  it('cannot apply without a target', () => {
    render(<ApplyEffectDialog source={ilse} onClose={vi.fn()} initialSpell={DOMINATE} />);
    expect(screen.getByRole('button', { name: /^Apply Dominate Person/ })).toBeDisabled();
  });

  it('opens from the GM’s open token card, beside Stat block', async () => {
    render(<TokenDetailsCard token={ilse} square={ilse.position} hp={null} mayMove gmView onClose={vi.fn()} onStatBlock={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply effect' }));
    expect(screen.getByRole('dialog', { name: 'Apply effect' })).toBeInTheDocument();
  });

  it('is not offered on a player’s card nor on the hover card', () => {
    render(<TokenDetailsCard token={ilse} square={ilse.position} hp={null} mayMove onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Apply effect' })).toBeNull();
    cleanup();
    render(<TokenDetailsCard token={ilse} square={ilse.position} hp={null} mayMove gmView />);
    expect(screen.queryByRole('button', { name: 'Apply effect' })).toBeNull();
  });
});

describe('a controlled creature', () => {
  it('names its controller and the control’s rounds on the effect row', () => {
    useGameStore.setState({ effects: [dominated()] });
    render(<TokenDetailsCard token={captain} square={captain.position} hp={null} mayMove gmView onClose={vi.fn()} onEndEffect={vi.fn()} />);
    const row = within(screen.getByRole('list', { name: 'Effects' })).getByText('Dominate Person').closest('li')!;
    expect(row.textContent).toContain('Odo');
    expect(row.textContent).toContain('3 rounds');
    // The GM's card has no Controlling block.
    expect(screen.queryByRole('list', { name: 'Controlling' })).toBeNull();
  });

  it('gives its controller Controlling with Give back, which hands it back', async () => {
    io.emitEffectGiveBack.mockResolvedValue({ ok: true });
    useGameStore.setState({ effects: [dominated()] });
    render(<TokenDetailsCard token={captain} square={captain.position} hp={null} mayMove onClose={vi.fn()} onEndEffect={vi.fn()} />);
    const block = screen.getByRole('list', { name: 'Controlling' });
    expect(block.textContent).toContain('Ends on damage');
    await userEvent.click(within(block).getByRole('button', { name: 'Give back Bandit Captain' }));
    expect(io.emitEffectGiveBack).toHaveBeenCalledWith('dom');
  });

  it('shows no Controlling to a member who may not give it back', () => {
    useGameStore.setState({ effects: [dominated({ canGiveBack: undefined })] });
    render(<TokenDetailsCard token={captain} square={captain.position} hp={null} mayMove onClose={vi.fn()} />);
    expect(screen.queryByRole('list', { name: 'Controlling' })).toBeNull();
  });

  it('carries its controller’s badge in the initiative', async () => {
    const entry = (tokenId: string, name: string, initiative: number): CombatantEntry => ({ tokenId, mapId: 'map-1', name, imageUrl: '', initiative, hp: null, type: 'npc', disposition: 'hostile', characterId: null });
    useGameStore.getState().setCombatState({ active: true, round: 3, currentTokenId: null, combatants: [entry('ilse', 'Ilse', 18), entry('captain', 'Bandit Captain', 13)] });
    useGameStore.setState({ effects: [dominated()] });
    render(<InitiativeTracker />);
    expect(screen.getByText('Controlled by Odo')).toBeInTheDocument();
    useGameStore.setState({ effects: [dominated({ control: { controlledBy: null, remainingRounds: null, endsOnDamage: false } })] });
    expect(await screen.findByText(`Controlled by ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`)).toBeInTheDocument();
  });
});
