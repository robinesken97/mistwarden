// Added for Mistwarden on 2026-12-14.
// ============================================
// The sheet parts of the approved ride mock (cards 1 to 7) with sample data,
// for ui-check at the five widths: a dev-only route (/dev/ride, App.tsx, never
// in a production build). The Actions list with its spell riders, once
// against the marked creature and once against another, the Active Effects
// with Move and End, and the dice log's damage cards built from the same
// purposes the sheet sends. Then a barbarian's attack options (an invented
// feat's -5 / +10 switch after a critical hit, Reckless Attack on). Sample
// names are SRD 5.1 or invented.
// ============================================

import { useState } from 'react';
import type React from 'react';
import { TokenDisposition, TokenLayer, TokenType, type DiceRolledEvent, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { attackDamageRoll, sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { recklessEffect } from '@/utils/rules/effects';
import { useGameStore } from '@/stores/gameStore';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { ActiveEffects } from '@/components/character-sheets/fifth-edition/components/ActiveEffects';
import type { FifthEditionSpellcasting as Spellcasting } from '@/types/game-systems/fifthEdition';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import DiceResult from '@/components/campaign/DiceResult';
import { spellSymbol } from '@/utils/libraryRowContent';
import { WebSocketContext } from '@/contexts/WebSocketContext';

/** A socket that answers and sends nothing, so the effect rows show the buttons a connected sheet has. */
const FAKE_SOCKET = { socket: { emitEffectEnd: () => {}, emitEffectAccept: () => {}, emitEffectApply: async () => ({ ok: true, applied: [], pending: [] }), emitEffectMark: async () => ({ ok: true, markTargetId: 'captain' }) } } as unknown as React.ContextType<typeof WebSocketContext>;

const token = (id: string, name: string, characterId: string | null = null): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: characterId ? TokenType.PLAYER : TokenType.NPC, disposition: characterId ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE,
  conditions: [], rotation: 0, controlledBy: null, characterId,
}) as unknown as Token;

const TOKENS = [token('tamsin', 'Tamsin', 'char-tamsin'), token('fanatic', 'Cult Fanatic'), token('captain', 'Bandit Captain')];

const SHEET = {
  level: 5, proficiencyBonus: 3, stats: { dexterity: { score: 18 }, strength: { score: 10 } },
  inventory: [{ name: 'Longbow', equipped: true }, { name: 'Shortsword', equipped: true }],
} as unknown as FifthEditionCharacterData;

/** A barbarian with an invented feat that offers the -5 / +10 switch, as an instance's mapping would give one. */
const BARBARIAN = {
  level: 5, proficiencyBonus: 3, stats: { strength: { score: 18 }, dexterity: { score: 12 } }, classes: [{ name: 'Barbarian', level: 5 }],
  featuresAndTraits: [{ name: 'Heavy Swing', effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [
    { kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true },
    { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' },
  ] }] }],
  inventory: [{ name: 'Greatsword', equipped: true }],
} as unknown as FifthEditionCharacterData;
const RECKLESS: EffectView[] = [{
  id: 'fx-reckless', remainingRounds: 1, pending: false, concentration: false, canEnd: true, canAccept: false,
  targetCharacterId: 'char-brann', sourceCharacterId: 'char-brann', effect: recklessEffect('Reckless Attack'),
}];

const view = (id: string, name: string, remainingRounds: number, extra: Partial<EffectView['effect']> = {}): EffectView => ({
  id, remainingRounds, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-tamsin', sourceCharacterId: 'char-tamsin',
  effect: { ...srdSpellEffect(name)!, ...extra },
});

/** Someone else's Bless on Tamsin, for the Dispel states (Robin 14.12.): a caster who may Dispel, one who has it unprepared, one without it. */
const OTHERS: EffectView[] = [{ ...view('fx-bless', 'Bless', 8), sourceCharacterId: 'char-cleric' }];
const DISPEL_CASTERS = [
  ['dispel-active', 'Dispel Magic prepared, a 3rd-level slot left', { slots: { '3': { total: 2, expended: 0 } }, spells: [{ level: 3, name: 'Dispel Magic', prepared: true }] }],
  ['dispel-unprepared', 'Dispel Magic on the list, not prepared', { slots: { '3': { total: 2, expended: 0 } }, spells: [{ level: 3, name: 'Dispel Magic', prepared: false }] }],
  ['dispel-noslot', 'Dispel Magic prepared, no 3rd-level slot left', { slots: { '3': { total: 2, expended: 2 } }, spells: [{ level: 3, name: 'Dispel Magic', prepared: true }] }],
  ['dispel-none', 'Dispel Magic not on the list', { slots: { '3': { total: 2, expended: 0 } }, spells: [] }],
] as const;

const APPLIED: EffectView[] = [view('fx-mark', "Hunter's Mark", 580, { markTargetId: 'fanatic' }), view('fx-favor', 'Divine Favor', 8)];

/** A dice log roll: one group of dice per part, the flat modifier last. */
const roll = (purpose: string, expression: string, dice: Array<{ sides: number; results: number[] }>, mod: number, result: number): DiceRolledEvent => ({
  userId: 'u1', userName: 'Robin', characterName: 'Tamsin', expression, result, purpose, timestamp: new Date().toISOString(),
  breakdown: {
    expression, total: result, formula: '',
    rolls: [
      ...dice.map((d) => ({ type: 'dice' as const, notation: `${d.results.length}d${d.sides}`, sides: d.sides, count: d.results.length, results: d.results })),
      { type: 'modifier' as const, value: mod },
    ],
  },
}) as DiceRolledEvent;

/** The schools a sheet's spell list would name. */
const symbolOf = (name: string) => spellSymbol({ name, school: ({ "Hunter's Mark": 'divination', 'Divine Favor': 'evocation' } as Record<string, string>)[name] });

const card = 'rounded-xl border border-ink/12 bg-surface p-4';

export default function RideSheet() {
  // Seeded once, before the first render: the lists read the store.
  useState(() => {
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), effects: APPLIED, selectedTokenId: 'captain', selectedTokenIds: ['captain'] });
    return null;
  });
  const onMarked = sheetDerivedAttacks(SHEET, [], { applied: APPLIED, target: { tokenId: 'fanatic' } });
  const onOther = sheetDerivedAttacks(SHEET, [], { applied: APPLIED, target: { tokenId: 'captain' } });
  const [bow] = onMarked;
  const hit1 = attackDamageRoll(bow);
  const hit2 = attackDamageRoll(onOther[1]);
  const hit3 = attackDamageRoll(bow, { on: { "Hunter's Mark": false } });
  const noop = () => {};
  return (
    <WebSocketContext.Provider value={FAKE_SOCKET}>
    <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
      <h1 className="mb-4 text-xl font-semibold">Ride (dev): riders, attacks, log</h1>
      <div className="grid items-start gap-6 min-[820px]:grid-cols-2">
        <div className="flex flex-col gap-6">
          {/* AttacksList's sections (Actions, Reactions) in the sheet's column (SHEET_COLUMN). */}
          <div className={`${card} ${SHEET_COLUMN}`} data-ride="marked">
            <AttacksList attacks={[]} derived={[bow]} applied={APPLIED} symbolOf={symbolOf} onRollAttack={noop} onRollDamage={noop} />
          </div>
          <div className={`${card} ${SHEET_COLUMN}`} data-ride="other">
            <AttacksList attacks={[]} derived={[onOther[1]]} applied={APPLIED} symbolOf={symbolOf} onRollAttack={noop} onRollDamage={noop} />
          </div>
          {/* The derived Unarmed Strike (flat damage, no die) beside a weapon row: its figure keeps the die column. */}
          <div className={`${card} ${SHEET_COLUMN}`} data-ride="unarmed">
            <AttacksList attacks={[]} derived={sheetDerivedAttacks(SHEET, []).filter((a) => a.name !== 'Longbow')} applied={[]} symbolOf={symbolOf} onRollAttack={noop} onRollDamage={noop} />
          </div>
          <div className={`${card} ${SHEET_COLUMN}`} data-ride="options">
            <AttacksList attacks={[]} derived={sheetDerivedAttacks(BARBARIAN, [], { applied: RECKLESS })} applied={RECKLESS} mods={sheetAttackModifiers(BARBARIAN, RECKLESS)}
              characterId="char-brann" critFor="Greatsword" onRollAttack={noop} onRollDamage={noop} />
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <div className={card}><ActiveEffects effects={[]} applied={APPLIED} characterId="char-tamsin" symbolOf={symbolOf} /></div>
          {DISPEL_CASTERS.map(([key, note, casting]) => (
            // The state's caption is the harness's, not the app's: outside the card, a dashed tag, so no one reads it as UI.
            <div key={key} className="flex flex-col items-start gap-2">
              <p data-harness-note className="rounded-md border border-dashed border-warning-ink/60 px-2 py-1.5 text-xs text-warning-ink"><span className="block [text-box:trim-both_cap_alphabetic]">Harness: {note}</span></p>
              <div className={`${card} self-stretch`} data-ride={key}>
                <ActiveEffects effects={[]} applied={OTHERS} characterId="char-tamsin" symbolOf={symbolOf}
                  spellcasting={{ ability: 'wisdom', spellSaveDC: 15, spellAttackBonus: 7, ...casting } as unknown as Spellcasting} />
              </div>
            </div>
          ))}
          <div className={`${card} flex flex-col gap-3`} data-ride="log">
            <DiceResult dense isCurrentUser roll={roll(hit1.purpose, hit1.expression, [{ sides: 8, results: [6] }, { sides: 6, results: [3] }, { sides: 4, results: [2] }], 4, 15)} />
            <DiceResult dense isCurrentUser roll={roll(hit2.purpose, hit2.expression, [{ sides: 6, results: [5] }, { sides: 4, results: [2] }], 4, 11)} />
            <DiceResult dense isCurrentUser roll={roll(hit3.purpose, hit3.expression, [{ sides: 8, results: [7] }, { sides: 4, results: [3] }], 4, 14)} />
          </div>
        </div>
      </div>
    </main>
    </WebSocketContext.Provider>
  );
}
