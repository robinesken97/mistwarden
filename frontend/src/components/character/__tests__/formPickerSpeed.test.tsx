// Mistwarden, 2026-12-25.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PawPrint } from 'lucide-react';
import { FormPicker, limitParts } from '@/components/character-sheets/fifth-edition/components/FormPicker';

const listed = { ok: true as const, limit: { maxCr: null, types: ['beast'], noSpeeds: [] }, options: [
  { id: 'odd', name: 'Odd Beast', challengeRating: '1/4', creatureType: 'Medium beast', speed: '30 ft., 10 ft. on a wall', picture: null },
] };

describe('the speed of a form', () => {
  it('is shown as printed where it says more than the parts can', async () => {
    render(<FormPicker title="Wild Shape" icon={PawPrint} shape={{ options: async () => listed as never, take: () => {} }} onClose={() => {}} />);
    expect(await screen.findByText('30 ft., 10 ft. on a wall')).toBeInTheDocument();
  });
});

describe('the kinds that may be taken', () => {
  it.each([[['beast'], 'Beasts'], [['beast', 'elemental'], 'Beasts or Elementals'], [[], 'Creatures']])('%j head the list as "%s"', async (types, head) => {
    render(<FormPicker title="Wild Shape" icon={PawPrint} shape={{ options: async () => ({ ...listed, limit: { ...listed.limit, types } }) as never, take: () => {} }} onClose={() => {}} />);
    expect(await screen.findByText(head)).toBeInTheDocument();
  });
});

/** The words of a list of parts, one string each. */
const words = (parts: React.ReactNode[]) => parts.map((part) => render(<span>{part}</span>).container.textContent);

describe('what the level allows', () => {
  it('is a part for the challenge rating and one for each barred movement', () => {
    expect(words(limitParts({ types: ['beast'], maxCr: 0.25, noSpeeds: ['fly', 'swim'] }))).toEqual(['up to CR 1/4', 'no flying speed', 'no swimming speed']);
    expect(words(limitParts({ types: [], maxCr: null, noSpeeds: ['fly'] }))).toEqual(['no flying speed']);
  });

  it('is nothing where the server left the limit out', () => {
    expect(limitParts({ types: ['beast'], noSpeeds: ['fly'] })).toEqual([]);
  });
});
