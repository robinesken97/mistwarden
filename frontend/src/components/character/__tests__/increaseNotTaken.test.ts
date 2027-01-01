// Added for Mistwarden on 2027-01-01.
import { expect, it } from 'vitest';
import { increaseNotTaken } from '../useSheetActions';

it('says which increase a level-up did not get, and who can add it', () => {
  expect(increaseNotTaken(['intelligence'])).toBe('The new level is saved, but not its increase to Intelligence. Ask your DM to add it.');
  expect(increaseNotTaken(['strength', 'constitution'])).toBe('The new level is saved, but not its increase to Strength and Constitution. Ask your DM to add it.');
});
