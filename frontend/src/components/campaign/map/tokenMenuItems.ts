// ============================================
// The token menu as data: what a viewer is offered on a token, in order,
// with what each item does. The menu a right-click or a long-press opens on
// the map draws this list, and whether there is a menu at all is whether the
// list has anything in it, so the two cannot disagree.
//
// Pure: no React, no DOM. What a viewer may do is decided by the caller
// (utils/tokenCharacter, MapCanvas's move rule) and handed in.
// ============================================

import { CampaignRole, TokenLayer, TokenType, type Token } from '@/types';
import type { MenuAction, MenuItem } from '@/components/ui/menu';
import { gmTokenControls } from '@/utils/gmTokenMenu';
import { ROTATION_STEP } from '@/utils/tokenRotation';
import type { Weakness } from '@/utils/rules/creatureTraits';
import { WEAKNESS_LABEL, type CreatureMenuView } from './creatureMenu';
import { TOKEN_SIZES, sizeLabel } from './tokenResize';

/** What the menu's items do, each given the token the menu is open on. */
export interface TokenMenuActions {
  viewSheet: (token: Token) => void;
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
  /** Asks first, through the same dialog as the Token Roster. */
  remove: (token: Token) => void;
  /** Opens the Teleport card for the token (p08). */
  teleport?: (token: Token) => void;
  /** Opens Push or pull for the token: forced movement (D2, map/PushDialog.tsx). */
  push?: (token: Token) => void;
  /** The GM rolls initiative for these tokens, identical creatures together. */
  rollGroup?: (tokenIds: string[]) => void;
  /** The GM says that the creature is in its lair, or is not. */
  setInLair?: (token: Token, inLair: boolean) => void;
  /** The GM marks the creature as out of breath. */
  outOfBreath?: (token: Token) => void;
  /** The GM says that this befalls the creature. */
  weakness?: (token: Token, weakness: Weakness) => void;
  /** Opens the GM's window for a disease, a poison or a madness (AfflictionDialog.tsx). */
  afflict?: (token: Token) => void;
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
  /** The campaign's maps, in its order; Move to Map… offers all but the one on screen and the templates. */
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
  /** The viewer may move the token, so may teleport it by a spell (p08); off by default. */
  mayTeleport?: boolean;
  /** The viewer may push or pull the token: the GM, or a player with a creature of theirs to push it from (D2); off by default. */
  mayPush?: boolean;
  /** What applies of the GM's rare actions on a creature (map/creatureMenu.ts); read for the GM alone. */
  creature?: CreatureMenuView;
  /** The viewer is the token's player and may move it, so sets its height; the GM does in Edit Token. Off by default. */
  mayRaise?: boolean;
  /** The token grapples a creature and the viewer may move it: whether its moves take that one along (map/grapples.ts). Left out, it holds none. */
  takesAlong?: boolean;
}

/** What the token menu is built from: the view, and what its items do. */
export interface TokenMenuContext extends TokenMenuView {
  actions: TokenMenuActions;
}

/** The heights a player's Height offers, in feet. */
const HEIGHTS: readonly number[] = [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120];
const heightLabel = (feet: number): string => (feet === 0 ? 'On the ground' : `${feet} ft`);

/** A command the token menu offers. */
function command(
  id: string,
  label: string,
  run: () => void,
  extra: Pick<MenuAction, 'tone' | 'strong' | 'title' | 'keepsOpen' | 'busy' | 'checked'> = {},
): MenuAction {
  return { kind: 'command', id, label, run, ...extra };
}

export function tokenMenuItems(token: Token, ctx: TokenMenuContext): MenuItem[] {
  const act = ctx.actions;
  const items: MenuItem[] = [];

  // The character's sheet and rolls, by the same rules as the initiative
  // tracker's menu.
  if (token.characterId) {
    if (ctx.mayViewSheet) items.push(command('view-sheet', 'View Character Sheet', () => act.viewSheet(token)));
    if (ctx.mayRoll) items.push(command('roll', 'Roll...', () => act.rollCharacter(token)));
    if (ctx.mayGrantTemporaryHp) items.push(command('temporary-hp', 'Temporary HP...', () => act.grantTemporaryHp(token)));
  }

  // The menu stays open so presses add up.
  if (ctx.mayRotate) {
    items.push(
      command('rotate-left', 'Rotate Left', () => act.rotate(token, -ROTATION_STEP), {
        title: `Turn ${ROTATION_STEP} degrees anticlockwise`, keepsOpen: true,
      }),
      command('rotate-right', 'Rotate Right', () => act.rotate(token, ROTATION_STEP), {
        title: `Turn ${ROTATION_STEP} degrees clockwise`, keepsOpen: true,
      }),
    );
  }

  // Teleport by a spell (Misty Step, Dimension Door), for anyone who may move the token.
  if (ctx.mayTeleport && act.teleport) {
    const teleport = act.teleport;
    items.push(command('teleport', 'Teleport', () => teleport(token), { tone: 'accent' }));
  }

  // Forced movement (D2): pushed away from or pulled toward a creature, without its own movement.
  if (ctx.mayPush && act.push) {
    const push = act.push;
    items.push(command('push', 'Push or pull...', () => push(token)));
  }

  // Grappling (SRD 5.1): the menu stays open, so the check is seen to change.
  const { takesAlong } = ctx;
  if (takesAlong !== undefined) {
    items.push(command('take-along', 'Take along', () => act.setTakeAlong?.(token, !takesAlong), { checked: takesAlong, keepsOpen: true, title: 'A move takes the grappled creature along' }));
  }

  // The GM's Size, after the turns: ½ × ½ (Tiny) to 4 × 4, and a size set
  // elsewhere (a creature's 5 × 5, an old 2 × 1) shown as it is.
  if (ctx.role === CampaignRole.GM) {
    const current = sizeLabel(token.size);
    const options = TOKEN_SIZES.map((n) => ({ value: String(n), label: sizeLabel({ width: n, height: n }) }));
    const square = token.size.width === token.size.height && (TOKEN_SIZES as readonly number[]).includes(token.size.width);
    const value = square ? String(token.size.width) : current;
    items.push({
      kind: 'select',
      id: 'size',
      label: 'Size',
      value,
      options: square ? options : [{ value: current, label: current }, ...options],
      onChange: (chosen) => { if (chosen !== value) act.resize(token, Number(chosen)); },
    });
  }

  // A player's Height, in the place of the GM's Size; a height set elsewhere stands in its order.
  if (ctx.role === CampaignRole.PLAYER && ctx.mayRaise) {
    const now = token.elevation ?? 0;
    items.push({
      kind: 'select',
      id: 'height',
      label: 'Height',
      value: String(now),
      options: [...new Set([...HEIGHTS, now])].sort((a, b) => a - b).map((feet) => ({ value: String(feet), label: heightLabel(feet) })),
      onChange: (chosen) => { if (Number(chosen) !== now) act.setHeight?.(token, Number(chosen)); },
    });
  }

  // Riding, for anyone who may move the token: off its mount, or on one.
  if (token.mountedOn && ctx.mayDismount) {
    items.push(command('dismount', 'Dismount', () => act.dismount(token)));
  } else if (ctx.mounts && ctx.mounts.length > 0) {
    items.push({
      kind: 'command',
      id: 'mount-on',
      label: 'Mount on…',
      tone: 'accent',
      children: ctx.mounts.map((m) => ({ id: `mount:${m.id}`, label: m.name, run: () => act.mountOn(token, m.id) })),
    });
  }

  if (ctx.role !== CampaignRole.GM) return items;

  const type = token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);
  const controls = gmTokenControls(type);

  // A creature's own rolls. The `characterId` check is what keeps a token
  // typed NPC and bound to a character (a companion, or a PC the GM re-typed)
  // from offering Roll... twice: it rolls from the sheet, above.
  if (type === TokenType.NPC && !token.characterId) {
    items.push(command('roll-creature', 'Roll...', () => act.rollCreature(token)));
  }
  // A creature's own hit points, which only the GM changes.
  if (!token.characterId && ctx.mayGrantTemporaryHp) {
    items.push(command('temporary-hp', 'Temporary HP...', () => act.grantTemporaryHp(token)));
  }

  // Find Traps cast by this creature: the DM's alone, for the answer names what the players are not sent.
  if (type !== TokenType.OBJECT && act.senseTraps) {
    const sense = act.senseTraps;
    items.push(command('sense-traps', 'Sense traps', () => sense(token)));
  }

  // Every token type. The editor shows a player token its name, image,
  // darkvision and controller; the NPC-only sections stay hidden.
  items.push(command('edit', 'Edit Token', () => act.edit(token), { tone: 'brand', strong: true }));

  const { mapId } = ctx;
  if (mapId) items.push(command('add-to-initiative', 'Add to Initiative', () => act.addToInitiative(token, mapId), { tone: 'accent' }));

  // The rare actions on a creature, each only where it applies (map/creatureMenu.ts).
  const { groupIds, inLair, mayRunOutOfBreath, weaknesses = [], mayAfflict } = ctx.creature ?? {};
  if (groupIds) items.push(command('roll-group', 'Roll initiative as group', () => act.rollGroup?.(groupIds), { tone: 'accent' }));
  if (inLair !== undefined) items.push(command('lair', inLair ? 'Unmark as in Lair' : 'Mark as in Lair', () => act.setInLair?.(token, !inLair)));
  if (mayRunOutOfBreath) items.push(command('breath', 'Out of breath', () => act.outOfBreath?.(token)));
  if (weaknesses.length > 0) {
    items.push({
      kind: 'command',
      id: 'weakness',
      label: 'Weakness',
      children: weaknesses.map((w) => ({ id: `weakness:${w}`, label: WEAKNESS_LABEL[w], run: () => act.weakness?.(token, w) })),
    });
  }
  if (mayAfflict) items.push(command('affliction', 'Affliction', () => act.afflict?.(token)));

  items.push(
    command('duplicate', 'Duplicate Token', () => act.duplicate(token)),
    command('save-as-template', 'Save as Template', () => act.saveAsTemplate(token)),
  );

  if (controls.hide) {
    items.push(command('visibility', token.visible ? 'Hide from Players' : 'Reveal to Players', () => act.setVisible(token, !token.visible)));
  }
  if (controls.obscure) {
    items.push(command('identity', token.obscured ? 'Reveal Identity' : 'Obscure Identity', () => act.setObscured(token, !token.obscured)));
    items.push(command('name', token.nameHidden ? 'Show Name to Players' : 'Hide Name from Players', () => act.setNameHidden(token, !token.nameHidden)));
  }

  // Creatures cross planes; scenery does not.
  if (controls.crossPlanes) {
    const toSpirit = token.layer === TokenLayer.TOKEN;
    items.push(command(
      'plane',
      toSpirit ? 'Send to Spirit Realm' : 'Return to Material Plane',
      () => act.setLayer(token, toSpirit ? TokenLayer.SPIRIT : TokenLayer.TOKEN),
      { tone: toSpirit ? 'spirit' : 'brand', busy: { active: ctx.busy.crossing, label: 'Moving…' } },
    ));
  }

  // The rule above Move to Map… goes with it: with no other map to move to,
  // the rule above Remove from Map is the only one.
  const otherMaps = ctx.maps.filter((m) => m.id !== mapId && !m.isTemplate);
  if (otherMaps.length > 0) {
    items.push({ kind: 'separator', id: 'separator-moves' });
    items.push({
      kind: 'command',
      id: 'move-to-map',
      label: 'Move to Map…',
      tone: 'accent',
      busy: { active: ctx.busy.moving, label: 'Moving…' },
      children: otherMaps.map((m) => ({ id: `map:${m.id}`, label: m.name, run: () => act.moveToMap(token, m.id) })),
    });
  }
  items.push({ kind: 'separator', id: 'separator-remove' });

  items.push(command('remove', 'Remove from Map', () => act.remove(token), { tone: 'danger' }));
  return items;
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
