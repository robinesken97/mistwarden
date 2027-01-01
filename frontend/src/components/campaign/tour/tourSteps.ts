// Added for Mistwarden on 2026-11-28.
/**
 * The table's guided tours, the GM's and the player's: their steps, how a
 * step finds what it points at, and where the tour's place is kept.
 *
 * A step points at an anchor, an element marked `data-tour="…"`. It names
 * its anchors in order, as each layout has its own (the Library tab's Tokens
 * sub-tab, a phone's Library tile in ⋯), and the first one on screen is the
 * one shown. One that sits in something closed (a folded panel, the GM's tool
 * stack, the Library tab, ⋯)
 * names the anchors that open it, its openers, as a chain: the deepest one
 * on screen is pressed, then the ones after it. An opener already open
 * (aria-expanded or aria-selected) is not pressed, as every one of them is
 * a toggle and would close what is open. With nothing found the step is a
 * card in the middle of the screen. A step about the map first folds or closes
 * what lies over it (`folds`).
 *
 * Outside the practice campaign the tours only explain; in it, a step can
 * also ask for the thing to be tried (`task`).
 *
 * A tour starts only from its button (startTour), never by itself: the first
 * visit on a device offers it once (offerTour). Its
 * place is kept on this device (localStorage, as the display settings are),
 * so a reload comes back to the same step.
 */

import { optionalStorage } from '@/utils/optionalStorage';

export type TourKind = 'gm' | 'player';

export interface TourStep {
  id: string;
  title: string;
  /** What the step explains, in any campaign. */
  body: string;
  /** In the practice campaign only: what to try now. */
  task?: string;
  /** The step is about the player's own token, which may not exist yet; `moving-token` also waits for a live session. */
  needs?: 'own-token' | 'moving-token';
  /** The step is about the map or its rail: what lies over them is folded or closed as it opens. */
  folds?: true;
  /** Anchors, in order; the first on screen is shown. None: a card in the middle. */
  targets: string[];
  /** Anchors that bring a target on screen, outermost first. */
  openers?: string[];
}

/** What the card says about a step beyond its text. */
export interface TourContext {
  practice: boolean;
  /** The player controls a token on the map on screen. */
  ownsToken: boolean;
  /** A session is live, which a player's token waits for. */
  live: boolean;
}

// The openers of each place a step can point into, outermost first. The map
// is on screen in every layout.
const MAP: string[] = [];
// A folded rail is opened first, for a step that points at one of its cells.
const RAIL_CELL = ['rail-fold'];
// The GM tools cell of the map's rail shows the stack.
const MAP_TOOLS = ['rail-fold', 'gm-tools'];
// The panel tabs: a column, the dock's row or the top bar's row.
const RAIL = (tab: string) => [`tab-${tab}`];
const PARTY = ['tab-party'];
// The Library tab, or on a phone its tiles at the top of ⋯.
const LIBRARY = ['more-menu', 'tab-library'];
const MORE_MENU = ['more-menu'];
/** The anchor of the button that folds or closes what lies over the map: a docked panel (DesktopTable), a phone's rail card (MapCanvas). */
const FOLD_PANEL = 'fold-panel';

const END: TourStep = {
  id: 'end',
  title: 'That is the tour',
  body: 'Tour runs it again whenever you like: it is in the More menu at the top right.',
  targets: ['tour-button', 'more-menu'],
};

export const GM_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'The DM’s tour',
    body: 'A short walk past the tools you run a game with. Next goes on, Back goes back, and End tour or Escape stops it.',
    task: 'This is the practice campaign, so each step also asks you to try the thing. Nothing here matters: Reset campaign in Campaign Settings puts it all back.',
    targets: [],
  },
  {
    id: 'map',
    title: 'The map',
    folds: true,
    body: 'Everyone at the table sees this map. Drag an empty spot or scroll to move it. Zoom with a pinch, Ctrl and the mouse wheel, or the zoom buttons. On a phone or tablet the rail has Fit map in place of the zoom buttons.',
    task: 'Move the map a little and zoom in on the courtyard.',
    targets: ['map'],
    openers: MAP,
  },
  {
    id: 'grid',
    title: 'The grid',
    folds: true,
    body: 'The Grid button on the map’s right edge opens the grid’s popover: show or hide the squares on your screen, and as DM set their colour, opacity, width and snapping for everyone on the scene. On a phone it stands low on the rail too. Grid settings there opens the scene’s square size.',
    task: 'Hide the grid, then show it again.',
    targets: ['grid'],
    openers: RAIL_CELL,
  },
  {
    id: 'fog',
    title: 'Fog of war',
    folds: true,
    body: 'Fog hides parts of the map from the players. Reveal and hide it by box, by brush or all at once. You still see the map under it.',
    task: 'Reveal the storehouse.',
    targets: ['fog'],
    openers: MAP_TOOLS,
  },
  {
    id: 'walls',
    title: 'Walls and doors',
    folds: true,
    body: 'Walls block what the players’ tokens see and where light falls. A door is a wall that opens and closes.',
    task: 'Open the cellar door, then close it again.',
    targets: ['walls'],
    openers: MAP_TOOLS,
  },
  {
    id: 'lights',
    title: 'Lights',
    folds: true,
    body: 'Place lights and set how far and in what colour they shine. With Global light off, players see only what is lit or what their tokens see.',
    task: 'Select the lantern by the storehouse door and change how far it shines.',
    targets: ['lights'],
    openers: MAP_TOOLS,
  },
  {
    id: 'tokens',
    title: 'Tokens',
    body: 'Tokens puts tokens on the map: a picture, a size, a player character or an NPC, shown or hidden. Creatures, and Templates under Tokens, add ready-made ones. Items holds the campaign’s items. All are in the Library tab, or on a phone in the More menu at the top right.',
    task: 'Open Tokens and look through its choices.',
    targets: ['tool-tokens'],
    openers: LIBRARY,
  },
  {
    id: 'assign',
    title: 'Give a token to a player',
    body: 'The Token roster under Party lists the tokens on this map. Edit token, in a row’s menu, chooses who controls one: that player can then move it. A player joins first, through Invite player, the last row under Players.',
    task: 'Invite a second account, then use Edit token to make that player the Warden’s controller. Or reset the practice campaign: the reset gives that player the Scout and Practice Scout, its character.',
    targets: ['token-roster'],
    openers: PARTY,
  },
  {
    id: 'initiative',
    title: 'Initiative',
    body: 'The Initiative tracker keeps the order of a fight: add tokens, roll or type their Initiative and step through the turns. Its foot says whose turn it is, with Next turn. A player has End turn there on their own turn.',
    task: 'A fight is under way: press Next turn through a round, then add the Merchant.',
    targets: ['panel-initiative'],
    openers: RAIL('initiative'),
  },
  {
    id: 'log',
    title: 'Dice and chat',
    body: 'Every roll and message is under Dice. Press a die to roll it. Secret rolls keeps your rolls from the players until you press it again, and Ask for a check sends players a card to roll.',
    task: 'Roll a d20.',
    targets: ['panel-log'],
    openers: RAIL('log'),
  },
  {
    id: 'rest',
    title: 'Time and rest',
    body: 'Pass time lets minutes, a short rest or a long rest go by. It is at the foot of Initiative, and under More there once creatures are in the order. After a rest each player gets a card for their own character.',
    targets: ['pass-time', 'panel-initiative'],
    openers: RAIL('initiative'),
  },
  {
    id: 'area',
    title: 'Spell areas',
    folds: true,
    body: 'Spell area (the target on the map’s right edge) lays a circle, cone, line or square over the map for everyone to see, on a phone as on a computer. A spell on a character sheet places its own area.',
    task: 'Turn on Spell area and put a circle on the courtyard.',
    targets: ['aoe'],
    openers: RAIL_CELL,
  },
  {
    id: 'press',
    folds: true,
    title: 'Press a token',
    body: 'Press a token to open it: a creature its stat block, a character its sheet. On a phone or tablet a small head shows at the foot first: press it to open.',
    task: 'Press the Wolf, then the Scout.',
    targets: ['map'],
  },
  {
    id: 'target',
    folds: true,
    title: 'Choose a target',
    body: 'Press an attack or cast a spell, on a sheet or a stat block, then press a creature on the map. Without target rolls it with nobody chosen.',
    task: 'Open the Wolf, press its Bite, then press the Scout on the map.',
    targets: ['map'],
  },
  {
    id: 'place-area',
    title: 'A spell’s area',
    body: 'A spell with an area has a Place area button on the sheet. It shows the shape on the map and spends nothing.',
    task: 'Press the Scout for its sheet, open Burning Hands under Spells, then press Place area.',
    targets: ['panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'handouts',
    title: 'Handouts',
    body: 'Handouts holds pictures, documents and lore. The button at the end of a row says who sees it.',
    task: 'Show the Practice notice to everyone.',
    targets: ['panel-handouts'],
    openers: RAIL('handouts'),
  },
  {
    id: 'scenes',
    title: 'Scenes',
    body: 'Scenes holds the campaign’s maps: a tab, or on a phone a tile in the More menu. In a scene’s menu, Set active moves the table there and Open to prepare shows it to you alone.',
    task: 'Open the Practice wilds to prepare, then go Back to the table.',
    targets: ['tool-maps', 'tab-scenes'],
    openers: MORE_MENU,
  },
  {
    id: 'view',
    title: 'View',
    body: 'View, the button with the eye at the top, looks through a player’s eyes and shows the map as they are sent it.',
    task: 'Open View and choose All player tokens, then Nobody (DM view) to come back.',
    targets: ['as-player'],
  },
  {
    id: 'session',
    title: 'Start the session',
    body: 'Start session opens play: players move their tokens only while a session is live. Pause holds the table. End session closes it, with notes for next time.',
    task: 'Start a session.',
    targets: ['start-session', 'panel-session'],
    openers: ['tab-session'],
  },
  {
    id: 'display',
    title: 'Display on this device',
    body: 'How this device draws the table: the fog’s mist, the dice animation, token names, lights while dragging and moving spell areas. Each device keeps its own, so a slow tablet can go plain. The color theme is here too, and belongs to your account.',
    task: 'Set Fog to Flat, look at the map, then set it back.',
    targets: ['display-panel', 'display'],
    openers: MORE_MENU,
  },
  END,
];

export const PLAYER_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'The player’s tour',
    body: 'A short walk past what you play with: your token, your character sheet and the log with its dice and messages. Next goes on, Back goes back, and End tour or Escape stops it.',
    task: 'This is a practice campaign, so each step also asks you to try the thing.',
    targets: [],
  },
  {
    id: 'token',
    title: 'Your token',
    body: 'Drag your token to move it. On a touch screen, press it and drag. Tokens move while the DM’s session is live.',
    task: 'Drag your token a few squares.',
    needs: 'moving-token',
    folds: true,
    targets: ['map'],
    openers: MAP,
  },
  {
    id: 'press',
    folds: true,
    title: 'Press your token',
    body: 'Press your token to open your character sheet. On a phone or tablet a small head shows at the foot first: press it to open.',
    task: 'Press the Scout.',
    needs: 'own-token',
    targets: ['map'],
  },
  {
    id: 'log',
    title: 'Dice and chat',
    body: 'Rolls and messages are under Dice. Press a die, or the calculator key to write a roll such as 2d6+3. To whisper, choose someone beside the message box: only you two see it.',
    task: 'Roll a d20, then say hello to the table.',
    targets: ['panel-log'],
    openers: RAIL('log'),
  },
  {
    id: 'sheet',
    title: 'Your character sheet',
    body: 'Your character’s sheet stands beside the map. Press an ability, a skill or an attack to roll it. Every character opens from Party too.',
    task: 'Roll a skill from your sheet.',
    targets: ['panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'rest',
    title: 'Rest',
    body: 'When the party rests, a card asks whether your character rests too. It shows what comes back before you confirm. Short rest and Long rest are also on your sheet.',
    targets: ['rest', 'panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'target',
    title: 'Choose a target',
    body: 'Press an attack or cast a spell on your sheet, then press a creature on the map. Without target rolls it with nobody chosen.',
    task: 'Press your Shortbow, then press the Wolf on the map.',
    targets: ['panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'place-area',
    title: 'A spell’s area',
    body: 'A spell with an area has a Place area button on the sheet. It shows the shape on the map and spends nothing.',
    task: 'Open Burning Hands under Spells, then press Place area.',
    targets: ['panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'turn',
    title: 'Your turn',
    body: 'The foot of Initiative says whose turn it is. On your own turn, End turn there passes it on.',
    task: 'See whose turn it is. If it is yours, press End turn.',
    targets: ['panel-initiative'],
    openers: RAIL('initiative'),
  },
  END,
];

export const TOURS: Record<TourKind, readonly TourStep[]> = { gm: GM_TOUR, player: PLAYER_TOUR };

export const NO_TOKEN_HINT = 'No token on this map is yours yet. The DM gives you one. Skip this step until then.';
export const NOT_LIVE_HINT = 'Tokens wait for the DM to start the session. Skip this step, or try it once the session is live.';

/** The line under a step's text: what to try (in the practice campaign), or why it cannot be tried yet. */
export function stepNote(step: TourStep, context: TourContext): { kind: 'task' | 'hint'; text: string } | null {
  if (step.needs) {
    if (!context.ownsToken) return { kind: 'hint', text: NO_TOKEN_HINT };
    if (step.needs === 'moving-token' && context.practice && !context.live) return { kind: 'hint', text: NOT_LIVE_HINT };
  }
  return context.practice && step.task ? { kind: 'task', text: step.task } : null;
}

// ── Finding a step's target ──

/** What finding a target needs of the page; tests give their own. */
export interface TourDom {
  /** The elements carrying an anchor. */
  find: (anchor: string) => Element[];
  /** Drawn and not covered, so it can be pointed at and pressed. */
  shown: (el: Element) => boolean;
  /** An opener already open, which a press would close. */
  open: (el: Element) => boolean;
  press: (el: Element) => void;
  /** Scrolls an element its container holds out of view into it. */
  scrollIn: (el: Element) => void;
  /** Resolves once `ready` answers true, or after a while. */
  wait: (ready: () => boolean) => Promise<void>;
}

/** The first element of the first anchor on screen. */
export function findShown(anchors: readonly string[], dom: TourDom): Element | null {
  for (const anchor of anchors) {
    const el = dom.find(anchor).find((candidate) => dom.shown(candidate));
    if (el) return el;
  }
  return null;
}

/**
 * Brings a step's target on screen, pressing its openers, and answers it,
 * or null for the card in the middle. Pressed once as a step opens; after
 * that the target is only looked for, so a container the user closes stays
 * closed.
 */
export async function revealStep(step: TourStep, dom: TourDom, cancelled: () => boolean = () => false): Promise<Element | null> {
  if (step.targets.length === 0) return null;
  // Everything over the map that says it folds: a panel, and on a phone a card of the rail's.
  if (step.folds) dom.find(FOLD_PANEL).filter((el) => dom.shown(el)).forEach((el) => dom.press(el));
  const target = () => {
    for (const anchor of step.targets) dom.find(anchor).forEach((el) => dom.scrollIn(el));
    return findShown(step.targets, dom);
  };
  // A row of More scrolled out of sight by an earlier step is scrolled back first.
  const pressable = (anchor: string) => dom.find(anchor).find((el) => { dom.scrollIn(el); return dom.shown(el) && !dom.open(el); });
  let openers = step.openers ?? [];
  // After a reload the map's own code and the campaign arrive a moment later.
  await dom.wait(() => target() !== null || openers.some((anchor) => pressable(anchor)));
  while (!cancelled() && target() === null) {
    let deepest = -1;
    openers.forEach((anchor, index) => { if (pressable(anchor)) deepest = index; });
    if (deepest < 0) break;
    dom.press(pressable(openers[deepest])!);
    openers = openers.slice(deepest + 1);
    await dom.wait(() => target() !== null || openers.some((anchor) => pressable(anchor)));
  }
  return cancelled() ? null : target();
}

/** The page itself. */
export const pageDom: TourDom = {
  find: (anchor) => Array.from(document.querySelectorAll(`[data-tour~="${anchor}"]`)),
  shown: (el) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    if (getComputedStyle(el).visibility === 'hidden' || el.closest('[inert]')) return false;
    // The middle of the part on screen: a group taller than a short screen still counts.
    const [left, right] = [Math.max(box.left, 0), Math.min(box.right, window.innerWidth)];
    const [top, bottom] = [Math.max(box.top, 0), Math.min(box.bottom, window.innerHeight)];
    if (right <= left || bottom <= top) return false;
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    // Covered by a sheet or a dialog: the press would land on that. The tour's own card does not count.
    const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
    return hit === null || el.contains(hit) || hit.closest('[data-tour-card]') !== null;
  },
  open: (el) => el.getAttribute('aria-expanded') === 'true' || el.getAttribute('aria-selected') === 'true',
  press: (el) => (el as HTMLElement).click(),
  scrollIn: (el) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || getComputedStyle(el).visibility === 'hidden' || el.closest('[inert]')) return;
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  },
  // A sheet slides in, a column unfolds: looked at every 50 ms for up to 1.2 s.
  wait: (ready) => new Promise((resolve) => {
    const started = Date.now();
    const look = () => (ready() || Date.now() - started > 1200 ? resolve() : void setTimeout(look, 50));
    setTimeout(look, 50);
  }),
};

// ── Where the tour is ──

export const TOUR_KEY = 'mistwarden.tour';
/** The window event the Tour buttons send; the table's tour starts on it. */
export const TOUR_START_EVENT = 'mistwarden:tour-start';

/** Starts the tour from its first step. */
export function startTour(): void {
  window.dispatchEvent(new Event(TOUR_START_EVENT));
}

/** The step this device was on in this campaign's tour of this kind, or null. */
export function loadTour(campaignId: string, kind: TourKind): number | null {
  try {
    const saved: unknown = JSON.parse(optionalStorage.getItem(TOUR_KEY) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return null;
    const { campaignId: savedCampaign, kind: savedKind, step } = saved as Record<string, unknown>;
    if (savedCampaign !== campaignId || savedKind !== kind) return null;
    return Number.isInteger(step) && (step as number) >= 0 && (step as number) < TOURS[kind].length ? (step as number) : null;
  } catch {
    return null;
  }
}

const TOUR_OFFERED_KEY = 'mistwarden.tourOffered';

/** Whether to offer the tour: true once on this device, at the first table it opens. */
export function offerTour(): boolean {
  if (optionalStorage.getItem(TOUR_OFFERED_KEY)) return false;
  optionalStorage.setItem(TOUR_OFFERED_KEY, '1');
  // Refused storage would ask at every visit: then it never does.
  return optionalStorage.getItem(TOUR_OFFERED_KEY) === '1';
}

export function saveTour(campaignId: string, kind: TourKind, step: number): void {
  optionalStorage.setItem(TOUR_KEY, JSON.stringify({ campaignId, kind, step }));
}

export function clearTour(): void {
  optionalStorage.removeItem(TOUR_KEY);
}
