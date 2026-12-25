// Added for Mistwarden on 2026-12-25.
import { useState } from 'react';
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MapDimensionField from '../MapDimensionField';

function Field() {
  const [value, setValue] = useState(50);
  return (
    <>
      <MapDimensionField label="Grid size (px)" value={value} onChange={setValue} min={10} max={200} decimals />
      <output>{value}</output>
    </>
  );
}
const type = async (text: string) => {
  render(<Field />);
  const box = screen.getByLabelText('Grid size (px)');
  await userEvent.clear(box);
  if (text) await userEvent.type(box, text);
  return box;
};
const stored = () => screen.getByRole('status').textContent;

it('takes a size typed digit by digit', async () => {
  expect(await type('70')).toHaveValue(70);
  expect(stored()).toBe('70');
});

it.each([
  ['5', 10],
  ['900', 200],
  ['70.25', 70.25],
])('%s stands as %s after leaving the box', async (text, size) => {
  const box = await type(text);
  await userEvent.tab();
  expect(box).toHaveValue(size);
  expect(stored()).toBe(String(size));
});

it('goes back to the size it had when left empty', async () => {
  const box = await type('');
  await userEvent.tab();
  expect(box).toHaveValue(50);
  expect(stored()).toBe('50');
});
