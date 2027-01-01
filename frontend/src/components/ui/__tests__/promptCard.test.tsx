import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Wand } from 'lucide-react';
import PromptCard from '../PromptCard';

afterEach(cleanup);

describe('a card held below its height', () => {
  it('scrolls its rows and keeps the title and the buttons outside the scroll', () => {
    render(
      <PromptCard title="Hold Person" icon={Wand} lead="Ilse casts Hold Person" note="Waiting for Odo." row={<li>Odo</li>} primary={{ label: 'Roll the rest and go on', onClick: () => {} }} aria-label="Hold Person">
        <p>Hint</p>
      </PromptCard>,
    );
    const scroll = screen.getByText('Odo').closest('.overflow-y-auto');
    expect(scroll).toContainElement(screen.getByText('Waiting for Odo.'));
    expect(scroll).not.toContainElement(screen.getByRole('button', { name: 'Roll the rest and go on' }));
    expect(scroll).not.toContainElement(screen.getByRole('heading', { name: 'Hold Person' }));
    expect(screen.getByRole('region', { name: 'Hold Person' }).className).toContain('min-h-0');
  });
});
