// Added for Mistwarden on 2026-12-26.
/** Every word with a capital: a name of the rules typed or saved in small letters ("Chaotic Good"). */
export const capitalWords = (text: string): string => text.replace(/(^|[\s(/-])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
