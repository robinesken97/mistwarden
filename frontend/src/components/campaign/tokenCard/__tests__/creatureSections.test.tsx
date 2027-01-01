// Added for Mistwarden on 2026-12-25.
/** The DM's From under a charm or a fear, and the next step of a disease or a poison, on the token card. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { Effect } from '@/utils/rules/effects/model';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { chooseOption, nativeSelect, optionLabels } from '@/test/select';
import ConditionsSection from '../ConditionsSection';
import EffectsSection from '../EffectsSection';

const io = vi.hoisted(() => ({ setConditionSource: vi.fn(), advanceAffliction: vi.fn(), takeStandardAction: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/services/socket', () => ({ default: io }));

const token = (id: string, name: string, extra: Partial<Token> = {}) => ({ id, name, type: TokenType.NPC, layer: TokenLayer.TOKEN, characterId: null, conditions: [], ...extra }) as unknown as Token;
const ogre = token('ogre', 'Ogre', { conditions: ['Charmed', 'Prone'] });
const row = (id: string, effect: Partial<Effect> & Pick<Effect, 'name' | 'source'>, extra: Partial<EffectView> = {}): EffectView => ({
  id, targetTokenId: 'ogre', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { modifiers: [], ...effect } as Effect, ...extra,
});
const DMS_WORD = row('word', { name: 'Charmed', source: { kind: 'condition', name: 'Set by the DM' } }, { sourceTokenId: 'ilse', hidden: true });
const affliction = (id: string, name: string, rowId = 'aff') => row(rowId, { name, source: { kind: 'condition', name, id } }, { hidden: true });

beforeEach(() => {
  io.setConditionSource.mockReset().mockResolvedValue({ ok: true });
  io.advanceAffliction.mockReset();
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([ogre, token('ilse', 'Ilse'), token('crate', 'Crate', { type: TokenType.OBJECT })]);
});

const from = () => screen.queryByRole('combobox', { name: 'From, charmed' });

/** Picks a source, and waits for the answer. */
const pick = async (name: string) => {
  chooseOption(from()!, name);
  await act(async () => { await Promise.resolve(); });
};

describe('From', () => {
  const show = (props: { gmView?: boolean; interactive?: boolean } = {}) => render(<ConditionsSection token={ogre} gmView interactive docked={false} {...props} />);

  it('offers the creatures on the map, sends the one picked, and shows it once the server says so', async () => {
    show();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(optionLabels(from()!)).toEqual(['Nobody', 'Ilse']);
    await pick('Ilse');
    expect(io.setConditionSource).toHaveBeenCalledWith({ tokenId: 'ogre', condition: 'charmed', sourceTokenId: 'ilse' });
    expect(nativeSelect(from()!).value).toBe('');
    act(() => { useGameStore.setState({ effects: [DMS_WORD] }); });
    expect(nativeSelect(from()!).value).toBe('ilse');
    await pick('Nobody');
    expect(io.setConditionSource).toHaveBeenLastCalledWith({ tokenId: 'ogre', condition: 'charmed', sourceTokenId: null });
  });

  it('names a source that is not on this map', () => {
    useGameStore.setState({ effects: [{ ...DMS_WORD, sourceTokenId: 'gone' }] });
    show();
    expect(optionLabels(from()!)).toEqual(['Nobody', 'Not on this scene', 'Ilse']);
  });

  it('is not there for a player, on the hover card, or where an effect names the source', () => {
    show({ gmView: false }).unmount();
    show({ interactive: false }).unmount();
    expect(from()).toBeNull();
    useGameStore.setState({ effects: [row('e', { name: 'Charm Person', source: { kind: 'spell', name: 'Charm Person' }, modifiers: [{ kind: 'condition', condition: 'charmed' }] }, { sourceTokenId: 'ilse' })] });
    show();
    expect(from()).toBeNull();
  });

  it('says a refusal', async () => {
    io.setConditionSource.mockResolvedValue({ ok: false, error: 'That creature is not charmed' });
    show();
    await pick('Ilse');
    expect(screen.getByRole('alert')).toHaveTextContent('That creature is not charmed.');
  });
});

describe('standing up from the block', () => {
  it('stands up from the Prone row of a creature in the fight, and not from the card', async () => {
    useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 'ogre', combatants: [{ tokenId: 'ogre', economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 40, walkFt: 40 } }] } } as never);
    const { rerender } = render(<ConditionsSection token={ogre} gmView interactive docked={false} />);
    expect(screen.queryByRole('button', { name: 'Stand up' })).toBeNull();
    rerender(<ConditionsSection token={ogre} gmView interactive docked={false} stands />);
    expect(screen.getByText(/20 ft to stand up/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stand up' }));
    expect(io.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'ogre', action: 'standUp' });
  });
});

describe('the next step of an affliction', () => {
  function Card({ gmView = true, interactive = true }: { gmView?: boolean; interactive?: boolean }) {
    return <EffectsSection token={ogre} effects={useEffectsOfToken(ogre)} gmView={gmView} interactive={interactive} docked={false} />;
  }
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

  it('asks for the next save, and says what came of it though the row is gone', async () => {
    useGameStore.setState({ effects: [affliction('aff:sewer-plague;x=1', 'Sewer Plague')] });
    io.advanceAffliction.mockResolvedValue({ ok: true, recovered: true, save: { total: 14, passed: true }, text: ['Recovers from Sewer Plague.'] });
    render(<Card />);
    await press('Next save, Sewer Plague');
    expect(io.advanceAffliction).toHaveBeenCalledWith({ id: 'aff' });
    act(() => { useGameStore.setState({ effects: [] }); });
    expect(screen.getByRole('status')).toHaveTextContent('Save 14, passed. Recovers from Sewer Plague.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('takes the save by hand where the server cannot roll it', async () => {
    useGameStore.setState({ effects: [affliction('aff:crawler-mucus;s=0', 'Crawler Mucus')] });
    io.advanceAffliction.mockResolvedValueOnce({ ok: false, error: 'The server cannot roll this save: roll it and send the result' }).mockResolvedValue({ ok: true, recovered: false, text: ['Failed save.'] });
    render(<Card />);
    expect(screen.queryByRole('button', { name: 'Failed, Crawler Mucus' })).toBeNull();
    await press('Next save, Crawler Mucus');
    expect(screen.getByRole('alert')).toHaveTextContent('roll it and send the result.');
    await press('Failed, Crawler Mucus');
    expect(io.advanceAffliction).toHaveBeenLastCalledWith({ id: 'aff', result: 'failure' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers Sight Rot a rest with or without the ointment, and a disease that incubates its symptoms', async () => {
    useGameStore.setState({ effects: [affliction('aff:sight-rot;p=1;d=0', 'Sight Rot'), affliction('aff:cackle-fever;dc=13;f=0;i', 'Cackle Fever', 'b')] });
    io.advanceAffliction.mockResolvedValue({ ok: true, recovered: false, text: [] });
    render(<Card />);
    await press('Next rest, Sight Rot');
    await press('Eyebright, Sight Rot');
    await press('Show symptoms, Cackle Fever');
    expect(io.advanceAffliction.mock.calls).toEqual([[{ id: 'aff' }], [{ id: 'aff', ointment: true }], [{ id: 'b' }]]);
  });

  it('is not there for a player, on the hover card, for madness or for any other effect', () => {
    useGameStore.setState({ effects: [affliction('aff:madness-long;r=5', 'Long-Term Madness'), affliction('aff:malice', 'Malice', 'b'), row('c', { name: 'Bane', source: { kind: 'spell', name: 'Bane' } })] });
    render(<Card />).unmount();
    expect(screen.queryByRole('button')).toBeNull();
    useGameStore.setState({ effects: [affliction('aff:pale-tincture;s=0', 'Pale Tincture')] });
    render(<Card gmView={false} />).unmount();
    const { container } = render(<Card interactive={false} />);
    expect(container.querySelector('button')).toBeNull();
  });
});
