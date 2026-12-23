/**
 * The stack of the table's prompts (DeathSaveTurnNotice.tsx): it scrolls at any height once it does not fit, anchored at
 * the newest. jsdom lays nothing out, so this holds the structure the browser does that with.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Zap } from 'lucide-react';
import { setDeathSaveNoticeSlot, TableNotice, TableNoticeHost } from '../DeathSaveTurnNotice';
import PromptCard, { FoldingNotice } from '@/components/ui/PromptCard';
import { stackSettle } from '@/components/ui/stackSettle';
import { NO_COVER, useTableChrome } from '@/stores/tableChromeStore';

describe('the table notice stack', () => {
  it('scrolls between the header and the foot of the screen, held at the newest', () => {
    render(<><TableNoticeHost /><TableNotice data-a><p>first</p></TableNotice><TableNotice data-b><p>second</p></TableNotice></>);
    const scroller = screen.getByText('first').closest('.overflow-y-auto');
    // column-reverse: the browser starts the scroll at the foot and keeps it there as notices arrive.
    expect(scroller).toHaveClass('flex-col-reverse');
    expect(scroller?.firstElementChild?.lastElementChild).toHaveTextContent('second');
    expect(scroller?.closest('.fixed')).toHaveClass('top-[calc(3.5rem+env(safe-area-inset-top))]', 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))]');
  });

  it('keeps clear of what lies over the map, and of nothing while nothing does', () => {
    render(<><TableNoticeHost /><TableNotice><p>first</p></TableNotice></>);
    const host = screen.getByText('first').closest<HTMLElement>('.fixed')!;
    expect(host.getAttribute('style') ?? '').not.toContain('margin');

    act(() => { useTableChrome.setState({ mapCover: { ...NO_COVER, left: 80, right: 320 } }); });

    expect(host).toHaveStyle({ marginLeft: '80px', marginRight: '320px' });
    act(() => { useTableChrome.setState({ mapCover: NO_COVER }); });
  });

  it('says how far up it reaches, and nothing once it is gone', () => {
    useTableChrome.setState({ mapCover: { ...NO_COVER, top: 60 } });
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: window.innerHeight - 208 } as DOMRect);
    const { unmount } = render(<><TableNoticeHost /><TableNotice><p>first</p></TableNotice></>);
    expect(useTableChrome.getState().notices).toBe(208);
    unmount();
    expect(useTableChrome.getState()).toMatchObject({ notices: 0, waiting: 0 });
    height.mockRestore();
    box.mockRestore();
    useTableChrome.setState({ mapCover: NO_COVER });
  });
});

describe('a press meant for one card never hits another', () => {
  afterEach(() => { stackSettle.ms = 0; vi.useRealTimers(); });
  const card = (title: string, onClick: () => void) => (
    <TableNotice key={title}><PromptCard title={title} icon={Zap} lead={`${title} waits.`} primary={{ label: `Use ${title}`, onClick }} /></TableNotice>
  );
  const stack = (...cards: React.ReactNode[]) => <><TableNoticeHost />{cards}</>;
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const wait = () => act(() => { vi.advanceTimersByTime(500); });

  it('takes no press on a card that has just arrived, or unfolded again', () => {
    vi.useFakeTimers();
    stackSettle.ms = 500;
    const save = vi.fn();
    const spend = vi.fn();
    const { rerender } = render(stack(card('Save', save)));
    wait();
    // The new card stands where the older one's button was.
    rerender(stack(card('Save', save), card('Reaction', spend)));
    press('Use Reaction');
    expect(spend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Use Reaction' })).toBeEnabled();
    wait();
    press('Use Reaction');
    expect(spend).toHaveBeenCalledTimes(1);
    // Answered: the older one unfolds under the same finger.
    rerender(stack(card('Save', save)));
    press('Use Save');
    expect(save).not.toHaveBeenCalled();
    wait();
    press('Use Save');
    expect(save).toHaveBeenCalledTimes(1);
    // One opened by a press: the same.
    rerender(stack(card('Save', save), card('Reaction', spend)));
    wait();
    press('Open: Save, Save waits.');
    press('Use Save');
    expect(save).toHaveBeenCalledTimes(1);
    wait();
    press('Use Save');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('holds a card that is no PromptCard too', () => {
    vi.useFakeTimers();
    stackSettle.ms = 500;
    const roll = vi.fn();
    render(stack(<TableNotice key="hint"><button type="button" onClick={roll}>Roll</button></TableNotice>));
    press('Roll');
    expect(roll).not.toHaveBeenCalled();
    wait();
    press('Roll');
    expect(roll).toHaveBeenCalledTimes(1);
  });
});

describe('the cards as a panel opens', () => {
  const slot = document.createElement('div');
  afterEach(() => { act(() => { setDeathSaveNoticeSlot(null); }); slot.remove(); });
  const card = (title: string, extra?: React.ReactNode) => (
    <TableNotice key={title}><PromptCard title={title} icon={Zap} lead={`${title} waits.`} countdown={{ left: 24 }} primary={{ label: `Use ${title}`, onClick: vi.fn() }}>{extra}</PromptCard></TableNotice>
  );

  it('moves them into the panel with what was typed, the newest still the one that came last', () => {
    document.body.appendChild(slot);
    const field = <input aria-label="d20" />;
    const { rerender } = render(<><TableNoticeHost />{[card('Save', field)]}</>);
    fireEvent.change(screen.getByLabelText('d20'), { target: { value: '14' } });
    rerender(<><TableNoticeHost />{[card('Save', field), card('Reaction')]}</>);
    act(() => { setDeathSaveNoticeSlot(slot); });
    expect(slot.textContent).toContain('Save');
    expect(screen.getByLabelText('d20')).toHaveValue('14');
    expect(screen.getByRole('button', { name: 'Use Reaction' })).toBeVisible();
    expect([...slot.children].map((c) => c.textContent!.includes('Use Reaction'))).toEqual([false, true]);
  });

  it('opens the older one as the newest is answered elsewhere', () => {
    const { rerender } = render(<><TableNoticeHost />{[card('Save'), card('Reaction')]}</>);
    expect(screen.queryByRole('button', { name: 'Use Save' })).toBeNull();
    rerender(<><TableNoticeHost />{[card('Save')]}</>);
    expect(screen.getByRole('button', { name: 'Use Save' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Use Reaction' })).toBeNull();
    expect(useTableChrome.getState().waiting).toBe(1);
  });

  it('folds a prompt that is no PromptCard, with its countdown kept on a folded PromptCard', () => {
    render(<><TableNoticeHost />
      <TableNotice key="death"><FoldingNotice title="Death save" icon={Zap} lead="Aria is at 0 hit points."><button type="button">Roll death save</button></FoldingNotice></TableNotice>
      {[card('Reaction')]}</>);
    expect(screen.queryByRole('button', { name: 'Roll death save' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open: Death save, Aria is at 0 hit points.' }));
    expect(screen.getByRole('button', { name: 'Roll death save' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open: Reaction, Reaction waits. 24 seconds left' })).toBeVisible();
    expect(screen.getByRole('timer')).toHaveTextContent('24 s');
  });
});

