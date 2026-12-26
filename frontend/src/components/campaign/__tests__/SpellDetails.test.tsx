// Added for Mistwarden on 2026-12-18.
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellDetails } from '../SpellLibrary';
import type { SpellSummary } from '@/types/spells';

vi.mock('@/services/api', () => ({ default: { getCampaignSpell: vi.fn(async () => ({ description: 'First paragraph.\n\nSecond paragraph.' })) } }));

const spell = {
  id: 's1', name: 'Fireball', level: 3, school: 'Evocation', castingTime: '1 action', range: '150 feet', components: 'V, S, M',
  duration: 'Instantaneous', concentration: false, ritual: false, area: { shape: 'sphere', sizeFt: 20 }, element: 'fire',
} as unknown as SpellSummary;

it('lists the official head facts in order, no area, then what the caller puts between, then the paragraphs', async () => {
  render(<QueryClientProvider client={new QueryClient()}><SpellDetails campaignId="c1" spell={spell} bare aside={<p>The roll</p>} /></QueryClientProvider>);
  const facts = [...document.querySelectorAll('[data-spell-facts] dt')].map((dt) => dt.textContent);
  expect(facts).toEqual(['Casting Time', 'Range', 'Components', 'Duration']);
  expect(screen.queryByText(/sphere/)).toBeNull();
  expect(await screen.findByText('Second paragraph.')).toBeInTheDocument();
  expect(document.querySelectorAll('[data-spell-description] p')).toHaveLength(2);
  const roll = screen.getByText('The roll');
  expect(roll.compareDocumentPosition(screen.getByText('First paragraph.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
