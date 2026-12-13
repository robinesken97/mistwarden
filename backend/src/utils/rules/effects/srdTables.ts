// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * The random tables of SRD 5.1 spells, as data: a die and rows with their
 * result in a few words (paraphrased, not the spell's text). Keyed by the
 * spell's lower-case name. SRD names only; the Wild Magic Surge table is not
 * in the SRD 5.1 and so not here.
 */

export interface RandomTable {
  /** What the roll decides, for the log line: "Confusion behavior". */
  name: string;
  /** Sides of the die; 100 reads 100 as "00". */
  die: number;
  rows: ReadonlyArray<{ from: number; to: number; text: string }>;
}

const rays = (damage: string) => `${damage}: 10d6 on a failed save, half on a success`;

const SRD_SPELL_TABLES: Readonly<Record<string, RandomTable>> = {
  confusion: {
    name: 'Confusion behavior', die: 10, rows: [
      { from: 1, to: 1, text: 'moves in a random direction (roll a d8), no action' },
      { from: 2, to: 6, text: 'does not move or act' },
      { from: 7, to: 8, text: 'melee attack on a random creature in reach, else nothing' },
      { from: 9, to: 10, text: 'acts and moves normally' },
    ],
  },
  'prismatic spray': {
    name: 'Prismatic Spray ray', die: 8, rows: [
      { from: 1, to: 1, text: `Red, ${rays('fire')}` },
      { from: 2, to: 2, text: `Orange, ${rays('acid')}` },
      { from: 3, to: 3, text: `Yellow, ${rays('lightning')}` },
      { from: 4, to: 4, text: `Green, ${rays('poison')}` },
      { from: 5, to: 5, text: `Blue, ${rays('cold')}` },
      { from: 6, to: 6, text: 'Indigo, restrained on a failed save, then Constitution saves each turn (3 fails turn it to stone)' },
      { from: 7, to: 7, text: 'Violet, blinded on a failed save, then a Wisdom save (a fail sends it to another plane)' },
      { from: 8, to: 8, text: 'Special, struck by two rays: roll twice more, rerolling any 8' },
    ],
  },
  reincarnate: {
    name: 'Reincarnate form', die: 100, rows: [
      { from: 1, to: 4, text: 'Dragonborn' }, { from: 5, to: 13, text: 'Hill dwarf' }, { from: 14, to: 21, text: 'Mountain dwarf' },
      { from: 22, to: 25, text: 'Dark elf' }, { from: 26, to: 34, text: 'High elf' }, { from: 35, to: 42, text: 'Wood elf' },
      { from: 43, to: 46, text: 'Forest gnome' }, { from: 47, to: 52, text: 'Rock gnome' }, { from: 53, to: 56, text: 'Half-elf' },
      { from: 57, to: 60, text: 'Half-orc' }, { from: 61, to: 68, text: 'Lightfoot halfling' }, { from: 69, to: 76, text: 'Stout halfling' },
      { from: 77, to: 96, text: 'Human' }, { from: 97, to: 100, text: 'Tiefling' },
    ],
  },
};

/** The table an SRD spell rolls on, or undefined for a spell without one. */
export const spellTable = (name: string): RandomTable | undefined => SRD_SPELL_TABLES[name.trim().toLowerCase()];

/** The result for a roll of the table's die, or undefined for a roll outside it. */
export const tableResult = (table: RandomTable, roll: number): string | undefined => table.rows.find((row) => roll >= row.from && roll <= row.to)?.text;

/** The table for the person who rolls by hand: "d10: 1 moves...; 2-6 does not...". */
export const tableHint = (table: RandomTable): string =>
  `d${table.die}: ${table.rows.map((row) => `${row.from === row.to ? row.from : `${row.from}-${row.to}`} ${row.text}`).join(' / ')}`;
