// Added for Mistwarden on 2027-01-01.
/** A press on a sheet tab draws the tab bar and the tab it opens, not the head and the tabs opened before (Sheet.tsx TabbedSheet). */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useState } from 'react';
import Sheet from '../Sheet';
import { aldric, character } from './fixtures';

afterEach(cleanup);

it('draws only the tab pressed, and keeps what was typed in the others', () => {
  const draws: Record<string, number> = {};
  const tab = (name: string) => function Tab() {
    draws[name] = (draws[name] ?? 0) + 1;
    const [text, setText] = useState('');
    return <input aria-label={`${name} field`} value={text} onChange={(e) => setText(e.target.value)} />;
  };
  const content = { sheet: tab('sheet'), inventory: tab('inventory'), effects: tab('effects') };
  render(<Sheet content={content} character={character(aldric)} />);
  const press = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
  fireEvent.change(screen.getByLabelText('sheet field'), { target: { value: 'half a word' } });
  press(/^Inventory/);
  const before = { ...draws };
  press(/^Effects/);
  expect(draws).toEqual({ ...before, effects: 1 });
  press(/^Sheet/);
  // jsdom keeps no layout (test/setup.ts), so the tab shown again is drawn once more, and only that one.
  expect(draws).toEqual({ sheet: before.sheet! + 1, inventory: before.inventory, effects: 1 });
  expect(screen.getByLabelText('sheet field')).toHaveValue('half a word');
});
