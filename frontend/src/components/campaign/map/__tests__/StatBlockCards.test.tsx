import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderBare, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { GameSystem, TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import StatBlockCards from '../StatBlockCards';
import { useStatBlockCards } from '../statCardSlots';
import { Zap } from 'lucide-react';
import { TableNotice, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import PromptCard from '@/components/ui/PromptCard';
import { holdNotices } from '@/components/ui/noticeFold';

const block = {
  ac: 13, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, skills: { perception: 3 },
  savingThrows: { dex: 5 },
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit. Hit: 7 (2d4 + 2) piercing damage.' }],
};
const token = (id: string, name: string, x: number, y: number): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null, statBlock: block,
} as Token);

const place = { top: 8, right: 64, bottom: 8 };

// The cards ask the server for what each creature has spent (creatureParts.tsx); with no map none is asked.
const live = { socket: {}, joinedEpoch: 0 };
const wrapped = (ui: ReactNode) => <ToastProvider><WebSocketContext.Provider value={live as never}>{ui}</WebSocketContext.Provider></ToastProvider>;
const render = (ui: ReactNode) => renderBare(wrapped(ui));

beforeEach(() => {
  useGameStore.getState().setTokens([token('wolf', 'Wolf', 12, 4), token('skel', 'Skeleton', 16, 12)]);
  useStatBlockCards.setState({ cards: [], slots: 2 });
  useTableChrome.setState({ waiting: 0, noticeHeadSlot: null });
  holdNotices(null);
});

describe('StatBlockCards', () => {
  it('shows each open block with its ring and name, Pin where two fit, and rolls its lines', () => {
    const onRoll = vi.fn();
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={onRoll} />);
    act(() => { useStatBlockCards.getState().open('wolf'); useStatBlockCards.getState().open('skel'); });

    const wolf = screen.getByRole('region', { name: 'Wolf stat block' });
    expect(within(wolf).getByRole('heading', { name: 'Wolf' })).toBeInTheDocument();
    expect(within(wolf).getByRole('tab', { name: 'Block' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(within(wolf).getByRole('button', { name: 'Pin' }));
    expect(within(wolf).getByRole('button', { name: 'Unpin' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(wolf).getByRole('button', { name: 'Perception +3' }));
    fireEvent.click(within(wolf).getByRole('button', { name: 'DEX save +5' }));
    fireEvent.click(within(wolf).getByRole('button', { name: 'Damage 2d4+2' }));
    expect(onRoll.mock.calls.map(([t, e, p]) => [t.id, e, p])).toEqual([
      ['wolf', '1d20+3', 'Perception Check'],
      ['wolf', '1d20+5', 'Dexterity Saving Throw'],
      ['wolf', '2d4+2', 'Bite Damage'],
    ]);

    fireEvent.click(within(screen.getByRole('region', { name: 'Skeleton stat block' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Skeleton stat block' })).toBeNull();
  });

  it('tells two cards of one name apart by their squares, and marks the pinned one', () => {
    useGameStore.getState().setTokens([token('wolf', 'Wolf', 12, 4), token('skel', 'Wolf', 16, 12)]);
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    expect(screen.queryByText(/Square/)).toBeNull();
    act(() => { useStatBlockCards.getState().open('skel'); });
    expect(screen.getByText('Square 12, 4')).toBeInTheDocument();
    expect(screen.getByText('Square 16, 12')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pin' })[0]!);
    expect(screen.getByRole('button', { name: 'Unpin' })).toHaveClass('text-brand-ink!');
    expect(screen.getByRole('button', { name: 'Pin' })).not.toHaveClass('text-brand-ink!');
  });

  it('moves by a drag of its header, and a press on its buttons moves nothing', () => {
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    const card = screen.getByRole('region', { name: 'Wolf stat block' });
    const header = within(card).getByTitle('Drag to move');
    // jsdom lays nothing out: the card 360 by 500 at (500, 50), the cards' box
    // (the map left of the rail, above the dock) from (400, 40) to (860, 700).
    const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(500, 50, 860, 550));
    vi.spyOn(card.closest('[data-stat-cards]')!, 'getBoundingClientRect').mockReturnValue(rect(400, 40, 860, 700));
    fireEvent.pointerDown(header, { pointerId: 3, button: 0, clientX: 100, clientY: 100 });
    // It stays on the map: no further left, up or down than the box lets it.
    fireEvent.pointerMove(header, { pointerId: 3, clientX: -900, clientY: -900 });
    expect(card.style.transform).toBe('translate(-100px, -10px)');
    fireEvent.pointerMove(header, { pointerId: 3, clientX: 60, clientY: 900 });
    expect(card.style.transform).toBe('translate(-40px, 150px)');
    fireEvent.pointerMove(header, { pointerId: 3, clientX: 60, clientY: 130 });
    fireEvent.pointerUp(header, { pointerId: 3 });
    expect(card.style.transform).toBe('translate(-40px, 30px)');

    fireEvent.pointerDown(within(card).getByRole('button', { name: 'Pin' }), { pointerId: 4, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { pointerId: 4, clientX: 300, clientY: 300 });
    expect(card.style.transform).toBe('translate(-40px, 30px)');
  });

  it('has no Pin with one slot, and closes a card whose token goes', () => {
    useStatBlockCards.setState({ cards: [], slots: 1 });
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    expect(screen.queryByRole('button', { name: 'Pin' })).toBeNull();

    act(() => { useGameStore.getState().setTokens([token('skel', 'Skeleton', 16, 12)]); });
    expect(useStatBlockCards.getState().cards).toEqual([]);
  });
});

describe('StatBlockCards while a prompt waits', () => {
  const wait = (n: number) => act(() => { useTableChrome.setState({ waiting: n }); });

  it('is the head alone: a press opens the block over the prompts until closed, the head\'s X closes it', () => {
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    wait(1);
    const head = () => screen.getByRole('region', { name: 'Wolf stat block' });
    expect(within(head()).queryByRole('tab', { name: 'Block' })).toBeNull();
    expect(within(head()).getByRole('img', { name: 'Armor Class 13' })).toBeInTheDocument();

    fireEvent.click(within(head()).getByRole('button', { name: 'Show the whole head of Wolf' }));
    expect(within(head()).getByRole('tab', { name: 'Block' })).toBeInTheDocument();
    fireEvent.click(within(head()).getByRole('button', { name: 'Close' }));
    expect(within(head()).queryByRole('tab', { name: 'Block' })).toBeNull();

    fireEvent.click(within(head()).getByRole('button', { name: 'Close' }));
    expect(useStatBlockCards.getState().cards).toEqual([]);
  });

  const cards = (titles: string[]) => (
    <>
      <StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />
      <TableNoticeHost />
      {titles.map((t) => <TableNotice key={t}><PromptCard title={t} icon={Zap} lead={`${t} waits.`} countdown={{ left: 24 }} primary={{ label: `Use ${t}`, onClick: vi.fn() }} /></TableNotice>)}
    </>
  );
  /** The Wolf's block open over a waiting Save. */
  const opened = () => {
    const view = render(cards([]));
    act(() => { useStatBlockCards.getState().open('wolf'); });
    view.rerender(wrapped(cards(['Save'])));
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole head of Wolf' }));
    // The block is in front: the card is its one line.
    expect(screen.queryByRole('button', { name: 'Use Save' })).toBeNull();
    return view;
  };

  it('folds the open block to its head as a new prompt arrives', () => {
    const view = opened();
    view.rerender(wrapped(cards(['Save', 'Reaction'])));
    expect(screen.queryByRole('tab', { name: 'Block' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Use Reaction' })).toBeVisible();
  });

  it('keeps a block somebody types in, its field untouched, and shows the new prompt as a line', () => {
    const view = opened();
    const field = screen.getByRole('tab', { name: 'Block' }).closest('[data-holds]')!.appendChild(document.createElement('input'));
    fireEvent.change(field, { target: { value: '7' } });
    field.focus();
    view.rerender(wrapped(cards(['Save', 'Reaction'])));
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('7');
    expect(field.isConnected).toBe(true);
    expect(screen.getByRole('button', { name: 'Open: Reaction, Reaction waits. 24 seconds left' })).toBeVisible();

    // A press on a line brings the prompt forward; the block keeps the typed figure's place no longer.
    fireEvent.click(screen.getByRole('button', { name: 'Open: Reaction, Reaction waits. 24 seconds left' }));
    expect(screen.queryByRole('tab', { name: 'Block' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Use Reaction' })).toBeVisible();
  });

  it('opens again as the whole block once nothing waits', () => {
    render(<StatBlockCards phone={false} place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    wait(1);
    wait(0);
    expect(screen.getByRole('tab', { name: 'Block' })).toBeInTheDocument();
  });

  it('stands over the cards in the stack on a phone', () => {
    const slot = document.body.appendChild(document.createElement('div'));
    useTableChrome.setState({ noticeHeadSlot: slot });
    render(<StatBlockCards phone place={place} gameSystem={GameSystem.FIFTH_EDITION} onRoll={vi.fn()} />);
    act(() => { useStatBlockCards.getState().open('wolf'); });
    wait(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(slot).getByRole('region', { name: 'Wolf stat block' })).toBeInTheDocument();
    fireEvent.click(within(slot).getByRole('button', { name: 'Show the whole head of Wolf' }));
    expect(screen.getByRole('dialog', { name: 'Wolf' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Wolf' }));
    expect(within(slot).getByRole('region', { name: 'Wolf stat block' })).toBeInTheDocument();
    slot.remove();
  });
});
