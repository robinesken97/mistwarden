// Added for Mistwarden on 2027-01-01.
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Token } from '@/types';

vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1', maps: [] } }) }));
import PlaceFold from '../PlaceFold';

it('tells the DM that the covered ground itself can be seen', () => {
  render(<PlaceFold token={{ id: 't' } as Token} hex save={vi.fn()} />);
  expect(screen.getByText(/Players can see that the fog stays here\./)).toBeTruthy();
});
