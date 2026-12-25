// Mistwarden, 2026-12-25.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PawPrint } from 'lucide-react';
import { FormPicker } from '@/components/character-sheets/fifth-edition/components/FormPicker';

const listed = { ok: true as const, limit: { maxCr: null, types: ['beast'], noSpeeds: [] }, options: [
  { id: 'odd', name: 'Odd Beast', challengeRating: '1/4', creatureType: 'Medium beast', speed: '30 ft., 10 ft. on a wall', picture: null },
] };

describe('the speed of a form', () => {
  it('is shown as printed where it says more than the parts can', async () => {
    render(<FormPicker title="Wild Shape" icon={PawPrint} shape={{ options: async () => listed as never, take: () => {} }} onClose={() => {}} />);
    expect(await screen.findByText('30 ft., 10 ft. on a wall')).toBeInTheDocument();
  });
});
