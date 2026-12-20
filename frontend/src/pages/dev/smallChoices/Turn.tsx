// Added for Mistwarden on 2026-12-20.
// ============================================
// The sheet's Actions section in a fight (the real AttacksList with its turn card, as /dev/act seeds it), with the four state
// pills of StandardActions (`before`) or one of two other ways to show what the turn still has (`a`, `b`). The variants sit in
// the real section: the pills are hidden by CSS and the variant is put in their place; the two lines of text that talk about
// "chips" are replaced, as the build would. Nothing here is in the app. Two slots are used (Action, Bonus action), 15 of 30 ft moved.
// ============================================

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CirclePlus, Footprints, Sword, type LucideIcon } from 'lucide-react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useGameStore } from '@/stores/gameStore';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { AUTOMATION_DEFAULTS } from '@/constants/automation';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import ElementIcon from '@/components/ui/ElementIcon';
import { cn } from '@/utils/cn';
import { MockNote } from '../targetPick/parts';

const q = new URLSearchParams(window.location.search);
const VARIANT = (['a', 'b'] as const).find((v) => v === q.get('v')) ?? 'before';

const mutate = (patch: Record<string, unknown>) => {
  useGameStore.setState((s) => ({ combat: { ...s.combat, combatants: s.combat.combatants.map((c) => (c.tokenId === 'brann' ? { ...c, economy: { ...c.economy!, ...patch } } : c)) } }));
  return Promise.resolve({ ok: true as const });
};
const FAKE_SOCKET = {
  socket: { setEconomy: ({ patch }: { patch: Record<string, unknown> }) => mutate(patch), takeStandardAction: async () => ({ ok: true }), startContest: async () => ({ ok: true }), emitEffectEnd: () => {}, fireReady: async () => ({ ok: true }) },
} as unknown as React.ContextType<typeof WebSocketContext>;

const token = (id: string, name: string, extra: Partial<Token>): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const TOKENS = [
  token('brann', 'Brann', { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, characterId: 'char-brann', controlledBy: 'u1' }),
  token('fanatic', 'Cult Fanatic', { type: TokenType.NPC, disposition: TokenDisposition.HOSTILE }),
];
const SHEET = {
  level: 5, proficiencyBonus: 3, speed: 30,
  stats: { strength: { score: 16 }, dexterity: { score: 12 } },
  skills: { athletics: { proficient: true } },
  attacks: [{ name: 'Longsword', attackBonus: 5, range: 5, damageRoll: '1d8+3', damageType: 'slashing' }],
} as unknown as FifthEditionCharacterData;
const EFFECTS = [
  { id: 'fx-dodge', remainingRounds: 1, pending: false, concentration: false, canEnd: true, canAccept: false, targetCharacterId: 'char-brann',
    effect: { name: 'Dodging', source: { kind: 'feature', name: 'Dodging' }, modifiers: [], duration: { until: 'manual' } } } as unknown as EffectView,
];

// ── The symbols: the app has Robin's for Reaction (ElementIcon) and Movement (Footprints, Speed); none for Action or Bonus action ──
type Slot = 'action' | 'bonus' | 'reaction';
const WORD: Record<Slot, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction' };
/** Four columns in a 294 px phone card hold no "Bonus action" or "Movement" (one line each): a narrow card says Bonus and Move, as the Spells tab's cost chips say Bonus. */
const Words = ({ long, short }: { long: string; short: string }) => (<><span className="@max-[24rem]:hidden">{long}</span><span className="@min-[24rem]:hidden">{short}</span></>);
const STAND_IN: Partial<Record<Slot, LucideIcon>> = { action: Sword, bonus: CirclePlus };
function Symbol({ slot, size }: { slot: Slot | 'move'; size: number }) {
  if (slot === 'reaction') return <ElementIcon name="reaction" size={size} />;
  if (slot === 'move') return <Footprints size={size} strokeWidth={1.6} aria-hidden="true" />;
  const Icon = STAND_IN[slot]!;
  return <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
}

interface Eco { action: boolean; bonus: boolean; reaction: boolean; movementFt: number; budgetFt?: number | null }

/** The movement figure: moved of the budget, the share as a bar. */
function useMove(e: Eco) {
  const budget = e.budgetFt ?? null;
  return { text: budget === null ? `Moved ${e.movementFt} ft` : `${e.movementFt} / ${budget} ft`, share: budget ? Math.min(1, e.movementFt / budget) : null };
}
const Bar = ({ share, className }: { share: number; className?: string }) => (
  <span aria-hidden="true" className={cn('block h-1 overflow-hidden rounded-full bg-ink/12', className)}><span className="block h-full rounded-full bg-brand" style={{ width: `${share * 100}%` }} /></span>
);

/** A: four equal fields in one row, no frames: symbol, word, state under it. Used = muted ink and the word, never colour alone. */
function FieldsA({ e }: { e: Eco }) {
  const move = useMove(e);
  const field = (slot: Slot) => {
    const spent = e[slot];
    return (
      <button key={slot} type="button" aria-pressed={spent} aria-label={`${WORD[slot]} ${spent ? 'used' : 'ready'}. Mark it ${spent ? 'ready' : 'used'}`}
        onClick={() => void FAKE_SOCKET!.socket.setEconomy({ tokenId: 'brann', patch: { [slot]: !spent } } as never)}
        className="flex min-h-11 min-w-0 flex-col items-center gap-1 rounded-xl px-0.5 py-2 transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        <span className={spent ? 'text-ink-muted' : 'text-brand-ink'}><Symbol slot={slot} size={24} /></span>
        <span className={cn('whitespace-nowrap text-sm leading-5 font-semibold', spent ? 'text-ink-muted' : 'text-ink')}>{slot === 'bonus' ? <Words long="Bonus action" short="Bonus" /> : WORD[slot]}</span>
        <span className="text-sm leading-5 text-ink-muted">{spent ? 'Used' : 'Ready'}</span>
      </button>
    );
  };
  return (
    <div role="group" aria-label="This turn" className="@container grid grid-cols-4 gap-1">
      {(['action', 'bonus', 'reaction'] as const).map(field)}
      <div className="flex min-h-11 min-w-0 flex-col items-center gap-1 px-0.5 py-2">
        <span className="text-ink-muted"><Symbol slot="move" size={24} /></span>
        <span className="whitespace-nowrap text-sm leading-5 font-semibold text-ink"><Words long="Movement" short="Move" /></span>
        <span className="whitespace-nowrap text-sm leading-5 text-ink-muted">{move.text}</span>
        {move.share !== null && <Bar share={move.share} className="mt-1 w-4/5" />}
      </div>
    </div>
  );
}

/** B: two by two, the symbol (24 px, no ring: the rows below keep the rings) with word and state beside it. The words never shorten; 360 px keeps two columns as the pills did. */
function FieldsB({ e }: { e: Eco }) {
  const move = useMove(e);
  const symbol = (slot: Slot | 'move', cls: string) => <span className={cn('mt-2 shrink-0', cls)}><Symbol slot={slot} size={24} /></span>;
  // 12 px of ink from the word to its state line, as a row's second line (title 16/20, second line 14/20: 2 px more than the box gap of 4 gives).
  const text = (word: string, state: ReactNode, spent: boolean, bar?: ReactNode) => (
    <span className="flex min-w-0 flex-1 flex-col text-left">
      <span className={cn('whitespace-nowrap text-base leading-5 font-bold', spent ? 'text-ink-muted' : 'text-ink')}>{word}</span>
      <span className="mt-[0.1875rem] whitespace-nowrap text-sm leading-5 text-ink-muted">{state}</span>
      {bar}
    </span>
  );
  const field = (slot: Slot) => {
    const spent = e[slot];
    return (
      <button key={slot} type="button" aria-pressed={spent} aria-label={`${WORD[slot]} ${spent ? 'used' : 'ready'}. Mark it ${spent ? 'ready' : 'used'}`}
        onClick={() => void FAKE_SOCKET!.socket.setEconomy({ tokenId: 'brann', patch: { [slot]: !spent } } as never)}
        className="flex min-h-11 min-w-0 items-start gap-2 rounded-xl px-2 transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        {symbol(slot, spent ? 'text-ink-muted' : 'text-brand-ink')}
        {text(WORD[slot], spent ? 'Used' : 'Ready', spent)}
      </button>
    );
  };
  return (
    <div role="group" aria-label="This turn" className="grid grid-cols-2 gap-x-1 gap-y-3">
      {(['action', 'bonus', 'reaction'] as const).map(field)}
      <div className="flex min-h-11 min-w-0 items-start gap-2 px-2">
        {symbol('move', 'text-ink-muted')}
        {text('Movement', move.text, false, move.share !== null && <Bar share={move.share} className="mt-1" />)}
      </div>
    </div>
  );
}

function Variant({ v, children }: { v: 'a' | 'b'; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const group = root.current?.querySelector<HTMLElement>('[data-turn-actions]');
    if (!group) return;
    const el = document.createElement('div');
    group.insertBefore(el, group.querySelector(':scope > .grid'));
    const note = group.querySelector('.group-note');
    if (note) note.textContent = 'What Brann still has this turn. Tap a field to mark it by hand.';
    const hint = group.querySelector('span.hint')?.firstChild;
    if (hint) hint.textContent = 'Use marks the action as used above. Tap a used field to undo it by hand.';
    setHost(el);
    return () => el.remove();
  }, []);
  const eco = useGameStore((s) => s.combat.combatants[0]?.economy) as Eco;
  return (
    <div ref={root} className="[&_[data-turn-actions]>.grid]:hidden">
      {children}
      {host && createPortal(v === 'a' ? <FieldsA e={eco} /> : <FieldsB e={eco} />, host)}
    </div>
  );
}

export default function Turn() {
  const queryClient = useQueryClient();
  useState(() => {
    useGameStore.setState({
      tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokensMapId: 'm1', effects: EFFECTS, selectedTokenId: 'fanatic', selectedTokenIds: ['fanatic'],
      combat: {
        active: true, round: 2, currentTokenId: 'brann',
        combatants: [{
          tokenId: 'brann', mapId: 'm1', name: 'Brann', imageUrl: '', initiative: 15, hp: null, type: 'player', disposition: 'friendly', characterId: 'char-brann',
          economy: { action: true, bonus: true, reaction: false, movementFt: 15, budgetFt: 30 },
        }],
      },
    });
    queryClient.setQueryData(turnSheetKey('char-brann'), SHEET);
    return null;
  });
  const sheet = (
    <div className={`rounded-xl border border-ink/12 bg-surface p-4 ${SHEET_COLUMN}`} data-pic="sheet">
      <AttacksList attacks={SHEET.attacks ?? []} turn={{ data: SHEET, characterId: 'char-brann', target: { tokenId: 'fanatic', name: 'Cult Fanatic' } }} />
    </div>
  );
  return (
    <WebSocketContext.Provider value={FAKE_SOCKET}>
      <CampaignContext.Provider value={{ campaign: { id: 'dev', automation: AUTOMATION_DEFAULTS }, userRole: 'GM' } as unknown as React.ContextType<typeof CampaignContext>}>
        <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
          <div className="mx-auto flex flex-col gap-3" style={{ width: '100%', maxWidth: q.get('w') ? `${q.get('w')}px` : '34rem' }}>
            <MockNote>Turn state, variant <b>{VARIANT}</b>: Action and Bonus action used, 15 of 30 ft moved. Action and Bonus action have no symbol in the app: stand-ins (sword, circle with a plus).</MockNote>
            {VARIANT === 'before' ? sheet : <Variant v={VARIANT}>{sheet}</Variant>}
          </div>
        </main>
      </CampaignContext.Provider>
    </WebSocketContext.Provider>
  );
}
