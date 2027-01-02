// Added for Mistwarden on 2026-12-23.
/**
 * The new character sheet: the shared head (components/sheet-head), four tabs and their bodies. It takes the old view's
 * props. The table mounts it in its panel (SheetHost), the play page in its frame, `wide` from 1000 px (SheetFrame).
 */

import { cloneElement, isValidElement, useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FC, type HTMLAttributes, type MouseEvent, type ReactNode, type RefObject, type UIEvent } from 'react';
import { useAfterPaint } from '@/hooks/useAfterPaint';
import { ArrowBigUp, CircleCheckBig, Footprints, Pencil, Shield, Star, Sparkles, Backpack, BookOpen, TriangleAlert, UserRound, Zap, type LucideIcon, PawPrint } from 'lucide-react';
import { SheetCharacterContext } from '@/hooks/useHeldEntries';
import HeadAbilities from '@/components/sheet-head/HeadAbilities';
import HeadFacts from '@/components/sheet-head/HeadFacts';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import InkIcon from '@/components/sheet-head/InkIcon';
import HeadName from '@/components/sheet-head/HeadName';
import PortraitHead, { usePortrait } from '@/components/campaign/TokenPortrait';
import HeadShrunk from '@/components/sheet-head/HeadShrunk';
import HeadState from '@/components/sheet-head/HeadState';
import HeadTabs, { type HeadTab } from '@/components/sheet-head/HeadTabs';
import { INK } from '@/components/sheet-head/types';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import { holdEarlyPress } from '@/components/character-sheets/fifth-edition/components/justShown';
import { heldForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { applyRollMode, getModeLabels } from '@/utils/rollModes';
import ActionIcon from '@/components/ui/ActionIcon';
import { cn } from '@/utils/cn';
import type { HeadModel, HeadStat, RollSpec } from './model/head';
import FootStrips from './states/FootStrips';
import TargetBar from './target/TargetBar';
import FormSwitch from './states/FormSwitch';
import HeadDown from './states/HeadDown';
import HitPointPanel from './HitPointPanel';
import SheetMenu from './SheetMenu';
import SheetFrame, { KEEPS_LAYOUT } from './SheetFrame';
import { useSheetView } from './useSheetView';
import { useAskRoll } from './useAskRoll';
import { useGameStore } from '@/stores/gameStore';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalToast } from '@/components/character/useSheetActions';
import SheetWindows, { NotesContent, type SheetWindow } from './SheetWindows';
import EffectsTab from './tab-effects';
import InventoryTab from './tab-inventory';
import SheetTab from './tab-sheet';
import SpellsTab from './tab-spells';
import TurnLine from './TurnLine';
import type { SheetProps, SheetTabId, TabProps } from './types';
import type { Token } from '@/types';
import { useCollapse } from './useCollapse';
import { useSheetModel } from './useSheetModel';
import { rollTarget, useSheetRoll, type SheetRoll } from './useSheetRoll';

const TABS: Record<SheetTabId, FC<TabProps>> = { sheet: SheetTab, inventory: InventoryTab, spells: SpellsTab, effects: EffectsTab };
const TAB_ICON: Record<SheetTabId, LucideIcon> = { sheet: UserRound, inventory: Backpack, spells: BookOpen, effects: Sparkles };
const FACT_ICON: Record<Exclude<HeadStat['id'], 'climb'>, LucideIcon> = { ac: Shield, speed: Footprints, init: Zap, prof: CircleCheckBig };
const RING_TONE = { concentration: 'concentration', harms: 'harm', helps: 'plain', plain: 'plain' } as const;
/** As many state rings as fit beside the name; more are counted in a "+N". */
const RINGS_SHOWN = 3;
/** The wide band's left side: name and hit points in one row, the facts under them, beside them from 1440 px. */
// The name's grid gets a third track: the "..." stands right after the name and the type line has the whole column.
const BAND_LEFT = 'grid min-w-0 content-center grid-cols-[minmax(0,1fr)_12rem] items-center gap-x-6 gap-y-3 pr-6 min-[1440px]:grid-cols-[minmax(0,1fr)_10rem_18rem] min-[1440px]:gap-x-4 [&>*]:col-span-full [&>:first-child]:col-span-1 [&>:first-child]:col-start-1 [&>:first-child]:row-start-1 '
  + '[&_[data-head-name]]:grid-cols-[minmax(0,max-content)_auto_minmax(0,1fr)] [&_[data-head-name]>.parts-line]:col-span-full! [&_[data-head-slot]]:row-span-1!';
// A fact's mark (the pencil beside a changed AC) hangs outside its column: its room is added, the gaps then look equal.
const BAND_FACTS = '[&>[data-head-facts]]:mt-0 [&_[data-head-facts]>:has(.left-full)]:mr-2! min-[1440px]:col-span-1! min-[1440px]:col-start-3 min-[1440px]:row-start-1';

interface Props extends SheetProps {
  /** A dev page's sample tabs in place of the real ones. */
  content?: Partial<Record<SheetTabId, FC<TabProps>>>;
  /** The menu's "Open large"; without it there is no entry. */
  onOpenLarge?: () => void;
  /** The viewer's other characters, for the menu. */
  switchTo?: ReadonlyArray<{ name: string; run: () => void }>;
  /** After the menu, in the full head and the shrunk one: the panel's fold button. */
  end?: ReactNode;
  /** The panel's: the character's picture over the head (sheetPicture), `own` while a changed form's own page is shown, and whose ring it has. */
  portrait?: { src: string | undefined; own: string | undefined; token: Pick<Token, 'type' | 'disposition'>; gmView: boolean };
  /** The sheet's own page on a wide screen: one page over the full width, the head a band, each tab's groups side by side. */
  wide?: boolean;
}

/** What the banner puts over the name, px: it stands 68 px from the top instead of 12 (TokenPortrait `low`), 16 less on a phone. */
const BANNER_EXTRA = 56;

/** The sheet, with what it has of the library's DM only entries at hand (hooks/useHeldEntries.ts); a template (`printable` false) is no character and has none. */
export default function Sheet(props: Props) {
  return <SheetCharacterContext.Provider value={props.printable === false ? null : props.character.id}><SheetBody {...props} /></SheetCharacterContext.Provider>;
}

function SheetBody({ content, onOpenLarge, switchTo, end, wide = false, portrait, ...props }: Props) {
  // In a changed form, the own sheet shown instead: kept for that form only, so the next one opens on itself.
  const held = heldForm(props.character);
  const formKey = held ? held.effectId ?? held.creatureId : null;
  const [ownShownIn, setOwnShownIn] = useState<string | null>(null);
  const { core, head, tabs } = useSheetModel(props, !!formKey && ownShownIn === formKey);
  const [picture, pictureFailed] = usePortrait(wide ? undefined : formKey && ownShownIn === formKey ? portrait?.own : portrait?.src);
  const showPage = (own: boolean) => { setOwnShownIn(own ? formKey : null); setHpOpen(false); };
  const view = useSheetView(props.character.id);
  // Someone who only looks has no switch for it, whatever this browser stored.
  const realDice = !!view.realDice && !!props.onRoll;
  const column = !wide && (view.oneColumn ?? !!props.oneColumnByDefault);
  const sheetRoll = useSheetRoll({ ...props, realDice }, core);
  /** The opened row of each tab: kept here for a tab that is drawn anew somewhere else (a turned screen), drawn by the tab (TabBody). */
  const openRows = useRef<Partial<Record<SheetTabId, string | null>>>({});
  const [hpOpen, setHpOpen] = useState(false);
  // In a form, with the hit point panel open and while a death save is due (its button is in the whole head) the head stays whole.
  const pinned = !!core.held || hpOpen || !!props.live?.deathSave?.due;
  const headBox = useRef<HTMLDivElement>(null);
  const viewOnly = !props.onRoll && !props.live;
  /** Shows a tab, given by TabbedSheet, which alone knows the one shown. */
  const showTab = useRef<(tab: SheetTabId) => void>(() => undefined);
  const toggles = [
    ...(wide ? [] : [{ label: 'One column', checked: column, run: () => view.set({ oneColumn: !column }) }]),
    ...(props.onRoll ? [{ label: 'Roll real dice', checked: realDice, run: () => view.set({ realDice: !realDice }) }] : []),
  ];

  // Real dice: initiative is asked for and put on the tracker; where there is no place for it, it is said to the DM.
  const asked = useAskRoll();
  const showToast = useOptionalToast();
  const combatant = useGameStore((s) => s.combat.combatants.find((c) => c.characterId === props.character.id));
  const socket = useOptionalWebSocket()?.socket;
  const isGm = useOptionalCampaign()?.userRole === 'GM';
  const initiativeByHand = async (spec: NonNullable<HeadStat['roll']>) => {
    const inMode = applyRollMode(spec.expression, spec.purpose, spec.rollMode, props.character.gameSystem, spec.test);
    const rolled = await asked.typedRoll(inMode.expression, inMode.purpose, { title: 'Initiative', icon: Zap });
    if (!rolled) return;
    const at = combatant && { tokenId: combatant.tokenId, mapId: combatant.mapId };
    if (isGm && socket && at) socket.emitInitiativeSet({ ...at, value: rolled.total });
    else if (socket && at && combatant.initiative == null) socket.emitInitiativeRoll({ ...at, typed: rolled });
    else showToast?.(`Tell your DM: ${rolled.total}.`, 'info');
  };

  const [dialog, setDialog] = useState<SheetWindow | null>(null);
  // Someone who only looks finds Biography and Print there: no handler, no entry.
  const menu = <><SheetMenu props={props} core={core} onWindow={setDialog} onOpenLarge={onOpenLarge} switchTo={switchTo} toggles={toggles} />{end}</>;
  // A roll mode left on is seen, and ended, in the head.
  const { rollMode = 'normal', onRollModeChange } = props;
  const mode = onRollModeChange && rollMode !== 'normal' ? { label: getModeLabels(props.character.gameSystem)[rollMode], onEnd: () => onRollModeChange('normal') } : undefined;
  const headTabs = tabs.map((t) => ({ id: t.id, label: t.label, icon: TAB_ICON[t.id], tour: `sheet-tab-${t.id}`, ...(t.badge && { badge: Number(t.badge) }) }));
  const ac = head.facts.find((f) => f.id === 'ac')?.figure;
  // In a form the hit points that can be changed are the form's: where they are not pressable here, they say where.
  const hpHint = !core.held || (core.form && props.live) ? undefined
    : core.onOwnPage ? `Damage goes to ${core.held.name} first. Change hit points ${props.form ? 'there' : 'at the table'}.`
    : `Damage past 0 goes to ${core.data.characterName || props.character.name}, and the form ends.`;

  const showEffects = () => showTab.current('effects');
  // A press right after the hit point panel closes is its second tap, not a press on what moved up (justShown).
  const nameLines = (buttons?: ReactNode) => (
    <HeadName name={head.name} type={head.type} identity={head.identity} rings={<Rings head={head} onPick={showEffects} />} buttons={buttons} note={props.standInNote}
      {...((viewOnly || mode) && { pill: mode ?? 'View only' })} />
  );
  const fullHead = (
    <div ref={headBox} data-sheet-head="" tabIndex={-1} className={cn('px-4 outline-hidden', picture ? 'pt-4' : 'pt-[calc(0.75rem+var(--under-grip,0px))]', wide && 'grid grid-cols-[minmax(0,1fr)_27rem] px-6 pb-3')} onClickCapture={holdEarlyPress} onContextMenu={openMenu}>
      {/* The wide band: who and how well at the left, the abilities and the turn at the right. In the panel both are no boxes. */}
      <div className={wide ? BAND_LEFT : 'contents'}>
      {picture && portrait
        ? <PortraitHead low src={picture} name={head.name} token={portrait.token} gmView={portrait.gmView} onFail={pictureFailed} buttons={menu}>{nameLines()}</PortraitHead>
        : nameLines(menu)}
      <FormSwitch props={props} core={core} onPage={showPage} />
      <div className={wide ? 'col-start-2 row-start-1 col-span-1! self-center [&_[data-head-hp]]:mt-0' : 'contents'}>
      {head.hp && (
        <Hinted hint={hpHint}>
          <HeadHitPoints current={head.hp.current} max={head.hp.max} temp={head.hp.temp} word={head.hp.word} {...(props.live && !core.onOwnPage && { onPress: () => setHpOpen(!hpOpen), buttonProps: { 'aria-expanded': hpOpen, 'data-tour': 'sheet-hp' } })}
            {...(head.hp.note && { right: <span className={cn('text-sm text-ink-muted', INK)}>{head.hp.note}</span> })} />
        </Hinted>
      )}
      </div>
      {/* Under the dying block, whose hand row it takes the place of. */}
      <HeadDown props={props} core={core} roll={sheetRoll} hpOpen={hpOpen} />
      <HitPointPanel props={props} core={core} open={hpOpen} onMaximum={() => setDialog('maximum')} onClose={() => setHpOpen(false)} />
      <div className={wide ? BAND_FACTS : 'contents'}>
      <HeadFacts facts={head.facts.map((f) => {
        const Icon = f.id === 'climb' ? null : FACT_ICON[f.id];
        return {
          id: f.id, figure: f.figure, word: f.word, icon: Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : <ActionIcon name="climb" size={16} className="shrink-0" />,
          ...(f.note && { label: `${f.word} ${f.figure}, ${f.note}` }), ...((f.mark || f.faster) && { mark: <FactMarks {...f} /> }),
          ...(f.parts && { parts: f.parts }), ...(f.roll && { buttonProps: realDice ? { onClick: () => void initiativeByHand(f.roll!) } : initiative(sheetRoll, f.roll, props) }),
          // Armor Class and Speed open their window, as the hit points open theirs; a form's are its own.
          ...((f.id === 'ac' || f.id === 'speed') && props.live && !core.held && { buttonProps: { 'aria-haspopup': 'dialog' as const, onClick: () => setDialog(f.id === 'ac' ? 'armorClass' : 'speed') } }),
        };
      })} />
      </div>
      </div>
      <div className={wide ? 'min-w-0 self-center border-l border-hairline pl-6' : 'contents'}>
      <HeadAbilities flat={wide} quiet={!props.onRoll}
        abilities={head.abilities.map((a) => ({ ability: a.ability, modifier: a.modifier, score: a.score, dim: a.dim, ...(a.check && !realDice && { buttonProps: press(sheetRoll, a.check, props) }) }))}
        saves={head.saves.map(({ save, ...s }) => ({ ...s, ...(save && (realDice ? { still: true } : { buttonProps: press(sheetRoll, save, props) })) }))}
      />
      {head.turn && <TurnLine turn={head.turn} characterId={props.character.id} canAct={!!props.onRoll} />}
      </div>
    </div>
  );
  // One sticky foot for both: two of their own would lie on each other.
  const foot = <div className="sticky bottom-0 z-10 shrink-0 empty:hidden">
    <FootStrips props={props} core={core} roll={sheetRoll} />
    <TargetBar props={{ ...props, realDice }} core={core} />
    {/* The wide page: a tab's own buttons stack here, under the sheet's questions, instead of over them. */}
    {wide && <div data-tab-foot="" />}
  </div>;
  const bodyOf = (tabId: SheetTabId) => {
    const Body = content?.[tabId] ?? TABS[tabId];
    return (
      <TabBody body={Body} id={tabId} openRows={openRows} data={core.data} mods={core.mods} core={core} roll={sheetRoll} live={props.live} props={{ ...props, column, wide, realDice }} />
    );
  };

  return (
    <TabbedSheet tabs={tabs} headTabs={headTabs} bodies={Object.fromEntries(tabs.map((t) => [t.id, bodyOf(t.id)]))} wide={wide} column={column} pinned={pinned} down={!!core.down} pictured={!!picture}
      head={fullHead} headBox={headBox} foot={foot} showTab={showTab} accent={sheetAccentVariables(core.data.themeColor)} rootProps={sheetRoll.rootProps}
      shrunk={(onOpen, rings) => (
        <HeadShrunk name={head.name} {...(head.hp && { hp: head.hp })} {...(ac && { ac })} {...(head.turn && { turn: head.turn })} onOpen={onOpen} viewOnly={viewOnly} {...(mode && { mode })}
          end={rings ? <div className="flex items-center gap-2">{head.rings.filter((ring) => ring.tone === 'concentration').map((ring) => (
            <HeadState key={ring.key} label={ring.label} tone={RING_TONE[ring.tone]} onClick={showEffects}>{ring.state && <StateIcon name={ring.state.icon} size={18} />}</HeadState>
          ))}{menu}</div> : menu} />
      )}
      tail={column && <NotesContent props={props} core={core} title="Biography" />}>
      {sheetRoll.menu}
      {asked.dialog}
      <SheetWindows window={dialog} props={props} core={core} head={head} onClose={() => setDialog(null)} />
    </TabbedSheet>
  );
}

/** One tab with the row opened in it: a press on a row draws its tab, not the head and the other tabs. */
function TabBody({ body: Body, id, openRows, ...tab }: Omit<TabProps, 'openRow'> & { body: FC<TabProps>; id: SheetTabId; openRows: RefObject<Partial<Record<SheetTabId, string | null>>> }) {
  const [key, setKey] = useState(() => openRows.current[id] ?? null);
  useLayoutEffect(() => { openRows.current[id] = key; }, [openRows, id, key]);
  const toggle = useCallback((row: string) => setKey((open) => (open === row ? null : row)), []);
  return <Body {...tab} openRow={{ key, toggle }} />;
}

/**
 * The sheet's tabs, and how far each is scrolled: what a press on a tab changes. Everything in it is handed in drawn
 * already, so a press draws the tab bar and the tab it opens, not the head and every tab opened before.
 */
function TabbedSheet({ tabs, headTabs, bodies, wide, column, pinned, down, pictured, head, headBox, foot, showTab, accent, rootProps, shrunk, tail, children }: {
  tabs: ReadonlyArray<{ id: SheetTabId }>;
  headTabs: (HeadTab<SheetTabId> & { icon: LucideIcon })[];
  bodies: Partial<Record<SheetTabId, ReactNode>>;
  wide: boolean;
  column: boolean;
  /** The head stays whole. */
  pinned: boolean;
  down: boolean;
  /** A picture stands over the head. */
  pictured: boolean;
  head: ReactNode;
  headBox: RefObject<HTMLDivElement | null>;
  foot: ReactNode;
  showTab: RefObject<(tab: SheetTabId) => void>;
  accent: CSSProperties;
  rootProps: HTMLAttributes<HTMLDivElement>;
  /** The head's one line; `rings` with the concentration beside its menu (the wide page's). */
  shrunk: (onOpen: () => void, rings: boolean) => ReactNode;
  tail: ReactNode;
  children: ReactNode;
}) {
  const [picked, setTab] = useState<SheetTabId>('sheet');
  // The Spells tab goes when the last spell does.
  const chosen = tabs.some((t) => t.id === picked) ? picked : 'sheet';
  // The bar shows the press at once; the tab itself follows, as a book of a hundred spells takes a while to draw.
  const followed = useAfterPaint(chosen);
  const tab = tabs.some((t) => t.id === followed) ? followed : chosen;
  // Side by side every tab is shown, and stays once the screen is turned.
  const [seen, setSeen] = useState<ReadonlySet<SheetTabId>>(() => new Set([tab]));
  const shown = wide || column ? tabs.map((t) => t.id) : [tab];
  if (shown.some((t) => !seen.has(t))) setSeen(new Set([...seen, ...shown]));
  const { root, body, collapsed: scrolledAway, low, onScroll, open } = useCollapse(column ? 'sheet' : tab, pinned, wide, headBox, pictured ? BANNER_EXTRA : 0);
  const collapsed = !wide && scrolledAway;
  // In a form, with the hit point panel open, at 0 hit points and in a box too low for it (a phone held sideways) the
  // full head scrolls with the sheet.
  const whole = !wide && !collapsed && (pinned || down || low);
  const { ref: fadeRef, more } = useScrollMore<HTMLDivElement>(body, 'y');
  const id = useId();

  // One column: the tab bar jumps to a block and marks the block in view.
  const jumped = useRef<SheetTabId | null>(null);
  const jump = (to: SheetTabId) => {
    jumped.current = to;
    setTab(to);
    body.current?.querySelector(`[data-sheet-block="${to}"]`)?.scrollIntoView?.({ block: 'start' });
  };
  const forget = () => { jumped.current = null; };
  const spy = (e: UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const box = e.currentTarget;
    const blocks = [...box.querySelectorAll<HTMLElement>('[data-sheet-block]')];
    const order = blocks.map((b) => b.dataset.sheetBlock as SheetTabId);
    const line = box.getBoundingClientRect().top + 48;
    let at = Math.max(0, blocks.filter((b) => b.getBoundingClientRect().top <= line).length - 1);
    // At the end the last blocks never reach the top: the one jumped to stays marked, else the last.
    if (box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2) at = Math.max(at, jumped.current ? order.indexOf(jumped.current) : order.length - 1);
    if (order[at]) setTab(order[at]!);
  };
  const pick = column ? jump : setTab;
  useLayoutEffect(() => { showTab.current = pick; });

  // Where a tab put aside loses its sizes, it is drawn once more as it is shown: it measures what it could not while hidden.
  const drawn = useRef({ bodies, tab, of: bodies });
  if (drawn.current.bodies !== bodies) drawn.current = { bodies, tab, of: bodies };
  else if (drawn.current.tab !== tab) {
    const body = bodies[tab];
    drawn.current = { bodies, tab, of: KEEPS_LAYOUT || !isValidElement(body) ? drawn.current.of : { ...drawn.current.of, [tab]: cloneElement(body) } };
  }

  const headBlock = collapsed ? <div onContextMenu={openMenu}>{shrunk(open, false)}</div> : head;
  // In a low box the sheet is one scroller; else the body scrolls under the head and the tabs, and a whole sheet leaves it a minimum.
  const bodyHeight = !whole ? 'min-h-0 flex-1' : low ? 'shrink-0' : cn(pinned ? 'min-h-48' : 'min-h-12', 'flex-1');

  return (
    <div ref={root} data-sheet="" data-pictured={pictured || undefined} style={accent}
      className={wide ? 'h-full min-h-0 bg-surface' : cn('flex h-full min-h-0 flex-col bg-surface', whole && 'overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden')} {...rootProps}>
      {children}
      <SheetFrame wide={wide} head={headBlock} foot={foot} tabs={headTabs} seen={seen} active={tab} body={(tabId) => drawn.current.of[tabId]}
        headTabs={<HeadTabs id={id} tabs={headTabs} active={chosen} onSelect={pick} flush={collapsed || wide} flat={wide} />}
        shrunk={(onOpen) => shrunk(onOpen, true)}
        {...(column && { column, tail })}
        scroller={{ ref: fadeRef, ...(column ? { onScroll: spy, onTouchStart: forget, onWheel: forget } : { onScroll }), ...sheetTabPanel(id, tab), className: cn(bodyHeight, 'overflow-y-auto px-4 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', scrollFade(more, { axis: 'y' })) }} />
    </div>
  );
}

function Hinted({ hint, children }: { hint?: string; children: ReactNode }) {
  // `block!`: cn only joins, so the tooltip's own inline-flex would win and shrink the hit point bar.
  return hint ? <Tooltip content={hint} tap className="block!">{children}</Tooltip> : children;
}

/** A right click or the context menu key on the head opens its "..." menu; a value that rolls and a field keep their own. */
function openMenu(e: MouseEvent<HTMLElement>) {
  const target = e.target as Element;
  // A menu or a window drawn on <body> sends its events up here too: only what stands in the head counts.
  if (!e.currentTarget.contains(target) || target.closest('[data-roll], input, textarea, a')) return;
  const menu = e.currentTarget.querySelector<HTMLElement>('[data-sheet-menu]');
  if (!menu) return;
  e.preventDefault();
  menu.click();
}

/** A value that rolls: its menu's data for a right click or a long press, and the roll on a click. */
function press(roll: SheetRoll, spec: RollSpec, { character }: SheetProps) {
  return {
    ...rollTarget(spec.expression, spec.purpose, character.gameSystem, spec.notes, undefined, spec.workings),
    onClick: () => void roll.rollTest(spec.expression, spec.purpose, spec.test),
  };
}

const MARKS = {
  typed: { Icon: Pencil, className: 'text-ink-muted' },
  missing: { Icon: TriangleAlert, className: 'text-warning-ink' },
  advantage: { Icon: ArrowBigUp, className: 'text-success-ink' },
} as const;

/** What a fact's figure flags: its mark, and another speed that beats walking. Both are said in the fact's name. */
function FactMarks({ mark, faster }: HeadStat) {
  const Mark = mark && MARKS[mark];
  return (
    <>
      {/* Each symbol cut to its ink at the sides, so that the gaps are the ones the eye sees. */}
      {Mark && <span data-fact-mark={mark} className="flex"><InkIcon size={12} line={false}><Mark.Icon aria-hidden="true" className={cn('size-3', Mark.className)} /></InkIcon></span>}
      {faster && (
        <span data-fact-mark={faster.kind} aria-hidden="true" className="flex items-center gap-1 text-sm font-semibold text-ink-muted">
          <InkIcon size={18} line={false}>{faster.kind === 'burrow' ? <Footprints className="size-4.5" /> : <ActionIcon name={faster.kind} size={18} />}</InkIcon>
          <span className={INK}>{faster.feet}</span>
        </span>
      )}
    </>
  );
}

/** Initiative rolls a plain d20 in the initiative's mode, which the conditions of a check do not know. */
function initiative(roll: SheetRoll, spec: NonNullable<HeadStat['roll']>, { character }: SheetProps) {
  return {
    ...rollTarget(spec.expression, spec.purpose, character.gameSystem, spec.notes, undefined, spec.workings, spec.rollMode),
    onClick: () => {
      const inMode = applyRollMode(spec.expression, spec.purpose, spec.rollMode, character.gameSystem, spec.test);
      void roll.roll(inMode.expression, inMode.purpose);
    },
  };
}

/** Concentration, conditions and exhaustion, then inspiration. A press shows them on the Effects tab. */
function Rings({ head, onPick }: { head: HeadModel; onPick: () => void }) {
  const shown = head.rings.length > RINGS_SHOWN ? head.rings.slice(0, RINGS_SHOWN - 1) : head.rings;
  const rest = head.rings.length - shown.length;
  return (
    <>
      {shown.map((ring) => (
        <HeadState key={ring.key} label={ring.label} tone={RING_TONE[ring.tone]} onClick={onPick}>
          {ring.state ? <StateIcon name={ring.state.icon} size={18} /> : <PawPrint className="size-4.5" aria-hidden="true" />}
        </HeadState>
      ))}
      {rest > 0 && (
        <button type="button" aria-label={`${rest} more effects`} onClick={onPick} className="hit-44 inline-flex h-7 min-w-8 items-center justify-center rounded-full border border-hairline px-2 in-data-portrait:size-8 in-data-portrait:px-0 text-sm font-bold text-ink">
          <span className={INK}>{`+${rest}`}</span>
        </button>
      )}
      {head.inspiration > 0 && (
        <HeadState label={head.inspiration > 1 ? `Inspiration, ${head.inspiration}` : 'Inspiration'} tone="ready" onClick={onPick}>
          <Star className="size-4.5" aria-hidden="true" />
        </HeadState>
      )}
    </>
  );
}
