// Added for Mistwarden on 2027-01-02.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { STEPS_MAX, useUndo, type Taken } from '@/stores/undoStore';
import { useUndoSteps } from '@/hooks/useTableUndo';
import StepSymbol from '../StepSymbol';
import UndoButton from '../UndoButton';

const heard = vi.hoisted(() => ({ add: null as ((step: { id: string; label: string }) => void) | null, take: vi.fn() }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: socketNow }),
}));
const socketNow = { onUndoStep: (add: typeof heard.add) => { heard.add = add; }, off: () => { heard.add = null; }, takeUndo: heard.take };

const Table = ({ campaign = 'c1' }: { campaign?: string }) => { useUndoSteps(campaign); return <><UndoButton /><input aria-label="Name" /><ToastContainer /></>; };
const show = () => render(<ToastProvider><Table /></ToastProvider>);
const arrow = () => screen.getByRole('button', { name: 'Undo' });
const key = (over: object = {}, on: Element = document.body) => fireEvent.keyDown(on, { key: 'z', metaKey: true, ...over });
const moved = (id: string, label = `${id} moved`) => act(() => heard.add!({ id, label }));
const settled = () => act(async () => { await new Promise((done) => setTimeout(done)); });
const labels = () => useUndo.getState().steps.map((s) => s.label);

beforeEach(() => {
  useUndo.setState({ steps: [], undone: [], tool: null, events: [] });
  heard.take.mockReset().mockImplementation(async (id: string, again?: boolean): Promise<Taken> => ({ ok: true, said: `${id} is ${again ? 'moved again' : 'back where it was'}.` }));
});

describe('the table\'s Undo', () => {
  it('rests while there is nothing, takes back the newest with a press, and does it again from the message', async () => {
    show();
    expect(arrow()).toBeDisabled();
    moved('Goblin');
    moved('Orc');
    expect(arrow()).toHaveAttribute('title', 'Undo: Orc moved. Right-click for more.');
    fireEvent.click(arrow());
    expect(await screen.findByText('Orc is back where it was.')).toBeInTheDocument();
    expect(labels()).toEqual(['Goblin moved']);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(await screen.findByText('Orc is moved again.')).toBeInTheDocument();
    expect(heard.take.mock.calls).toEqual([['Orc'], ['Orc', true]]);
    expect(labels()).toEqual(['Goblin moved', 'Orc moved']);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull());
  });

  it('two quick presses take two steps, one after the other', async () => {
    show();
    moved('Goblin');
    moved('Orc');
    key();
    key();
    await settled();
    expect(heard.take.mock.calls).toEqual([['Orc'], ['Goblin']]);
  });

  it('goes by key: again with Shift or Y, not in a text field, not held down', async () => {
    show();
    moved('Goblin');
    key({}, screen.getByLabelText('Name'));
    key({ repeat: true });
    await settled();
    expect(heard.take).not.toHaveBeenCalled();
    key();
    await settled();
    key({ shiftKey: true, key: 'Z' });
    await settled();
    key();
    await settled();
    key({ key: 'y' });
    await settled();
    expect(heard.take.mock.calls).toEqual([['Goblin'], ['Goblin', true], ['Goblin'], ['Goblin', true]]);
  });

  it('lists the last ten, newest first, by a right click, and takes back the one pressed', async () => {
    show();
    for (let n = 1; n <= 12; n++) moved(`T${n}`);
    fireEvent.contextMenu(arrow());
    const rows = within(screen.getByRole('group', { name: 'Undo' })).getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => `T${n} moved`));
    fireEvent.click(rows[2]);
    await settled();
    expect(heard.take.mock.calls).toEqual([['T10']]);
    expect(labels()).not.toContain('T10 moved');
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Undo' })).toBeNull());
  });

  it('draws every kind of step before its words', () => {
    const kinds = ['move', 'condition', 'effect', 'hp', 'xp', 'added', 'deleted', 'hidden', 'shown', 'initiative', 'turn', 'other', 'spell', 'weapon', 'attack', 'save', 'heal', 'class', 'species', 'background'] as const;
    for (const kind of kinds) {
      const { container, unmount } = render(<StepSymbol sign={{ kind, name: 'Poisoned' }} />);
      expect(container.querySelector('svg, [data-symbol]'), kind).not.toBeNull();
      unmount();
    }
  });

  it('names the step and says why not, and keeps the step only where it may still be taken back', async () => {
    show();
    moved('Goblin');
    heard.take.mockResolvedValueOnce({ ok: false, error: 'You are not connected.' });
    fireEvent.click(arrow());
    expect(await screen.findByText('Goblin moved. You are not connected.')).toBeInTheDocument();
    expect(labels()).toEqual(['Goblin moved']);
    heard.take.mockResolvedValueOnce({ ok: false, error: 'Goblin has been moved since.', gone: true });
    fireEvent.click(arrow());
    expect(await screen.findByText('Goblin moved. Goblin has been moved since.')).toBeInTheDocument();
    expect(labels()).toEqual([]);
    expect(arrow()).toBeDisabled();
  });

  it('steps through the map tool that is up first', async () => {
    show();
    moved('Goblin');
    const undo = vi.fn();
    act(() => useUndo.setState({ tool: { what: 'the last stroke', undo } }));
    expect(arrow()).toHaveAttribute('title', 'Undo the last stroke.');
    fireEvent.click(arrow());
    await settled();
    expect(undo).toHaveBeenCalledOnce();
    expect(heard.take).not.toHaveBeenCalled();
    // The map's own listener has the key then (MapCanvas).
    key();
    await settled();
    expect(heard.take).not.toHaveBeenCalled();
  });

  it(`keeps ${STEPS_MAX} steps, and none for another campaign`, () => {
    const { rerender } = show();
    for (let n = 1; n <= STEPS_MAX + 2; n++) moved(`T${n}`);
    expect(labels()).toHaveLength(STEPS_MAX);
    expect(labels()[0]).toBe('T3 moved');
    rerender(<ToastProvider><Table campaign="c2" /></ToastProvider>);
    expect(labels()).toEqual([]);
  });
});
