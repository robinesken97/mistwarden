import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CampaignRole, type CampaignMembership } from '@/types';
import StandInDialog from './StandInDialog';

const member = (userId: string, role: CampaignRole, displayName: string) => ({ userId, role, user: { id: userId, displayName } }) as unknown as CampaignMembership;
const members = [member('dm', CampaignRole.GM, 'Arlo'), member('owner', CampaignRole.PLAYER, 'Mara'), member('other', CampaignRole.PLAYER, 'Tomas'), member('watcher', CampaignRole.SPECTATOR, 'Wren')];

describe('StandInDialog', () => {
  it('offers neither the DM, the owner nor a spectator, and is done only after a pick', () => {
    const onConfirm = vi.fn();
    render(<StandInDialog characterName="Cael" ownerName="Mara" ownerId="owner" members={members} sessionOpen onConfirm={onConfirm} onCancel={() => {}} />);
    expect(screen.getAllByRole('radio', { name: /Arlo|Mara|Tomas|Wren/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Tomas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onConfirm).toHaveBeenCalledWith('other', 'session');
  });

  it('names one until it is ended where no session is running', () => {
    const onConfirm = vi.fn();
    render(<StandInDialog characterName="Cael" ownerName="Mara" ownerId="owner" members={members} sessionOpen={false} onConfirm={onConfirm} onCancel={() => {}} />);
    expect(screen.queryByRole('radio', { name: /session/i })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Tomas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onConfirm).toHaveBeenCalledWith('other', 'manual');
  });
});
