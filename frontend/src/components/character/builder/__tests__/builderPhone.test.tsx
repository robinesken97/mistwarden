// Added for Mistwarden on 2026-12-25.
/** What a phone, or a low window, must still reach in the builder: the level of an own class, and all under the ability tiles. */
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CharacterBuilder from '../CharacterBuilder';
import { StepColumns } from '../../StepFrame';

const api = vi.hoisted(() => ({
  listCampaignCharacterOptions: vi.fn().mockResolvedValue({ species: [], backgrounds: [], feats: [] }),
  listCampaignClasses: vi.fn().mockResolvedValue({ classes: [], subclasses: [] }),
  getCampaignClass: vi.fn(),
  listFeatureMappings: vi.fn().mockResolvedValue([]),
  getAiHelpStatus: vi.fn().mockResolvedValue({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 }),
}));
vi.mock('@/services/api', () => ({ default: api }));

const screenOf = (...queries: string[]) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: queries.includes(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
}));
afterEach(() => vi.unstubAllGlobals());

describe('the builder on a small screen', () => {
  it('names only what is chosen in the head of a phone', async () => {
    const builder = <QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>;
    screenOf('(max-width: 639px)');
    const { unmount } = render(builder);
    await screen.findAllByRole('button', { name: /Class/ });
    expect(screen.queryByText(/ yet$/)).not.toBeInTheDocument();
    unmount();
    screenOf();
    render(builder);
    expect(await screen.findByText('No species yet')).toBeInTheDocument();
  });

  it('an own class has its starting level under its row', async () => {
    screenOf('(max-width: 639px)');
    render(<QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>);
    await userEvent.click((await screen.findAllByRole('button', { name: /Class/ }))[0]);
    await userEvent.click(await screen.findByRole('button', { name: /Add your own class/ }));
    await userEvent.type(screen.getByRole('textbox', { name: /class/i }), 'Sailor{Enter}');
    expect(await screen.findByText('Starting level')).toBeInTheDocument();
  });

  it.each([['a phone', '(max-width: 639px)'], ['a wide screen', '']])('the starting level and the subspecies stand over the long text on %s', async (_, query) => {
    screenOf(query);
    api.listCampaignCharacterOptions.mockResolvedValueOnce({ backgrounds: [], feats: [], species: [{ id: 's1', name: 'Elf', source: 'srd', description: 'Long text of the elf.', featureTexts: {}, data: { size: 'Medium', speed: 30, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [{ name: 'High Elf', abilityBonuses: [], traits: [] }] } }] });
    const progression = { hitDie: 8, subclassLevel: 3, casterKind: 'none', savingThrows: [], levels: [], resources: [] };
    const cls = { id: 'c1', name: 'Rogue', source: 'srd', progression, description: 'Long text of the rogue.', featureTexts: {}, subclasses: [] };
    api.listCampaignClasses.mockResolvedValueOnce({ classes: [cls], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(cls);
    render(<QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>);
    const over = (pick: HTMLElement, text: HTMLElement) => expect(pick.compareDocumentPosition(text)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await userEvent.click(await screen.findByRole('button', { name: /^Elf/ }));
    over(screen.getByText('Subspecies'), screen.getByText('Long text of the elf.'));
    await userEvent.click(screen.getAllByRole('button', { name: /Class/ })[0]);
    await userEvent.click(await screen.findByRole('button', { name: /^Rogue/ }));
    over(screen.getByText('Starting level'), await screen.findByText('Long text of the rogue.'));
  });

  it('an opened background says its skills once', async () => {
    screenOf('(max-width: 639px)');
    api.listCampaignCharacterOptions.mockResolvedValueOnce({ species: [], feats: [], backgrounds: [{ id: 'b1', name: 'Acolyte', data: { skills: ['Insight', 'Religion'], languages: [], languageChoices: 2, gold: 15, tools: [], equipment: [], feature: 'Shelter of the Faithful' } }] });
    render(<QueryClientProvider client={new QueryClient()}><CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} /></QueryClientProvider>);
    await userEvent.click((await screen.findAllByRole('button', { name: /Background/ }))[0]);
    await userEvent.click(await screen.findByRole('button', { name: /Acolyte/ }));
    expect(screen.getAllByText('Insight')).toHaveLength(1);
  });

  it('parts two columns by a hairline, none with one column or on a phone', () => {
    const divider = (node: ReactElement, phone = false) => {
      screenOf(phone ? '(max-width: 639px)' : '');
      const { container, unmount } = render(node);
      const found = container.querySelectorAll('[data-divider]').length;
      unmount();
      return found;
    };
    const two = <StepColumns aside={<p>Aside</p>}><p>List</p></StepColumns>;
    expect([divider(two), divider(<StepColumns><p>List</p></StepColumns>), divider(two, true)]).toEqual([1, 0, 0]);
  });

  it('a window that turns low (the on-screen keyboard) keeps the field that is typed in', () => {
    const step = <StepColumns top={<p>Tiles</p>} aside={<p>Aside</p>}><input aria-label="Name" /></StepColumns>;
    screenOf();
    const { rerender } = render(step);
    const field = screen.getByRole('textbox');
    screenOf('(max-height: 700px)');
    rerender(<StepColumns top={<p>Tiles</p>} aside={<p>Aside</p>}><input aria-label="Name" /></StepColumns>);
    expect(screen.getByRole('textbox')).toBe(field);
    const body = field.closest('[data-step-body]');
    expect(body).toContainElement(screen.getByText('Tiles'));
    expect(body).toHaveClass('[@media(max-height:700px)]:overflow-y-auto');
  });
});
