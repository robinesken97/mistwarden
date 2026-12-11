// Added for Mistwarden on 2026-12-06.
/**
 * "New character: how do you want to start?" (board "Start: three ways"):
 * Guided (the builder, in a 5E campaign, with that campaign's sources),
 * Blank sheet (the dialog that was there before) or Import file. A window of
 * 840 px whose height follows its content; on a phone a sheet from the
 * bottom.
 */

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { Select } from '@/components/ui/Input';
import api from '@/services/api';
import { cn } from '@/utils/cn';
import { GameSystem, type Campaign } from '@/types';
import { CheckChip } from '@/components/ui';

export type StartWay = 'guided' | 'blank' | 'import';

const WAYS: Array<{ id: StartWay; title: string; text: string; icon: React.ReactNode }> = [
  { id: 'guided', title: 'Guided', text: 'Species, class, background, abilities, skills, equipment and spells step by step. Everything stays editable afterwards.', icon: <path d="M12 3l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.3l5-.7z" /> },
  { id: 'blank', title: 'Blank sheet', text: 'Fill in everything yourself, as before. For finished characters from paper.', icon: <><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4" /></> },
  { id: 'import', title: 'Import file', text: 'A Mistwarden character file (JSON) from a backup or another instance.', icon: <><path d="M12 15V3M7 8l5-5 5 5" /><path d="M4 15v5h16v-5" /></> },
];

/** A source as the campaign's pills name it. */
export const sourceName = (source: string) => (source === 'srd' ? 'SRD 5.1' : source === 'custom' ? 'Custom' : source.replace(/^custom:/, '').toUpperCase());

export interface NewCharacterChooserProps {
  campaigns: Campaign[];
  onClose: () => void;
  /** join: whether the built character belongs to the campaign, or only takes its books. */
  onChoose: (way: StartWay, campaign: Campaign | null, join: boolean) => void;
}

export default function NewCharacterChooser({ campaigns, onClose, onChoose }: NewCharacterChooserProps) {
  const fifth = campaigns.filter((c) => c.gameSystem === GameSystem.FIFTH_EDITION);
  const [way, setWay] = useState<StartWay>('guided');
  const [campaignId, setCampaignId] = useState(fifth[0]?.id ?? '');
  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const [join, setJoin] = useState(true);
  const ref = useFocusTrap(true, onClose);

  const sources = useQuery({
    queryKey: ['campaign-sources', campaignId],
    enabled: !!campaignId,
    queryFn: async () => {
      const [options, classes] = await Promise.all([api.listCampaignCharacterOptions(campaignId), api.listCampaignClasses(campaignId)]);
      const all = [...options.species, ...options.backgrounds, ...options.feats, ...classes.classes].map((r) => r.source);
      // SRD first, the books by tag, the table's own last.
      return [...new Set(all)].sort((a, b) => (a === 'srd' ? -1 : b === 'srd' ? 1 : a === 'custom' ? 1 : b === 'custom' ? -1 : a.localeCompare(b)));
    },
  });
  const guidedBlocked = way === 'guided' && !campaign ? 'The guided way builds in a 5E campaign, with its sources. Choose one, or start a blank sheet.' : null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 max-sm:items-end max-sm:p-0">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="new-character-title"
        className="flex max-h-[95dvh] w-full max-w-[840px] flex-col gap-5 overflow-y-auto rounded-[14px] border border-ink/12 bg-surface p-7 text-ink max-sm:rounded-b-none max-sm:border-b-0 max-sm:p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 id="new-character-title" className="font-heading text-2xl font-bold leading-[1.2]">New character</h1>
            <p className="mt-1 text-sm text-ink-muted">How do you want to start?</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand">
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div role="radiogroup" aria-label="How to start" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {WAYS.map((w) => {
            const on = w.id === way;
            return (
              <button key={w.id} type="button" role="radio" aria-checked={on} onClick={() => setWay(w.id)} onDoubleClick={() => onChoose(w.id, campaign, join)}
                className={cn('flex flex-col gap-2.5 rounded-[14px] border-2 p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:min-h-[168px]',
                  on ? 'border-brand bg-brand/12' : 'border-ink/12 bg-surface-light hover:bg-ink/5')}>
                <span className={cn('grid size-11 place-items-center rounded-full', on ? 'bg-brand/22 shadow-[inset_0_0_0_2px_rgb(var(--rgb-brand))]' : 'bg-canvas shadow-[inset_0_0_0_2px_rgb(var(--rgb-ink-muted)/.5)]')}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={on ? 'text-brand-ink' : 'text-ink'}>{w.icon}</svg>
                </span>
                <span className="text-base font-bold">{w.title}</span>
                <span className="text-[13px] leading-[1.45] text-ink-muted">{w.text}</span>
              </button>
            );
          })}
        </div>

        {way === 'guided' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[300px_minmax(0,1fr)]">
            <label className="flex flex-col gap-1.5 text-[13px] text-ink-muted">Campaign
              <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="h-11 rounded-[10px] bg-canvas text-base text-ink">
                {fifth.length === 0 && <option value="">No 5E campaign</option>}
                {fifth.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </label>
            <div className="flex min-w-0 flex-col gap-1.5 text-[13px] text-ink-muted">Sources of this campaign
              <div className="flex min-h-11 min-w-0 flex-wrap content-center items-center gap-1.5">
                {(sources.data ?? []).map((s) => (
                  <span key={s} className={cn('inline-flex h-[26px] shrink-0 items-center rounded-full border px-2.5 text-xs',
                    s === 'custom' ? 'border-ink/18 text-ink-muted' : 'border-brand/45 bg-brand/12 font-semibold text-brand-ink')}>{sourceName(s)}</span>
                ))}
                {sources.data?.length === 0 && <span>None yet: an administrator imports the SRD from the Spell Library&apos;s import menu.</span>}
              </div>
            </div>
            {campaign && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:col-span-2">
                <CheckChip checked={join} onChange={(e) => setJoin(e.target.checked)}>Add to this campaign</CheckChip>
                <span className="text-[13px] text-ink-muted">{join ? 'The character joins the campaign.' : 'Only its books are used; the character stays your own.'}</span>
              </div>
            )}
          </div>
        )}
        {guidedBlocked && <p className="text-[13px] text-ink-muted">{guidedBlocked}</p>}

        <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4 max-sm:grid max-sm:grid-cols-2">
          <button type="button" onClick={onClose} className="h-11 whitespace-nowrap rounded-[10px] border border-ink/12 px-[18px] hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand">Cancel</button>
          <button type="button" disabled={!!guidedBlocked} onClick={() => onChoose(way, campaign, join)}
            className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-brand px-[22px] font-bold text-brand-text hover:bg-brand-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            Let&apos;s go <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
