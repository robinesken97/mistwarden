// Added for Mistwarden on 2026-12-26.
/** The trigger editor's fold "Detection and disarming" (map/TriggerFields.tsx): shut at first, its numbers kept within the server's limits. */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAreaChoices, type AreaChoices } from '../SpellAreaCard';
import TriggerFields from '../TriggerFields';

let choices: AreaChoices;
function Editor() {
  choices = useAreaChoices();
  return <TriggerFields campaignId={undefined} choices={choices} doors={[]} />;
}
const fold = () => screen.getByRole('button', { name: /^Detection and disarming/ });

describe('Detection and disarming', () => {
  it('is shut until it is opened, and says what it holds once it is shut again', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Editor /></QueryClientProvider>);
    expect(fold()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('spinbutton', { name: 'DC to notice' })).toBeNull();
    await userEvent.click(fold());
    await userEvent.type(screen.getByRole('spinbutton', { name: 'DC to notice' }), '15');
    expect(choices.detectDc).toBe(15);
    // Past the limit is brought back to it on leaving.
    await userEvent.type(screen.getByRole('spinbutton', { name: 'DC to disarm' }), '45');
    await userEvent.tab();
    expect(choices.disableDc).toBe(30);
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'DC to disarm' }));
    await userEvent.tab();
    expect(choices.disableDc).toBeNull();
    await userEvent.click(fold());
    expect(fold()).toHaveTextContent('Notice 15');
  });

  it('says that no dice only tell the DM, but not of a trap that drops the creature', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Editor /></QueryClientProvider>);
    expect(screen.getByText(/the trigger only tells you/)).toBeTruthy();
    await userEvent.click(fold());
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Feet it drops the creature' }), '20');
    expect(screen.queryByText(/the trigger only tells you/)).toBeNull();
  });

  it('asks for a DC to dispel only for a magical trap, and a second press takes the kind back', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Editor /></QueryClientProvider>);
    await userEvent.click(fold());
    expect(screen.queryByRole('spinbutton', { name: 'DC to dispel' })).toBeNull();
    await userEvent.click(screen.getByText('Magical'));
    expect(choices.magical).toBe(true);
    expect(screen.getByRole('spinbutton', { name: 'DC to dispel' })).toBeTruthy();
    await userEvent.click(fold());
    expect(fold()).toHaveTextContent('Magical');
    await userEvent.click(fold());
    await userEvent.click(screen.getByText('Magical'));
    expect(choices.magical).toBeNull();
  });
});
