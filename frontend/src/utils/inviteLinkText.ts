// Added for Mistwarden on 2027-01-01.
import type { InviteLinkState } from '@/types';

/**
 * How far an invitation link is used: "1 of 6 joined, 1 waits, 1 place held".
 * `waiting`: accounts that wait for approval. The Invite player window and
 * Campaign settings say it alike.
 */
export function inviteLinkCount(link: Pick<InviteLinkState, 'joined' | 'maxUses' | 'held'>, waiting: number): string {
  return [
    `${link.joined} of ${link.maxUses} joined`,
    ...(waiting > 0 ? [`${waiting} ${waiting === 1 ? 'waits' : 'wait'}`] : []),
    ...(link.held > 0 ? [`${link.held} ${link.held === 1 ? 'place' : 'places'} held`] : []),
  ].join(', ');
}
