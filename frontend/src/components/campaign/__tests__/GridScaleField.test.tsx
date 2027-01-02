// Added for Mistwarden on 2027-01-01.
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import GridScaleField from '../GridScaleField';

function Field() {
  const [feet, setFeet] = useState(5);
  return <><GridScaleField feet={feet} onFeet={setFeet} hex /><output>{feet}</output></>;
}

it('makes the map a travel map in miles and back, and lets a fraction be typed', () => {
  render(<Field />);
  const feet = () => document.querySelector('output')!.textContent;
  fireEvent.click(screen.getByText('Miles'));
  expect(feet()).toBe('1320');
  const box = screen.getByLabelText('Miles per hex');
  fireEvent.change(box, { target: { value: '0.' } });
  fireEvent.change(box, { target: { value: '0.5' } });
  expect(feet()).toBe('2640');
  expect(screen.getByText(/1 hex is 0.5 miles/)).toBeTruthy();
  fireEvent.click(screen.getByText('Custom'));
  expect(feet()).toBe('5');
});
