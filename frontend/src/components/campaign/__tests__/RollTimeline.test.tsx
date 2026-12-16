import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';
import RollTimeline from '../RollTimeline';

const roll = (id: string, extra: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  id, userId: 'u', userName: 'U', characterName: null, expression: '1d20', result: 10, purpose: null, timestamp: '2026-12-16T10:00:00Z',
  breakdown: { expression: '1d20', total: 10, formula: '', rolls: [] }, ...extra,
});
const entry = (r: DiceRolledEvent, own: boolean, rail?: string) => <div key={r.id} className="row" data-testid={r.id} data-own={own} data-rail={rail} />;

describe('RollTimeline', () => {
  it('shows the round and turn heads of the entries it is given, and "Fight ends" over the rolls after a fight', () => {
    render(<RollTimeline mode="turns" renderRoll={entry} rolls={[
      roll('a', { round: 1, turnId: 't1', turnName: 'Brann', tokenId: 't1' }), roll('b', { round: 1, turnId: 't1', turnName: 'Brann', tokenId: 't2' }), roll('c'),
    ]} />);
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeInTheDocument();
    expect(screen.getByText("'s turn")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fight ends' })).toBeInTheDocument();
    expect(screen.getByTestId('a')).toHaveAttribute('data-own', 'true');
    expect(screen.getByTestId('b')).toHaveAttribute('data-own', 'false');
    expect(screen.getByTestId('a')).toHaveAttribute('data-rail', 'first');
    expect(screen.getByTestId('b')).toHaveAttribute('data-rail', 'last');
  });

  it('draws no rail for a round of one entry, and no head for rolls outside a fight', () => {
    render(<RollTimeline mode="rounds" renderRoll={entry} rolls={[roll('a'), roll('b', { round: 2 })]} />);
    expect(screen.queryByRole('heading', { name: 'Fight ends' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Round 2' })).toBeInTheDocument();
    expect(screen.getByTestId('b')).not.toHaveAttribute('data-rail');
  });

  it('gives a viewer who sees no entry of a round no head for it', () => {
    render(<RollTimeline mode="turns" renderRoll={entry} rolls={[roll('a', { round: 1, turnId: 't1', turnName: 'Brann' }), roll('c', { round: 3, turnId: 't1', turnName: 'Brann' })]} />);
    expect(screen.queryByRole('heading', { name: 'Round 2' })).toBeNull();
    expect(screen.getAllByRole('heading')).toHaveLength(2);
  });
});
