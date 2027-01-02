/**
 * Taking a member out of a campaign, and telling everyone it has happened.
 *
 * The GM's Remove (`DELETE /api/campaigns/:campaignId/members/:userId`) and
 * a member's own leave (`POST /api/campaigns/:campaignId/leave`) do the same
 * two things: one serializable transaction that takes the member out, then
 * the notices to their open connections and to the table. Each route says
 * its own refusals in its own words; the rules are these.
 */

import { forgetLevelTraining } from './levelTraining';
import { inSerializableTransaction } from '../utils/serializable';
import { takeOffShownLists } from '../utils/documentViewers';
import { bestEffort, getSocketInstance, clearCampaignFromLiveSockets, announceRosterChange, broadcastPresence, type MemberLeftReason } from '../websocket/utils';
import { rememberDeparture } from '../websocket/memberDepartures';
import { zonesAfterMembers } from './areaZones';
import { effectsLeft, endEffectsLeaving, type LeftEffects } from './characterLeaving';
import { releaseControlOf } from './effectControl';
import { shutOut } from './inviteLinks';
import { forgetSteps } from './tableUndo';
import { syncStandIns } from './standIn';
import { endFormsLeaving, formsLeft, type LeftForm } from './transform';
import logger from '../utils/logger';

/** What ended at the table with the characters of a member taken out, for tellTableMemberLeft. */
export interface LeftBehind {
  forms: LeftForm[];
  effects: LeftEffects[];
  /** Removed by the GM: whether a working invitation link went off with it. */
  inviteLinkEnded?: boolean;
}

/** Why a member was not taken out: not a member, the GM, or the campaign's owner. */
export type TakeOutRefusal = 'not-member' | 'gm' | 'owner';

/**
 * Take `userId` out of the campaign: their characters in it go back to
 * their own list, the documents shown to them by name no longer are, and
 * the membership is deleted. Refused, with nothing
 * changed, for someone who is not a member, for the GM, and for the owner.
 * Returns the refusal, or null once it is done.
 *
 * `reason` is the GM removing them (`removed`) or the member leaving
 * (`left`). It decides which refusal an owner sitting as GM is given: the GM
 * removing someone is told about the seat; a member leaving is told about
 * owning the campaign, since handing the seat over and asking again would
 * only be refused for that. It is also recorded, just before the delete, as
 * why they went out (websocket/memberDepartures.ts), so a tab of theirs
 * whose join reads the membership as soon as the delete is committed is told
 * it.
 *
 * Who the member is, and the change, are one serializable transaction
 * (utils/serializable.ts): a GM hand-over landing in between could otherwise
 * give this member the seat just before they were taken out, leaving the
 * campaign with no GM.
 *
 * A form a character of theirs is in ends with it (services/transform.ts), and so does what it set in motion
 * (services/characterLeaving.ts); both are put in `behind` for tellTableMemberLeft.
 */
export async function takeMemberOut(
  campaignId: string,
  userId: string,
  reason: MemberLeftReason,
  behind: LeftBehind = { forms: [], effects: [] }
): Promise<TakeOutRefusal | null> {
  const checkFirst = reason === 'left' ? 'owner' : 'gm';
  return inSerializableTransaction(async (tx): Promise<TakeOutRefusal | null> => {
    const membership = await tx.campaignMembership.findUnique({
      where: { userId_campaignId: { userId, campaignId } },
      select: { role: true },
    });
    if (!membership) return 'not-member';

    // The owner stays too, who is often sitting as a player after handing the
    // seat over. Taking the seat back needs a membership, and only the GM can
    // add one, so taking the owner out would shut them out of their own
    // campaign with no way in except deleting it.
    const owns = async () =>
      (await tx.campaign.findUnique({ where: { id: campaignId }, select: { ownerId: true } }))?.ownerId === userId;

    if (checkFirst === 'owner' && (await owns())) return 'owner';
    // CRITICAL: the campaign keeps its GM.
    if (membership.role === 'GM') return 'gm';
    if (checkFirst === 'gm' && (await owns())) return 'owner';

    // Delete the membership, and take their characters out of the campaign
    // with it: a character that still named the campaign stayed readable by
    // every member and editable by the GM, and each save the owner made was
    // still sent to the table they had left.
    behind.forms = await endFormsLeaving(tx, { userId, campaignId });
    behind.effects = await endEffectsLeaving(tx, { userId, campaignId });
    await forgetLevelTraining(tx, { userId, campaignId });
    await tx.character.updateMany({ where: { userId, campaignId }, data: { campaignId: null } });
    await takeOffShownLists(tx, userId, [campaignId]);
    // Before the delete commits. Read only while the membership is absent,
    // so a transaction that is refused or run again leaves nothing wrong.
    rememberDeparture(userId, campaignId, reason);
    // No invitation link lets them back in, and the one there is goes off (services/inviteLinks.ts).
    if (reason === 'removed') {
      behind.inviteLinkEnded = await shutOut(tx, campaignId, userId);
    }
    await tx.campaignMembership.delete({ where: { userId_campaignId: { userId, campaignId } } });
    return null;
  });
}

/**
 * Tell everyone a member taken out of the campaign is gone: their open
 * connections to it leave it, each told why (`reason`: the GM removed them,
 * or they left), the table is sent who is online now, and its pages refresh
 * their member lists (`roster.updated`, `member.left`). `behind`: what
 * ended with it (takeMemberOut). Never throws: the membership is already gone.
 */
export async function tellTableMemberLeft(userId: string, campaignId: string, reason: MemberLeftReason, behind: LeftBehind = { forms: [], effects: [] }): Promise<void> {
  // A socket caches the campaign from when it authenticated, so without this
  // the person carries on playing until they close the tab. Best-effort: a
  // socket layer that is not up must not fail the request.
  try {
    await clearCampaignFromLiveSockets(userId, campaignId, reason);
  } catch (error) {
    logger.error('A member left the campaign but their live sockets were not updated', { err: error, userId, campaignId, reason });
  }
  forgetSteps(campaignId, userId);
  // Worked out after the clear, so the set no longer counts them.
  await broadcastPresence(campaignId);
  announceRosterChange(userId, [campaignId], 'member.left');
  await effectsLeft(behind.effects);
  await syncStandIns(campaignId);
  await releaseControlOf(campaignId, userId);
  await formsLeft(behind.forms);
  // Their tokens stay, and no player controls them now.
  await bestEffort('zones after a member left', () => zonesAfterMembers(getSocketInstance(), campaignId));
}
