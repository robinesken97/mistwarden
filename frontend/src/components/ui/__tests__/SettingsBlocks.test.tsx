import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { OnOff, SettingsCard, SettingsPage, SettingsRow } from '../SettingsBlocks';

describe('SettingsBlocks', () => {
  it('draws a card with its title, action, note and rows', () => {
    render(
      <SettingsCard title="Members" note="Who plays" action={<button type="button">Invite player</button>}>
        <SettingsRow label="Message cooldown" hint="Off by default"><OnOff label="Message cooldown" checked={false} onChange={() => undefined} /></SettingsRow>
      </SettingsCard>,
    );
    expect(screen.getByRole('region', { name: 'Members' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invite player' })).toBeTruthy();
    expect(screen.getByText('Who plays')).toBeTruthy();
    expect(screen.getByText('Off by default')).toBeTruthy();
  });

  it('draws On/Off as a pill that reports its choice', () => {
    const onChange = vi.fn();
    render(<OnOff label="Players may draw" checked={false} onChange={onChange} />);
    const pill = screen.getByRole('checkbox', { name: 'Players may draw' });
    expect(screen.getByText('Off')).toBeTruthy();
    fireEvent.click(pill);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('draws the page: compact Back, tabs, a heading for screen readers', () => {
    const onBack = vi.fn();
    const onTab = vi.fn();
    render(
      <SettingsPage title="A very long campaign name" onBack={onBack} tabs={[{ id: 'a', label: 'Campaign' }, { id: 'b', label: 'Rules' }]} tab="a" onTab={onTab} heading="Campaign">
        <p>body</p>
      </SettingsPage>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to the table' }));
    expect(onBack).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    expect(onTab).toHaveBeenCalledWith('b');
    expect(screen.getByRole('button', { name: 'Campaign' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'Campaign' })).toBeTruthy();
  });
});
