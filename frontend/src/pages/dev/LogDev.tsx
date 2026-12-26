// Added for Mistwarden on 2026-12-15.
// ============================================
// The play page's roll log with sample data, for ui-check and the panel waves:
// a dev-only route (/dev/log, App.tsx, never in a production build).
//
//   (none)  the bar; &open the list open; &empty none; &problem the bar's alert line; &clear the Clear button; &long 50 entries;
//   &half the open list as 50dvh on a phone (the branch's own is as tall as the screen allows, minus 9rem);
//   &kinds one of each kind the sheet writes: a tapped roll, a rest's hit die, casts with and without a die, damage taken, hit points healed;
//   &parts rolls that say what their bonus is made of: a skill, a save with Bless, an attack with its damage, a long list; &others as everyone else is sent them, with &events the hit's;
//   &cases the list's edges: twelve parts with a die taken off and a long name, and a critical hit's doubled dice;
//   &row=r2 (keys, by comma) rows open at first;
//   &cast the rolls of the README's cast (themes/readmeScenes.ts);
//   &five five rolls; &types the rolls of every shape of the right column, and a cast;
//   &events combat events between ordinary rolls, as the GM is sent them (&events=caster, target or onlooker: as that player is)
// Names: invented.
// ============================================

import { useMemo, type CSSProperties } from 'react';
import type { DiceRolledEvent } from '@/types';
import { PlayLog } from '@/components/character/play/PlayLog';
import type { PlayLogEntry } from '@/components/character/play/usePlayRolls';
import { lineText } from '@/utils/logLine';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import { FIVE_ROLLS, LOG_TYPES } from './playLogRolls';
import { roll as parsed, SAMPLE_VIEWERS, sampleEvents, sampleRolls, type SampleViewer } from './eventSample';
import { ago, Harness, has, ME, QUERY, useDrive } from './logNotesHarness';

// ---- the play page's roll log ----

/** `kept` as dice-parser.ts sets it: every die, or, with kh1 / kl1, the one that counts (the others are struck through). */
const die = (sides: number, results: number[], notation = `${results.length}d${sides}`, kept: number[] = results) => ({ type: 'dice' as const, notation, sides, count: results.length, results, kept, total: kept.reduce((sum, n) => sum + n, 0) });
/** The sheet's own player (Ilse): the log's viewer, so a roll by the DM or by Tomas is "someone else" (ME is the DM unless ?player). */
const OWNER = { id: 'p1', displayName: 'Ilse' };
const roll = (n: number, minutes: number, who: string, purpose: string, expression: string, rolls: object[], result: number, over: Partial<DiceRolledEvent> = {}): PlayLogEntry => ({
  key: `r${n}`, kind: 'roll',
  roll: { id: `r${n}`, userId: OWNER.id, userName: OWNER.displayName, characterName: who, expression, result, purpose, timestamp: ago(minutes), breakdown: { expression, total: result, formula: '', rolls }, ...over } as unknown as DiceRolledEvent,
});

/** Oldest first. */
const PLAY: PlayLogEntry[] = [
  roll(1, 50, 'Tamsin', 'Initiative', '1d20+3', [die(20, [14]), { type: 'modifier', value: 3 }], 17, { kind: 'initiative', label: '' }),
  roll(2, 45, 'Tamsin', 'Shortsword Attack (Advantage)', '2d20kh1+6', [die(20, [18, 7], '2d20kh1', [18]), { type: 'modifier', value: 6 }], 24, { kind: 'attack', label: 'Shortsword' }),
  roll(3, 44, 'Tamsin', 'Shortsword Damage', '1d6+4', [die(6, [5]), { type: 'modifier', value: 4 }], 9, { kind: 'damage', label: 'Shortsword', userId: 'p4', userName: 'Wilhelma' }),
  roll(4, 40, 'Tamsin', 'Dexterity Saving Throw', '1d20+5', [die(20, [11]), { type: 'modifier', value: 5 }], 16, { kind: 'save', label: 'Dexterity' }),
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: ago(30) },
  roll(5, 28, 'Brann', 'Stealth Check (Disadvantage)', '2d20kl1+2', [die(20, [4, 16], '2d20kl1', [4]), { type: 'modifier', value: 2 }], 6, { kind: 'check', label: 'Stealth', userId: 'p2', userName: 'Tomas' }),
  { key: 'l2', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('uses', 'Wand of Sparks', '5 of 7 charges left', '1d4+1 = 3')}`, timestamp: ago(20) },
  roll(6, 15, 'Tamsin', 'Cure Wounds Healing (1st level, 1d8+3)', '1d8+3', [die(8, [6]), { type: 'modifier', value: 3 }], 9, { userId: 'dm', userName: 'Arlo' }),
  roll(7, 10, 'A very long character name that has to wrap inside the row', 'Perception Check · Poisoned', '1d20+1', [die(20, [9]), { type: 'modifier', value: 1 }], 10, { kind: 'check', label: 'Perception · Poisoned' }),
  roll(8, 2, 'Tamsin', 'Mysterious die', '1d100', [die(100, [63])], 63),
];
/** ?five. */
const PLAY_FIVE: PlayLogEntry[] = FIVE_ROLLS.map((r) => ({ key: r.id as string, kind: 'roll', roll: r }));
/** ?types: every shape of the right column (0, 1, 2, 3 and 4 types, a heal, 8d6, advantage) and a cast between them. */
const PLAY_TYPES: PlayLogEntry[] = [
  ...LOG_TYPES.slice(0, 3).map((r) => ({ key: r.id as string, kind: 'roll' as const, roll: r })),
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: ago(30) },
  ...LOG_TYPES.slice(3).map((r) => ({ key: r.id as string, kind: 'roll' as const, roll: r })),
];
/** ?kinds: the sheet's own lines in the texts the app writes, between two rolls. */
const line = (n: number, minutes: number, text: string): PlayLogEntry => ({ key: `k${n}`, kind: 'line', who: 'Tamsin', text: `Tamsin ${text}`, timestamp: ago(minutes) });
const PLAY_KINDS: PlayLogEntry[] = [
  roll(1, 12, 'Tamsin', 'Perception Check', '1d20+3', [die(20, [14]), { type: 'modifier', value: 3 }], 17, { kind: 'check', label: 'Perception' }),
  roll(2, 11, 'Tamsin', 'Spend a Hit Die (Paladin)', '1d10+2', [die(10, [6]), { type: 'modifier', value: 2 }], 8, { kind: 'hitdie', label: 'Paladin' }),
  line(1, 9, lineText('casts', 'Fireball', '3rd level', '8d6 = 27')),
  line(2, 8, lineText('casts', 'Shield', '1st level')),
  line(3, 6, lineText('casts', 'Cure Wounds', '1st level', 'heals 1d8+3 = 9')),
  line(4, 5, lineText('uses', 'Overchannel', 'takes 9 necrotic damage', '2d12 = 9')),
  line(5, 3, lineText('drinks', 'Potion of Healing', 'healed 7', '2d4+2 = 7')),
  line(6, 2, lineText('regains', '5 HP', 'Blessed Healer')),
];
/** ?parts: rolls with their terms, as their roller is sent them. */
const term = (label: string, amount: number, kind: RollTerm['kind'], key?: string): RollTerm => ({ label, amount, kind, ...(key && { key }) });
const [STR, WIS, PROFICIENT, BLESS] = [term('Strength', 4, 'ability', 'strength'), term('Wisdom', 1, 'ability', 'wisdom'), term('Proficiency', 2, 'proficiency'), { ...term('Bless', 0, 'spell'), dice: '1d4' }];
const PLAY_PARTS: PlayLogEntry[] = [
  roll(8, 3, 'Tamsin', 'Healing Word', '1d4+6', [die(4, [2]), { type: 'modifier', value: 6 }], 8, { kind: 'heal', label: 'Healing Word', terms: [term('Wisdom', 3, 'ability', 'wisdom'), term('Disciple of Life', 3, 'feature', 'class:cleric')] }),
  roll(9, 3, 'Tamsin', 'Fireball damage (fire)', '8d6+4', [die(6, [6, 3, 4, 2, 5, 1, 3, 4]), { type: 'modifier', value: 4 }], 32, { kind: 'damage', label: 'Fireball (fire)', terms: [term('Empowered Evocation', 4, 'feature', 'class:wizard')] }),
  roll(4, 14, 'Tamsin', 'Constitution Save', '1d20+1d4+9', [die(20, [9]), die(4, [2]), { type: 'modifier', value: 9 }], 20, { kind: 'save', label: 'Constitution', terms: [term('Constitution', 2, 'ability', 'constitution'), PROFICIENT, term('Aura of Protection', 3, 'feature', 'class:paladin'), term('Cloak of Protection', 1, 'item'), term('Ring of Protection', 1, 'item'), BLESS] }),
  roll(1, 12, 'Tamsin', 'Perception Check', '1d20+3', [die(20, [14]), { type: 'modifier', value: 3 }], 17, { kind: 'check', label: 'Perception', terms: [WIS, PROFICIENT] }),
  roll(2, 9, 'Tamsin', 'Wisdom Save', '1d20+1d4+3', [die(20, [11]), die(4, [3]), { type: 'modifier', value: 3 }], 17, { kind: 'save', label: 'Wisdom', terms: [WIS, PROFICIENT, BLESS] }),
  roll(3, 5, 'Tamsin', 'Longsword Attack', '1d20+7', [die(20, [12]), { type: 'modifier', value: 7 }], 19, { kind: 'attack', label: 'Longsword', terms: [STR, PROFICIENT, term('Magic weapon', 1, 'item', 'weapon')] }),
  roll(5, 5, 'Tamsin', 'Longsword Damage (slashing)', '1d8+5', [die(8, [6]), { type: 'modifier', value: 5 }], 11, { kind: 'damage', label: 'Longsword (slashing)', terms: [STR, term('Magic weapon', 1, 'item', 'weapon')] }),
];
/** ?cast: the fight of the README's pictures, its party at level 9 (Bless running, Aura of Protection +3). */
const [PROF9, AURA] = [term('Proficiency', 4, 'proficiency'), term('Aura of Protection', 3, 'feature', 'class:paladin')];
const PLAY_CAST: PlayLogEntry[] = [
  roll(4, 3, 'Tamsin', 'Cone of Cold damage (cold)', '8d8', [die(8, [6, 3, 8, 4, 7, 2, 5, 4])], 39, { kind: 'damage', label: 'Cone of Cold (cold)' }),
  roll(5, 2, 'Maren', 'Dexterity Saving Throw', '1d20+1d4+4', [die(20, [12]), die(4, [2]), { type: 'modifier', value: 4 }], 18, { kind: 'save', label: 'Dexterity', terms: [term('Dexterity', 1, 'ability', 'dexterity'), AURA, BLESS] }),
  roll(6, 1, 'Aldric', 'Longsword Attack', '1d20+1d4+8', [die(20, [14]), die(4, [3]), { type: 'modifier', value: 8 }], 25, { kind: 'attack', label: 'Longsword', terms: [STR, PROF9, BLESS] }),
  roll(7, 1, 'Aldric', 'Longsword Damage (slashing)', '1d8+6', [die(8, [6]), { type: 'modifier', value: 6 }], 12, { kind: 'damage', label: 'Longsword (slashing)', terms: [STR, term('Dueling', 2, 'feature', 'class:paladin')] }),
];
/** ?parts&events: the hit's two rolls. */
/** ?cases. */
const PLAY_CASES: PlayLogEntry[] = [
  roll(1, 9, 'Tamsin', 'Strength Save', '1d20+1d4-1d4+9', [die(20, [9]), die(4, [3]), die(4, [2]), { type: 'modifier', value: 9 }], 19, { kind: 'save', label: 'Strength', terms: [
    term('Strength', 3, 'ability', 'strength'), PROFICIENT, BLESS, { ...term('Bane', 0, 'spell'), dice: '-1d4' },
    term('Aura of Protection', 3, 'feature', 'class:paladin'), term('Cloak of Protection', 1, 'item'), term('Ring of Protection', 1, 'item'), term('Stone of Good Luck', 1, 'item'),
    term('A very long name of a blessing that the whole company shares while the oath holds', 1, 'feature', 'class:paladin'), term('Exhaustion', -2, 'condition'), term('Magic weapon', 1, 'item', 'weapon'), term('Other', -2, 'effect'),
  ] }),
  { key: 'r2', kind: 'roll', roll: parsed('r2', 3, 'Tamsin', '2d8+3+4d8', [[5, 8], [7, 8], [6, 8], [3, 8], [8, 8], [2, 8]], { userId: OWNER.id, kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing, radiant, Divine Smite +4d8, critical)', critical: true, terms: [term('Strength', 3, 'ability', 'strength'), { ...term('Divine Smite', 0, 'feature', 'class:paladin'), dice: '4d8' }] }, [{ expression: '2d8+3', type: 'slashing' }, { expression: '4d8', type: 'radiant' }]) },
];
/** ?events&parts: Brann's hit with Bless and a Divine Smite. */
const HIT_ROLLS: Record<string, Partial<DiceRolledEvent>> = {
  'r-hit': parsed('r-hit', 20, 'Brann', '2d20kh1+1d4+5', [[17, 20], [9, 20], [3, 4]], { combatEventId: 'ev-hit', userId: 'u-brann', userName: 'Wilhelma', kind: 'attack', label: 'Attack', purpose: 'Attack', terms: [term('Strength', 3, 'ability', 'strength'), PROFICIENT, BLESS] }),
  'r-hit-damage': parsed('r-hit-damage', 20, 'Brann', '1d8+3+2d8', [[5, 8], [6, 8], [3, 8]], { combatEventId: 'ev-hit', userId: 'u-brann', userName: 'Wilhelma', kind: 'damage', label: 'Attack', purpose: 'Attack damage', terms: [term('Strength', 3, 'ability', 'strength'), { ...term('Divine Smite', 0, 'feature', 'class:paladin'), dice: '2d8' }] }, [{ expression: '1d8+3', type: 'slashing' }, { expression: '2d8', type: 'radiant' }]),
};
/** The events of those rolls: their totals go with them. */
const hitEvents = (viewer: SampleViewer) => {
  const events = sampleEvents(viewer);
  const hit = events['ev-hit'];
  return { ...events, 'ev-hit': { ...hit, roll: { ...hit.roll!, total: 25 }, damage: { rollId: 'r-hit-damage', parts: [{ amount: 8, type: 'slashing' as const }, { amount: 9, type: 'radiant' as const }], total: 17 }, targets: hit.targets.map((t) => ({ ...t, damage: t.damage && { ...t.damage, amount: 17 } })) } };
};
/** ?events: combat events, as this viewer was sent them. */
const EVENTS_FOR = has('events') ? SAMPLE_VIEWERS.find((v) => v === QUERY.get('events')) ?? 'gm' : null;
const PLAY_LONG: PlayLogEntry[] = Array.from({ length: 50 }, (_, i) => ({ ...PLAY[i % PLAY.length], key: `p${i}` }) as PlayLogEntry);

function Play() {
  const entries = useMemo(() => (EVENTS_FOR ? sampleRolls(EVENTS_FOR).map((r): PlayLogEntry => ({ key: r.id as string, kind: 'roll', roll: has('parts') ? { ...r, ...HIT_ROLLS[r.id as string] } : r })) : has('empty') ? [] : has('long') ? PLAY_LONG : has('five') ? PLAY_FIVE : has('cases') ? PLAY_CASES : has('cast') ? PLAY_CAST : has('parts') ? (has('others') ? PLAY_PARTS.map((e) => (e.kind === 'roll' ? { ...e, roll: { ...e.roll, terms: undefined } } : e)) : PLAY_PARTS) : has('kinds') ? PLAY_KINDS : has('types') ? PLAY_TYPES : PLAY), []);
  useDrive(() => { if (has('open')) document.querySelector<HTMLElement>('[data-play-log] button[aria-expanded]')?.click(); });
  // The play page's frame (CharacterPlayPage.tsx 196 to 204): main, a back-link row, the bar, then the sheet.
  return (
    <main className="min-h-page pb-4 sm:px-4 sm:pt-4" style={has('half') ? ({ '--play-log-max': '50dvh' } as CSSProperties) : undefined}>
      <div className="mx-auto flex w-full max-w-[1100px] flex-col items-start gap-1 px-3 pb-2 pt-3 sm:px-0 sm:pt-0">
        <span className="text-sm text-ink-secondary">Back</span>
      </div>
      {/* The list hangs under the page's top row, as on CharacterPlayPage. */}
      <div className="relative z-20 mx-auto w-full max-w-[24rem]">
        <PlayLog
          entries={entries}
          events={EVENTS_FOR ? (has('parts') ? hitEvents : sampleEvents)(EVENTS_FOR) : undefined}
          viewerIsGm={EVENTS_FOR === 'gm'}
          userId={has('five') || has('types') ? ME.id : OWNER.id}
          where={has('clear') ? 'No campaign. Rolls stay on this page and in this browser.' : 'Rolls go to the table of The Lantern Road.'}
          problem={has('problem') ? 'The change was not saved. Check the connection and try again.' : null}
          onClear={has('clear') ? () => {} : undefined}
          defaultOpen={QUERY.get('row')?.split(',')}
        />
      </div>
      <div data-play-sheet className="mx-auto h-96 w-full max-w-[1100px] border-hairline bg-soft-cream p-3 sm:rounded-xl sm:border-2 sm:p-6">
        <p className="text-sm text-ink-muted">The character sheet stands here (placeholder for this page, not a component).</p>
      </div>
    </main>
  );
}

export default function LogDev() {
  return <Harness tab="log"><Play /></Harness>;
}
