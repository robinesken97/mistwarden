// Added for Mistwarden on 2026-12-15.
// =====================================// The right rail's Dice panel with sample data, in the rail's real widths, for ui-check and the before/after shots:
// a dev-only route (/dev/rail-dice, App.tsx, never in a production build). The panel is the real DiceRoller, so its socket,
// its history and its saved rolls are stood in for here: a fake socket that plays the sample rolls to it, and the api's
// two reads answered locally. ?s= picks the state (see STATES); ?more opens More options (the compact layout's and the
// wide one's folded part); ?act= plays what a person would do: macros (the Saved rolls dialog), edit (its first row in
// edit), secretpop (my own live secret roll: the Secret Roll dialog), error, cooldown (a roll the server refuses),
// hidden (the eye turned off over a log of secret rolls). The damage samples are stored as the table stores them (typed(): the real
// parser, with the roll's typed parts), so the log reads their types by damageByType as the live one does. ?flow lays the panel out at its full height with no scroll
// area, so every roll can be shot and measured. From 1024 px the panel is drawn as DesktopTable draws it (384 px, 448 from 1280, under its
// tall header, whose slot takes Secret and Clear); below that the sheet's full width. Names are SRD 5.1 or invented.
// =====================================
import { useEffect, useMemo, useState } from 'react';
import { Dices } from 'lucide-react';
import { CampaignRole, CampaignStatus, type Campaign, type DiceMacro, type DiceRolledEvent } from '@/types';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { PanelHeader } from '@/components/ui';
import { WIDE_TAB_LOOKS, wideTabSubtitle } from '@/components/campaign/sessionTabs';
import DiceRoller from '@/components/campaign/DiceRoller';
import CustomRollFooter from '@/components/campaign/CustomRollFooter';
import api from '@/services/api';
import { rollDice as rollExpression } from '@/utils/dice-parser';
import { cn } from '@/utils/cn';
import { withDamageParts } from '@/utils/rules/effects/damageParts';
import type { DamageType } from '@/utils/rules/effects/model';

const ME = { id: 'u-me', displayName: 'Mara' };
const ILSE = { id: 'u-ilse', displayName: 'Ilse' };
const ODO = { id: 'u-odo', displayName: 'Odo' };
const DM = { id: 'u-dm', displayName: 'Dungeon Master' };

const member = (u: { id: string; displayName: string }, role: CampaignRole) => ({ id: `m-${u.id}`, userId: u.id, campaignId: 'c', role, characterIds: [], joinedAt: '', user: u });
const MEMBERS = [member(DM, CampaignRole.GM), member(ME, CampaignRole.PLAYER), member(ILSE, CampaignRole.PLAYER), member(ODO, CampaignRole.PLAYER)];

type Die = { sides: number; results: number[]; kept?: number[]; notation?: string };

/** One sample roll, `ago` minutes back; the breakdown is built as the server's is. */
function sample(id: string, who: typeof ME, ago: number, expression: string, dice: Die[], mod: number | null, result: number, extra: Partial<DiceRolledEvent> = {}): DiceRolledEvent {
  return {
    id, userId: who.id, userName: who.displayName, characterName: null, expression, result, purpose: null,
    timestamp: new Date(Date.now() - ago * 60_000).toISOString(),
    breakdown: {
      expression, total: result, formula: '',
      rolls: [
        ...dice.map((d) => ({ type: 'dice' as const, notation: d.notation ?? `${d.results.length}d${d.sides}`, sides: d.sides, count: d.results.length, results: d.results, ...(d.kept ? { kept: d.kept } : {}) })),
        ...(mod === null ? [] : [{ type: 'modifier' as const, value: mod }]),
      ],
    },
    ...extra,
  };
}

/** A damage roll as the table stores it: rolled by the real parser with the dice shown (one list of results per dice term, in order), with its typed parts. */
function typed(id: string, who: typeof ME, ago: number, parts: Array<[string, DamageType | null]>, shown: number[][], extra: Partial<DiceRolledEvent>): DiceRolledEvent {
  const expression = parts.map(([e]) => e).join('+');
  const sides = [...expression.matchAll(/\d*d(\d+)/g)].map((m) => Number(m[1]));
  const queue = shown.flatMap((results, j) => results.map((value) => [value, sides[j]]));
  let at = 0;
  const breakdown = withDamageParts(rollExpression(expression, () => { const [value, faces] = queue[at++]; return (value - 0.5) / faces; }), parts.map(([e, type]) => ({ expression: e, type })));
  return {
    id, userId: who.id, userName: who.displayName, characterName: null, expression, result: breakdown.total, purpose: null,
    timestamp: new Date(Date.now() - ago * 60_000).toISOString(), breakdown, ...extra,
  } as DiceRolledEvent;
}

const LONG_NAME = 'Lord Alistair Bartholomew Featherstonehaugh-Cholmondeley the Third';

/** Oldest first; the fake socket plays them in this order. */
const ROLLS: DiceRolledEvent[] = [
  sample('r1', ODO, 41, '1d20+3', [{ sides: 20, results: [17] }], 3, 20, { characterName: 'Odo', kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  sample('r2', ILSE, 33, '2d20kh1+5', [{ sides: 20, results: [14, 9], kept: [14], notation: '2d20kh1' }], 5, 19, { characterName: 'Ilse', kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Advantage)' }),
  sample('r3', ILSE, 33, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Ilse', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }),
  sample('r4', ODO, 27, '1d20+4', [{ sides: 20, results: [6] }], 4, 10, { characterName: LONG_NAME, kind: 'attack', label: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms', purpose: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms Attack' }),
  sample('r5', DM, 22, '1d20+6', [{ sides: 20, results: [11] }], 6, 17, { characterName: 'Bandit Captain', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Save', secret: true }),
  sample('r6', ME, 15, '1d20+7', [{ sides: 20, results: [20] }], 7, 27, { characterName: 'Brann', kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }),
  typed('r7', ME, 15, [['2d8+4', 'piercing'], ['1d6', 'radiant']], [[6, 7], [3]], { characterName: 'Brann', kind: 'damage', label: "Longbow (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)", purpose: "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)" }),
  sample('r8', ME, 9, '1d20+2', [{ sides: 20, results: [1] }], 2, 3, { characterName: 'Brann', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save (Disadvantage: Poisoned)' }),
  sample('r9', ME, 6, '4d6kh3', [{ sides: 6, results: [4, 2, 6, 5], kept: [4, 6, 5], notation: '4d6kh3' }], null, 15),
  sample('r10', ILSE, 4, '2d8+3+4', [{ sides: 8, results: [5, 6] }], 7, 18, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4)', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)' }),
  sample('r11', ME, 3, '1d20+3', [{ sides: 20, results: [12] }], 3, 15, { characterName: 'Brann', kind: 'initiative', label: 'Brann', purpose: 'Brann Initiative' }),
  sample('r12', ME, 1, '1d20+0', [], 0, 0, { characterName: 'Brann', kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)' }),
  sample('r13', ME, 0.1, '2d20kl1+5', [{ sides: 20, results: [15, 8], kept: [8], notation: '2d20kl1' }], 5, 13, { characterName: 'Brann', kind: 'check', label: 'Stealth', purpose: 'Stealth Check (Disadvantage: Armor)' }),
];
/** ?s=types: a damage roll for every shape of the right column. Oldest first. */
const TYPES: DiceRolledEvent[] = [
  sample('t0', ME, 12, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Brann', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }),
  typed('t1', ME, 10, [['1d8+3', 'slashing'], ['2d6', 'fire'], ['1d4', 'radiant']], [[5], [4, 3], [2]], { characterName: 'Brann', kind: 'damage', label: "Longsword (slashing, fire, radiant, Divine Favor +1d4)", purpose: "Longsword Damage (slashing, fire, radiant, Divine Favor +1d4)" }),
  typed('t2', ILSE, 8, [['4d6', 'fire'], ['4d6', 'radiant']], [[6, 2, 5, 3], [4, 4, 1, 6]], { characterName: 'Ilse', kind: 'damage', label: 'Flame Strike (fire, radiant)', purpose: 'Flame Strike Damage (fire, radiant)' }),
  typed('t3', ME, 6, [['8d6', 'fire']], [[4, 6, 3, 5, 2, 6, 1, 2]], { characterName: 'Brann', kind: 'damage', label: 'Fireball (fire)', purpose: 'Fireball Damage (fire)' }),
  sample('t4', ILSE, 4, '2d6+3', [{ sides: 6, results: [4, 3] }], 3, 10, { characterName: 'Ilse', kind: 'damage', label: 'Hand of Mystery', purpose: 'Hand of Mystery Damage' }),
  typed('t5', ODO, 2, [['3d6', 'cold'], ['3d6', 'lightning'], ['2d6', 'thunder'], ['2d6', 'psychic']], [[3, 4, 5], [2, 3, 4], [4, 2], [1, 3]], { characterName: 'Odo', kind: 'damage', label: 'Prismatic Burst (cold, lightning, thunder, psychic)', purpose: 'Prismatic Burst Damage (cold, lightning, thunder, psychic)' }),
  // A critical hit (doubled dice) with a rider, a part of no known type, and a roll the old way (no parts, one type in its purpose: t0).
  typed('t7', ME, 1.5, [['4d8+4', 'piercing'], ['2d4', 'radiant']], [[7, 2, 5, 3], [3, 4]], { characterName: 'Brann', kind: 'damage', label: 'Longbow (piercing, radiant, Divine Favor +1d4)', purpose: 'Longbow Damage (piercing, radiant, Divine Favor +1d4)' }),
  typed('t8', ILSE, 1, [['1d8+2', null], ['1d4', 'radiant']], [[6], [2]], { characterName: 'Ilse', kind: 'damage', label: 'Mace of Mystery (radiant)', purpose: 'Mace of Mystery Damage (radiant)' }),
  sample('t6', ILSE, 1, '2d8+3', [{ sides: 8, results: [5, 6] }], 3, 14, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3)', purpose: 'Cure Wounds Healing (2nd level, WIS +3)' }),
];

/** The play page's roll log with the same rolls (LogDev ?play&types): an advantage attack, then the right column's every shape, a heal last. */
export const LOG_TYPES: DiceRolledEvent[] = [ROLLS[1], ...TYPES];

/** ?s=dice: the formula in every shape, and rolls of many dice. */
const DICE: DiceRolledEvent[] = [
  sample('d1', ME, 12, '1d20-1', [{ sides: 20, results: [11] }], -1, 10, { characterName: 'Brann', kind: 'check', label: 'Athletics', purpose: 'Athletics Check' }),
  sample('d2', ME, 11, '1d20+1d4+5', [{ sides: 20, results: [14] }, { sides: 4, results: [3] }], 5, 22, { characterName: 'Brann', kind: 'save', label: 'Wisdom (Bless)', purpose: 'Wisdom Save' }),
  typed('d3', ME, 10, [['2d6+3-1+2', 'piercing']], [[4, 5]], { characterName: 'Brann', kind: 'damage', label: 'Shortsword (piercing)', purpose: 'Shortsword Damage (piercing)' }),
  typed('d4', ME, 9, [['2d6', 'piercing']], [[3, 3]], { characterName: 'Brann', kind: 'damage', label: 'Sneak Attack (piercing)', purpose: 'Sneak Attack Damage (piercing)' }),
  sample('d5', ME, 8, '(1d6+2)*2', [{ sides: 6, results: [4] }], 2, 12, { characterName: 'Brann', kind: 'custom', label: 'Doubled', purpose: 'Doubled' }),
  sample('d6', ME, 7, '16+3+4', [], null, 23, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4, Supreme Healing: highest)', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4, Supreme Healing: highest)' }),
  typed('d7', ME, 6, [['10d6+40', 'force']], [[3, 6, 2, 5, 4, 1, 6, 6, 2, 3]], { characterName: 'Ilse', kind: 'damage', label: 'Disintegrate (force)', purpose: 'Disintegrate Damage (force)' }),
  typed('d8', ME, 5, [['20d6', 'fire']], [[3, 6, 2, 5, 4, 1, 6, 6, 2, 3, 5, 5, 1, 4, 6, 2, 3, 3, 4, 6]], { characterName: 'Odo', kind: 'damage', label: 'Meteor Swarm (fire)', purpose: 'Meteor Swarm Damage (fire)' }),
  typed('d9', ME, 4, [['8d6kh6+2', 'fire']], [[3, 6, 2, 5, 4, 1, 6, 6]], { characterName: 'Odo', kind: 'damage', label: 'Chromatic Orb (fire)', purpose: 'Chromatic Orb Damage (fire)' }),
  sample('d10', ME, 3, '4d6kh3', [{ sides: 6, results: [4, 2, 6, 5], kept: [4, 6, 5], notation: '4d6kh3' }], null, 15),
  sample('d11', ME, 2, '1d20+0', [], 0, 0, { characterName: 'Brann', kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)' }),
  sample('d13', ILSE, 1.5, '2d4+2', [{ sides: 4, results: [3, 2] }], 2, 7, { characterName: 'Ilse', kind: 'custom', label: 'Wand of Magic Missiles, 2 charges', purpose: 'Wand of Magic Missiles, 2 charges' }),
  sample('d12', ME, 1, '2d20kh1+5', [{ sides: 20, results: [15, 8], kept: [15], notation: '2d20kh1' }], 5, 20, { characterName: 'Brann', kind: 'attack', label: 'Rapier', purpose: 'Rapier Attack (Advantage)' }),
];

/** Five of them, for the side-by-side with the play page's roll log (LogDev ?play&five): an attack with advantage, its damage, a save, a check with disadvantage, a heal. */
export const FIVE_ROLLS: DiceRolledEvent[] = [ROLLS[1], ROLLS[2], ROLLS[7], ROLLS[9], ROLLS[12]];
// A free secret roll of my own.
const MY_SECRET = sample('r14', ME, 0.05, '1d100', [{ sides: 100, results: [64] }], null, 64, { secret: true });

const MACROS: DiceMacro[] = [
  ['Longsword', '1d20+5'], ['Sneak Attack', '3d6'], ['Fireball (8d6, DC 15)', '8d6'], ['Hit Die', '1d10+2'], ['Stat roll', '4d6kh3'],
  ['The Sword of Unreasonably Long Names', '1d20+4'],
].map(([name, expression], i) => ({ id: `m${i}`, userId: ME.id, campaignId: 'c', name, expression, characterName: null, purpose: null, createdAt: '', updatedAt: '' }));

// ?s=tl: a fight as the timeline shows it (?tl=rounds|turns). Four creatures: Brann, Ilse, Odo (a long name) and a hidden one that the table knows
// as "Unknown creature" (the GM's copy carries Veiled Assassin). Rolls before and after the fight have no round. Oldest first.
const SHADOW = 'Veiled Assassin';
const UNKNOWN = 'Unknown creature';
const TK = { brann: 'tk-brann', ilse: 'tk-ilse', odo: 'tk-odo', shadow: 'tk-shadow' };
/** A sample roll made in a fight: `round`, whose turn it is, and the token the roll is for. */
const inTurn = (roll: DiceRolledEvent, round: number, turn: keyof typeof TK | null, own: keyof typeof TK | null): DiceRolledEvent => {
  const turnName = turn === 'brann' ? 'Brann' : turn === 'ilse' ? 'Ilse' : turn === 'odo' ? LONG_NAME : turn === 'shadow' ? UNKNOWN : null;
  return { ...roll, round, tokenId: own ? TK[own] : null, turnId: turn ? TK[turn] : null, turnName, turnRealName: turn === 'shadow' ? SHADOW : null };
};
/** A roll of the hidden creature: under the placeholder for the table, its own name behind it for the GM. */
const hidden = (roll: DiceRolledEvent): DiceRolledEvent => ({ ...roll, characterName: UNKNOWN, realName: SHADOW });
const TIMELINE: DiceRolledEvent[] = [
  sample('f0', ODO, 62, '1d20+3', [{ sides: 20, results: [17] }], 3, 20, { characterName: LONG_NAME, kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  // Round 1
  inTurn(sample('f1', ME, 41, '1d20+7', [{ sides: 20, results: [20] }], 7, 27, { characterName: 'Brann', kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }), 1, 'brann', 'brann'),
  inTurn(typed('f2', ME, 41, [['2d8+4', 'piercing'], ['1d6', 'radiant']], [[6, 7], [3]], { characterName: 'Brann', kind: 'damage', label: "Longbow (piercing, radiant, Divine Favor +1d4)", purpose: "Longbow Damage (piercing, radiant, Divine Favor +1d4)" }), 1, 'brann', 'brann'),
  inTurn(hidden(sample('f3', DM, 38, '1d20+6', [{ sides: 20, results: [11] }], 6, 17, { kind: 'attack', label: 'Shortsword', purpose: 'Shortsword Attack' })), 1, 'shadow', 'shadow'),
  inTurn(sample('f4', ME, 38, '2d20kh1+5', [{ sides: 20, results: [14, 9], kept: [14], notation: '2d20kh1' }], 5, 19, { characterName: 'Brann', kind: 'attack', label: 'Longsword (Opportunity attack)', purpose: 'Longsword Attack (Opportunity attack)' }), 1, 'shadow', 'brann'),
  inTurn(sample('f5', ILSE, 36, '2d20kh1+5', [{ sides: 20, results: [15, 8], kept: [15], notation: '2d20kh1' }], 5, 20, { characterName: 'Ilse', kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Advantage)' }), 1, 'ilse', 'ilse'),
  inTurn(sample('f6', ILSE, 36, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Ilse', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }), 1, 'ilse', 'ilse'),
  inTurn(sample('f7', ODO, 33, '1d20+4', [{ sides: 20, results: [6] }], 4, 10, { characterName: LONG_NAME, kind: 'attack', label: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms', purpose: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms Attack' }), 1, 'odo', 'odo'),
  // Round 2: a save against an area, three creatures in one turn
  inTurn(typed('f8', ODO, 24, [['8d6', 'fire']], [[4, 6, 3, 5, 2, 6, 1, 2]], { characterName: LONG_NAME, kind: 'damage', label: 'Fireball (fire)', purpose: 'Fireball Damage (fire)' }), 2, 'odo', 'odo'),
  inTurn(sample('f9', ME, 24, '1d20+2', [{ sides: 20, results: [1] }], 2, 3, { characterName: 'Brann', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' }), 2, 'odo', 'brann'),
  inTurn(sample('f10', ILSE, 24, '1d20+1', [{ sides: 20, results: [13] }], 1, 14, { characterName: 'Ilse', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' }), 2, 'odo', 'ilse'),
  inTurn(hidden(sample('f11', DM, 23, '1d20+5', [{ sides: 20, results: [18] }], 5, 23, { kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' })), 2, 'odo', 'shadow'),
  // The hidden creature's turn holds one secret roll: a player's log has no head for it
  inTurn(hidden(sample('f12', DM, 20, '1d20+8', [{ sides: 20, results: [9] }], 8, 17, { kind: 'check', label: 'Stealth', purpose: 'Stealth Check', secret: true })), 2, 'shadow', 'shadow'),
  // Round 3: one entry
  inTurn(sample('f13', ILSE, 12, '2d8+3+4', [{ sides: 8, results: [5, 6] }], 7, 18, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4)', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)' }), 3, 'ilse', 'ilse'),
  // After the fight
  sample('f14', ME, 5, '2d20kl1+5', [{ sides: 20, results: [15, 8], kept: [8], notation: '2d20kl1' }], 5, 13, { characterName: 'Brann', kind: 'check', label: 'Stealth', purpose: 'Stealth Check (Disadvantage: Armor)' }),
  sample('f15', DM, 3, '1d100', [{ sides: 100, results: [64] }], null, 64, { secret: true }),
  sample('f16', ILSE, 1, '1d8+2', [{ sides: 8, results: [6] }], 2, 8, { characterName: 'Ilse', kind: 'heal', label: 'Hit Die', purpose: 'Hit Die Healing' }),
];
/** ?s=tlshort: three creatures, two rounds, no long names: the owner's picture of the three looks. */
const TIMELINE_SHORT: DiceRolledEvent[] = ([
  inTurn(sample('s1', ME, 41, '1d20+7', [{ sides: 20, results: [14] }], 7, 21, { characterName: 'Brann', aim: { what: { word: 'on', name: 'Skeleton' }, versus: 'AC 13', outcome: { text: 'Hit', good: true } }, kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }), 1, 'brann', 'brann'),
  inTurn(typed('s2', ME, 41, [['2d8+4', 'piercing']], [[6, 7]], { characterName: 'Brann', aim: { what: { word: 'on', name: 'Skeleton' } }, kind: 'damage', label: 'Longbow (piercing)', purpose: 'Longbow Damage (piercing)' }), 1, 'brann', 'brann'),
  inTurn(sample('s3', ILSE, 36, '1d20+5', [{ sides: 20, results: [15] }], 5, 20, { characterName: 'Ilse', aim: { what: { word: 'on', name: SHADOW }, versus: 'AC 15', outcome: { text: 'Hit', good: true } }, kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack' }), 1, 'ilse', 'ilse'),
  inTurn(typed('s4', ILSE, 36, [['1d8+3', 'slashing']], [[5]], { characterName: 'Ilse', aim: { what: { word: 'on', name: SHADOW } }, kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }), 1, 'ilse', 'ilse'),
  inTurn(sample('s5', ODO, 33, '1d20+4', [{ sides: 20, results: [6] }], 4, 10, { characterName: 'Odo', aim: { what: { word: 'on', name: 'Skeleton' }, versus: 'AC 13', outcome: { text: 'Miss', good: false } }, kind: 'attack', label: 'Dagger', purpose: 'Dagger Attack' }), 1, 'odo', 'odo'),
  inTurn(typed('s6', ODO, 24, [['8d6', 'fire']], [[4, 6, 3, 5, 2, 6, 1, 2]], { characterName: 'Odo', aim: { what: { word: 'on', name: '2 targets' } }, kind: 'damage', label: 'Fireball (fire)', purpose: 'Fireball Damage (fire)' }), 2, 'odo', 'odo'),
  inTurn(sample('s7', ME, 24, '1d20+2', [{ sides: 20, results: [2] }], 2, 4, { characterName: 'Brann', aim: { what: { word: 'vs', name: 'Fireball' }, versus: 'DC 14', outcome: { text: 'Failure', good: false } }, kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' }), 2, 'odo', 'brann'),
  inTurn(sample('s8', ILSE, 24, '1d20+1', [{ sides: 20, results: [13] }], 1, 14, { characterName: 'Ilse', aim: { what: { word: 'vs', name: 'Fireball' }, versus: 'DC 14', outcome: { text: 'Success', good: true } }, kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' }), 2, 'odo', 'ilse'),
  inTurn(sample('s9', ME, 20, '1d20+7', [{ sides: 20, results: [20] }], 7, 27, { characterName: 'Brann', aim: { what: { word: 'on', name: 'Skeleton' }, versus: 'AC 13', outcome: { text: 'Hit', good: true } }, kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }), 2, 'brann', 'brann'),
]).map((r) => (r.turnId === TK.odo ? { ...r, turnName: 'Odo' } : r));
/** ?s=tlkinds: the other rolls that are made against something: a contest, concentration, a check the DM asked for, Dispel Magic, a death save, a check without a number; ends with a token the viewer is not sent. */
const TIMELINE_KINDS: DiceRolledEvent[] = [
  inTurn(sample('k1', ME, 30, '1d20+5', [{ sides: 20, results: [12] }], 5, 17, { characterName: 'Brann', aim: { what: { word: 'vs', name: 'Skeleton' }, versus: 'Athletics 14', outcome: { text: 'Success', good: true } }, kind: 'check', label: 'Athletics', purpose: 'Athletics (Grapple)' }), 1, 'brann', 'brann'),
  inTurn(sample('k2', ILSE, 29, '1d20+3', [{ sides: 20, results: [9] }], 3, 12, { characterName: 'Ilse', aim: { what: { word: 'for', name: 'Concentration' }, versus: 'DC 10', outcome: { text: 'Success', good: true } }, kind: 'save', label: 'Constitution', purpose: 'Constitution Save' }), 1, 'brann', 'ilse'),
  inTurn(sample('k3', ILSE, 25, '1d20+4', [{ sides: 20, results: [11] }], 4, 15, { characterName: 'Ilse', aim: { what: { word: 'on', name: 'Haste' }, versus: 'DC 14', outcome: { text: 'Success', good: true } }, kind: 'check', label: 'Dispel Magic', purpose: 'Dispel Magic' }), 1, 'ilse', 'ilse'),
  inTurn(sample('k4', ILSE, 24, '1d20+2', [{ sides: 20, results: [8] }], 2, 10, { characterName: 'Ilse', aim: { versus: 'DC 12', outcome: { text: 'Failure', good: false } }, kind: 'check', label: 'Perception', purpose: 'Perception Check' }), 1, 'ilse', 'ilse'),
  { ...inTurn(sample('k5', ODO, 22, '1d20', [{ sides: 20, results: [13] }], 0, 13, { characterName: 'Odo', aim: { versus: 'DC 10', outcome: { text: 'Success', good: true } }, kind: 'save', label: 'Death Save', purpose: 'Death Saving Throw' }), 1, null, 'odo') },
  inTurn(sample('k6', ME, 20, '1d20+1', [{ sides: 20, results: [10] }], 1, 11, { characterName: 'Brann', kind: 'check', label: 'History', purpose: 'History Check' }), 2, 'brann', 'brann'),
];
/** A player's copy: the outcome without the number it was compared with, and the placeholder for a name the table may not know. */
const forPlayer = (rolls: DiceRolledEvent[]) => rolls.map((r) => {
  if (!r.aim) return r;
  const what = r.aim.what?.name === SHADOW ? { ...r.aim.what, name: UNKNOWN } : r.aim.what;
  return { ...r, aim: { ...r.aim, what, versus: null } };
});
/** The history of a table that loaded only the newest rolls: it starts in the middle of Odo's turn in round 2. */
const TIMELINE_MID = TIMELINE.slice(TIMELINE.findIndex((r) => r.id === 'f9'));

interface State {
  role: 'GM' | 'PLAYER' | 'SPECTATOR'; rolls: DiceRolledEvent[]; macros: DiceMacro[]; paused?: boolean;
  /** What the server answers a roll made here. */
  refuse?: string;
  /** A 5E character of mine holding inspiration, so my newest d20 roll offers Reroll (Inspiration). */
  inspiration?: boolean;
}

const MANY: DiceRolledEvent[] = Array.from({ length: 50 }, (_, i) => ({ ...ROLLS[i % ROLLS.length], id: `many-${i}`, timestamp: new Date(Date.now() - (60 - i) * 60_000).toISOString() }));

/** The states ?s= can name. */
const STATES: Record<string, State> = {
  busy: { role: 'PLAYER', rolls: [...ROLLS, MY_SECRET], macros: MACROS },
  five: { role: 'PLAYER', rolls: FIVE_ROLLS, macros: [] },
  empty: { role: 'PLAYER', rolls: [], macros: [] },
  long: { role: 'PLAYER', rolls: MANY, macros: MACROS },
  gm: { role: 'GM', rolls: [...ROLLS, MY_SECRET], macros: MACROS },
  few: { role: 'PLAYER', rolls: ROLLS.slice(5, 8), macros: [] },
  spectator: { role: 'SPECTATOR', rolls: ROLLS.slice(0, 4), macros: [] },
  paused: { role: 'PLAYER', rolls: ROLLS.slice(5, 8), macros: MACROS.slice(0, 2), paused: true },
  error: { role: 'PLAYER', rolls: ROLLS.slice(5, 8), macros: MACROS.slice(0, 2), refuse: 'Too many dice. Maximum 100 per expression.' },
  cooldown: { role: 'PLAYER', rolls: ROLLS.slice(5, 8), macros: MACROS.slice(0, 2), refuse: 'Rate limit exceeded. Slow down.' },
  reroll: { role: 'PLAYER', rolls: [ROLLS[5], ROLLS[6], ROLLS[7]], macros: MACROS.slice(0, 2), inspiration: true },
  secretsonly: { role: 'PLAYER', rolls: [MY_SECRET], macros: [] },
  footer: { role: 'PLAYER', rolls: [], macros: [] },
  types: { role: 'PLAYER', rolls: TYPES, macros: [] },
  dice: { role: 'PLAYER', rolls: DICE, macros: [] },
  tl: { role: 'PLAYER', rolls: TIMELINE, macros: [] },
  tlgm: { role: 'GM', rolls: TIMELINE, macros: [] },
  tlshort: { role: 'GM', rolls: TIMELINE_SHORT, macros: [] },
  tlshortp: { role: 'PLAYER', rolls: forPlayer(TIMELINE_SHORT), macros: [] },
  tlkinds: { role: 'GM', rolls: TIMELINE_KINDS, macros: [] },
  tlmid: { role: 'PLAYER', rolls: TIMELINE_MID, macros: [] },
  tlsingle: { role: 'PLAYER', rolls: TIMELINE.filter((r) => r.id === 'f13'), macros: [] },
};


const noop = () => undefined;

/** A socket that plays the sample rolls to the panel and answers its own rolls from the same parser the server uses. */
function fakeSocket(rolls: DiceRolledEvent[], role: State['role'], refuse?: string) {
  let onRolled: ((roll: DiceRolledEvent) => void) | null = null;
  let onSecret: ((roll: DiceRolledEvent) => void) | null = null;
  let onCleared: (() => void) | null = null;
  return {
    play() {
      // The GM's audit copy of someone else's secret roll comes by the secret event; a player never gets it.
      for (const sent of rolls) {
        // Only a GM's copy carries the name behind a placeholder.
        // The table sees the creature under the placeholder, in the tracker too, so its turn has its header.
        const roll = role === 'GM' ? sent : {
          ...sent, realName: undefined, turnRealName: undefined,
        };
        // My own secret rolls are history, not live ones: a live one opens the Secret Roll popup.
        if (roll.secret && roll.userId === ME.id) continue;
        if (roll.secret && role === 'GM' && roll.userId !== ME.id) onSecret?.({ ...roll, originalRoller: roll.userName ?? '', isAuditView: true } as never);
        else if (!(roll.secret && role !== 'GM' && roll.userId !== ME.id)) onRolled?.(roll);
      }
    },
    onDiceRolled: (fn: (roll: DiceRolledEvent) => void) => { onRolled = fn; },
    onDiceRolledSecret: (fn: (roll: DiceRolledEvent) => void) => { onSecret = fn; },
    onDiceHistoryCleared: (fn: () => void) => { onCleared = fn; },
    on: noop,
    off: noop,
    isConnected: () => true,
    clearDiceHistory: async () => { onCleared?.(); return { ok: true }; },
    /** A roll of mine that arrives live: a secret one opens the Secret Roll dialog. */
    live(roll: DiceRolledEvent) { onRolled?.(roll); },
    rollDice: async (body: { expression: string; characterName?: string; purpose?: string; secret?: boolean }) => {
      if (refuse) return { ok: false, error: refuse };
      const breakdown = rollExpression(body.expression);
      onRolled?.({
        id: `live-${Date.now()}`, userId: ME.id, userName: ME.displayName, characterName: body.characterName ?? null, expression: body.expression, result: breakdown.total, breakdown,
        purpose: body.purpose ?? null, timestamp: new Date().toISOString(), secret: !!body.secret,
      });
      return { ok: true };
    },
  };
}

export default function RailDice() {
  const params = new URLSearchParams(window.location.search);
  const name = params.get('s') ?? 'busy';
  const state = STATES[name] ?? STATES.busy;
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  // ?tl=rounds | turns: the timeline's two looks (N2); without it the plain list.
  const tl = params.get('tl');
  const timeline = tl === 'rounds' || tl === 'turns' || tl === 'turns2' ? tl : undefined;

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const socket = useMemo(() => fakeSocket(state.rolls, state.role, state.refuse), [state]);
  const user = state.role === 'GM' ? DM : ME;
  const campaign = useMemo(() => ({
    id: 'c', name: 'Sample', status: state.paused ? CampaignStatus.PAUSED : CampaignStatus.ACTIVE, memberships: MEMBERS, inspirationEffect: 'reroll',
    characters: state.inspiration ? [{ id: 'ch-brann', userId: ME.id, name: 'Brann', gameSystem: 'FIFTH_EDITION' }] : [],
  }) as unknown as Campaign, [state]);

  // The api's two reads, answered here; the panel's own tests do the same.
  useMemo(() => {
    (api as unknown as Record<string, unknown>).getDiceRolls = async () => ({ rolls: state.rolls.filter((r) => r.secret && r.userId === ME.id) });
    const stub = api as unknown as Record<string, unknown>;
    stub.listDiceMacros = async () => ({ macros: state.macros });
    stub.getCharacter = async () => ({ character: { id: 'ch-brann', data: { inspiration: true }, updatedAt: '' } });
    stub.createDiceMacro = async (_c: string, body: DiceMacro) => ({ macro: { ...body, id: `m${Date.now()}` } });
    stub.updateDiceMacro = async (_c: string, id: string, body: Partial<DiceMacro>) => ({ macro: { ...(state.macros.find((m) => m.id === id) as DiceMacro), ...body } });
    stub.deleteDiceMacro = async () => ({});
  }, [state]);

  // Where the wide layout's header takes the panel's Secret and Clear.
  useEffect(() => {
    useTableChrome.setState({ panelHeader: slot && !compact ? { tab: 'dice', el: slot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [slot, compact]);

  useEffect(() => {
    socket.play();
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
    if (params.has('more')) click('button[aria-controls="dice-more-options"]');
    const act = params.get('act');
    const later = (ms: number, fn: () => void) => window.setTimeout(fn, ms);
    // A roll typed and sent, as a person would: React reads the input's own value setter.
    const roll = () => {
      const box = document.querySelector<HTMLInputElement>('input[aria-label="Dice expression"]');
      if (!box) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, '1d20+3');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      later(100, () => click('form button[type="submit"]'));
    };
    if (act === 'macros') later(500, () => click('button[aria-label="Manage saved rolls"]'));
    if (act === 'edit') { later(500, () => click('button[aria-label="Manage saved rolls"]')); later(1000, () => click('button[aria-label^="Edit "]')); }
    if (act === 'secretpop') later(500, () => socket.live({ ...MY_SECRET, id: 'live-secret', timestamp: new Date().toISOString() }));
    if (act === 'error' || act === 'cooldown') later(500, roll);
    if (act === 'hidden') later(500, () => click('button[aria-pressed][title^="Hide secret rolls"]'));
    return () => undefined;
    // The rolls arrive once the panel's listeners are bound.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  const { icon: _icon, label } = WIDE_TAB_LOOKS.dice;
  void _icon;
  // The panel takes the screen's height, as the rail does; the picker's footer (?s=footer) stands under a short list.
  const flow = params.has('flow');
  const panel = (
    // ?flow: the log's scroller must not scroll. Its content is the -mb-3 wrapper 12 px past its box, which the real panel scrolls to
    // the end; without a scroller those 12 px would run into the controls (4 px of air instead of 16), so the scroller keeps them as padding.
    <div className={flow ? 'relative [&_.overflow-y-auto]:overflow-visible [&_.overflow-y-auto]:pb-3' : 'relative min-h-0 flex-1'}>
      <div className={cn(compact ? 'finger-controls px-4 py-2' : 'p-4', !flow && 'absolute inset-0 overflow-clip')}>
        {name === 'footer' ? (
          // The pickers' footer runs the full width of its sheet or panel, so it bleeds out of this stage's padding.
          <div className="-mx-4 flex h-full flex-col justify-end">
            <CustomRollFooter onRoll={() => undefined} />
          </div>
        ) : <DiceRoller timeline={timeline} />}
      </div>
    </div>
  );

  return (
    <AuthContext.Provider value={{ user } as never}>
      <CampaignContext.Provider value={{ campaign, userRole: state.role } as never}>
        <WebSocketContext.Provider value={{ socket, status: 'connected', reconnectCount: 0, joinedEpoch: 1 } as never}>
          <LayoutProvider compact={compact}>
            <main className="min-h-page bg-canvas text-ink" data-rail-dice={name}>
              {compact ? (
                <section aria-label={label} className={cn('flex flex-col bg-surface', !flow && 'h-dvh')}>{panel}</section>
              ) : (
                <section aria-label={label} className={cn('flex w-96 flex-col border-r border-brand/20 bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))] xl:w-112', !flow && 'h-dvh')}>
                  <PanelHeader
                    className="border-b border-ink/10"
                    icon={Dices}
                    title={label}
                    subtitle={wideTabSubtitle('dice', state.role === 'GM')}
                    actions={<div ref={setSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />}
                  />
                  {panel}
                </section>
              )}
            </main>
          </LayoutProvider>
        </WebSocketContext.Provider>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}
