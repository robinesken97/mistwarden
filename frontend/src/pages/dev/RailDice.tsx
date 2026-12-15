// Added for Mistwarden on 2026-12-15.
// ============================================
// The right rail's Dice panel with sample data, in the rail's real widths, for ui-check and the before/after shots:
// a dev-only route (/dev/rail-dice, App.tsx, never in a production build). The panel is the real DiceRoller, so its socket,
// its history and its saved rolls are stood in for here: a fake socket that plays the sample rolls to it, and the api's
// two reads answered locally. ?s= picks the state (see STATES); ?more opens More options (the compact layout's and the
// wide one's folded part); ?act= plays what a person would do: macros (the Saved rolls dialog), edit (its first row in
// edit), secretpop (my own live secret roll: the Secret Roll dialog), error, cooldown (a roll the server refuses),
// hidden (the eye turned off over a log of secret rolls). ?flow lays the panel out at its full height with no scroll
// area, so every roll can be shot and measured. From 1024 px the panel is drawn as DesktopTable draws it (384 px, 448 from 1280, under its
// tall header, whose slot takes Secret and Clear); below that as its dock: the same header, a phone's full height less the
// tab row, a tablet's 40 % (?tall: 60 %). ?roller=a|b draws the controls' two looks under review, ?saved=N N saved rolls.
// Names are SRD 5.1 or invented.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import { Dices } from 'lucide-react';
import { CampaignRole, CampaignStatus, type Campaign, type DiceMacro, type DiceRolledEvent } from '@/types';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY } from '@/constants/layout';
import { PanelHeader } from '@/components/ui';
import { WIDE_TAB_LOOKS, wideTabSubtitle } from '@/components/campaign/sessionTabs';
import DiceRoller from '@/components/campaign/DiceRoller';
import CustomRollFooter from '@/components/campaign/CustomRollFooter';
import api from '@/services/api';
import { rollDice as rollExpression } from '@/utils/dice-parser';
import { cn } from '@/utils/cn';

const ME = { id: 'u-me', displayName: 'Robin' };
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

const LONG_NAME = 'Lord Alistair Bartholomew Featherstonehaugh-Cholmondeley the Third';

/** Oldest first; the fake socket plays them in this order. */
const ROLLS: DiceRolledEvent[] = [
  sample('r1', ODO, 41, '1d20+3', [{ sides: 20, results: [17] }], 3, 20, { characterName: 'Odo', kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  sample('r2', ILSE, 33, '2d20kh1+5', [{ sides: 20, results: [14, 9], kept: [14], notation: '2d20kh1' }], 5, 19, { characterName: 'Ilse', kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Advantage)' }),
  sample('r3', ILSE, 33, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Ilse', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }),
  sample('r4', ODO, 27, '1d20+4', [{ sides: 20, results: [6] }], 4, 10, { characterName: LONG_NAME, kind: 'attack', label: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms', purpose: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms Attack' }),
  sample('r5', DM, 22, '1d20+6', [{ sides: 20, results: [11] }], 6, 17, { characterName: 'Bandit Captain', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Save', secret: true }),
  sample('r6', ME, 15, '1d20+7', [{ sides: 20, results: [20] }], 7, 27, { characterName: 'Brann', kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }),
  sample('r7', ME, 15, '2d8+4+1d6', [{ sides: 8, results: [6, 7] }, { sides: 6, results: [3] }], 4, 20, { characterName: 'Brann', kind: 'damage', label: "Longbow (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)", purpose: "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)" }),
  sample('r8', ME, 9, '1d20+2', [{ sides: 20, results: [1] }], 2, 3, { characterName: 'Brann', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save (Disadvantage: Poisoned)' }),
  sample('r9', ME, 6, '4d6kh3', [{ sides: 6, results: [4, 2, 6, 5], kept: [4, 6, 5], notation: '4d6kh3' }], null, 15),
  sample('r10', ILSE, 4, '2d8+3+4', [{ sides: 8, results: [5, 6] }], 7, 18, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4)', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)' }),
  sample('r11', ME, 3, '1d20+3', [{ sides: 20, results: [12] }], 3, 15, { characterName: 'Brann', kind: 'initiative', label: 'Brann', purpose: 'Brann Initiative' }),
  sample('r12', ME, 1, '1d20+0', [], 0, 0, { characterName: 'Brann', kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)' }),
  sample('r13', ME, 0.1, '2d20kl1+5', [{ sides: 20, results: [15, 8], kept: [8], notation: '2d20kl1' }], 5, 13, { characterName: 'Brann', kind: 'check', label: 'Stealth', purpose: 'Stealth Check (Disadvantage: Armor)' }),
];
// A free secret roll of my own.
const MY_SECRET = sample('r14', ME, 0.05, '1d100', [{ sides: 100, results: [64] }], null, 64, { secret: true });

const MACROS: DiceMacro[] = [
  ['Longsword', '1d20+5'], ['Sneak Attack', '3d6'], ['Fireball (8d6, DC 15)', '8d6'], ['Hit Die', '1d10+2'], ['Stat roll', '4d6kh3'],
  ['The Sword of Unreasonably Long Names', '1d20+4'],
].map(([name, expression], i) => ({ id: `m${i}`, userId: ME.id, campaignId: 'c', name, expression, characterName: null, purpose: null, createdAt: '', updatedAt: '' }));

/** ?saved=N: the first N, repeated with a number. */
const savedRolls = (n: number): DiceMacro[] => Array.from({ length: n }, (_, i) => {
  const round = Math.floor(i / MACROS.length);
  return { ...MACROS[i % MACROS.length], id: `s${i}`, name: `${MACROS[i % MACROS.length].name}${round ? ` ${round + 1}` : ''}` };
});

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
      for (const roll of rolls) {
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
  const saved = params.get('saved');
  const state = useMemo(() => {
    const base = STATES[name] ?? STATES.busy;
    return saved === null ? base : { ...base, macros: savedRolls(Number(saved)) };
  }, [name, saved]);
  const roller = params.get('roller');
  const look = roller === 'a' || roller === 'b' ? roller : undefined;
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);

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
    useTableChrome.setState({ panelHeader: slot ? { tab: 'dice', el: slot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [slot]);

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
    // ?flow: the log's scroller must not scroll (its content is the -mb-3 wrapper 12 px past its box, which the panel scrolled to the end).
    <div className={flow ? 'relative [&_.overflow-y-auto]:overflow-visible' : 'relative min-h-0 flex-1'}>
      <div className={cn(compact ? 'finger-controls px-4 py-2' : 'p-4', !flow && 'absolute inset-0 overflow-clip')}>
        {name === 'footer' ? (
          // The pickers' footer runs the full width of its sheet or panel, so it bleeds out of this stage's padding.
          <div className="-mx-4 flex h-full flex-col justify-end">
            <CustomRollFooter onRoll={() => undefined} />
          </div>
        ) : <DiceRoller look={look} />}
      </div>
    </div>
  );

  return (
    <AuthContext.Provider value={{ user } as never}>
      <CampaignContext.Provider value={{ campaign, userRole: state.role } as never}>
        <WebSocketContext.Provider value={{ socket, status: 'connected', reconnectCount: 0, joinedEpoch: 1 } as never}>
          <LayoutProvider compact={compact}>
            <main className="min-h-page bg-canvas text-ink" data-rail-dice={name}>
              <section
                aria-label={label}
                // The dock of a phone or a tablet (DesktopTable dockStyle, less its 57 or 53 px tab row), or the wide layout's panel.
                style={compact && !flow ? { height: phone ? 'calc(100dvh - 57px)' : `calc(${params.has('tall') ? 60 : 40}dvh - 53px)` } : undefined}
                className={cn('flex flex-col', compact ? 'bg-surface' : 'w-96 border-r border-brand/20 bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))] xl:w-112', !compact && !flow && 'h-dvh')}
              >
                <PanelHeader
                  className="border-b border-ink/10"
                  icon={Dices}
                  title={label}
                  subtitle={wideTabSubtitle('dice', state.role === 'GM')}
                  actions={<div ref={setSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />}
                />
                {panel}
              </section>
            </main>
          </LayoutProvider>
        </WebSocketContext.Provider>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}
