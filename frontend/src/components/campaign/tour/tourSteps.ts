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
 * what lies over it and fits the map into the room left (`folds`).
 *
 * Outside the practice campaign the tours only explain; in it, a step can
 * also ask for the thing to be tried (`task`), and each step finds the table
 * ready for it, also where the one before was skipped (`moment`, `keeps`).
 *
 * The DM's Tour button opens a list of chapters (PracticeTour.tsx): the map
 * in play and building a scene, and in the practice campaign also one fight
 * played in each of the three ways (`ways`: the automation's presets), and
 * what the players see, through the DM's own View.
 *
 * A tour starts only from its button (startTour), never by itself: the first
 * visits offer it until that is answered (offersTour). Its
 * place is kept on this device (localStorage, as the display settings are),
 * so a reload comes back to the same step.
 */

import { useTableChrome } from '@/stores/tableChromeStore';
import type { AutomationPreset } from '@/constants/automation';
import type { PracticeMoment } from '@/services/api';
import { optionalStorage } from '@/utils/optionalStorage';

export type TourKind = 'map' | 'build' | 'player' | 'fight' | 'side';

/** The three ways to play, each a preset of the campaign's automation (constants/automation.ts). */
export type PlayWay = Exclude<AutomationPreset, 'custom'>;

export interface TourStep {
  id: string;
  title: string;
  /** What the step explains, in any campaign; empty where its task says it all. */
  body: string;
  /** In the practice campaign only: what to try now. */
  task?: string;
  /** The same on a phone, where a pressed token opens as a bar first. */
  phone?: string;
  /** The step is about the player's own token, which may not exist yet; `moving-token` also waits for a live session. `targets`: an attack asks for its target in this campaign. */
  needs?: 'own-token' | 'moving-token' | 'targets';
  /** The step is about the map or its rail: what lies over them is folded or closed as it opens. */
  folds?: true;
  /** Anchors, in order; the first on screen is shown. None: a card in the middle. */
  targets: string[];
  /** Anchors that bring a target on screen, outermost first. */
  openers?: string[];
  /** In the practice campaign only: the one thing on the target that the task presses, scrolled into view and pointed at, and what opens it. */
  spot?: {
    anchor: string;
    openers: string[];
    /** What the task presses next, once the first press has brought it: scrolled into view and pointed at in its turn. */
    then?: string;
  };
  /** In the practice campaign only: what the task presses on a sheet it has the user open, scrolled into view as it comes. */
  brings?: string;
  /** What of the target the card leaves free where the target is a phone's whole panel: what the task presses or reads there. */
  parts?: string[];
  /** In the practice campaign only: the creatures the task presses on the map; the card leaves them free. */
  tokens?: string[];
  /** In the practice campaign only: how its fight has to stand as the step opens. */
  moment?: PracticeMoment;
  /** In the practice campaign only: the step is about a player's view, or a scene being prepared. Any other step leaves both as it opens. */
  keeps?: 'view' | 'scene';
  /** What to try in each way to play, and where, if not at the step's own target. */
  ways?: Record<PlayWay, Pick<TourStep, 'task' | 'phone'> & Partial<Pick<TourStep, 'targets' | 'openers' | 'parts'>>>;
}

/** What the card says about a step beyond its text. */
export interface TourContext {
  practice: boolean;
  /** The player controls a token on the map on screen. */
  ownsToken: boolean;
  /** A session is live, which a player's token waits for. */
  live: boolean;
  /** An attack asks for its target on the map: not where the table deals the damage. */
  aims: boolean;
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
/** The X of a rail card (cardParts.tsx RailCard: Measure, Spell area, DM tools). */
const CLOSE_TOOLS = 'close-tools';
/** The map rail's Fit map. */
const FIT_MAP = 'fit-map';

export const PANEL_SHEET = { targets: ['panel-sheet'], openers: RAIL('sheet') };
// A sheet scrolled down, or a short one on another tab, has its abilities folded away.
const ABILITIES = { anchor: 'sheet-abilities', openers: ['tab-sheet', 'sheet-head'] };
// What the practice campaign's Scout attacks and casts with, each on its tab of the sheet.
const SHORTBOW = { anchor: 'attack-shortbow', openers: ['tab-sheet', 'sheet-tab-sheet'] };
const BURNING_HANDS = { anchor: 'spell-burning-hands', openers: ['tab-sheet', 'sheet-tab-spells'], then: 'area-button' };

/** Said by a tour's first step: what the two buttons of a step that asks for something do. */
const DONE_OR_SKIP = 'Done goes on once you have tried it, Skip without trying.';

const END: TourStep = {
  id: 'end',
  title: 'That is the tour',
  body: 'Tour runs it again whenever you like: it is in the More menu at the top right.',
  folds: true,
  targets: ['tour-button', 'more-menu'],
};

/** The DM's chapters end on the list they start from. */
const DM_END: TourStep = {
  ...END,
  title: 'That is the chapter',
  body: 'Tour opens the list of chapters again whenever you like: it is in the More menu at the top right.',
};

/** The DM's first chapter: what a table uses while it plays. */
export const MAP_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'On the map',
    moment: 'start',
    body: 'A short walk past what you use while you play. Next goes on, Back goes back, the arrow folds this card away and the cross ends the tour.',
    task: `This is the practice campaign, so each step also asks you to try the thing. ${DONE_OR_SKIP} Reset campaign in Campaign Settings puts it all back.`,
    targets: [],
  },
  {
    id: 'map',
    title: 'The map',
    folds: true,
    body: 'Everyone at the table sees this map. Drag an empty spot or scroll to move it. Zoom with a pinch, Ctrl and the mouse wheel, or the zoom buttons. On a small screen the rail has Fit map in place of the zoom buttons.',
    task: 'Move the map a little and zoom in on the courtyard.',
    targets: ['map'],
    openers: MAP,
  },
  {
    id: 'grid',
    title: 'The grid',
    folds: true,
    body: 'Grid, on the map’s right edge, shows or hides the squares and sets their color and snapping.',
    task: 'Hide the grid, then show it again.',
    targets: ['grid'],
    openers: RAIL_CELL,
  },
  {
    id: 'measure',
    title: 'Measure',
    folds: true,
    body: 'Measure, the ruler on the map’s right edge, counts the way from one square to another in feet.',
    task: 'Press Measure, then a square beside the Wolf and one beside the Scout. Press it again to put it away.',
    // There its card lies over the two.
    phone: 'Press Measure, then two squares on the map. Press Measure again to put it away.',
    targets: ['measure'],
    tokens: ['Wolf', 'Scout'],
    openers: RAIL_CELL,
  },
  {
    id: 'press',
    folds: true,
    title: 'Press a token',
    body: 'Press a token to open it: a creature its stat block, a character its sheet. On a small screen a small bar with its name shows at the foot first: press that.',
    task: 'Press the Wolf, then the Scout.',
    moment: 'fight',
    targets: ['map'],
    tokens: ['Wolf', 'Scout'],
  },
  {
    id: 'target',
    folds: true,
    title: 'Choose a target',
    needs: 'targets',
    body: 'Press an attack or cast a spell, on a sheet or a stat block, then press a creature on the map. If you see Without target, it rolls with nobody chosen.',
    task: 'Open the Wolf, press its Bite, then press the Scout on the map.',
    moment: 'fight',
    targets: ['map'],
    tokens: ['Wolf', 'Scout'],
  },
  {
    id: 'area',
    title: 'Spell area',
    // The attack tried in the step before may still wait for its answer: its card goes with it.
    moment: 'start',
    folds: true,
    body: 'Spell area (the target on the map’s right edge) lays a circle, cone, line or square over the map for everyone to see, on a phone as on a computer. A spell on a character sheet places its own area.',
    task: 'Turn on Spell area and put a circle on the courtyard. Press it again to put it away.',
    targets: ['aoe'],
    openers: RAIL_CELL,
  },
  {
    id: 'log',
    title: 'Dice and chat',
    body: 'Every roll and message is under Dice. Press a die to roll it. Secret rolls keeps your rolls from the players until you press it again, and Ask for a check sends players a card to roll.',
    task: 'Roll a d20.',
    targets: ['panel-log'],
    parts: ['log-foot'],
    openers: RAIL('log'),
  },
  {
    id: 'initiative',
    title: 'Initiative',
    body: 'The Initiative tracker keeps the order of a fight: add tokens, roll or type their Initiative and step through the turns. Its foot says whose turn it is, with Next turn. A player has End turn there on their own turn.',
    task: 'A fight is under way: press Next turn through a round, then add the Merchant.',
    moment: 'fight',
    targets: ['panel-initiative'],
    parts: ['turn-wolf', 'turn-scout', 'turn-foot', 'turn-add'],
    openers: RAIL('initiative'),
  },
  {
    id: 'rest',
    title: 'Time and rest',
    body: 'Pass time lets minutes, a short rest or a long rest go by. It is at the foot of Initiative, and under More there once creatures are in the order. After a rest each player gets a card for their own character.',
    targets: ['pass-time', 'panel-initiative'],
    parts: ['turn-foot'],
    openers: RAIL('initiative'),
  },
  {
    id: 'display',
    title: 'Display on this device',
    body: 'How this device draws the table: the fog’s mist, the dice animation, token names, lights while dragging and moving spell areas. Each device keeps its own, so a slow tablet can go plain. The color theme is here too, and belongs to your account.',
    task: 'Set Fog to Flat, look at the map, then set it back.',
    targets: ['display-panel', 'display'],
    openers: MORE_MENU,
  },
  DM_END,
];

/** The second: what makes a scene and brings it to the players. */
export const BUILD_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'Build a scene',
    moment: 'start',
    body: 'A short walk past what makes a scene, from its fog to the session. Next goes on, Back goes back, the arrow folds this card away and the cross ends the tour.',
    task: `This is the practice campaign, so each step also asks you to try the thing. ${DONE_OR_SKIP} Reset campaign in Campaign Settings puts it all back.`,
    targets: [],
  },
  {
    id: 'fog',
    title: 'Fog of war',
    folds: true,
    body: 'Fog hides parts of the map from the players. Reveal and hide it by box, by brush or all at once. You still see the map under it.',
    task: 'Press Hide and drag a box over part of the courtyard. Then press Reveal and drag over it again.',
    targets: ['fog'],
    openers: MAP_TOOLS,
  },
  {
    id: 'walls',
    title: 'Walls and doors',
    folds: true,
    body: 'Walls, in DM tools, block what the players’ tokens see and where light falls. A door is a wall that opens and closes by a press while no tool is on.',
    task: 'Press the cellar door, the line between the two dark rooms, to open it, and again to close it.',
    phone: 'Fold this card with its arrow and drag the map over to the cellar door, the line between the two dark rooms. Press it to open it, and again to close it.',
    targets: ['map'],
  },
  {
    id: 'lights',
    title: 'Lights',
    folds: true,
    body: 'Place lights and set how far and in what color they shine. With Global light off, players see only what is lit or what their tokens see.',
    task: 'Press Lights, then Place, then a spot in the courtyard. Undo takes the new light away again.',
    targets: ['lights'],
    openers: MAP_TOOLS,
  },
  {
    id: 'tokens',
    title: 'Tokens',
    body: 'A token is a creature or a character on the map. Tokens puts one there, shown or hidden. Creatures has ready-made ones. Both are in the Library tab, or on a phone in the More menu at the top right.',
    task: 'Open Tokens and look through its choices.',
    targets: ['tool-tokens'],
    openers: LIBRARY,
    folds: true,
  },
  {
    id: 'assign',
    title: 'Give a token to a player',
    body: 'The Token roster under Party lists the tokens on this scene. Edit token, in a row’s menu, chooses who controls one: that player can then move it. A player joins first, through Invite player, the last row under Players.',
    task: 'Invite a second account, then use Edit token to make that player the Warden’s controller. Or reset the practice campaign: the reset gives that player the Scout.',
    targets: ['token-roster'],
    openers: PARTY,
  },
  {
    id: 'handouts',
    title: 'Handouts',
    body: 'Handouts holds pictures, documents and lore. The button at the end of a row says who sees it.',
    task: 'Show the Practice notice to everyone.',
    targets: ['panel-handouts'],
    parts: ['handout-practice-notice'],
    openers: RAIL('handouts'),
  },
  {
    id: 'scenes',
    title: 'Scenes',
    body: 'Scenes holds the campaign’s maps: a tab, or on a phone a tile in the More menu. Show to players, on a scene’s row, moves everyone there. A press on the row opens it for you alone.',
    task: 'Open the Practice wilds to prepare, then go Back to the table.',
    keeps: 'scene',
    // What is pressed next: the way back, the row in the open list, then the list's own button.
    targets: ['back-to-table', 'scene-practice-wilds', 'tool-maps', 'tab-scenes'],
    openers: MORE_MENU,
    folds: true,
  },
  {
    id: 'view',
    title: 'View',
    body: 'View, the button with the eye at the top, looks through a player’s eyes and shows the map as they are sent it.',
    task: 'Open View and choose All player tokens, then Nobody (DM view) to come back.',
    keeps: 'view',
    folds: true,
    targets: ['as-player'],
  },
  {
    id: 'session',
    title: 'Start the session',
    body: 'Start session opens play, Pause holds the table and End session closes it, with notes for next time. While it is paused or has ended, only you move tokens.',
    task: 'Press Pause, then Resume. If no session is running, press Start session.',
    targets: ['start-session', 'panel-session'],
    parts: ['session-buttons'],
    openers: ['tab-session'],
  },
  DM_END,
];

export const PLAYER_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'Player’s tour',
    body: 'A short walk past what you play with: your token, your character sheet and Dice, with its rolls and messages. Next goes on, Back goes back, the arrow folds this card away and the cross ends the tour.',
    task: `This is a practice campaign, so each step also asks you to try the thing. ${DONE_OR_SKIP}`,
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
    body: 'Press your token to open your character sheet. On a small screen a small bar with its name shows at the foot first: press that.',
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
    parts: ['log-foot'],
    openers: RAIL('log'),
  },
  {
    id: 'sheet',
    title: 'Your character sheet',
    body: 'Sheet opens your character’s sheet. Press an ability, a skill or an attack’s dice to roll. Every character opens from Party too.',
    task: 'Press an ability on your sheet.',
    spot: ABILITIES,
    targets: ['panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'target',
    title: 'Choose a target',
    needs: 'targets',
    body: 'Press an attack’s d20 or cast a spell on your sheet, then press a creature on the map. If you see Without target, it rolls with nobody chosen.',
    task: 'Press the d20 under Shortbow, then press the Wolf on the map.',
    spot: SHORTBOW,
    tokens: ['Wolf'],
    ...PANEL_SHEET,
  },
  {
    id: 'place-area',
    title: 'A spell’s area',
    body: 'A spell with an area has a Place area button on the sheet. It shows the shape on the map and spends nothing.',
    task: 'Press Burning Hands, then Place area, then a spot on the map.',
    spot: BURNING_HANDS,
    tokens: ['Scout'],
    ...PANEL_SHEET,
  },
  {
    id: 'rest',
    title: 'Rest',
    body: 'When the party rests, a card asks whether your character rests too. It shows what comes back before you confirm. Short rest and Long rest are also on your sheet, under Sheet.',
    spot: { anchor: 'rest', openers: SHORTBOW.openers },
    targets: ['rest', 'panel-sheet'],
    openers: RAIL('sheet'),
  },
  {
    id: 'turn',
    title: 'Your turn',
    body: 'The foot of Initiative says whose turn it is. On your own turn, End turn there passes it on.',
    task: 'See whose turn it is. If it is yours, press End turn.',
    targets: ['panel-initiative'],
    parts: ['turn-wolf', 'turn-scout', 'turn-foot'],
    openers: RAIL('initiative'),
  },
  END,
];

/** The note that asks for the concentration save, at the sheet's foot (FootStrips). */
export const CON_SAVE = 'con-save';
/** An attack's result that waits for Apply. */
export const ATTACK_RESULT = 'attack-result';
/** A card of an attack or a reaction (CombatPrompts, TurnPrompts): it takes the map's place as what a step points at. */
export const COMBAT_CARD = 'combat-card';
/** On a phone the card would cover them, at the top of the panel: it stands under them, and under the field a press on them opens. */
const SHEET_HP = { ...PANEL_SHEET, targets: ['sheet-hp-panel', 'sheet-hp', 'panel-sheet'] };

/** The Wolf's attack where the app rolls it. */
const BITE = { task: 'Press the Wolf, then Bite, then the Scout.', phone: 'Press the Wolf, then its bar at the bottom. Press Bite, then the Scout.' };

/** The practice campaign's fight, the same steps in each way to play. Its last step keeps the way for a campaign of the DM's own (PracticeTour.tsx). */
export const FIGHT_TOUR: readonly TourStep[] = [
  {
    id: 'bite',
    title: 'The Wolf’s Bite',
    folds: true,
    body: `The Wolf attacks the Scout. Changing Digital, Hybrid or At the table restarts the fight. ${DONE_OR_SKIP}`,
    moment: 'start',
    ways: {
      digital: BITE,
      hybrid: BITE,
      table: { task: 'Roll at the table: d20 + 4 against the Scout’s Armor Class of 13. On a hit, press Done.' },
    },
    targets: ['map'],
    tokens: ['Wolf', 'Scout'],
    brings: 'entry-bite',
  },
  {
    id: 'damage',
    title: 'Damage',
    body: '',
    moment: 'damage',
    ways: {
      digital: { task: 'Look at the hit points: the app has taken the damage off.', ...SHEET_HP },
      hybrid: { task: 'Press Apply on the Attack card.', targets: [ATTACK_RESULT, 'map'] },
      table: { task: 'Roll 2d4 + 2. Press the hit points, type it in and press Damage.', ...SHEET_HP },
    },
    targets: ['map'],
    tokens: ['Wolf', 'Scout'],
  },
  {
    id: 'save',
    title: 'A saving throw',
    body: 'The Scout concentrates on a spell. Damage asks for a Constitution save, DC 10: the CON save note at the foot of the sheet.',
    moment: 'save',
    ways: {
      // The page of the Scout's player rolls it; with nobody there, Roll stays.
      digital: { task: 'Read the CON save note: the app rolls. If it shows Roll, press it. Under 10 the spell ends. Then close that note.' },
      hybrid: { task: 'Press Roll in the CON save note, roll your d20 and type it in. Then close that note.' },
      table: { task: 'Roll d20 + 2. Under 10 press Let it end in the CON save note. From 10 on close that note.' },
    },
    ...PANEL_SHEET,
    targets: [CON_SAVE, 'panel-sheet'],
    // Once the note is closed.
    parts: ['sheet-hp'],
  },
  {
    id: 'turn',
    title: 'Next turn',
    body: 'Initiative says who acts. Next turn passes it on, here to the Scout.',
    moment: 'turn',
    ways: {
      digital: { task: 'Press Next turn. The app counts durations and movement.' },
      hybrid: { task: 'Press Next turn. The app counts durations and movement.' },
      table: { task: 'Press Next turn. Durations and movement are yours to count.' },
    },
    targets: ['panel-initiative'],
    parts: ['turn-wolf', 'turn-scout', 'turn-foot'],
    openers: RAIL('initiative'),
  },
  {
    id: 'reaction',
    title: 'A reaction',
    folds: true,
    body: 'The Scout stands beside the Wolf. Leaving its reach allows an opportunity attack.',
    moment: 'reaction',
    ways: {
      digital: { task: 'Drag the Scout two squares away. A card asks if the Wolf attacks.' },
      hybrid: { task: 'Drag the Scout two squares away. The app offers the Wolf’s attack: press the line at the foot.' },
      table: { task: 'Drag the Scout two squares away. Nothing asks: you call the attack.' },
    },
    targets: ['map'],
    tokens: ['Wolf', 'Scout'],
  },
  {
    id: 'choose',
    title: 'Your way to play',
    moment: 'start',
    body: 'That was one fight, three ways. Keep the one that fits your table.',
    folds: true,
    targets: ['map'],
  },
];

/** What the players see and press, tried by the DM alone: View looks through their tokens, and the Scout's sheet is a player's. */
export const SIDE_TOUR: readonly TourStep[] = [
  {
    id: 'intro',
    title: 'The player’s side',
    moment: 'start',
    body: 'What your players see and press. You need no second account: View looks through their eyes, and the Scout is a player’s character.',
    task: DONE_OR_SKIP,
    targets: [],
  },
  {
    id: 'view',
    title: 'Through their eyes',
    body: 'View, the button with the eye at the top, shows the map as the players are sent it: their fog, their light and no hidden tokens.',
    task: 'Open View and choose All player tokens.',
    keeps: 'view',
    folds: true,
    targets: ['as-player'],
  },
  {
    id: 'token',
    title: 'Their token',
    folds: true,
    body: 'A player drags a token of their own while the session is live. On a touch screen they press it and drag.',
    task: 'Drag the Scout a few squares.',
    moment: 'fight',
    keeps: 'view',
    targets: ['map'],
    tokens: ['Scout'],
  },
  {
    id: 'sheet',
    title: 'Their character sheet',
    body: 'Pressing the token opens the sheet, and so does Party. They press an ability, a skill or an attack’s dice to roll.',
    task: 'Press an ability on the Scout’s sheet.',
    // Its restart closes the opportunity attack the drag before it may have asked for.
    moment: 'start',
    spot: ABILITIES,
    keeps: 'view',
    ...PANEL_SHEET,
  },
  {
    id: 'log',
    title: 'Their dice and chat',
    body: 'Players read rolls and messages under Dice, but never your secret rolls. They roll dice, write to the table and whisper there.',
    task: 'Roll a d20 and find it in the list.',
    keeps: 'view',
    targets: ['panel-log'],
    parts: ['log-foot'],
    openers: RAIL('log'),
  },
  {
    id: 'turn',
    title: 'Their turn',
    body: 'The foot of Initiative says whose turn it is. On their own turn a player has End turn there, where you have Next turn.',
    task: 'See whose turn it is.',
    moment: 'fight',
    keeps: 'view',
    targets: ['panel-initiative'],
    parts: ['turn-wolf', 'turn-scout', 'turn-foot'],
    openers: RAIL('initiative'),
  },
  {
    id: 'back',
    title: 'Back to your view',
    body: 'Looking through the players, you can move and roll, but not choose a target. Your own view can.',
    task: 'Open View and choose Nobody (DM view).',
    keeps: 'view',
    folds: true,
    targets: ['as-player'],
  },
  {
    id: 'target',
    title: 'Choosing a target',
    body: 'A player presses an attack’s d20 or casts a spell on the sheet, then presses a creature on the map.',
    task: 'Press the d20 under Shortbow, then press the Wolf on the map.',
    moment: 'fight',
    spot: SHORTBOW,
    tokens: ['Wolf'],
    ...PANEL_SHEET,
  },
  // The last one: it leaves the Spell area tool in hand, which takes the next press on the map.
  {
    id: 'place-area',
    title: 'A spell’s area',
    body: 'A spell with an area has a Place area button on the sheet. It shows the shape on the map and spends nothing. Your players find the Player’s tour in their More menu.',
    task: 'Press Burning Hands, then Place area, then a spot on the map.',
    moment: 'start',
    spot: BURNING_HANDS,
    tokens: ['Scout'],
    ...PANEL_SHEET,
  },
];

export const TOURS: Record<TourKind, readonly TourStep[]> = { map: MAP_TOUR, build: BUILD_TOUR, player: PLAYER_TOUR, fight: FIGHT_TOUR, side: SIDE_TOUR };

/** Said at the card's foot, before "3 of 20". */
export const TOUR_NAMES: Record<TourKind, string> = { map: 'On the map', build: 'Build a scene', player: 'Player’s tour', fight: 'One fight, three ways', side: 'The player’s side' };

export const NO_TOKEN_HINT = 'No token on this scene is yours yet. The DM gives you one. Skip this step until then.';
export const NO_TARGET_HINT = 'This campaign keeps attacks at the table, so a press only rolls the dice. Skip this step.';
export const NOT_LIVE_HINT = 'Tokens wait for the DM to start the session. Skip this step, or try it once the session is live.';

/** The line under a step's text: what to try (in the practice campaign), or why it cannot be tried yet. */
export function stepNote(step: TourStep, context: TourContext): { kind: 'task' | 'hint'; text: string } | null {
  if (step.needs === 'targets') {
    if (!context.aims) return { kind: 'hint', text: NO_TARGET_HINT };
  } else if (step.needs) {
    if (!context.ownsToken) return { kind: 'hint', text: NO_TOKEN_HINT };
    if (step.needs === 'moving-token' && context.practice && !context.live) return { kind: 'hint', text: NOT_LIVE_HINT };
  }
  return context.practice && step.task ? { kind: 'task', text: step.task } : null;
}

/** The anchor of a row of the sheet by its name: `attack-shortbow`, on a creature's `entry-bite`. */
export const tourAnchor = (kind: string, name = ''): string => `${kind}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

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
  /** Scrolls an element its container holds out of view into it. True once it stands where it stood at the last look. `press`: what the step asks to press, shown whole. */
  scrollIn: (el: Element, press?: boolean) => boolean;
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
export async function revealStep(step: Pick<TourStep, 'targets' | 'openers' | 'folds' | 'spot'>, dom: TourDom, cancelled: () => boolean = () => false): Promise<Element | null> {
  if (step.targets.length === 0) return null;
  // A tool's card the step before left open stands where this one's card goes. Not the one this step is in.
  const own = (el: Element) => { const card = el.closest('[data-rail-card]:not(body)'); return !!card && step.targets.some((anchor) => dom.find(anchor).some((at) => card.contains(at))); };
  const left = (anchor: string) => dom.find(anchor).filter((el) => dom.shown(el) && !own(el));
  const tools = [...left(CLOSE_TOOLS), ...(step.targets.includes('grid') ? [] : dom.find('grid').filter((el) => dom.open(el)))];
  // Everything over the map that says it folds: a panel, and on a phone a card of the rail's.
  const over = step.folds ? left(FOLD_PANEL) : [];
  const cover = useTableChrome.getState().mapCover;
  new Set([...tools, ...over]).forEach((el) => dom.press(el));
  if (step.folds) {
    if (over.length > 0) {
      // Until it has slid away and the map counts its room as free; a phone's map tools come back only then.
      await dom.wait(() => useTableChrome.getState().mapCover !== cover && dom.find(FIT_MAP).length > 0);
      // A Library panel's close goes back to the tab's panel it stood over: that one folds next.
      const under = left(FOLD_PANEL).filter((el) => !over.includes(el));
      under.forEach((el) => dom.press(el));
      if (under.length > 0) await dom.wait(() => left(FOLD_PANEL).length === 0);
    }
    // Then the whole map in the room that is free now: the creatures stood under the panel, or off screen after a drag.
    if (!cancelled()) dom.find(FIT_MAP).forEach((el) => dom.press(el));
  }
  // The one thing to press, opened first; gone from this sheet, the step points at the rest of it.
  if (step.spot && !cancelled()) {
    const spot = await openUp([step.spot.anchor], step.spot.openers, dom, cancelled);
    if (spot) {
      // A sheet that is still opening has not its height yet, so the first scroll counts on room that goes again.
      await dom.wait(() => cancelled() || dom.scrollIn(spot, true));
      return cancelled() ? null : spot;
    }
  }
  return openUp(step.targets, step.openers, dom, cancelled);
}

/** Presses `openers` until one of `targets` is on screen, and answers it. */
async function openUp(targets: readonly string[], openers: readonly string[] = [], dom: TourDom, cancelled: () => boolean): Promise<Element | null> {
  const target = () => {
    for (const anchor of targets) dom.find(anchor).forEach((el) => dom.scrollIn(el));
    return findShown(targets, dom);
  };
  // A row of More scrolled out of sight by an earlier step is scrolled back first.
  const pressable = (anchor: string) => dom.find(anchor).find((el) => { dom.scrollIn(el); return dom.shown(el) && !dom.open(el); });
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

const stood = new WeakMap<Element, number>();

/** The page itself. */
export const pageDom: TourDom = {
  find: (anchor) => Array.from(document.querySelectorAll(`[data-tour~="${anchor}"]`)),
  shown: (el) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    if (getComputedStyle(el).visibility === 'hidden' || el.closest('.panel-away') || el.closest('[inert]')) return false;
    // The middle of the part on screen: a group taller than a short screen still counts.
    const [left, right] = [Math.max(box.left, 0), Math.min(box.right, window.innerWidth)];
    const [top, bottom] = [Math.max(box.top, 0), Math.min(box.bottom, window.innerHeight)];
    if (right <= left || bottom <= top) return false;
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    // Covered by a sheet or a dialog: the press would land on that. The tour's own card is looked through: it moves as the target
    // goes. So is the small bar of a picked token, which stands on the map.
    const hit = document.elementsFromPoint?.(x, y).find((at) => !at.closest('[data-tour-card], [data-token-bar]'));
    return !hit || el.contains(hit);
  },
  open: (el) => el.getAttribute('aria-expanded') === 'true' || el.getAttribute('aria-selected') === 'true',
  press: (el) => (el as HTMLElement).click(),
  scrollIn: (el, press) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || getComputedStyle(el).visibility === 'hidden' || el.closest('.panel-away') || el.closest('[inert]')) return false;
    // Clear of the fade over a scrolling list's edge too.
    const { style } = el as HTMLElement;
    const was = style.scrollMarginBlock;
    // Under its whole head a phone's sheet leaves less room than such a row takes, and 'nearest' leaves that where it is. Scrolled to the
    // row's top the head folds and there is room for all of it; less air above keeps it scrolled, or the head would open again.
    let list = press ? el.parentElement : null;
    while (list && !/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
    const tall = !!list && box.height + 56 > list.clientHeight;
    style.scrollMarginBlock = press ? '0.5rem 3rem' : '3rem';
    el.scrollIntoView?.({ block: tall ? 'start' : 'nearest', inline: 'nearest' });
    style.scrollMarginBlock = was;
    const { top } = el.getBoundingClientRect();
    const still = stood.get(el) === top;
    stood.set(el, top);
    return still;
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
/** The window event a step sends that is not about a player's view: the map's View goes back to Nobody (DM view). */
export const TOUR_OWN_VIEW_EVENT = 'mistwarden:tour-own-view';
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

/** Whether this device still has the offer of the tour: until it is started or the offer is closed (tourAnswered). */
export const offersTour = (): boolean => !optionalStorage.getItem(TOUR_OFFERED_KEY);
export const tourAnswered = (): void => optionalStorage.setItem(TOUR_OFFERED_KEY, '1');

export function saveTour(campaignId: string, kind: TourKind, step: number): void {
  optionalStorage.setItem(TOUR_KEY, JSON.stringify({ campaignId, kind, step }));
}

export function clearTour(): void {
  optionalStorage.removeItem(TOUR_KEY);
}

// ── The DM's finished chapters ──

const doneKey = (campaignId: string) => `mistwarden.tour-done:${campaignId}`;

/** The tours gone through to their end on this device, for the list's check marks. */
export function loadDone(campaignId: string): string[] {
  try {
    const saved: unknown = JSON.parse(optionalStorage.getItem(doneKey(campaignId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((kind) => typeof kind === 'string') : [];
  } catch {
    return [];
  }
}

export function saveDone(campaignId: string, kind: TourKind): void {
  optionalStorage.setItem(doneKey(campaignId), JSON.stringify([...new Set([...loadDone(campaignId), kind])]));
}
