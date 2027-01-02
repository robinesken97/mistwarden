// ============================================
// What a player is sent of a token: the field rule every token goes through,
// and the identity mask for an obscured token they do not control.
// Byte-identical in backend/src/utils and frontend/src/utils
// (visionParity.test.ts checks), so the GM's Player Preview can show exactly
// what the server sends.
//
// Both are built from lists of what a recipient may have, never by copying
// the token and deleting what they may not, so a field added to tokens later
// is not sent to players until someone adds it to a list.
//
// The GM marks a token obscured to say "you can see something is there, but
// not what". The masked token is built from a list of what a recipient may
// know, never by copying the token and blanking fields: a field added to
// tokens later is then left out of the mask by default, where a blanked copy
// would forward it. Kept: the id, where it stands, how big it is, which plane
// it is on, whether it is visible, and the flag itself, so a client can draw
// a shape and a question mark in the right place. Everything else is a
// neutral default. No name or picture. No conditions or metadata. No
// character or template link, because the client's character-sheet cache
// would otherwise name it and show its hit points. No disposition, because
// the ring drawn around a token encodes it. No hit points. No controller,
// because the campaign roster maps a user id to a name. The plain creature
// kind, because a player-type token is somebody's character. No facing, no
// initiative, the plain display mode. The light it carries is kept: every
// browser it is sent to counts that light, as the server does. No mount.
// ============================================

import { sideKnown, type Side } from './rules/effects/aura';
import type { SiegeSent } from './rules/siegeWeapons';
import { statBlockIcon } from './tokenIcons';
import { sightSquares, type FormSight } from './visibilityRule';

/** The fields the rule and the mask read; any token shape with them will do. */
export interface MaskableToken {
  id: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  layer: string;
  visible: boolean;
  name: string;
  imageUrl: string;
  rotation: number;
  conditions: string[];
  metadata: Record<string, unknown>;
  characterId?: string | null;
  controlledBy?: string | null;
  type?: string;
  disposition?: unknown;
  hp?: unknown;
  showHpBar?: boolean;
  initiative?: number | null;
  displayMode?: string;
  creatureTemplateId?: string | null;
  obscured?: boolean;
  notes?: unknown;
  statBlock?: unknown;
  sightRadius?: unknown;
  /** Sight the effects on the creature give (a Darkvision spell); never sent as itself, only folded into `sightRadius` for the controller. */
  effectSightRadius?: unknown;
  /** Mistwarden, 2026-12-14: the other senses, like `sightRadius` the controller's alone (see tokenSentTo). */
  blindsightRadius?: unknown;
  truesightRadius?: unknown;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  formSight?: FormSight | null;
  light?: unknown;
  mountedOn?: string | null;
  mountActs?: 'withRider' | 'alone' | null;
  icon?: string | null;
  nameHidden?: boolean;
  visionEnabled?: boolean;
  revealedTo?: string[];
  /** Mistwarden, 2026-12-13: the conditions of `conditions` only the GM sees; itself never sent. */
  hiddenConditions?: string[];
  /** Mistwarden, 2026-12-13: how high the token flies, in feet; absent or 0 on the ground. */
  elevation?: number;
  /** Mistwarden, 2027-01-01: the whole party's one token on a travel map. A place's `sceneId` and `hiddenGround` are the DM's alone: in neither list. */
  party?: boolean;
  /** Worked out by tokenSentTo, never stored: at 0 hit points or fewer, sent where `hp` is not. */
  down?: boolean;
  /** Worked out by tokenSentTo, never stored: the stat block's actions, bonus actions and reactions, for the controller alone. */
  statActions?: StatAction[];
  /** It acts only for its owner's bonus action (a stat block's `growth.bond`): sent to its controller alone. */
  onCommand?: true;
  /** Mistwarden, 2027-01-02: the facts of its stat block the GM shares with the players (services/sharedFacts.ts); itself never sent. */
  sharedFacts?: unknown;
  /** In another creature's form by a spell: its stat block is not its own just now. Never sent. */
  turned?: unknown;
  /** Worked out by tokenSentTo, never stored: those facts in words, for whoever is sent the token whole. */
  facts?: FactSent[];
  /** Mistwarden, 2026-12-25: the spell that summoned the creature, as stored (services/summons.ts); the controller is sent a `SummonSent` of it. */
  summon?: unknown;
  /** Mistwarden, 2027-01-02: the siege weapon an object is, as stored (rules/siegeWeapons.ts); who is sent its name is sent a `SiegeSent` of it. */
  siege?: unknown;
}

// ── Facts of a stat block the GM shares ──

/** The kinds of defense a fact can be about (services/shownDefenses.ts). */
export const DEFENSE_FACTS = ['immunity', 'resistance', 'vulnerability', 'conditionImmunity'] as const;
/** One fact the GM shares: read off the creature as it is now, but for a defense, which is kept in the words it was shared in. A trait's text may name the creature, so it goes along only where the GM says so. */
export type SharedFact = { kind: 'ac' } | { kind: 'hp' } | { kind: (typeof DEFENSE_FACTS)[number]; what: string } | { kind: 'trait'; name: string; withText?: true };
/** A shared fact as the players are sent it: "13", "Badly hurt", "fire", "Pack Tactics" with its text. */
export interface FactSent { kind: SharedFact['kind']; text: string; description?: string }

/** The facts stored on a token; none for a value that cannot be read. */
export function readSharedFacts(stored: unknown): SharedFact[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((f: { kind?: unknown; what?: unknown; name?: unknown; withText?: unknown } | null): SharedFact[] => {
    const defense = DEFENSE_FACTS.find((kind) => kind === f?.kind);
    if (f?.kind === 'ac' || f?.kind === 'hp') return [{ kind: f.kind }];
    if (defense) return typeof f?.what === 'string' ? [{ kind: defense, what: f.what }] : [];
    return f?.kind === 'trait' && typeof f.name === 'string' ? [{ kind: 'trait', name: f.name, ...(f.withText === true && { withText: true }) }] : [];
  });
}

/** How a creature looks, in place of its hit points; null where its token keeps none. */
export function hitPointWord(hp: unknown): string | null {
  const { current, max } = (hp ?? {}) as { current?: unknown; max?: unknown };
  if (typeof current !== 'number' || typeof max !== 'number' || max <= 0) return null;
  if (current <= 0) return 'Down';
  if (current >= max) return 'Unhurt';
  return current > max / 2 ? 'Hurt' : current > max / 4 ? 'Badly hurt' : 'Near death';
}

/** The facts of a token as the players are sent them: of a creature with a stat block of its own, each only while it still holds one. */
export function factsSent(token: Pick<MaskableToken, 'sharedFacts' | 'statBlock' | 'characterId' | 'hp' | 'nameHidden' | 'turned'>): FactSent[] {
  const facts = readSharedFacts(token.sharedFacts);
  // In another creature's form every one of them would tell of that one.
  if (facts.length === 0 || token.characterId || token.turned || !token.statBlock || typeof token.statBlock !== 'object') return [];
  const { ac, traits } = token.statBlock as { ac?: unknown; traits?: unknown };
  return facts.flatMap((f): FactSent[] => {
    if (f.kind === 'ac') return typeof ac === 'number' || (typeof ac === 'string' && ac) ? [{ kind: 'ac', text: String(ac) }] : [];
    if (f.kind === 'hp') return hitPointWord(token.hp) ? [{ kind: 'hp', text: hitPointWord(token.hp)! }] : [];
    if (f.kind !== 'trait') return [{ kind: f.kind, text: f.what }];
    const trait = (Array.isArray(traits) ? traits : []).find((t: { name?: unknown } | null) => t?.name === f.name) as { description?: unknown } | undefined;
    // The text of a creature whose name is hidden stays back whatever was said: it is the likeliest place for the name.
    return trait ? [{ kind: 'trait', text: f.name, ...(f.withText && token.nameHidden !== true && typeof trait.description === 'string' && { description: trait.description }) }] : [];
  });
}

/** What the controller of a summoned creature is sent of its summoning: never who cast it, nor the server's own bookkeeping. */
export interface SummonSent { spell: string; slotLevel: number | null; concentration: boolean }

/** A stored `summon` as its creature's controller is sent it, or null for none. */
function summonSent(stored: unknown): SummonSent | null {
  const s = stored as Partial<SummonSent> | null | undefined;
  if (!s || typeof s !== 'object' || typeof s.spell !== 'string') return null;
  return { spell: s.spell, slotLevel: typeof s.slotLevel === 'number' ? s.slotLevel : null, concentration: s.concentration === true };
}

/** A stored `siege` as a player is sent it: its steps and how far they are, never its numbers. */
function siegeSent(stored: unknown): SiegeSent | null {
  const s = stored as Partial<SiegeSent> | null | undefined;
  if (!s || typeof s !== 'object' || !s.kind || !Array.isArray(s.steps)) return null;
  return { kind: s.kind, steps: s.steps.map((step) => ({ do: step.do, label: step.label })), done: typeof s.done === 'number' ? s.done : 0 };
}

/** One entry of a stat block's actions as the controller is sent it (`statActions`). */
export interface StatAction { kind: 'action' | 'bonus' | 'reaction'; name: string; description: string }

const ACTION_LISTS = [['actions', 'action'], ['bonusActions', 'bonus'], ['reactions', 'reaction']] as const;

/** Whether a stat block's creature waits for its owner's command (backend services/companionTurn.ts). */
const onCommand = (statBlock: unknown): boolean => (statBlock as { growth?: { bond?: { command?: unknown } } } | null | undefined)?.growth?.bond?.command === 'bonus';

/** The actions, bonus actions and reactions of a stat block, in that order, as `statActions`. */
export function statBlockActions(statBlock: unknown): StatAction[] {
  if (!statBlock || typeof statBlock !== 'object') return [];
  return ACTION_LISTS.flatMap(([key, kind]) => {
    const list = (statBlock as Record<string, unknown>)[key];
    return Array.isArray(list)
      ? list.flatMap((e: { name?: unknown; description?: unknown } | null) => (e && typeof e.name === 'string' ? [{ kind, name: e.name, description: typeof e.description === 'string' ? e.description : '' }] : []))
      : [];
  });
}

/** Every field a masked token has, so a test can pin the exact set. */
export const MASKED_TOKEN_FIELDS = [
  'id',
  'position',
  'size',
  'layer',
  'visible',
  'obscured',
  'name',
  'imageUrl',
  'rotation',
  'conditions',
  'metadata',
  'characterId',
  'controlledBy',
  'type',
  'disposition',
  'hp',
  'showHpBar',
  'initiative',
  'displayMode',
  'creatureTemplateId',
  'light',
] as const;

export type MaskedField = (typeof MASKED_TOKEN_FIELDS)[number];

/** The token as someone who may not know what it is receives it. */
export function maskObscuredToken<T extends MaskableToken>(token: T): T {
  const masked: MaskableToken = {
    id: token.id,
    position: token.position,
    size: token.size,
    layer: token.layer,
    visible: token.visible,
    obscured: true,
    name: '',
    imageUrl: '',
    rotation: 0,
    conditions: [],
    metadata: {},
    characterId: null,
    controlledBy: null,
    type: 'npc',
    disposition: null,
    hp: null,
    showHpBar: false,
    initiative: null,
    displayMode: 'pog',
    creatureTemplateId: null,
    // The light it carries, since the server counts it for whoever is sent
    // the token (carriedLightCounts): a torch says something is there, not
    // what.
    light: token.light ?? null,
  };
  // Whatever fields T has beyond these are exactly what the mask leaves out.
  return masked as T;
}

/**
 * Every field a player may be sent of a token they may see. The copy a
 * player gets is built from this list, never by copying the token and
 * deleting the GM's fields, so a field added to tokens later is not sent
 * until it is added here. Of these, `hp` goes only to the controller or with
 * the bar on, and `sightRadius` and `creatureTemplateId` only to the
 * controller, and `visionEnabled` too. Left out: `notes` and `statBlock`,
 * the GM's, and `revealedTo`, whose names are the GM's to know. `metadata` is
 * sent: only the GM writes it, and a player who may see the token may read it.
 */
export const PLAYER_TOKEN_FIELDS = [
  'id',
  'characterId',
  'name',
  'imageUrl',
  'position',
  'size',
  'layer',
  'visible',
  'controlledBy',
  'rotation',
  'conditions',
  'metadata',
  'type',
  'disposition',
  'hp',
  'showHpBar',
  'initiative',
  'sightRadius',
  'blindsightRadius',
  'truesightRadius',
  'seesInvisible',
  'ignoresMagicalDarkness',
  'formSight',
  'displayMode',
  'creatureTemplateId',
  'obscured',
  'light',
  'mountedOn',
  'mountActs',
  'icon',
  'visionEnabled',
  'elevation',
  'party',
] as const satisfies readonly (keyof MaskableToken)[];

/**
 * The token as a recipient who does or does not control it is sent it: the
 * fields in PLAYER_TOKEN_FIELDS, so never the GM's notes or the stat block,
 * hit points only for their own token or one whose bar is on, darkvision and
 * the creature template link only for their own, and an obscured token they
 * do not control through the mask above. The server applies this before
 * sending; the GM's Player Preview applies it to show the same thing.
 *
 * The mount a rider is on is named only when `mountSent`, that is when the
 * recipient is sent the mount too: the id of a hidden mount would tell them
 * something is there. A hidden mount's rider is still sent, as any visible
 * token is; it just arrives riding nothing.
 *
 * Mistwarden, 2026-11-27, changed 2026-12-22: the symbol a token with no
 * picture is drawn with is sent to its controller worked out, the token's own
 * or its stat block's creature type's (utils/tokenIcons.ts), since the stat
 * block is not sent. Anyone else is sent only a symbol the GM set, else none
 * (drawn as a person). A name the GM hides (`nameHidden`, itself never sent)
 * goes to nobody but the controller.
 *
 * Mistwarden, 2026-12-05: an obscured token the GM has `revealed` to this
 * recipient (its `revealedTo`, itself never sent) reaches them unmasked and
 * as not obscured, so their client draws it as any other token; it is not
 * theirs, so hit points, darkvision and a hidden name stay as for anyone. *
 * Mistwarden, 2026-12-05, kept by Robin 2026-12-13: a token whose hit points
 * are kept back is sent `down: true` once they are 0 or fewer, never the
 * numbers, so the table sees a creature drop. The numbers and the bar stay
 * all or nothing. Where `hp` is sent, the client works out down from that.
 *
 * Mistwarden, 2026-12-13: the conditions the GM marks DM only
 * (`hiddenConditions`, itself never sent) are taken out of `conditions` for
 * every player, the controller too, matched as the badges match a name
 * (trimmed, any case).
 *
 * Mistwarden, 2026-12-14: `blindsightRadius`, `truesightRadius`, `seesInvisible`
 * and `ignoresMagicalDarkness` are senses like `sightRadius`: only their
 * controller is sent them, nobody needs another creature's.
 *
 * Mistwarden, 2026-12-14: the controller acts with a creature (a summon, one
 * an effect hands them: Dominate Person), so they are sent its stat block's
 * actions, bonus actions and reactions as `statActions`, with its name and
 * hit points; never the stat block itself (Robin 13.12., p06 Q1 a).
 *
 * Mistwarden, 2026-12-25: a creature a spell summoned carries `summon`. Its
 * controller is sent the spell, the slot and whether it needs concentration
 * (`SummonSent`), not the caster; nobody else is told that it was summoned.
 *
 * Mistwarden, 2027-01-02: the facts of its stat block the GM shares (`sharedFacts`, itself never sent) go in words as `facts` to
 * whoever is sent the token whole, each alone: an obscured creature's stay back with the rest of it (factsSent).
 *
 * Mistwarden, 2026-12-18: the sheet a token is bound to (`characterId`) is
 * named only where `sheetNamed` says the recipient may know it (on the
 * server services/sheetHp.ts sheetIdsSentTo: they read the sheet whole, or
 * are sent its hit points, which name it anyway), and always to the
 * controller; to anyone else it goes as null, so a token bound to an NPC
 * sheet does not hand its id to the table. Left out, it is false: a caller
 * that forgets it can only hide too much.
 *
 * Mistwarden, 2026-12-25: a token whose name is hidden names its sheet to
 * nobody but the controller and the sheet's own owner (`sheetNamed` is
 * 'owner') either: the link would tell the name.
 */
export function tokenSentTo<T extends MaskableToken>(token: T, own: boolean, mountSent = false, revealed = false, sheetNamed: boolean | 'owner' = false, sides?: ReadonlyMap<string, Side>): T {
  const listed = PLAYER_TOKEN_FIELDS.filter((field) => field in token).map((field) => [field, token[field]]);
  // Whatever fields T has beyond the list are exactly what this leaves out.
  const sent = Object.fromEntries(listed) as T;
  if (!mountSent) {
    delete sent.mountedOn;
    delete sent.mountActs;
  }
  if (!own && (!sheetNamed || (token.nameHidden === true && sheetNamed !== 'owner')) && sent.characterId) sent.characterId = null;
  if (!(own || token.showHpBar === true)) {
    delete sent.hp;
    const hp = token.hp as { current?: unknown } | null | undefined;
    // A bound token's own are out of date: its sheet's count.
    if (!token.characterId && typeof hp?.current === 'number' && hp.current <= 0) sent.down = true;
  }
  // The creature's type is its controller's to know: anyone else is sent only a symbol the GM chose.
  const icon = token.icon || (own ? statBlockIcon(token.statBlock) : null);
  if (icon) sent.icon = icon;
  else delete sent.icon;
  if (!own && token.nameHidden === true) sent.name = '';
  // The controller is sent the sight that counts: its own or its effects', whichever reaches farther (visibilityRule.ts sightSquares).
  // In a form it is the form's darkvision that is read (formSensed), so what an effect gives goes there.
  if (own && sent.formSight) sent.formSight = { ...(sent.formSight as FormSight), darkvision: sightSquares(token) };
  else if (own && sightSquares(token) > sightSquares(sent)) sent.sightRadius = sightSquares(token);
  const actions = own ? statBlockActions(token.statBlock) : [];
  if (actions.length > 0) sent.statActions = actions;
  if (own && onCommand(token.statBlock)) sent.onCommand = true;
  const facts = factsSent(token);
  if (facts.length > 0) sent.facts = facts;
  const summon = own ? summonSent(token.summon) : null;
  if (summon) sent.summon = summon;
  // What kind of weapon it is would tell a hidden name.
  const siege = own || token.nameHidden !== true ? siegeSent(token.siege) : null;
  if (siege) sent.siege = siege;
  if (Array.isArray(token.hiddenConditions) && token.hiddenConditions.length > 0 && Array.isArray(sent.conditions)) {
    const hidden = new Set(token.hiddenConditions.map((c) => c.trim().toLowerCase()));
    sent.conditions = sent.conditions.filter((c) => !hidden.has(c.trim().toLowerCase()));
  }
  if (!own) {
    delete sent.sightRadius;
    delete sent.blindsightRadius;
    delete sent.truesightRadius;
    delete sent.seesInvisible;
    delete sent.ignoresMagicalDarkness;
    delete sent.formSight;
    delete sent.visionEnabled;
    // The link resolves to a library entry, whose stat block and true name
    // the GM may have renamed the token to hide.
    delete sent.creatureTemplateId;
  }
  const out = own || token.obscured !== true ? sent : revealed ? { ...sent, obscured: false } : maskObscuredToken(sent);
  // The copy a player is sent holds no conditions the GM keeps DM only and an obscured one holds none at all, so
  // whether invisibility hides it is decided on the token and noted on the copy, where only the sight rule reads it: never sent.
  if (!own) HIDDEN_INVISIBLE.set(out, hiddenByInvisibility(token, sides));
  return out;
}

/** Whether invisibility hides the creature each copy of tokenSentTo was made of, so the sight rule knows it though the copy shows no condition. Never serialised. */
const HIDDEN_INVISIBLE = new WeakMap<object, boolean>();

/** Whether a token carries the Invisible condition (matched trimmed, any case). Drawn faded for players. */
export function isInvisibleToken(token: { conditions?: unknown }): boolean {
  return Array.isArray(token.conditions) && token.conditions.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'invisible');
}

type SidedToken = Parameters<typeof sideKnown>[0];

/**
 * Whether a token is on the players' side (rules/effects/aura.ts sideOf). `sides`: what is known of it besides the token. A side that is
 * not known is no ally's: a caller that forgets it can only hide too much.
 * shortcut: a member demoted to spectator stays named on their tokens, which then still count as allies where no side is told; tell it (services/sides.ts sidesForSight) if that ever matters.
 */
export const isAllyToken = (token: SidedToken, sides?: ReadonlyMap<string, Side>): boolean => sideKnown(token, sides) === 'party';

/**
 * Whether the Invisible condition hides a token from players: an invisible
 * creature not on their side, or a copy tokenSentTo made of one. Allies see
 * each other (Robin 2026-12-14): an invisible ally is judged as any visible
 * token, walls and darkness still apply, and its torch counts again. The GM's
 * hide (`visible: false`) is separate and unchanged.
 * shortcut: a player's browser cannot see a DM-only Invisible or an obscured copy, so for a hostile bearer of that kind its carried-light count can differ from the server's for a player with several tokens where just one perceives the bearer; send a flag only if that ever matters.
 */
export function hiddenByInvisibility(token: SidedToken & { conditions?: unknown }, sides?: ReadonlyMap<string, Side>): boolean {
  return HIDDEN_INVISIBLE.get(token) ?? (isInvisibleToken(token) && !isAllyToken(token, sides));
}
