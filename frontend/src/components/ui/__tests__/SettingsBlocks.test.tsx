import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BLOCKS, OnOff, SettingsCard, SettingsField, SettingsPage, SettingsRow, SettingsSplitRow } from '../SettingsBlocks';
import Field from '../Field';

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

  it('draws On/Off as a switch that reports its choice and answers the keyboard', () => {
    const onChange = vi.fn();
    render(<OnOff label="Players may draw" checked={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Players may draw' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
    // A button: Enter and Space press it in a browser; a disabled one does nothing.
    expect(sw.tagName).toBe('BUTTON');
    render(<OnOff label="Locked" checked disabled onChange={onChange} />);
    expect(screen.getByRole('switch', { name: 'Locked' })).toBeDisabled();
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

  it('draws a section flat: a heading and its body, no frame and no hairline under the heading', () => {
    const { container } = render(<SettingsCard title="General" note="Who it is"><p>body</p></SettingsCard>);
    const section = container.querySelector('[data-card]')!;
    expect(section.className).not.toMatch(/border|bg-|\bp-\d/);
    expect(section.querySelector('hr')).toBeNull();
    expect(section.querySelector('h2')!.className).toContain('font-semibold');
  });

  it('leaves the rhythm to the shared rules: no spacing class of its own on a section, its body or its note', () => {
    const { container } = render(<SettingsCard title="General" note="Who it is" action={<button type="button">Edit</button>}><p>body</p></SettingsCard>);
    const [head, note, body] = [...container.querySelector('[data-card]')!.children];
    expect(body).toHaveClass('card-body');
    expect(note).toHaveClass('card-note');
    for (const part of [head, note, body]) expect(part.className).not.toMatch(/(^|\s)-?(m|p)[tby]?-/);
    // The action has no height of its own, so titles line up whether a section has one or not.
    expect(screen.getByRole('button', { name: 'Edit' }).parentElement).toHaveClass('h-0');
  });

  it('spaces a page of sections and a column of them by the one token', () => {
    render(<SettingsPage title="Keep" onBack={() => undefined} tabs={[]} tab="" onTab={() => undefined} heading="Campaign"><SettingsCard title="General" /></SettingsPage>);
    expect(BLOCKS).toContain('gap-y-(--block-gap)');
    expect(screen.getByRole('region', { name: 'General' }).parentElement).toHaveClass(...BLOCKS.split(' '));
  });

  it('puts a tag beside a row label', () => {
    render(<SettingsRow label="Encumbrance" hint="Track weight" tag="Campaign"><span /></SettingsRow>);
    expect(screen.getByText('Campaign')).toBeTruthy();
    expect(screen.getByText('Track weight')).toBeTruthy();
  });

  it('ties a field label to its control and shows its hint', () => {
    render(<SettingsField label="Name" htmlFor="n" hint="Shown to everyone"><input id="n" /></SettingsField>);
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByText('Shown to everyone')).toBeTruthy();
  });

  it('draws a Field with the same label; its required mark, error and hint stay wired', () => {
    render(<Field label="Title" required hint="Two letters" error="Too short">{({ invalid, ...props }) => <input {...props} data-invalid={invalid} />}</Field>);
    const input = screen.getByLabelText(/^Title/);
    expect(document.querySelector('label')).toHaveClass('field-label');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAccessibleName('Title(required)');
    expect(input).toHaveAccessibleDescription('Too short Two letters');
    expect(screen.getByRole('alert')).toHaveTextContent('Too short');
  });

  it('keeps the switch at 46 px by default and makes it 44 px only when asked (pilot hit44)', () => {
    render(<><OnOff label="Today" checked={false} onChange={() => undefined} /><OnOff label="Pilot" hit44 checked={false} onChange={() => undefined} /></>);
    expect(screen.getByRole('switch', { name: 'Today' })).toHaveClass('py-2.5');
    expect(screen.getByRole('switch', { name: 'Pilot' })).toHaveClass('h-11');
    expect(screen.getByRole('switch', { name: 'Pilot' })).not.toHaveClass('py-2.5');
  });

  it('puts a text and its action in one row, the app\'s row (ui/Row)', () => {
    render(<SettingsSplitRow action={<button type="button">Reset</button>}><p>Puts things back</p></SettingsSplitRow>);
    expect(screen.getByRole('button', { name: 'Reset' }).parentElement).toHaveClass('row', 'row-split');
  });
});
