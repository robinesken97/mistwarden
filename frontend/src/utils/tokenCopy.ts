import { CampaignRole, type CampaignMembership, type CreateTokenRequest, type Position, type Size, type Token } from '@/types';
import { api } from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { extractAssetId } from './assetUrl';
import { isHexGrid, nearestHexOnMap } from './tokenCentre';
import { gridFrame, type MapGrid } from '@/components/campaign/map/layers/types';

/** The creature a copy or a template is made of: one a spell turned into another as it was before (backend services/creatureCombat.ts backFromCreature). */
export function trueToken(token: Token): Token {
  if (!token.turned) return token;
  const { turned, formSight: _form, ...own } = token;
  return { ...own, ...turned.was };
}

/** The size a copy or a template of the token takes: a creature in another form is copied in its true one (backend utils/creatureState.ts `form`, sent to the GM alone). */
export function trueTokenSize(turned: Token): Size {
  const token = trueToken(turned);
  const form = token.creatureState?.form;
  return !token.characterId && form ? form.size : token.size;
}

/**
 * A character's token in a spell's form or Wild Shape (it carries the form's senses) as the character's own: the sheet
 * keeps the picture and size each token had (`hp.form.looks`). A copy leaves the sheet, and would keep the form's for good.
 */
export async function ownLook(token: Token): Promise<Token> {
  if (!token.characterId || !token.formSight) return token;
  const { formSight: _form, ...own } = token;
  const sheet = (await api.getCharacter(token.characterId)).character.data as FifthEditionCharacterData;
  const look = sheet.hp?.form?.looks.find((l) => l.tokenId === token.id);
  return look ? { ...own, imageUrl: look.imageUrl, size: look.size } : own;
}

/**
 * The request that puts an existing token somewhere else.
 *
 * Moving a token to another map, and duplicating one, each rebuilt it from a
 * hand-written list of fields. There were five such lists and each had
 * forgotten something different: the map-switch one left out `type`, so the
 * server's default turned a player's token into an NPC, and left out
 * darkvision, hit points, disposition, the NPC stat block and four more.
 *
 * Nothing is listed here. The token is spread minus its identity and its old
 * position, so a field added to `Token` is carried without anyone having to
 * remember this file. A caller that means to change something (a duplicate
 * starts on full hit points) overrides it at the call site, where the reason
 * is visible.
 */
export function tokenCopyRequest(copied: Token, position: Position): CreateTokenRequest {
  const token = trueToken(copied);
  // A copy rides nothing: it stands beside the mount, not on it.
  const { id: _id, position: _oldPosition, imageUrl, mountedOn: _mount, mountActs: _acts, ...carried } = token;
  return {
    ...carried,
    size: trueTokenSize(token),
    // The server stores an asset id and builds the serving path itself, so
    // send what it stores instead of a path it would have to unpick.
    imageUrl: extractAssetId(imageUrl) ?? imageUrl,
    position,
  };
}

/**
 * Who controls a copy of a token: its controller, while they are still a
 * player of the campaign, otherwise nobody. `controlledBy` is not cleared
 * when a member leaves, becomes a spectator or takes the GM's seat, and the
 * server creates a token for a player or for nobody, so copying the stale id
 * made Duplicate fail on a token that still moves and draws normally.
 */
export function copyController(
  controlledBy: string | null | undefined,
  memberships: readonly Pick<CampaignMembership, 'userId' | 'role'>[] | undefined
): string | null {
  return controlledBy && tokenControllerStanding(controlledBy, memberships).kind === 'player' ? controlledBy : null;
}

/** Where a token's controller stands in the campaign now. */
export type TokenControllerStanding =
  | { kind: 'nobody' }
  | { kind: 'player'; name: string }
  /** `name` is null for someone who has left the campaign. */
  | { kind: 'not a player'; name: string | null };

/**
 * Where a token's controller stands: a player, who may move the token, or
 * someone who no longer is (a spectator, the GM, or a member who left), who
 * may not. `controlledBy` is not cleared when that changes, so everything
 * that names a token's controller asks here, as a copy does.
 */
export function tokenControllerStanding(
  controlledBy: string | null | undefined,
  memberships: readonly (Pick<CampaignMembership, 'userId' | 'role'> & { user?: { displayName?: string } })[] | undefined
): TokenControllerStanding {
  if (!controlledBy) return { kind: 'nobody' };
  const member = memberships?.find((m) => m.userId === controlledBy);
  if (member?.role === CampaignRole.PLAYER) return { kind: 'player', name: member.user?.displayName ?? controlledBy };
  return { kind: 'not a player', name: member?.user?.displayName ?? null };
}

/**
 * A position to hundredths of a square, as the server stores one
 * (backend utils/mapTokens.ts roundTokenPosition), so the two compare equal.
 */
export function roundTokenPosition(position: Position): Position {
  // `+ 0` turns -0 into 0.
  return { x: Math.round(position.x * 100) / 100 + 0, y: Math.round(position.y * 100) / 100 + 0 };
}

/**
 * The step a token snaps to (backend utils/mapTokens.ts snapStepOf): a whole
 * square, or half a square for one smaller than a square (a Tiny creature),
 * so four stand in one square.
 */
export function snapStepOf(size: Size): number {
  return Math.min(size.width, size.height) < 1 ? 0.5 : 1;
}

/** `value` on the nearest multiple of `step`, never past `max` (the last spot on the map). */
export function snapToStep(value: number, step: number, max = Infinity): number {
  return Math.min(Math.round(value / step) * step, Math.max(0, Math.floor(max / step) * step));
}

/**
 * Whether `isGM` may stop a token between squares on `map`, the server's
 * rule (backend utils/mapTokens.ts mayPlaceFreely): anyone where tokens do not
 * snap, the GM alone where they do, nobody on a hex map.
 */
export function mayPlaceFreely(isGM: boolean, map: MapGrid & { snapTokens?: boolean }): boolean {
  return !isHexGrid(gridFrame(map)) && (map.snapTokens === false || isGM);
}

/**
 * A position that keeps the token's whole footprint on the map.
 *
 * The three move sites clamped differently: one to `width - 1`, which lets a
 * token wider than a square hang off the edge, and two to
 * `width - size.width`. Neither stopped a negative, which a token larger than
 * the destination map produces.
 */
export function clampTokenPosition(
  position: Position,
  size: Size,
  map: MapGrid
): Position {
  // On a hex map a token of any size stands on one hex, as the server keeps it.
  const frame = gridFrame(map);
  if (isHexGrid(frame)) return nearestHexOnMap(position, frame);
  return {
    x: Math.max(0, Math.min(position.x, map.width - size.width)),
    y: Math.max(0, Math.min(position.y, map.height - size.height)),
  };
}
