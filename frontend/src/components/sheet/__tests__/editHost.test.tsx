// Added for Mistwarden on 2027-01-02.
/** The editor a sheet's host opens, wired to the sheet's own rules: experience typed there counts for Level up before it is saved. */
import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Campaign, CampaignMembership } from '@/types';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { useSheetHost } from '../useSheetHost';

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/AuthContext', async () => ({ AuthContext: (await import('react')).createContext(undefined), useAuth: () => ({ user: { id: 'ann', platformRole: 'USER' } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => null }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => null }));
vi.mock('react-router', async (original) => ({ ...(await original<object>()), useNavigate: () => vi.fn() }));
vi.mock('../useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/hooks/queries', async (original) => ({ ...(await original<object>()), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => {
  const api = {
    getUser: vi.fn().mockRejectedValue(new Error('Forbidden')),
    getHeldEntries: async () => ({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }),
    listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
    listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
  };
  return { api, default: api };
});

const membership = { userId: 'ann', campaignId: 'c1', role: 'PLAYER', characterIds: [] } as unknown as CampaignMembership;
const campaign = { id: 'c1', gameSystem: 'FIFTH_EDITION', advancement: 'xp', characters: [], memberships: [membership] } as unknown as Campaign;
const character = { ...fifthEditionCharacter({ class: 'Wizard', level: 3, classes: [{ name: 'Wizard', level: 3 }], experiencePoints: 2600 }), userId: 'ann', campaignId: 'c1' };

function Host() {
  const host = useSheetHost({ character, membership, campaign });
  return <><button type="button" onClick={() => host.onEdit?.()}>Edit</button>{host.dialogs}</>;
}

it('lets experience typed in the editor open Level up, before it is saved', async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Host /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const editor = within(await screen.findByRole('dialog', { name: 'Edit character' }));
  const step = (name: string) => fireEvent.click(within(editor.getByRole('navigation', { name: 'Steps' })).getByRole('button', { name: new RegExp(`^${name}`) }));
  step('Class');
  expect(editor.getByText(/Needs 2700 XP/)).toBeInTheDocument();
  expect(editor.getByRole('button', { name: 'Level up' })).toBeDisabled();
  step('All fields');
  fireEvent.change(editor.getByLabelText('Experience Points'), { target: { value: '2700' } });
  step('Class');
  expect(editor.queryByText(/Needs 2700 XP/)).toBeNull();
  expect(editor.getByRole('button', { name: 'Level up' })).toBeEnabled();
});
