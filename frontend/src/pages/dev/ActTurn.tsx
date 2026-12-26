// Added for Mistwarden on 2026-12-14 (p07 act).
// ============================================
// The parts of the approved act mock with sample data, for ui-check at the
// five widths: a dev-only route (/dev/act, App.tsx, never in a production
// build). The sheet's Actions section in a fight (the turn card: Bonus
// action used, Dodge active), the Grapple contest before and after the
// target's roll, the opportunity attack card, and the Rules tab's
// Automation with the Time to react row. ?choice=a | b: the draft of a reaction card with several reactions (ReactionChoice.tsx).
// ?cards, ?cards=<state>: the table's cards alone (TableCardsSample.tsx). Names are SRD 5.1 or invented.
// ============================================

import { api } from '@/services/api';
import { useState } from 'react';
import type React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { Contest, ReactionOffer } from '@/types/economy';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useGameStore } from '@/stores/gameStore';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import ReactionChoice from './ReactionChoice';
import TableCardsSample from './TableCardsSample';
import { ContestCard, ReactionCard } from '@/components/campaign/TurnPrompts';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { AutomationGroups, AutomationPresetControl } from '@/components/campaign/AutomationTiles';
import { SettingsCard } from '@/components/ui/SettingsBlocks';
import { AUTOMATION_DEFAULTS } from '@/constants/automation';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { CampaignContext } from '@/contexts/CampaignContext';

const ok = async () => ({ ok: true as const });
/** A socket that answers yes and sends nothing, so the cards show what a connected table has. */
const FAKE_SOCKET = {
  socket: { setEconomy: ok, takeStandardAction: ok, startContest: ok, rollContest: ok, resolveReaction: ok, emitEffectEnd: () => {}, rollDice: ok, askThrow: async () => ({ ok: true, expression: '1d20+3' }), rollStealth: ok, on: () => {}, off: () => {} },
} as unknown as React.ContextType<typeof WebSocketContext>;

const token = (id: string, name: string, extra: Partial<Token>): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const TOKENS = [
  token('brann', 'Brann', { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, characterId: 'char-brann', controlledBy: 'u1' }),
  token('fanatic', 'Cult Fanatic', {
    type: TokenType.NPC, disposition: TokenDisposition.HOSTILE,
    statBlock: { abilities: { str: 12, dex: 14, con: 12, int: 10, wis: 13, cha: 14 } } as Token['statBlock'],
  }),
];

const SHEET = {
  level: 5, proficiencyBonus: 3, speed: 30,
  stats: { strength: { score: 16 }, dexterity: { score: 12 } },
  skills: { athletics: { proficient: true } },
  // ?flat: a fixed damage too (Unarmed Strike), ?flat=plain: with its type's symbol left out of the second line, the picture to choose with.
  attacks: [{ name: 'Longsword', attackBonus: 5, range: 5, damageRoll: '1d8+3', damageType: 'slashing' }, ...(new URLSearchParams(window.location.search).has('two') ? [{ name: 'Dagger', attackBonus: 5, range: 5, damageRoll: '1d4+3', damageType: 'piercing' }] : []), ...(new URLSearchParams(window.location.search).has('flat') ? [{ name: 'Unarmed Strike', attackBonus: 5, range: 5, damageRoll: '5', damageType: 'bludgeoning' }] : [])],
} as unknown as FifthEditionCharacterData;

const effect = (id: string, name: string, extra: Partial<EffectView>): EffectView => ({
  id, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'feature', name }, modifiers: [], duration: { until: 'manual' } }, ...extra,
}) as EffectView;

const EFFECTS = [
  effect('fx-dodge', 'Dodging', { targetCharacterId: 'char-brann', remainingRounds: 1 }),
  effect('fx-grapple', 'Grappled', { targetTokenId: 'fanatic' }),
];

const BEFORE: Contest = {
  id: 'c1', kind: 'grapple', shove: null, mapId: 'm1', result: null,
  attacker: { tokenId: 'brann', name: 'Brann', skill: 'athletics', total: 17 },
  target: { tokenId: 'fanatic', name: 'Cult Fanatic', skill: null, total: null },
};
const AFTER: Contest = {
  ...BEFORE, id: 'c2',
  target: { ...BEFORE.target, skill: 'acrobatics', total: 9 },
  result: { winner: 'attacker', effect: 'applied', text: 'Brann grapples Cult Fanatic.' },
};
const OFFER: ReactionOffer = {
  id: 'r1', kind: 'opportunityAttack', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann',
  triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: 'Cult Fanatic leaves your reach.', mode: 'auto', expiresAt: null,
};
/** ?event: a combat event hits the reactor, one reaction to take. */
const HIT_OFFER: ReactionOffer = {
  ...OFFER, id: 'r2', kind: 'event', eventId: 'ev-1', text: "Cult Fanatic's attack hits you.", options: [{ key: 'shield', name: 'Shield', slotLevels: [1, 2] }],
};

const CHOICE = new URLSearchParams(window.location.search).get('choice');
const CARDS = new URLSearchParams(window.location.search).get('cards');
// With real dice a card reads its character's sheet for the bonus; here there is no server to read it from.
const serverCharacter = api.getCharacter.bind(api);
if (CARDS !== null) api.getCharacter = async (id: string) => (id === 'char-brann' ? { character: { id, data: SHEET } as never } : serverCharacter(id));

const card = 'rounded-xl border border-ink/12 bg-surface p-4';

export default function ActTurn() {
  const queryClient = useQueryClient();
  // Seeded once, before the first render: the cards read the store and the sheet query.
  useState(() => {
    useGameStore.setState({
      tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokensMapId: 'm1', effects: EFFECTS, selectedTokenId: 'fanatic', selectedTokenIds: ['fanatic'],
      combat: {
        active: true, round: 2, currentTokenId: 'brann',
        combatants: [{
          tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 15, hp: null, type: 'player', disposition: 'friendly', characterId: 'char-brann',
          economy: { action: false, bonus: true, reaction: false, movementFt: 10, budgetFt: 30 },
        }],
      },
    });
    queryClient.setQueryData(turnSheetKey('char-brann'), SHEET);
    return null;
  });
  const [automation, setAutomation] = useState({ ...AUTOMATION_DEFAULTS, ...(new URLSearchParams(window.location.search).has('off') && { movement: 'manual' as const }) });
  return (
    <WebSocketContext.Provider value={FAKE_SOCKET}>
      {/* The turn card reads the tiles below: Movement By hand takes its feet away. */}
      <CampaignContext.Provider value={{ campaign: { id: 'dev', automation }, userRole: 'GM' } as unknown as React.ContextType<typeof CampaignContext>}>
      <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
        <h1 className="mb-4 text-xl font-semibold">Act (dev): turn card, contest, reaction, automation</h1>
        {CARDS !== null ? <TableCardsSample only={CARDS} /> : <div className="grid items-start gap-6 min-[820px]:grid-cols-2 min-[1440px]:grid-cols-3">
          {/* The sheet's column (SHEET_COLUMN) */}
          <div className={`${card} ${SHEET_COLUMN}`} data-act="turn">
            {new URLSearchParams(window.location.search).get('flat') === 'plain' && <style>{'[data-act="turn"] [data-attack-entry]:last-of-type .text-ink-secondary svg { display: none; }'}</style>}
            <AttacksList attacks={SHEET.attacks ?? []} turn={{ data: SHEET, characterId: 'char-brann', target: { tokenId: 'fanatic', name: 'Cult Fanatic' } }} />
          </div>
          <div className="flex flex-col gap-6">
            <div data-act="contest-before"><ContestCard contest={BEFORE} isGm userId="gm" onDone={() => {}} /></div>
            <div data-act="contest-after"><ContestCard contest={AFTER} isGm userId="gm" onDone={() => {}} /></div>
            {(CHOICE === 'a' || CHOICE === 'b') && <div data-act="reaction-choice"><ReactionChoice variant={CHOICE} /></div>}
            <div data-act="reaction"><ReactionCard offer={new URLSearchParams(window.location.search).has('event') ? HIT_OFFER : OFFER} isGm={false} /></div>
          </div>
          <div data-act="automation" className="min-[820px]:col-span-2 min-[1440px]:col-span-1">
            <SettingsCard title="Automation" note="What the table does for you, and what stays with the players and the DM. A number can always be typed over, for real dice.">
              <AutomationPresetControl values={automation} onPick={setAutomation} />
              <AutomationGroups values={automation} onChange={setAutomation} />
            </SettingsCard>
          </div>
        </div>}
      </main>
      </CampaignContext.Provider>
    </WebSocketContext.Provider>
  );
}
