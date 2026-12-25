/** The dot beside a skill goes round: not proficient, proficient, expertise. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { goTo } from './editorNav';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

describe('the proficiency dot of a skill', () => {
  it('goes from none to proficient to expertise and round again', () => {
    render(<FifthEditionCharacterEditor character={fifthEditionCharacter()} onSave={vi.fn()} onCancel={vi.fn()} />);
    goTo('Skills');
    const dot = screen.getByRole('button', { name: /^Athletics: / });
    expect(dot).toHaveAccessibleName('Athletics: not proficient');
    for (const next of ['proficient', 'expertise', 'not proficient']) {
      fireEvent.click(dot);
      expect(dot).toHaveAccessibleName(`Athletics: ${next}`);
    }
  });
});
