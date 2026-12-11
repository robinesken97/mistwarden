// Added for Mistwarden on 2026-12-11.
/**
 * The instance library's item and spell lists (the builder without a
 * campaign) live under keys of their own: a campaign's lists and a sheet
 * without a campaign, whose list is off, never show the instance's rows, and
 * the instance list never shows a campaign's.
 */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const listCampaignItems = vi.hoisted(() => vi.fn(async (campaignId: string | null) => [{ id: campaignId ?? 'instance-row' }]));
const listCampaignSpells = vi.hoisted(() => vi.fn(async (campaignId: string | null) => [{ id: campaignId ?? 'instance-spell' }]));
vi.mock('@/services/api', () => ({ default: { listCampaignItems, listCampaignSpells }, api: { listCampaignItems, listCampaignSpells } }));

import { queryKeys, useCampaignItemsQuery, useCampaignSpellsQuery } from '..';

function Lists({ campaignId, enabled, label }: { campaignId: string | null; enabled?: boolean; label: string }) {
  const items = useCampaignItemsQuery(campaignId, enabled).data;
  const spells = useCampaignSpellsQuery(campaignId, enabled).data;
  return <p>{`${label}: ${items ? items.map((i) => i.id).join(',') : 'none'} / ${spells ? spells.map((s) => s.id).join(',') : 'none'}`}</p>;
}

it('keeps the instance lists apart from a campaign and from a list that is off', async () => {
  expect(queryKeys.campaignItems(null)).not.toEqual(queryKeys.campaignItems(''));
  expect(queryKeys.campaignSpells(null)).not.toEqual(queryKeys.campaignSpells(''));

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Lists campaignId={null} enabled label="builder" />
      <Lists campaignId="c1" label="campaign" />
      <Lists campaignId={null} label="sheet without campaign" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('builder: instance-row / instance-spell')).toBeInTheDocument();
  expect(await screen.findByText('campaign: c1 / c1')).toBeInTheDocument();
  expect(screen.getByText('sheet without campaign: none / none')).toBeInTheDocument();
  expect(listCampaignItems.mock.calls.map(([id]) => id).sort()).toEqual(['c1', null]);
  expect(listCampaignSpells.mock.calls.map(([id]) => id).sort()).toEqual(['c1', null]);
});
