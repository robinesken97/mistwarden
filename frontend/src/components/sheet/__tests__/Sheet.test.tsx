import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Sheet from '../Sheet';
import type { TabProps } from '../types';
import { aldric, character } from './fixtures';

const Open = ({ openRow }: TabProps) => <button type="button" onClick={() => openRow.toggle('a')}>{openRow.key ?? 'none'}</button>;

describe('Sheet', () => {
  it('moves between the tabs by keyboard and keeps each tab\'s open row', () => {
    render(<Sheet character={character()} content={{ sheet: Open }} />);
    fireEvent.click(screen.getByRole('button', { name: 'none' }));
    const first = screen.getByRole('tab', { name: 'Sheet' });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Inventory' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Inventory' }));
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(screen.getByRole('tab', { name: 'Inventory' }).id);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Inventory' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('button', { name: 'a' })).toBeTruthy();
  });

  it('rolls a save on a press and counts the rings past three', () => {
    const onRoll = vi.fn();
    const many = { ...aldric, conditions: ['Deafened', 'Prone', 'Poisoned'] };
    render(<Sheet character={character(many)} onRoll={onRoll} />);
    expect(screen.getByRole('button', { name: '2 more effects' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Charisma saving throw/ }));
    expect(onRoll).toHaveBeenCalledWith('1d20+6', 'Charisma Save');
  });
});
