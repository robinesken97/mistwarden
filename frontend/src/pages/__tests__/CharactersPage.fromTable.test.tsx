/**
 * The ways into and out of a new character: the window other pages open with
 * a link, the campaign it starts on, the way back to the table, and the
 * sheet that opens once the character is made.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, type Campaign, type Character } from '@/types';
import { emptyBuilderState } from '@/utils/characterBuilder';
import { draftKey, keepDraft, readDraft } from '@/utils/builderDraft';
import CharactersPage from '../CharactersPage';

const state = vi.hoisted(() => ({ campaigns: [] as unknown[], created: {} as unknown }));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', platformRole: 'USER' }, logout: vi.fn() }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/services/character.service', () => ({ default: { getCharacters: () => Promise.resolve([]), getCharacter: () => Promise.resolve(state.created) } }));
vi.mock('@/services/campaign.service', () => ({ default: { getCampaigns: () => Promise.resolve(state.campaigns) } }));
vi.mock('@/components/character/CharacterSheetViewerModal', () => ({ default: () => <p>Sheet window</p> }));
vi.mock('@/components/character/NewCharacterModal', () => ({
  default: ({ initialCampaign, onSuccess }: { initialCampaign: Campaign | null; onSuccess: (c: unknown) => void }) => (
    <button onClick={() => onSuccess(state.created)}>Blank for {initialCampaign?.name ?? 'no campaign'}</button>
  ),
}));
vi.mock('@/components/character/builder/CharacterBuilder', () => ({
  default: ({ campaign, join, onClose, onCreated }: { campaign: Campaign | null; join: boolean; onClose: () => void; onCreated: (c: unknown) => void }) => (
    <>
      <button onClick={() => onCreated(state.created)}>Build for {campaign?.name ?? 'no campaign'}{join ? '' : ', books only'}</button>
      <button onClick={onClose}>Leave the builder</button>
    </>
  ),
}));

const campaign = (id: string, name: string, over: object = {}) => ({ id, name, gameSystem: GameSystem.FIFTH_EDITION, memberships: [], ...over });
const made = (gameSystem: GameSystem | null) => ({ id: 'new', userId: 'u1', name: 'Aldra', gameSystem, campaignId: null, campaign: null, tokenImageUrl: null, data: {}, updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }) as unknown as Character;

function Where() {
  const { pathname, state: carried } = useLocation();
  return <output data-testid="where">{JSON.stringify([pathname, carried])}</output>;
}
const where = () => JSON.parse(screen.getByTestId('where').textContent) as [string, { table?: string; create?: boolean } | null];
const open = (carried?: object) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[{ pathname: '/characters', state: carried }]}><CharactersPage /><Where /></MemoryRouter>
  </QueryClientProvider>
);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const pick = (name: RegExp) => userEvent.click(screen.getByRole('radio', { name }));

beforeEach(() => {
  localStorage.clear();
  state.campaigns = [campaign('practice', 'Practice', { isPractice: true }), campaign('first', 'First Table'), campaign('second', 'Second Table')];
  state.created = made(GameSystem.FIFTH_EDITION);
});

describe('from a table', () => {
  it('opens the window at once with that campaign, and the new sheet keeps the way back', async () => {
    open({ create: true, table: 'second' });
    await screen.findByRole('radio', { name: /Guided/ });
    await press(/Let's go/);
    await press('Build for Second Table');
    expect(where()).toEqual(['/characters/new/play', { table: 'second' }]);
  });

  it('opens the builder again after a reload', async () => {
    open({ table: 'second', build: { campaignId: 'second', join: true } });
    expect(await screen.findByRole('button', { name: 'Build for Second Table' })).toBeInTheDocument();
  });

  it('leads back to the table from the window, the builder and the page', async () => {
    const first = open({ create: true, table: 'second' });
    await screen.findByRole('radio', { name: /Guided/ });
    await press('Cancel');
    expect(where()[0]).toBe('/campaigns/second');
    first.unmount();

    const builder = open({ create: true, table: 'second' });
    await screen.findByRole('radio', { name: /Guided/ });
    await press(/Let's go/);
    await press('Leave the builder');
    expect(where()[0]).toBe('/campaigns/second');
    builder.unmount();

    open({ table: 'second' });
    await userEvent.click(await screen.findByRole('button', { name: 'Back to the table' }));
    expect(where()[0]).toBe('/campaigns/second');
  });

  it('keeps the campaign for a blank sheet', async () => {
    open({ create: true, table: 'second' });
    await screen.findByRole('radio', { name: /Guided/ });
    await pick(/Blank sheet/);
    await press(/Let's go/);
    await press('Blank for Second Table');
    expect(where()).toEqual(['/characters/new/play', { table: 'second' }]);
  });

  it('starts on a blank sheet for a campaign of another system, and opens what has no page in its window', async () => {
    state.campaigns = [campaign('first', 'First Table'), campaign('d20', 'Other Table', { gameSystem: GameSystem.FANTASY_D20 })];
    state.created = made(GameSystem.FANTASY_D20);
    open({ create: true, table: 'd20' });
    expect(await screen.findByRole('radio', { name: /Blank sheet/ })).toBeChecked();
    await press(/Let's go/);
    await press('Blank for Other Table');
    expect(await screen.findByText('Sheet window')).toBeInTheDocument();
    expect(where()[0]).toBe('/characters');
  });
});

describe('a draft on this device', () => {
  beforeEach(() => keepDraft(draftKey('u1', 'second'), { state: { ...emptyBuilderState(), name: 'Aldra' }, step: 2, rolls: [], skipped: [] }));

  it('is offered first, on its campaign, and stays for the builder', async () => {
    open({ create: true });
    expect(await screen.findByRole('radio', { name: /Continue where you left off/ })).toBeChecked();
    await press(/Let's go/);
    expect(screen.getByRole('button', { name: 'Build for Second Table' })).toBeInTheDocument();
    expect(readDraft(draftKey('u1', 'second'))).not.toBeNull();
  });

  it("keeps whether the character joins, and says when it may exist already", async () => {
    const key = draftKey('u1', 'second');
    keepDraft(key, { ...readDraft(key)!, join: false, creating: true });
    open({ create: true });
    expect(await screen.findByRole('radio', { name: /Continue where you left off.*may have been created already/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Add to this campaign' })).not.toBeChecked();
    await press(/Let's go/);
    expect(screen.getByRole('button', { name: 'Build for Second Table, books only' })).toBeInTheDocument();
  });

  it('is deleted by Start over', async () => {
    open({ create: true });
    await screen.findByRole('radio', { name: /Continue where you left off/ });
    await pick(/Start over/);
    await press(/Let's go/);
    expect(screen.getByRole('button', { name: 'Build for Second Table' })).toBeInTheDocument();
    expect(readDraft(draftKey('u1', 'second'))).toBeNull();
  });
});

describe('from the page itself', () => {
  it('starts on the first campaign that is not the practice one, and closes without leaving', async () => {
    open();
    await userEvent.click((await screen.findAllByRole('button', { name: /Create character/ }))[0]!);
    await pick(/Blank sheet/);
    await press(/Let's go/);
    expect(screen.getByRole('button', { name: 'Blank for First Table' })).toBeInTheDocument();
    expect(where()).toEqual(['/characters', { create: false }]);
    await waitFor(() => expect(screen.queryByRole('radio')).toBeNull());
  });

  it('closes the window on Cancel', async () => {
    open({ create: true });
    await screen.findByRole('radio', { name: /Guided/ });
    await press('Cancel');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(where()[0]).toBe('/characters');
  });
});
