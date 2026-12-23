import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SheetRow, { SheetRowButton } from '../SheetRow';

const fireball = { school: '3rd-level evocation', text: 'A bright streak flashes.', source: 'SRD 5.1' };

function Two({ onUse }: { onUse: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const row = (name: string) => (
    <SheetRow symbol="*" title={name} details={fireball} open={key === name} onToggle={() => setKey((k) => (k === name ? null : name))}
      trailing={<SheetRowButton onClick={onUse}>Cast</SheetRowButton>} />
  );
  return <>{row('Fireball')}{row('Ice Storm')}</>;
}

describe('SheetRow', () => {
  it('opens one row at a time and keeps the control outside the title button', () => {
    const onUse = vi.fn();
    render(<Two onUse={onUse} />);
    const first = screen.getByRole('button', { name: 'Fireball' });
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Source:')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ice Storm' }));
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByText('Source:')).toHaveLength(1);

    const cast = screen.getAllByRole('button', { name: 'Cast' })[0]!;
    fireEvent.click(cast);
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(cast.parentElement?.closest('button')).toBeNull();
    expect(first).toHaveAttribute('aria-expanded', 'false');
  });

  it('has no title button without details, and marks only a bonus action, a reaction or a longer cast', () => {
    const { rerender } = render(<SheetRow symbol="*" title="Extra Attack" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    rerender(<SheetRow symbol="*" title="Shield" mark="reaction" />);
    expect(screen.getByRole('img', { name: 'Reaction' })).toBeInTheDocument();
  });
});
