/** The 5E editor opens on the section it was left on, for as long as its sheet holds it. */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { FifthEditionCharacterEditor, type TabId } from '../fifth-edition/FifthEditionCharacterEditor';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const noop = () => Promise.resolve();

function Sheet() {
  const section = useState<TabId>('character');
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)}>Editor</button>
      {open && <FifthEditionCharacterEditor character={fifthEditionCharacter()} onSave={noop} onCancel={vi.fn()} sectionState={section} />}
    </>
  );
}

describe('the 5E editor section', () => {
  it('is still open when the editor is opened again', () => {
    render(<Sheet />);
    fireEvent.click(screen.getByRole('radio', { name: 'Spells' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editor' }));
    expect(screen.getByRole('radio', { name: 'Spells' })).toBeChecked();
  });
});
