// Added for Mistwarden on 2026-12-25.
/** The DM's Affliction window: what it sends for each kind, a refusal, and the server's answer for each creature. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { chooseOption, optionLabels } from '@/test/select';
import AfflictionDialog from '../AfflictionDialog';

const io = vi.hoisted(() => ({ applyAffliction: vi.fn() }));
vi.mock('@/services/socket', () => ({ default: io }));

const token = (id: string, name: string, extra: Partial<Token> = {}) => ({ id, name, type: TokenType.NPC, layer: TokenLayer.TOKEN, characterId: null, ...extra }) as unknown as Token;
const onClose = vi.fn();
const open = (ids = ['ogre']) => render(<AfflictionDialog initialTargetIds={ids} onClose={onClose} />);
const list = () => screen.getByRole('combobox', { name: 'Affliction' });
const apply = () => userEvent.click(screen.getByRole('button', { name: /^Apply / }));

beforeEach(() => {
  onClose.mockReset();
  io.applyAffliction.mockReset().mockResolvedValue({ ok: true, targets: [] });
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('ogre', 'Ogre'), token('ilse', 'Ilse', { characterId: 'char-ilse', type: TokenType.PLAYER })]);
});

describe('AfflictionDialog', () => {
  it('begins with a disease, hidden, and sends its incubation', async () => {
    open(['ogre', 'ilse']);
    expect(optionLabels(list())).toEqual(['Cackle Fever', 'Sewer Plague', 'Sight Rot']);
    expect(screen.getByRole('switch', { name: 'Hidden' })).toBeChecked();
    chooseOption(list(), 'Sewer Plague');
    await userEvent.click(screen.getByRole('switch', { name: 'Incubating' }));
    await apply();
    expect(io.applyAffliction).toHaveBeenCalledWith({ affliction: 'sewer-plague', targets: [{ tokenId: 'ogre' }, { characterId: 'char-ilse' }], hidden: true, incubating: true });
  });

  it('shows a poison to the players unless told otherwise, and asks of drow poison alone how the save failed', async () => {
    open();
    await userEvent.click(screen.getByRole('radio', { name: 'Poison' }));
    expect(screen.getByRole('switch', { name: 'Hidden' })).not.toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Incubating' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Failed by 5 or more' })).toBeNull();
    chooseOption(list(), 'Drow Poison');
    expect(screen.getByText('DC 13 CON save.', { exact: false })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Failed by 5 or more' }));
    await apply();
    expect(io.applyAffliction).toHaveBeenCalledWith({ affliction: 'drow-poison', targets: [{ tokenId: 'ogre' }], hidden: false, failedByFive: true });
  });

  it('drops what was set for one affliction as another is picked', async () => {
    open();
    await userEvent.click(screen.getByRole('switch', { name: 'Incubating' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Madness' }));
    await apply();
    expect(io.applyAffliction).toHaveBeenCalledWith({ affliction: 'madness-short', targets: [{ tokenId: 'ogre' }], hidden: false });
  });

  it('says a refusal and stays open', async () => {
    io.applyAffliction.mockResolvedValue({ ok: false, error: 'Token not found' });
    open();
    await apply();
    expect(await screen.findByRole('alert')).toHaveTextContent('Token not found.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows what became of each creature, until the DM is done', async () => {
    io.applyAffliction.mockResolvedValue({ ok: true, targets: [
      { target: { tokenId: 'ogre' }, id: 'row', text: ['One level of exhaustion.', 'After each long rest: DC 11 Constitution save'] },
      { target: { characterId: 'char-ilse' }, immune: 'x', text: ['Immune to disease (Purity of Body)'] },
    ] });
    open(['ogre', 'ilse']);
    await apply();
    expect(await screen.findByText('One level of exhaustion. After each long rest: DC 11 Constitution save.')).toBeInTheDocument();
    expect(screen.getByText('Ilse')).toBeInTheDocument();
    expect(screen.getByText('Immune to disease (Purity of Body).')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('sends more than a request holds in two, and says the number it sends', async () => {
    const many = Array.from({ length: 25 }, (_, i) => token(`t${i}`, `Rat ${i}`));
    useGameStore.getState().setTokens(many);
    open(many.map((t) => t.id));
    expect(screen.getByRole('button', { name: /^Apply / })).toHaveTextContent('Apply to 25');
    await apply();
    expect(io.applyAffliction.mock.calls.map(([sent]) => sent.targets.length)).toEqual([20, 5]);
  });

  it('cannot be applied to nobody: the last target removed, or gone from the map', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Ogre' }));
    expect(screen.getByRole('button', { name: /^Apply / })).toBeDisabled();
  });
});
