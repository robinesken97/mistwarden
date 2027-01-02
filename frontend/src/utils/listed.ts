// Added for Mistwarden on 2027-01-01.
/** Names in a sentence: "Aria", "Aria and Borin", "Aria, Borin and Cael". */
export const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
