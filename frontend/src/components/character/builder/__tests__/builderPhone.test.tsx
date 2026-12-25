// Added for Mistwarden on 2026-12-25.
/** What a phone, or a low window, must still reach in the builder: the level of an own class, and all under the ability tiles. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CharacterBuilder from '../CharacterBuilder';
import { StepColumns } from '../../StepFrame';

const api = vi.hoisted(() => ({
  listCampaignCharacterOptions: vi.fn().mockResolvedValue({ species: [], backgrounds: [], feats: [] }),
  listCampaignClasses: vi.fn().mockResolvedValue({ classes: [], subclasses: [] }),
  listFeatureMappings: vi.fn().mockResolvedValue([]),
  getAiHelpStatus: vi.fn().mockResolvedValue({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 }),
}));
vi.mock('@/services/api', () => ({ default: api }));

const screenOf = (...queries: string[]) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: queries.includes(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
}));
afterEach(() => vi.unstubAllGlobals());

describe('the builder on a small screen', () => {
  it('an own class has its starting level under its row', async () => {
    screenOf('(max-width: 639px)');
    render(<QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>);
    await userEvent.click((await screen.findAllByRole('button', { name: /Class/ }))[0]);
    await userEvent.click(await screen.findByRole('button', { name: /Add your own class/ }));
    await userEvent.type(screen.getByRole('textbox', { name: /class/i }), 'Sailor{Enter}');
    expect(await screen.findByText('Starting level')).toBeInTheDocument();
  });

  it('an opened background says its skills once', async () => {
    screenOf('(max-width: 639px)');
    api.listCampaignCharacterOptions.mockResolvedValueOnce({ species: [], feats: [], backgrounds: [{ id: 'b1', name: 'Acolyte', data: { skills: ['Insight', 'Religion'], languages: [], languageChoices: 2, gold: 15, tools: [], equipment: [], feature: 'Shelter of the Faithful' } }] });
    render(<QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>);
    await userEvent.click((await screen.findAllByRole('button', { name: /Background/ }))[0]);
    await userEvent.click(await screen.findByRole('button', { name: /Acolyte/ }));
    expect(screen.getAllByText('Insight')).toHaveLength(1);
  });

  it('a low window scrolls the top with the columns', () => {
    screenOf('(max-height: 700px)');
    render(<StepColumns top={<p>Tiles</p>} aside={<p>Aside</p>}><p>Body</p></StepColumns>);
    const column = screen.getByText('Tiles').parentElement!;
    expect(column).toContainElement(screen.getByText('Body'));
    expect(column).toContainElement(screen.getByText('Aside'));
    expect(column).toHaveClass('overflow-y-auto');
  });
});
