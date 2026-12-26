// Added for Mistwarden on 2026-12-23.
// The log's message box (sketch leiste-neu 4a, 4b): who it goes to, the box, send. Props only: useLogStream sends
// (slice C wires it, and hands a whisper's name pressed in the log to `ref`). Its notes stand over the dice keys.

import { useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, Ref } from 'react';
import { flushSync } from 'react-dom';
import { Lock, Send, Users } from 'lucide-react';
import RecipientOptions from '@/components/campaign/RecipientOptions';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { MAX_CHAT_MESSAGE_LENGTH } from '@/constants/chatLimits';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useChatCooldown } from '@/hooks/useChatCooldown';
import { useGrowingTextarea } from '@/hooks/useGrowingTextarea';
import { useOnlineUserIds } from '@/stores/gameStore';
import { CampaignRole, type Campaign, type Message, type User } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { addressed, byLabel, CHAT_KEYS_HINT, draftWhisper, LENGTH_WARNING_AT, WHISPER_PREFIX_ROOM, whisperTargets } from '@/utils/chatWhisper';
import { cn } from '@/utils/cn';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { CAP } from '../parts';
import { SMALL, type ComposerRoll } from './LogFoot';

export interface LogComposerHandle {
  /** A whisper's name pressed in the log: the next message goes to the other person in it. */
  whisperBack: (message: Message) => void;
}

interface LogComposerProps {
  campaign: Pick<Campaign, 'memberships' | 'characters' | 'chatCooldownEnabled' | 'chatCooldownSeconds'> | null;
  user: Pick<User, 'id'> | null;
  /** useLogStream's `send`: false means nothing went out, and the box keeps its text. */
  onSend: (content: string, to: string | null) => boolean;
  /** LogFoot's roll, for "Roll it" beside a typed formula. */
  roll?: ComposerRoll;
  /** No connection: nothing is sent, and the box keeps its text. */
  offline?: boolean;
  ref?: Ref<LogComposerHandle>;
}

const NOTE = 'order-first m-0 pb-1 text-sm leading-5';

export default function LogComposer({ campaign, user, onSend, roll, offline = false, ref }: LogComposerProps) {
  const compact = useCompactLayout();
  const online = useOnlineUserIds();
  const targets = useMemo(() => whisperTargets(campaign?.memberships ?? [], campaign?.characters ?? []), [campaign?.memberships, campaign?.characters]);
  const others = useMemo(() => [...targets.values()].filter((t) => t.userId !== user?.id).sort(byLabel), [targets, user?.id]);
  const gmUserId = campaign?.memberships?.find((m) => m.role === CampaignRole.GM)?.userId;

  const [text, setText] = useState('');
  /** Kept with the name it was chosen under: a member who leaves stays chosen, marked, and is never swapped for everyone. */
  const [recipient, setRecipient] = useState<{ id: string; name: string } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useGrowingTextarea(box, text, compact ? 4 : 6);
  const { canSend, cooldownSeconds, startCooldown } = useChatCooldown(campaign);

  const choose = (id: string) => {
    const target = targets.get(id);
    setRefusal(null);
    setRecipient((current) => (target ? { id, name: target.label } : id && id === current?.id ? current : null));
  };
  useImperativeHandle(ref, () => ({
    whisperBack(message) {
      const peer = message.userId === user?.id ? message.recipientId : message.userId;
      const target = peer ? targets.get(peer) : undefined;
      if (!target) return;
      // Closed first: a hidden field takes no focus, and the recipient would go unseen.
      flushSync(() => roll?.closeCalculator());
      setRecipient({ id: target.userId, name: target.label });
      setRefusal(null);
      box.current?.focus();
    },
  }), [targets, user?.id, roll]);

  const { slashInBox, countedLength, typingRefusal, goesTo } = draftWhisper(text, others, targets, recipient);
  const ready = !!text.trim() && canSend && !offline && !goesTo?.gone;

  const send = () => {
    // Enter comes here too, past the disabled button: with the recipient gone nothing goes out and the text stays.
    if (!ready) return;
    const sent = addressed(text.trim(), recipient?.id ?? null, others);
    if ('refusal' in sent) { setRefusal(sent.refusal); return; }
    if (!onSend(sent.content, sent.to)) return;
    setText('');
    startCooldown();
  };
  const submit = (e: FormEvent) => { e.preventDefault(); send(); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter while an input method is composing confirms the candidate.
    if (e.nativeEvent.isComposing || e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    send();
  };

  const theGm = `the ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`;
  // A die term the parser rolls. Never beside a whisper: a roll is seen by the table.
  const formula = !recipient && !slashInBox && /\d*d[\d%]/i.test(text) && diceExpressionProblem(text.trim()) === null;
  const rollIt = () => {
    const typed = text;
    void roll?.run(typed.trim()).then((accepted) => { if (accepted) setText((now) => (now === typed ? '' : now)); });
  };

  return (
    <>
      {/* The sketch's margins: the lock's words stand where a plain note's would. */}
      {goesTo && (
        <p className={cn('order-first -mt-[3px] mb-px flex items-center gap-1.5 text-sm leading-5', goesTo.gone ? 'text-warning-ink' : 'text-ink-secondary')}>
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          <span className={CAP}>{goesTo.gone ? `${goesTo.name} is no longer in the campaign.` : `Only you and ${goesTo.id === gmUserId ? theGm : goesTo.name} can see this.`}</span>
        </p>
      )}
      {refusal
        ? <p role="alert" className={cn(NOTE, 'text-danger-ink', CAP)}>{refusal}</p>
        : typingRefusal && <p className={cn(NOTE, 'text-warning-ink', CAP)}>{typingRefusal}</p>}
      {!canSend && cooldownSeconds > 0 && <p className={cn(NOTE, 'text-ink-muted', CAP)}>Wait {cooldownSeconds} s before sending another message.</p>}
      {canSend && countedLength >= LENGTH_WARNING_AT && (
        <p aria-live="polite" className={cn(NOTE, 'text-warning-ink', CAP)}>{countedLength} of {MAX_CHAT_MESSAGE_LENGTH} characters</p>
      )}

      <form onSubmit={submit} aria-label="Write a message" className="flex items-end gap-2">
        <Select
          aria-label="Send to"
          value={recipient?.id ?? ''}
          onChange={(e) => choose(e.target.value)}
          // The closed button says who, without the list's "(no longer in the campaign)": the line above says that.
          display={recipient ? (recipient.id === gmUserId ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : targets.has(recipient.id) ? undefined : recipient.name) : undefined}
          optionIcon={(value, closed) => {
            if (closed) return value ? <Lock className="size-3.5 shrink-0" aria-hidden="true" /> : null;
            if (!value) return <Users className="size-4 shrink-0 text-ink-secondary" aria-hidden="true" />;
            const name = targets.get(value)?.displayName ?? recipient?.name ?? '';
            return <span aria-hidden="true" className="-my-1 grid size-6 shrink-0 place-items-center rounded-full bg-fill text-base font-bold"><span className={CAP}>{name.charAt(0).toUpperCase()}</span></span>;
          }}
          menuLook={{ captions: true }}
          // The sketch's chevron: 16 px in the secondary ink, 4 px after the word.
          className="-ml-2 h-11 w-auto max-w-32 shrink-0 gap-1! rounded-xl px-2! font-semibold text-ink-secondary [&>svg:last-child]:ml-0 [&>svg:last-child]:size-4 [&>svg:last-child]:text-ink-secondary"
        >
          <RecipientOptions others={others} gmUserId={gmUserId} online={online} gone={recipient && !targets.has(recipient.id) ? recipient : null} />
        </Select>
        {/* The box's look on a label round the field: the field then scrolls in whole lines, none half seen in its padding. */}
        <label
          className={cn(
            'input-field flex min-h-11 min-w-0 flex-1 cursor-text rounded-xl! px-3! py-[11px]! focus-within:border-accent-ink!',
            goesTo ? 'border-dashed border-ink/45!' : 'border-ink/20!',
            offline && 'opacity-[.42]',
          )}
        >
          <textarea
            ref={box}
            value={text}
            onChange={(e) => { setText(e.target.value); setRefusal(null); }}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder="Message"
            aria-label="Chat message"
            title={CHAT_KEYS_HINT}
            aria-description={CHAT_KEYS_HINT}
            maxLength={slashInBox ? MAX_CHAT_MESSAGE_LENGTH + WHISPER_PREFIX_ROOM : MAX_CHAT_MESSAGE_LENGTH}
            // Read-only, not disabled, through the cooldown and offline: disabling threw keyboard focus to the page.
            readOnly={!canSend || offline}
            aria-disabled={!canSend || offline}
            className="m-0 block w-full min-w-0 resize-none border-0 bg-transparent p-0 text-base leading-5 text-ink outline-hidden placeholder:text-ink-muted"
          />
        </label>
        {formula && roll && (
          <Button type="button" variant="soft" onClick={rollIt} disabled={roll.disabled} className={cn(SMALL, 'h-11 shrink-0 px-3!')}>
            <span className={CAP}>Roll it</span>
          </Button>
        )}
        <Button
          type="submit"
          variant={ready ? 'soft-accent' : 'soft'}
          iconOnly
          aria-label={canSend ? 'Send message' : `Wait ${cooldownSeconds} seconds`}
          // Off while the recipient is gone: the line above says so, and nothing may go to anyone else in their place.
          disabled={!ready}
          // Empty, it looks as the sketch's: the arrow is grey, not faded.
          className={cn(SMALL, 'grid size-11 shrink-0 place-items-center p-0!', !ready && 'text-ink-secondary!', !ready && canSend && !offline && 'disabled:opacity-100!', (!canSend || offline) && 'disabled:opacity-[.42]!')}
        >
          <Send className="size-[18px]" aria-hidden="true" />
        </Button>
      </form>
    </>
  );
}
