/**
 * The table's prompts by arrival: the newest open, older ones one line each.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Zap } from 'lucide-react';
import PromptCard from '../PromptCard';
import { TableNotice, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { shiftInto } from '@/components/campaign/map/statCardSlots';

const card = (title: string, extra?: React.ReactNode) => (
  <PromptCard key={title} title={title} icon={Zap} lead={`${title} waits.`} primary={{ label: `Use ${title}`, onClick: vi.fn() }}>{extra}</PromptCard>
);
// Through the real host, which is what says a card is a table notice.
const stack = (...cards: React.ReactElement[]) => <><TableNoticeHost />{cards.map((c) => <TableNotice key={c.key}>{c}</TableNotice>)}</>;
const hidden = (title: string) => screen.getByText(`Use ${title}`).closest('[hidden]') !== null;

describe('the table notices', () => {
  it('folds the older prompt, and opens it on a press', () => {
    const { rerender } = render(stack(card('Shield')));
    expect(hidden('Shield')).toBe(false);
    rerender(stack(card('Shield'), card('Attack')));
    expect(hidden('Shield')).toBe(true);
    expect(hidden('Attack')).toBe(false);
    // The line says who and what to a screen reader.
    fireEvent.click(screen.getByRole('button', { name: 'Open: Shield, Shield waits.' }));
    expect(hidden('Shield')).toBe(false);
    expect(hidden('Attack')).toBe(true);
    // A new question opens; the card that holds the keys stays open beside it.
    rerender(stack(card('Shield'), card('Attack'), card('Save')));
    expect([hidden('Shield'), hidden('Attack'), hidden('Save')]).toEqual([false, true, false]);
    rerender(stack(card('Shield'), card('Attack')));
    (document.activeElement as HTMLElement).blur();
    rerender(stack(card('Shield'), card('Attack'), card('Save')));
    expect([hidden('Shield'), hidden('Attack'), hidden('Save')]).toEqual([true, true, false]);
  });

  it('leaves a card with a typed roll open', () => {
    const field = <input aria-label="Roll" />;
    const { rerender } = render(stack(card('Save', field)));
    fireEvent.change(screen.getByLabelText('Roll'), { target: { value: '14' } });
    rerender(stack(card('Save', field), card('Attack')));
    expect(hidden('Save')).toBe(false);
  });

  it('leaves a card outside the notices alone', () => {
    render(<>{card('One')}{card('Two')}</>);
    expect([hidden('One'), hidden('Two')]).toEqual([false, false]);
  });
});

describe('shiftInto', () => {
  it('moves a span back inside, its start first', () => {
    expect(shiftInto(10, 50, 0, 100)).toBe(0);
    expect(shiftInto(80, 120, 0, 100)).toBe(-20);
    expect(shiftInto(-5, 35, 0, 100)).toBe(5);
    expect(shiftInto(10, 200, 0, 100)).toBe(-10);
  });
});
