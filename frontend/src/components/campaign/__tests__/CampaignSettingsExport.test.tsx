/**
 * Export Campaign in the settings dialog.
 *
 * The export was fetched as a Blob, so a refusal arrived as a Blob too and
 * its message could not be read: the GM saw "Failed to export campaign"
 * whatever the server had said, including why a campaign was too large to
 * export.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Campaign } from '@/types';

const { showToast, downloadCampaignExport, checkCampaignExport } = vi.hoisted(() => ({ showToast: vi.fn(), downloadCampaignExport: vi.fn(), checkCampaignExport: vi.fn() }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', name: 'The Keep', description: '', memberships: [], userRole: 'GM', ownerId: 'dm' } as unknown as Campaign,
    refreshCampaign: vi.fn(),
    userRole: 'GM',
  }),
}));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }) }));
vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
// The Players section asks whether the server has an AI (a react-query hook, which needs a provider).
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => ({ default: { downloadCampaignExport, checkCampaignExport, getInviteLink: vi.fn().mockResolvedValue({ link: null, waiting: 0, canCreateAccount: true }), listCampaignInvitations: vi.fn().mockResolvedValue({ invitations: [] }) } }));

import CampaignSettings from '../CampaignSettings';

beforeEach(() => {
  showToast.mockReset();
  downloadCampaignExport.mockReset();
  checkCampaignExport.mockReset().mockResolvedValue(null);
});

const exportButton = () => screen.getByRole('button', { name: /Export campaign/ });

describe('Export Campaign', () => {
  it('says before it starts that the archive is too large, until leaving out audio makes it fit', async () => {
    const reason = "This campaign's files add up to 734 MB, more than the 500 MB a campaign archive can hold on this server. Without audio it is 300 MB: turn off Include audio and export again.";
    checkCampaignExport.mockImplementation(async (_id: string, { includeAudio }: { includeAudio: boolean }) => (includeAudio ? reason : null));
    render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Include audio' }));
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(exportButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('switch', { name: 'Include audio' }));
    await waitFor(() => expect(exportButton()).toBeEnabled());
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it("shows the server's reason when it refuses the export", async () => {
    const reason = "This campaign's files add up to 734 MB, more than the 500 MB a campaign archive can hold on this server.";
    downloadCampaignExport.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 422'), { response: { status: 422, data: { message: reason } } })
    );
    render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);

    fireEvent.click(exportButton());

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(reason, 'error'));
  });

  it('asks for the archive under the campaign name, with the audio choice', async () => {
    downloadCampaignExport.mockResolvedValue('saved');
    render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);

    fireEvent.click(screen.getByRole('switch', { name: 'Include audio' }));
    fireEvent.click(exportButton());

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Campaign exported successfully', 'success'));
    expect(downloadCampaignExport).toHaveBeenCalledWith('c1', { includeAudio: true, includeNotes: true }, 'The_Keep-export.mistwarden');
  });

  it('takes the DM\'s notes along unless they are switched off', async () => {
    downloadCampaignExport.mockResolvedValue('saved');
    render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);
    const notes = screen.getByRole('switch', { name: 'Include my notes' });
    expect(notes).toBeChecked();
    fireEvent.click(notes);
    fireEvent.click(exportButton());
    await waitFor(() => expect(downloadCampaignExport).toHaveBeenCalledWith('c1', { includeAudio: false, includeNotes: false }, 'The_Keep-export.mistwarden'));
  });

  it('says nothing when the GM cancels the save dialog', async () => {
    downloadCampaignExport.mockResolvedValue('cancelled');
    render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);

    fireEvent.click(exportButton());

    await waitFor(() => expect(downloadCampaignExport).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: /Export campaign/ })).toBeTruthy());
    expect(showToast).not.toHaveBeenCalled();
  });
});

it('names beside the button what an export leaves out', () => {
  render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);
  const note = screen.getByText(/It is no full backup\./);
  for (const left of ['characters', 'notes', 'handouts', 'sessions', 'chat and dice log', 'secrets of items', 'saved rolls', 'running effects and clocks', 'initiative order', 'favorite creatures', 'members and invitations', 'choice of books', 'files nothing in the archive uses']) expect(note).toHaveTextContent(left);
});

it('says before a deletion, and again when asked, that everyone\u2019s notes and handouts go', () => {
  render(<CampaignSettings onClose={() => undefined} onDeleted={() => undefined} />);
  expect(screen.getByText(/everyone\u2019s notes and handouts for good/)).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText('The Keep'), { target: { value: 'The Keep' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete campaign' }));
  expect(screen.getByText(/permanently delete "The Keep", with everyone\u2019s notes and handouts\?/)).toBeInTheDocument();
});
