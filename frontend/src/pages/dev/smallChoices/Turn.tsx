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

/**
 * One optical size: every symbol's INK is 21.6 px high (a Lucide drawing with its 1.6 stroke, the footprints 24 px, Reaction's own 24 px glyph at 22).
 * The Lucide ones are cropped to their ink by the viewBox, so the box IS the ink: a diagonal sword drawn at 24 px reads smaller than a ring, so it is
 * drawn 10 % larger; the ring is not. Ink boxes measured from the drawings' own geometry (getBBox + half the stroke), 21.6 px = the ring at 24 px.
 */
const INK_H = 21.6;
const CROP: Record<'sword' | 'plus' | 'feet', { box: [number, number, number, number]; icon: LucideIcon }> = {
  sword: { box: [2.2, 2.2, 19.6, 19.6], icon: Sword },
  plus: { box: [1.2, 1.2, 21.6, 21.6], icon: CirclePlus },
  feet: { box: [2.2, 1.2, 19.6, 21.6], icon: Footprints },
};
function Cropped({ k }: { k: keyof typeof CROP }) {
  const { box: [x, y, w, h], icon: Icon } = CROP[k];
  const scale = INK_H / h;
  return <Icon viewBox={`${x} ${y} ${w} ${h}`} width={w * scale} height={INK_H} strokeWidth={1.6 / scale} aria-hidden="true" className="shrink-0" />;
}
/** Reaction's glyph at 24 px has its ink 4.29 px in from the box's left edge and 22 px high: moved left (-ml-[4.29px]) so its ink, not its box, is the edge. */
/** The symbol's frame: 22 px wide (the widest ink 21.6), 24 high, the ink flush left (B: on the head's left line) or centred (A). */
function Symbol({ slot, flush }: { slot: Slot | 'move'; flush?: boolean }) {
  const glyph = slot === 'reaction' ? <ElementIcon name="reaction" size={24} className={flush ? '-ml-[4.29px]' : undefined} /> : slot === 'move' ? <Cropped k="feet" /> : slot === 'action' ? <Cropped k="sword" /> : <Cropped k="plus" />;
  return <span aria-hidden="true" className={cn('flex h-6 w-[22px] shrink-0 items-center overflow-visible', flush ? 'justify-start' : 'justify-center')}>{glyph}</span>;
}

interface Eco { action: boolean; bonus: boolean; reaction: boolean; movementFt: number; budgetFt?: number | null }

/** The movement figure: moved of the budget, the share as a bar. */
function useMove(e: Eco) {
  const budget = e.budgetFt ?? null;
  return { text: budget === null ? `Moved ${e.movementFt} ft` : `${e.movementFt} / ${budget} ft`, share: budget ? Math.min(1, e.movementFt / budget) : null, spent: budget !== null && e.movementFt >= budget };
}
const Bar = ({ share, className }: { share: number; className?: string }) => (
  <span aria-hidden="true" className={cn('block h-1 overflow-hidden rounded-full bg-ink/12', className)}><span className="block h-full rounded-full bg-brand" style={{ width: `${share * 100}%` }} /></span>
);
/**
 * Ready against Used: symbol (accent against muted AND 40 % fainter), word (full ink bold against muted regular), state (secondary ink against muted).
 * Muted ink stays at its 6.3:1 floor, so the gap is made by weight and the symbol, never by a darker grey; the word "Used" says it too, colour is never alone.
 */
const tone = (spent: boolean) => spent
  ? { symbol: 'text-ink-muted opacity-60', word: 'font-normal text-ink-muted', state: 'text-ink-muted' }
  : { symbol: 'text-brand-ink', word: 'font-bold text-ink', state: 'text-ink-secondary' };
// A's state line keeps its own colours (Ready in secondary ink); B's is the row text's muted second line, so there Ready and Used differ by symbol and word.
/** Tappable: a visible hover fill and a stronger pressed fill (an iPad has no hover), the focus ring as the app's buttons. */
const TAP = 'transition-colors duration-200 hover:bg-fill active:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const toggle = (slot: Slot) => void FAKE_SOCKET!.socket.setEconomy({ tokenId: 'brann', patch: { [slot]: !useGameStore.getState().combat.combatants[0]?.economy?.[slot] } } as never);

/** A: four equal fields in one row, no frames, all the same height (the movement's bar stands inside it): symbol, word, state under it. */
function FieldsA({ e }: { e: Eco }) {
  const move = useMove(e);
  const m = tone(move.spent);
  const field = (slot: Slot) => {
    const spent = e[slot];
    const t = tone(spent);
    return (
      <button key={slot} type="button" aria-pressed={spent} aria-label={`${WORD[slot]} ${spent ? 'used' : 'ready'}. Mark it ${spent ? 'ready' : 'used'}`} onClick={() => toggle(slot)}
        className={cn('flex h-[6.25rem] min-w-0 flex-col items-center gap-1 rounded-xl px-0.5 py-2', TAP)}>
        <span className={t.symbol}><Symbol slot={slot} /></span>
        <span className={cn('whitespace-nowrap text-sm leading-5', t.word)}>{slot === 'bonus' ? <Words long="Bonus action" short="Bonus" /> : WORD[slot]}</span>
        <span className={cn('text-sm leading-5', t.state)}>{spent ? 'Used' : 'Ready'}</span>
      </button>
    );
  };
  return (
    // A narrow card lets the row reach 8 px past the card's text lines (the hover fill may, as a clickable row's does), so "Reaction" keeps 6 px or more to the pressed fill.
    <div className="@container">
    <div role="group" aria-label="This turn" className="grid grid-cols-4 gap-1 @max-[24rem]:-mx-2">
      {(['action', 'bonus', 'reaction'] as const).map(field)}
      <div className="relative flex h-[6.25rem] min-w-0 flex-col items-center gap-1 px-0.5 py-2">
        <span className={m.symbol}><Symbol slot="move" /></span>
        <span className={cn('whitespace-nowrap text-sm leading-5', m.word)}><Words long="Movement" short="Move" /></span>
        <span className={cn('whitespace-nowrap text-sm leading-5', m.state)}>{move.text}</span>
        {move.share !== null && <Bar share={move.share} className="absolute inset-x-[10%] bottom-2" />}
      </div>
    </div>
    </div>
  );
}

/**
 * B: two by two, the symbol (no ring: the rows below keep the rings) with word and state beside it. The fields reach 8 px past the head's left line
 * (negative margin), so the hover fill overhangs and the symbols' INK stands ON the line. The text block is the app's own row text (row-text, row-title,
 * row-line: cap-trimmed, 12 px of ink between word and state), the symbol is centred on it; the bar stands 12 px of ink under the state, in the text column; the group's last 12 px of padding take the place of the 12 px before the list's hairline (-mb-3).
 * Field to field: 12 px of fill padding each, so 24 px of ink (row to row). Words never shorten; 360 px keeps two columns as the pills did.
 */
function FieldsB({ e }: { e: Eco }) {
  const move = useMove(e);
  const m = tone(move.spent);
  const frame = (slot: Slot | 'move', t: ReturnType<typeof tone>, word: string, state: ReactNode, bar?: ReactNode, tap?: Slot) => {
    const inner = (
      <>
        <span className={cn('self-center', t.symbol)}><Symbol slot={slot} flush /></span>
        <span className="row-text min-w-0 text-left">
          <span className={cn('row-title whitespace-nowrap text-base', t.word)}>{word}</span>
          <span className="row-line whitespace-nowrap text-sm">{state}</span>
        </span>
        {bar}
      </>
    );
    const cls = 'grid min-w-0 grid-cols-[22px_1fr] content-start items-center gap-x-2 rounded-xl px-2 py-3 text-left';
    return tap ? (
      <button key={slot} type="button" aria-pressed={e[tap]} aria-label={`${WORD[tap]} ${e[tap] ? 'used' : 'ready'}. Mark it ${e[tap] ? 'ready' : 'used'}`} onClick={() => toggle(tap)} className={cn(cls, TAP)}>{inner}</button>
    ) : <div key={slot} className={cls}>{inner}</div>;
  };
  return (
    <div role="group" aria-label="This turn" className="-mx-2 -mb-3 grid grid-cols-2 items-start gap-x-1">
      {(['action', 'bonus', 'reaction'] as const).map((slot) => frame(slot, tone(e[slot]), WORD[slot], e[slot] ? 'Used' : 'Ready', undefined, slot))}
      {frame('move', m, 'Movement', move.text, move.share !== null && <Bar share={move.share} className="col-start-2 mt-3" />)}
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
            <MockNote>Turn state, variant <b>{VARIANT}</b>: Action and Bonus action used, 15 of 30 ft moved. Stand-ins: the sword (Action) and the circle with a plus (Bonus action) are placeholders, the app has no symbol for them.</MockNote>
            {VARIANT === 'before' ? sheet : <Variant v={VARIANT}>{sheet}</Variant>}
          </div>
        </main>
      </CampaignContext.Provider>
    </WebSocketContext.Provider>
  );
}
