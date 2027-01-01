// The log's preset rolls.

/** The dice, d20 first: the die rolled most. */
export const QUICK_ROLLS = [
  { label: 'd20', expression: '1d20' },
  { label: 'd4', expression: '1d4' },
  { label: 'd6', expression: '1d6' },
  { label: 'd8', expression: '1d8' },
  { label: 'd10', expression: '1d10' },
  { label: 'd12', expression: '1d12' },
  { label: 'd100', expression: '1d100' },
];

export const SPECIAL_ROLLS = [
  { label: 'Adv', expression: '2d20kh1' },
  { label: 'Dis', expression: '2d20kl1' },
  { label: '4d6kh3', expression: '4d6kh3' },
];
