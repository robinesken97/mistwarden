import type { CampaignRecap, DiceMacro, PersonalNote } from '@/types';
import { dayText } from './format';
import { savedRollDetail } from './savedRolls';

/** Everything a person kept in a campaign, note text included: one they have left, or are in. */
export interface LeftCampaignContents {
  campaign: { name: string };
  notes: PersonalNote[];
  macros?: DiceMacro[];
  /** The recaps of past sessions, in the DM's file of the campaign's notes. */
  sessions?: CampaignRecap[];
}

/**
 * One Markdown file holding everything a person kept in a campaign: each note
 * under its title, then the sessions' recaps, then their saved rolls.
 */
export function leftCampaignMarkdown({ campaign, notes, macros = [], sessions = [] }: LeftCampaignContents): string {
  const lines = [`# ${campaign.name}`, ''];
  for (const note of notes) {
    lines.push(`## ${note.title}`, '', note.content, '');
  }
  for (const s of sessions) {
    lines.push(`## Session ${s.sessionNumber}, ${dayText(s.startedAt, new Date(), true)}`, '', s.notes, '');
  }
  if (macros.length > 0) {
    const line = (m: DiceMacro) => [`- ${m.name}: \`${m.expression}\``, savedRollDetail(m)].filter(Boolean).join(', ');
    lines.push('## Saved rolls', '', ...macros.map(line), '');
  }
  return lines.join('\n');
}

/** A file name for that file, "<campaign> notes.md" unless `what` says otherwise, from the campaign's name, with characters no file system takes removed. */
export function leftCampaignFilename(campaignName: string, what = 'notes'): string {
  const safe = [...campaignName].filter((ch) => ch >= ' ' && !'\\/:*?"<>|'.includes(ch)).join('').trim();
  return `${safe || 'Campaign'} ${what}.md`;
}
