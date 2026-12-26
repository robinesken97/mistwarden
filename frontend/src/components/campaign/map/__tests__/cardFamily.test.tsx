import { render } from '@testing-library/react';
import { Ruler } from 'lucide-react';
import { expect, it } from 'vitest';
import { TABLE_CARD } from '@/constants/layout';
import { RailCard } from '../cardParts';

// A rail card is one of the table's floating cards: same corners, edge and shadow as the frame's.
it('draws a rail card as a card of the table', () => {
  const { container } = render(<RailCard icon={Ruler} title="Measure" onClose={() => {}}>text</RailCard>);
  expect([...container.querySelectorAll('*')].some((el) => TABLE_CARD.split(' ').every((c) => el.classList.contains(c)))).toBe(true);
});
