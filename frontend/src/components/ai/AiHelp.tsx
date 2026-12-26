// Added for Mistwarden on 2026-12-13.
// ============================================
// A player's AI writing help: the parts both uses share (a backstory in the
// character builder, a summary of a session note). A soft trigger button, and
// a panel under it: what is used (chips), the inputs, "Write draft", the
// drafts left today and what is sent. The draft lands editable, with Use,
// Try again and Discard; nothing is kept unless the player uses it. Built in
// the flat settings look: tinted panel without a frame, a switch for On/Off,
// the filled segmented track, soft buttons.
// ============================================

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, Clock, Info, Loader2, RefreshCw, Sparkles, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { Textarea } from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { CLOSE_BUTTON, DIALOG_HEAD_LINE } from '@/components/ui/Modal';
import TitleTile from '@/components/ui/TitleTile';
import { CAP, EX } from '@/components/ui/SettingsBlocks';
import { Tag } from '@/components/ui/SettingsBlocks';
import type { AiDraftResult, AiHelpStatus } from '@/types/aiHelp';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

/** The help's state for a campaign: null while it loads, `failed` when this member cannot use it at all (a spectator, an old server). */
export function useAiHelpStatus(campaignId: string | null | undefined) {
  const [status, setStatus] = useState<AiHelpStatus | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!campaignId) return;
    let live = true;
    setStatus(null);
    setFailed(false);
    api.getAiHelpStatus(campaignId).then((s) => { if (live) setStatus(s); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [campaignId]);
  const afterDraft = useCallback((left: number, limit: number) => setStatus((s) => (s ? { ...s, left, limit, used: limit - left } : s)), []);
  return { status, failed, afterDraft };
}

const BUTTON = 'inline-flex h-11 min-w-0 whitespace-nowrap items-center justify-center gap-2 rounded-[10px] px-4 text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';
/** The strong action of a panel. */
export const AI_PRIMARY = cn(BUTTON, 'w-full bg-brand font-semibold text-brand-text hover:bg-brand/90');
/** A quiet action: soft filled, no border. */
export const AI_SOFT = cn(BUTTON, 'bg-ink/10 font-medium text-ink hover:bg-ink/15');

export function AiButton({ kind, icon: Icon, busy, children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind: 'primary' | 'soft'; icon?: LucideIcon; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={cn(kind === 'primary' ? AI_PRIMARY : AI_SOFT, className)}>
      {busy ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      <span className={CAP}>{children}</span>
    </button>
  );
}

/** What is used from the character: a small tinted pill with an icon and the words. */
export function Chip({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 overflow-hidden rounded-full bg-ink/10 px-2.5 text-sm text-ink-secondary">
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className={cn('whitespace-nowrap', EX)}>{children}</span>
    </span>
  );
}

/** Why something cannot be done, or did not work: a row with a ringed symbol, red for an error. */
function Notice({ icon: Icon, title, children, tone }: { icon: LucideIcon; title: string; children?: ReactNode; tone?: 'danger' }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'}>
      <Row lead={<RingSymbol ring={tone === 'danger' ? 'border-ring-harm text-ink-secondary' : undefined}><Icon aria-hidden="true" /></RingSymbol>} title={title} line={children} />
    </div>
  );
}

/** Why a trigger is locked, or null: the server has no AI, or the DM has not turned it on. */
export function unavailableReason(status: AiHelpStatus | null): { title: string; line: string } | null {
  if (!status) return null;
  if (!status.serverEnabled) return { title: 'AI help is off on this server', line: 'An admin can turn it on.' };
  if (!status.allowed) return { title: 'AI help is off in this campaign', line: 'Your DM can turn it on in the campaign settings.' };
  return null;
}

/**
 * The trigger: a soft "Write with AI" button. Locked while the status loads
 * and when the help is off, with the reason as a notice under it.
 */
export function AiTrigger({ label, status, open, onToggle, describedBy }: { label: string; status: AiHelpStatus | null; open: boolean; onToggle: () => void; describedBy?: string }) {
  const off = unavailableReason(status);
  return (
    <AiButton kind="soft" icon={Sparkles} onClick={onToggle} disabled={!status || off !== null} aria-expanded={open} aria-describedby={off ? describedBy : undefined}>
      {label}
    </AiButton>
  );
}

export function AiOffNotice({ status, id }: { status: AiHelpStatus | null; id: string }) {
  const off = unavailableReason(status);
  return off ? <div id={id}><Notice icon={Info} title={off.title}>{off.line}</Notice></div> : null;
}

interface PanelProps {
  title: string;
  status: AiHelpStatus;
  /** What is used from the character or the session, above the inputs. */
  used?: ReactNode;
  /** The inputs; dimmed and locked while it writes. */
  children?: ReactNode;
  writeLabel: string;
  canWrite?: boolean;
  write: () => Promise<AiDraftResult>;
  onDrafted: (left: number, limit: number) => void;
  useLabel: string;
  /** What Use does, under the buttons. */
  useHint: string;
  onUse: (text: string) => void;
  onClose: () => void;
  /** The draft's own Discard, where the panel's X asks first; `onClose` without it. */
  onDiscard?: () => void;
  /** Says whether a draft stands in the panel. */
  onDraftChange?: (has: boolean) => void;
  /** Exactly what is sent to the provider. */
  privacy: ReactNode;
  /** In a window of the caller's (the session note): group heads and rows, no card and no head of its own. */
  inline?: boolean;
}

/** The panel: inputs, then Write; while writing, dimmed; then the editable draft with Use, Try again and Discard. */
export function AiHelpPanel({ title, status, used, children, writeLabel, canWrite = true, write, onDrafted, useLabel, useHint, onUse, onClose, onDiscard = onClose, onDraftChange, privacy, inline }: PanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const limitReached = status.left <= 0;
  const hasDraft = draft !== null;
  // Taken back as the panel goes: a draft used the moment it is drawn is told of only after the press.
  useEffect(() => {
    onDraftChange?.(hasDraft);
    return () => onDraftChange?.(false);
  }, [hasDraft, onDraftChange]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await write();
      setDraft(result.text);
      onDrafted(result.left, result.limit);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The AI provider did not answer.');
    } finally {
      setBusy(false);
    }
  };

  const quota = <p className="text-sm leading-5 text-ink-muted">{status.left} of {status.limit} left today.{error ? ' A failed try is not counted.' : ''}</p>;

  if (inline) {
    // The body of a window (SessionSummaryHelp): its title and X are the window's.
    if (draft !== null) {
      return (
        <RowGroup title="Draft by AI">
          <Textarea aria-label="Draft" value={draft} onChange={(e) => setDraft(e.target.value)} className="block h-44 resize-none rounded-[12px]! border-brand/60! bg-surface-dark! p-3! text-base leading-6" />
          <Hint className={cn('mt-u12 text-wrap!', CAP)}>{useHint}</Hint>
          <div className={cn('mt-u16', CAP)}>{quota}</div>
          <div className="mt-u16 grid grid-cols-2 gap-u8">
            <Button variant="soft" onClick={() => { setDraft(null); setError(null); void run(); }} disabled={limitReached || busy}>Try again</Button>
            <Button variant="soft-accent" onClick={() => onUse(draft)} disabled={!draft.trim()}>{useLabel}</Button>
          </div>
        </RowGroup>
      );
    }
    const off = busy || limitReached || !canWrite;
    return (
      <div aria-busy={busy}>
        <RowGroup title="What goes in">
          <fieldset disabled={busy} className={cn('m-0 min-w-0 border-0 p-0', busy && 'opacity-60')}>{children}</fieldset>
        </RowGroup>
        {error && <div className="mt-u12"><Notice icon={Info} tone="danger" title={error}>Nothing was changed. Try again in a minute.</Notice></div>}
        {limitReached && !error && <div className="mt-u12"><Notice icon={Clock} title="Daily limit reached">You used {status.used} of {status.limit} drafts today. Try again tomorrow.</Notice></div>}
        {busy && <Hint className={cn('mt-u24 text-wrap!', CAP)}>This can take up to a minute. Nothing is changed meanwhile.</Hint>}
        {!limitReached && <div className={cn(busy ? 'mt-u16' : error ? 'mt-u12' : 'mt-u24', CAP)}>{quota}</div>}
        <Hint className={cn('mt-u16', CAP)}>Your DM can see this draft.</Hint>
        <Hint className={cn('mt-u16 text-wrap!', CAP)}><b className="font-semibold text-ink-secondary">Sent to the AI provider:</b> {privacy}</Hint>
        <Button variant={off ? 'soft' : 'soft-accent'} className="mt-u16 w-full" disabled={off} onClick={() => void run()}>{busy ? 'Writing' : error ? 'Try again' : writeLabel}</Button>
      </div>
    );
  }

  if (draft !== null) {
    return (
      <section aria-label={title} className="flex flex-col gap-3 rounded-2xl bg-surface p-4 ring-1 ring-float-edge">
        <div className={cn('flex min-h-6 items-center justify-between gap-3', DIALOG_HEAD_LINE)}>
          <h4 className={cn('leading-6', CARD_TITLE_CLASS)}>{title}</h4>
          <Tag>Draft by AI</Tag>
        </div>
        <Textarea
          aria-label="Draft"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={Math.min(16, Math.max(7, draft.split('\n').length + Math.ceil(draft.length / 70)))}
          className="min-h-[9rem] w-full bg-canvas! text-base leading-6 ring-1 ring-brand/60"
        />
        <AiButton kind="primary" icon={Check} onClick={() => onUse(draft)} disabled={!draft.trim()}>{useLabel}</AiButton>
        <div className="grid grid-cols-2 gap-3">
          <AiButton kind="soft" icon={RefreshCw} onClick={() => { setDraft(null); setError(null); void run(); }} disabled={limitReached || busy}>Try again</AiButton>
          <AiButton kind="soft" icon={X} onClick={onDiscard}>Discard</AiButton>
        </div>
        <p className="text-sm leading-5 text-ink-muted">{useHint}</p>
        {quota}
      </section>
    );
  }

  return (
    <section aria-label={title} aria-busy={busy} className="flex flex-col gap-3 rounded-2xl bg-surface p-4 ring-1 ring-float-edge">
      <div className={cn('flex min-h-10 items-center justify-between gap-u12', DIALOG_HEAD_LINE)}>
        <h4 className={cn('flex min-w-0 items-center gap-u12 leading-6', CARD_TITLE_CLASS)}><TitleTile icon={Sparkles} className="bg-canvas!" />{title}</h4>
        <button type="button" onClick={onClose} aria-label="Close" className={cn(CLOSE_BUTTON, '-my-0.5')}><X className="size-[1.125rem]" aria-hidden="true" /></button>
      </div>
      <fieldset disabled={busy} className={cn('m-0 flex min-w-0 flex-col gap-3 border-0 p-0', busy && 'opacity-60')}>
        {used}
        {children}
      </fieldset>
      {error && <Notice icon={TriangleAlert} tone="danger" title={error}>Nothing was changed. Try again in a minute.</Notice>}
      {limitReached && !error && <Notice icon={Clock} title="Daily limit reached">You used {status.used} of {status.limit} drafts today. Try again tomorrow.</Notice>}
      <AiButton kind="primary" icon={error ? RefreshCw : Sparkles} busy={busy} disabled={limitReached || !canWrite} onClick={() => void run()}>{busy ? 'Writing' : error ? 'Try again' : writeLabel}</AiButton>
      {busy && <p className="text-sm leading-5 text-ink-muted">This can take up to a minute. Nothing is changed meanwhile.</p>}
      {quota}
      <p className="text-sm leading-5 text-ink-muted">Your DM can see this draft.</p>
      <p className="text-sm leading-5 text-ink-muted"><b className="font-semibold text-ink-secondary">Sent to the AI provider:</b> {privacy}</p>
    </section>
  );
}
