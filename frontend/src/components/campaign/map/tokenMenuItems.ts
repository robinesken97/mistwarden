// ============================================
// The token menu as data: what a viewer is offered on a token, in order,
// with what each item does. The menu a right-click or a long-press opens on
// the map draws this list, and whether there is a menu at all is whether the
// list has anything in it, so the two cannot disagree.
//
// Groups, between hairlines, in this order: this token's play, the fight, its
// place, what players see, the token itself, and Remove alone. What the DM
// needs seldom stands in "More", in the same order of groups.
//
// Pure: no React, no DOM. What a viewer may do is decided by the caller
// (utils/tokenCharacter, MapCanvas's move rule) and handed in.
// ============================================

import { type ComponentType } from 'react';
import { AlarmClock, Bookmark, BookOpen, Castle, Copy, Dices, Ellipsis, Eye, EyeOff, Footprints, Ghost, Heart, HeartCrack, HeartPlus, Infinity as LastingIcon, Link, Map as MapIcon, MoveRight, MoveVertical, PawPrint, Pencil, RotateCcw, RotateCw, Scaling, ScrollText, Search, Skull, Sparkles, Sun, Swords, Tag, Trash2, type LucideIcon, Undo2, VenetianMask, WandSparkles, Waves, Wind, Zap } from 'lucide-react';
import { CampaignRole, TokenLayer, TokenType, type Token } from '@/types';
import { submenuRows, type MenuAction, type MenuItem, type SubmenuChoice } from '@/components/ui/menu';
import { gmTokenControls } from '@/utils/gmTokenMenu';
import { ROTATION_STEP } from '@/utils/tokenRotation';
import type { Weakness } from '@/utils/rules/creatureTraits';
import { WEAKNESS_LABEL, type CreatureMenuView } from './creatureMenu';
import HideSymbol from './HideSymbol';
import { HIDE, HIDE_HINT, STOP_HIDING } from '../sneaking';
import { TOKEN_SIZES, sizeLabel } from './tokenResize';

/** What the menu's items do, each given the token the menu is open on. */
export interface TokenMenuActions {
  viewSheet: (token: Token) => void;
  /** Opens the stat block of a creature without a sheet; left out in Player Preview, where no block is drawn. */
  statBlock?: (token: Token) => void;
  /** Opens Apply effect with the token as the source (ApplyEffectDialog.tsx). */
  applyEffect?: (token: Token) => void;
  /** The DM's lasting change on this token's character. */
  lastingChange?: (token: Token) => void;
  /** Rolls from the token's character's sheet. */
  rollCharacter: (token: Token) => void;
  /** Temporary hit points, for its character or for the creature itself. */
  grantTemporaryHp: (token: Token) => void;
  /** Turns the token by `step` degrees, clockwise when positive. */
  rotate: (token: Token, step: number) => void;
  /** The GM makes the token `cells` squares a side (map/tokenResize.ts). */
  resize: (token: Token, cells: number) => void;
  /** The GM's rolls for a creature with no character. */
  rollCreature: (token: Token) => void;
  edit: (token: Token) => void;
  addToInitiative: (token: Token, mapId: string) => void;
  duplicate: (token: Token) => void;
  saveAsTemplate: (token: Token) => void;
  setVisible: (token: Token, visible: boolean) => void;
  setObscured: (token: Token, obscured: boolean) => void;
  /** Mistwarden, 2026-11-27: keeps the name from players, or shows it again. */
  setNameHidden: (token: Token, hidden: boolean) => void;
  setLayer: (token: Token, layer: TokenLayer) => void;
  moveToMap: (token: Token, mapId: string) => void;
  /** Puts the token on `mountId`, to move with it as one. */
  mountOn: (token: Token, mountId: string) => void;
  /** Takes the token off its mount. */
  dismount: (token: Token) => void;
  /** How the mount this rider rides acts in a fight (services/riding.ts of the backend). */
  setMountActs?: (token: Token, acts: 'withRider' | 'alone') => void;
  /** Takes back the getting on or off of this turn. */
  takeBackRide?: (token: Token) => void;
  /** The DM brings a rider down, or asks it for the save to stay on. */
  unseat?: (token: Token, how: 'save' | 'prone' | 'feet') => void;
  /** Asks first, through the same dialog as the Token Roster. */
  remove: (token: Token) => void;
  /** Opens the Teleport card for the token (p08). */
  teleport?: (token: Token) => void;
  /** Opens the window that places what this caster summoned or raised (map/SummonWindow.tsx). */
  placeCreatures?: (token: Token) => void;
  /** Opens Push or pull for the token: forced movement (D2, map/PushDialog.tsx). */
  push?: (token: Token) => void;
  /** The GM rolls initiative for these tokens, identical creatures together. */
  rollGroup?: (tokenIds: string[]) => void;
  /** The GM says that the creature is in its lair, or is not. */
  setInLair?: (token: Token, inLair: boolean) => void;
  /** The GM says that the creature attacks recklessly until its next turn, or no longer. */
  setReckless?: (token: Token, reckless: NonNullable<CreatureMenuView['reckless']>) => void;
  /** The GM marks the creature as out of breath. */
  outOfBreath?: (token: Token) => void;
  /** The GM says that this befalls the creature. */
  weakness?: (token: Token, weakness: Weakness) => void;
  /** Opens the GM's window for a disease, a poison or a madness (AfflictionDialog.tsx). */
  afflict?: (token: Token) => void;
  /** The GM rolls Stealth for each of these, for the GM alone. */
  hide?: (tokenIds: string[]) => void;
  /** The GM says that these hide no more. */
  stopHiding?: (tokenIds: string[]) => void;
  /** Wakes a sleeper: the GM by hand, a player with a creature beside it. */
  wake?: (token: Token) => void;
  /** The token's next moves take the creatures it grapples along, or leave them. */
  setTakeAlong?: (token: Token, on: boolean) => void;
  /** A player sets how high their token is, in feet. */
  setHeight?: (token: Token, feet: number) => void;
  /** The DM asks what Find Traps cast by this creature senses (map/TrapNotices.tsx). */
  senseTraps?: (token: Token) => void;
}

/** The viewer, what they may do with this token, and the table around it. */
export interface TokenMenuView {
  /** The viewer's role in the campaign; null until it is known. */
  role: CampaignRole | null;
  /**
   * The token's character is one of this campaign's, which every member may
   * read (utils/tokenCharacter). A token keeps its character after the
   * character leaves, and then offers no sheet.
   */
  mayViewSheet: boolean;
  /** The viewer may roll from the token's character's sheet (utils/tokenCharacter). */
  mayRoll: boolean;
  /**
   * The viewer may grant temporary hit points here (utils/temporaryHp): to
   * the token's character, or the GM to a creature's token.
   */
  mayGrantTemporaryHp: boolean;
  /**
   * The viewer may turn the token, by the move rule: the GM any token at any
   * time, a player a token they control while the session is live.
   */
  mayRotate: boolean;
  /** The map on screen, or null while none is. */
  mapId: string | null;
  /** The campaign's maps, in its order; Move to scene offers all but the one on screen and the templates. */
  maps: ReadonlyArray<{ id: string; name: string; isTemplate?: boolean }>;
  /** A crossing between the planes, or a move to another map, is on its way. */
  busy: { crossing: boolean; moving: boolean };
  /**
   * What the token may get on (map/mounts.ts mountCandidates): for the GM
   * any token on its plane, for a player only their own, and only while the
   * viewer may move the token itself. None by default.
   */
  mounts?: ReadonlyArray<{ id: string; name: string }>;
  /** The token rides a mount this viewer may take it off: the GM, or a player who moves it. */
  mayDismount?: boolean;
  /** Mounted combat (5E): how the mount acts and what brings the rider down are offered. */
  ridesInFight?: boolean;
  /** Its mount acts alone; undefined where this viewer does not say how it acts (map/mounts.ts mountActsAlone). */
  mountAlone?: boolean;
  /** The token got on or off a mount this turn and stands where that left it: it may take that back. */
  rodeNow?: boolean;
  /** The viewer may move the token, so may teleport it by a spell (p08); off by default. */
  mayTeleport?: boolean;
  /** The viewer may push or pull the token: the GM, or a player with a creature of theirs to push it from (D2); off by default. */
  mayPush?: boolean;
  /** The token is a character of a 5E campaign, so may have cast a summoning spell; read for the GM alone. */
  mayPlaceCreatures?: boolean;
  /** What applies of the GM's rare actions on a creature (map/creatureMenu.ts); read for the GM alone. */
  creature?: CreatureMenuView;
  /** The token sleeps in a broken night, and the viewer is the GM or has a creature beside it (creatureMenu.ts wakerOf). Off by default. */
  mayWake?: boolean;
  /** The viewer is the token's player and may move it, so sets its height; the GM may on any creature. Off by default. */
  mayRaise?: boolean;
  /** The token grapples a creature and the viewer may move it: whether its moves take that one along (map/grapples.ts). Left out, it holds none. */
  takesAlong?: boolean;
  /** The Spirit Layer's tools are offered (spiritToolsOffered): without them a token is not sent there; one already there can come back. */
  spiritOffered?: boolean;
}

/** What the token menu is built from: the view, and what its items do. */
export interface TokenMenuContext extends TokenMenuView {
  actions: TokenMenuActions;
}

/** The heights Height offers, in feet. */
const HEIGHTS: readonly number[] = [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120];
const heightLabel = (feet: number): string => (feet === 0 ? 'On the ground' : `${feet} ft`);

const WEAKNESS_ICON: Record<Weakness, LucideIcon> = { sunlight: Sun, runningWater: Waves, stake: Heart };

/** A command the token menu offers. */
function command(
  id: string,
  label: string,
  icon: ComponentType<{ className?: string }>,
  run: () => void,
  extra: Pick<MenuAction, 'tone' | 'title' | 'keepsOpen' | 'busy' | 'checked'> = {},
): MenuAction {
  return { kind: 'command', id, label, icon, run, ...extra };
}

/** A row that opens `children`; none without any. */
function submenu(id: string, label: string, icon: LucideIcon, children: SubmenuChoice[], value?: string): MenuItem[] {
  return children.length > 0 ? [{ kind: 'command', id, label, icon, value, children }] : [];
}

/** The groups that have rows, a hairline between them. */
function grouped(groups: ReadonlyArray<[string, MenuItem[]]>): MenuItem[] {
  return groups.filter(([, rows]) => rows.length > 0)
    .flatMap(([id, rows], i): MenuItem[] => (i > 0 ? [{ kind: 'separator', id: `separator-${id}` }, ...rows] : rows));
}

export function tokenMenuItems(token: Token, ctx: TokenMenuContext): MenuItem[] {
  const act = ctx.actions;
  const isGM = ctx.role === CampaignRole.GM;
  const type = token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);
  const controls = gmTokenControls(type);
  const { mapId } = ctx;

  const play: MenuItem[] = [];
  const fight: MenuItem[] = [];
  const place: MenuItem[] = [];
  const see: MenuItem[] = [];
  const itself: MenuItem[] = [];
  const remove: MenuItem[] = [];
  /** The DM's rare entries, by group, for "More". */
  const rare: Record<'play' | 'fight' | 'place' | 'itself', SubmenuChoice[]> = { play: [], fight: [], place: [], itself: [] };

  if (ctx.mayWake) play.push(command('wake', 'Wake', AlarmClock, () => act.wake?.(token)));

  // The character's sheet and rolls, by the same rules as the initiative
  // tracker's menu.
  if (token.characterId && ctx.mayViewSheet) play.push(command('view-sheet', 'View Character Sheet', ScrollText, () => act.viewSheet(token)));
  // As a press does (tokenPress.ts): the block of a creature without a sheet to open.
  if (isGM && token.statBlock && !(token.characterId && ctx.mayViewSheet) && act.statBlock) {
    const statBlock = act.statBlock;
    play.push(command('stat-block', 'Stat block', BookOpen, () => statBlock(token)));
  }
  if (token.characterId && ctx.mayRoll) play.push(command('roll', 'Roll', Dices, () => act.rollCharacter(token)));
  // A creature's own rolls. The `characterId` check is what keeps a token
  // typed NPC and bound to a character (a companion, or a PC the GM re-typed)
  // from offering Roll twice: it rolls from the sheet, above.
  if (isGM && type === TokenType.NPC && !token.characterId) play.push(command('roll-creature', 'Roll', Dices, () => act.rollCreature(token)));
  if (isGM && act.applyEffect) {
    const applyEffect = act.applyEffect;
    play.push(command('apply-effect', 'Apply effect', Sparkles, () => applyEffect(token)));
  }
  if (isGM && token.characterId && ctx.mayViewSheet && act.lastingChange) {
    const lastingChange = act.lastingChange;
    play.push(command('lasting-change', 'Lasting change', LastingIcon, () => lastingChange(token)));
  }
  if (isGM && ctx.mayPlaceCreatures && act.placeCreatures) {
    const placeCreatures = act.placeCreatures;
    play.push(command('place-creatures', 'Place creatures', PawPrint, () => placeCreatures(token)));
  }
  // A character's temporary hit points by whoever may grant them; a creature's own only the GM changes.
  if ((token.characterId || isGM) && ctx.mayGrantTemporaryHp) play.push(command('temporary-hp', 'Temporary hit points', HeartPlus, () => act.grantTemporaryHp(token)));

  // The rare actions on a creature, each only where it applies (map/creatureMenu.ts).
  if (isGM) {
    const { groupIds, inOrder, inLair, reckless, mayRunOutOfBreath, weaknesses = [], mayAfflict, hide } = ctx.creature ?? {};
    play.push(...submenu('weakness', 'Weakness', HeartCrack,
      weaknesses.map((w) => ({ id: `weakness:${w}`, label: WEAKNESS_LABEL[w], icon: WEAKNESS_ICON[w], run: () => act.weakness?.(token, w) }))));
    if (mayAfflict) rare.play.push({ id: 'affliction', label: 'Affliction', icon: Skull, run: () => act.afflict?.(token) });
    if (mayRunOutOfBreath) rare.play.push({ id: 'breath', label: 'Out of breath', icon: Wind, run: () => act.outOfBreath?.(token) });
    // Find Traps cast by this creature: the DM's alone, for the answer names what the players are not sent.
    if (type !== TokenType.OBJECT && act.senseTraps) {
      const sense = act.senseTraps;
      rare.play.push({ id: 'sense-traps', label: 'Sense traps', icon: Search, run: () => sense(token) });
    }
    if (mapId && !inOrder) fight.push(command('add-to-initiative', 'Add to Initiative', Zap, () => act.addToInitiative(token, mapId)));
    if (groupIds) fight.push(command('roll-group', 'Roll initiative as group', Swords, () => act.rollGroup?.(groupIds)));
    if (hide) {
      fight.push(hide.hiding
        ? command('hide', STOP_HIDING, HideSymbol, () => act.stopHiding?.(hide.tokenIds))
        : command('hide', HIDE, HideSymbol, () => act.hide?.(hide.tokenIds), { title: HIDE_HINT }));
    }
    if (reckless) rare.fight.push({ id: 'reckless', label: 'Attack recklessly', icon: Swords, checked: !!reckless.effectId, run: () => act.setReckless?.(token, reckless) });
    if (inLair !== undefined) rare.fight.push({ id: 'lair', label: 'Mark as in Lair', icon: Castle, checked: inLair, run: () => act.setInLair?.(token, !inLair) });
  }

  // Teleport by a spell (Misty Step, Dimension Door), for anyone who may move the token; forced movement (D2),
  // pushed away from or pulled toward a creature, without its own movement. Rare for the DM, a player's own way for a player.
  const moves: SubmenuChoice[] = [];
  if (ctx.mayTeleport && act.teleport) {
    const teleport = act.teleport;
    moves.push({ id: 'teleport', label: 'Teleport', icon: WandSparkles, run: () => teleport(token) });
  }
  if (ctx.mayPush && act.push) {
    const push = act.push;
    moves.push({ id: 'push', label: 'Push or pull', icon: MoveRight, run: () => push(token) });
  }
  if (isGM) rare.place.push(...moves);
  else place.push(...submenuRows(moves));

  // The menu stays open so presses add up.
  if (ctx.mayRotate) {
    place.push(...submenu('rotate', 'Rotate', RotateCw, [
      { id: 'rotate-left', label: 'Rotate Left', icon: RotateCcw, run: () => act.rotate(token, -ROTATION_STEP), title: `Turn ${ROTATION_STEP} degrees anticlockwise`, keepsOpen: true },
      { id: 'rotate-right', label: 'Rotate Right', icon: RotateCw, run: () => act.rotate(token, ROTATION_STEP), title: `Turn ${ROTATION_STEP} degrees clockwise`, keepsOpen: true },
    ]));
  }

  // The GM's Size: ½ × ½ (Tiny) to 4 × 4, and a size set elsewhere (a
  // creature's 5 × 5, an old 2 × 1) shown as it is. Choosing keeps the menu open.
  if (isGM) {
    const current = sizeLabel(token.size);
    const square = token.size.width === token.size.height && (TOKEN_SIZES as readonly number[]).includes(token.size.width);
    const value = square ? String(token.size.width) : current;
    const options = TOKEN_SIZES.map((n) => ({ value: String(n), label: sizeLabel({ width: n, height: n }) }));
    if (!square) options.unshift({ value: current, label: current });
    place.push(...submenu('size', 'Size', Scaling, options.map((o) => ({
      id: `size:${o.value}`, label: o.label, checked: o.value === value, keepsOpen: true,
      run: () => { if (o.value !== value) act.resize(token, Number(o.value)); },
    })), current));
  }

  // Height, for the GM of any creature (also in Edit Token), for a player of their own; a height set elsewhere stands in its order.
  if (isGM ? type !== TokenType.OBJECT : ctx.role === CampaignRole.PLAYER && ctx.mayRaise) {
    const now = token.elevation ?? 0;
    place.push(...submenu('height', 'Height', MoveVertical, [...new Set([...HEIGHTS, now])].sort((a, b) => a - b).map((feet) => ({
      id: `height:${feet}`, label: heightLabel(feet), checked: feet === now, keepsOpen: true,
      run: () => { if (feet !== now) act.setHeight?.(token, feet); },
    })), heightLabel(now)));
  }

  // Grappling (SRD 5.1): the menu stays open, so the check is seen to change.
  const { takesAlong } = ctx;
  if (takesAlong !== undefined) {
    place.push(command('take-along', 'Take along', Link, () => act.setTakeAlong?.(token, !takesAlong), { checked: takesAlong, keepsOpen: true, title: 'A move takes the grappled creature along' }));
  }

  // Riding, for anyone who may move the token: off its mount, or on one.
  if (token.mountedOn && ctx.mayDismount) {
    place.push(command('dismount', 'Dismount', Footprints, () => act.dismount(token)));
    if (ctx.ridesInFight) {
      const alone = ctx.mountAlone;
      if (alone !== undefined) place.push(command('mount-acts', 'Mount acts alone', Footprints, () => act.setMountActs?.(token, alone ? 'withRider' : 'alone'), { checked: alone, title: 'On its own turn. Otherwise it moves on the rider\'s turn, with Dash, Disengage and Dodge' }));
      if (isGM) rare.place.push(...([['save', 'Save to stay mounted'], ['prone', 'Falls off its mount'], ['feet', 'Lands beside its mount']] as const).map(([how, label]) => ({ id: `unseat:${how}`, label, icon: Footprints, run: () => act.unseat?.(token, how) })));
    }
  } else {
    place.push(...submenu('mount-on', 'Mount on', Footprints, (ctx.mounts ?? []).map((m) => ({ id: `mount:${m.id}`, label: m.name, run: () => act.mountOn(token, m.id) }))));
  }

  if (ctx.rodeNow) place.push(command('take-back-ride', token.mountedOn ? 'Take back mounting' : 'Take back dismounting', Undo2, () => act.takeBackRide?.(token)));

  if (isGM) {
    const otherMaps = ctx.maps.filter((m) => m.id !== mapId && !m.isTemplate);
    if (otherMaps.length > 0) {
      place.push({
        kind: 'command',
        id: 'move-to-map',
        label: 'Move to scene',
        icon: MapIcon,
        busy: { active: ctx.busy.moving, label: 'Moving' },
        children: otherMaps.map((m) => ({ id: `map:${m.id}`, label: m.name, run: () => act.moveToMap(token, m.id) })),
      });
    }
    // Creatures cross planes; scenery does not.
    const inSpirit = token.layer !== TokenLayer.TOKEN;
    if (controls.crossPlanes && (ctx.spiritOffered || inSpirit)) {
      rare.place.push({
        id: 'plane', label: 'Spirit layer', icon: Ghost, checked: inSpirit, busy: { active: ctx.busy.crossing, label: 'Moving' },
        run: () => act.setLayer(token, inSpirit ? TokenLayer.TOKEN : TokenLayer.SPIRIT),
      });
    }

    const seen: SubmenuChoice[] = [];
    if (controls.hide) seen.push({ id: 'visibility', label: 'Hide from Players', icon: EyeOff, checked: !token.visible, run: () => act.setVisible(token, !token.visible) });
    if (controls.obscure) {
      seen.push({ id: 'identity', label: 'Obscure Identity', icon: VenetianMask, checked: !!token.obscured, run: () => act.setObscured(token, !token.obscured) });
      seen.push({ id: 'name', label: 'Hide Name', icon: Tag, checked: !!token.nameHidden, run: () => act.setNameHidden(token, !token.nameHidden) });
    }
    see.push(...submenu('players-see', 'Players see', Eye, seen));

    // Every token type. The editor shows a player token its name, image,
    // darkvision and controller; the NPC-only sections stay hidden.
    itself.push(command('edit', 'Edit', Pencil, () => act.edit(token)));
    rare.itself.push(
      { id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => act.duplicate(token) },
      { id: 'save-as-template', label: 'Save to Library', icon: Bookmark, run: () => act.saveAsTemplate(token) },
    );
    const more = [rare.play, rare.fight, rare.place, rare.itself].flatMap((group) => group.map((choice, i) => ({ ...choice, rule: i === 0 })));
    itself.push(...submenu('more', 'More', Ellipsis, more));

    remove.push(command('remove', 'Remove from Map', Trash2, () => act.remove(token), { tone: 'danger' }));
  }

  return grouped([['play', play], ['fight', fight], ['place', place], ['see', see], ['token', itself], ['remove', remove]]);
}

/** Actions that do nothing, for asking what the menu holds without opening it. */
const NO_ACTIONS: TokenMenuActions = {
  viewSheet: () => undefined, rollCharacter: () => undefined, grantTemporaryHp: () => undefined, rotate: () => undefined, resize: () => undefined, rollCreature: () => undefined,
  edit: () => undefined, addToInitiative: () => undefined, duplicate: () => undefined, saveAsTemplate: () => undefined,
  setVisible: () => undefined, setObscured: () => undefined, setNameHidden: () => undefined, setLayer: () => undefined, moveToMap: () => undefined,
  mountOn: () => undefined, dismount: () => undefined, remove: () => undefined,
};

/**
 * Whether the token menu offers this viewer anything on this token: whether
 * its list has anything in it. A right-click, a long-press and Enter ask
 * this before opening it, so none opens an empty menu or misses one.
 */
export function tokenMenuHasItems(token: Token, view: TokenMenuView): boolean {
  return tokenMenuItems(token, { ...view, actions: NO_ACTIONS }).length > 0;
}
