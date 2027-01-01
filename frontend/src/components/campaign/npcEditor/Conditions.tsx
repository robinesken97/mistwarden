// Added for Mistwarden on 2026-12-25.
/**
 * The token's conditions and effects: a row each with "DM only" (an eye) and X, and "Add condition" opening a window with
 * the game system's lists and a condition of the DM's own. Done puts only what was added or taken off on the list as it is
 * THEN, so a change that arrived meanwhile stays; Cancel changes nothing.
 */

import { useId, useState } from 'react';
import { Check, Eye, EyeOff, Plus, X } from 'lucide-react';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import { BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import Modal from '@/components/ui/Modal';
import { Row } from '@/components/ui/Row';
import StateIcon from '@/components/ui/StateIcon';
import { SearchBox } from '@/components/ui/SearchBox';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { TOKEN_LIMITS } from '@/constants/tokenLimits';
import { cn } from '@/utils/cn';
import { conditionKey } from '@/utils/conditions';
import type { RingKind } from '@/utils/spellKinds';
import { conditionState } from '@/utils/tokenStates';

/** Shown, and announced, once a token holds as many conditions as the server takes. */
const CONDITIONS_FULL_NOTE = `A token carries at most ${TOKEN_LIMITS.maxConditions} conditions and effects. Take one off to add another.`;

const TONE: Record<RingKind, string> = {
  helps: 'border-ring-help text-ink [&>*]:text-ink!',
  harms: 'border-ring-harm text-ink [&>*]:text-ink!',
  plain: 'border-ring-plain text-ink',
  concentration: 'border-spirit-ink text-spirit-ink',
};

function Ring({ name }: { name: string }) {
  const state = conditionState(name);
  return (
    <span className={cn('grid size-10 place-items-center rounded-full border-[1.5px]', TONE[state.ring])}>
      <StateIcon name={state.icon} size={20} />
    </span>
  );
}

const has = (list: readonly string[], name: string) => list.some((c) => conditionKey(c) === conditionKey(name));

/** The token's list after the window's choices: what it takes off (every spelling) gone, what it adds at the end, up to the most a token holds. */
export function applyConditionChoices(live: readonly string[], added: readonly string[], removed: readonly string[]): string[] {
  const next = live.filter((c) => !has(removed, c));
  for (const name of added) if (!has(next, name) && next.length < TOKEN_LIMITS.maxConditions) next.push(name);
  return next;
}

interface ConditionWindowProps {
  conditions: readonly string[];
  offeredConditions: readonly string[];
  offeredEffects: readonly string[];
  onClose: () => void;
  onDone: (added: string[], removed: string[]) => void;
}

export function ConditionWindow({ conditions, offeredConditions, offeredEffects, onClose, onDone }: ConditionWindowProps) {
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const fullId = useId();
  const scroll = useScrollMore<HTMLDivElement>(undefined, 'y');
  const chosen = applyConditionChoices(conditions, added, removed);
  const full = chosen.length >= TOKEN_LIMITS.maxConditions;
  const typed = query.trim();
  const offered = [...offeredConditions, ...offeredEffects];
  // A condition of the DM's own, on the token or just typed, has a row too, so it can be taken off here.
  const own = [...conditions, ...added].filter((c, i, all) => !has(offered, c) && all.findIndex((d) => conditionKey(d) === conditionKey(c)) === i);
  const match = (name: string) => conditionKey(name).includes(conditionKey(typed));

  const toggle = (name: string) => {
    if (has(chosen, name)) {
      setAdded((a) => a.filter((c) => conditionKey(c) !== conditionKey(name)));
      if (has(conditions, name)) setRemoved((r) => [...r, name]);
    } else if (has(removed, name)) {
      if (!full) setRemoved((r) => r.filter((c) => conditionKey(c) !== conditionKey(name)));
    } else if (!full) setAdded((a) => [...a, name]);
  };
  // A typed condition is added once, in the list's spelling where it is offered.
  const addOwn = () => {
    if (!typed) return;
    const listed = offered.find((c) => conditionKey(c) === conditionKey(typed)) ?? own.find((c) => conditionKey(c) === conditionKey(typed)) ?? typed;
    if (!has(chosen, listed)) toggle(listed);
    if (!full) setQuery('');
  };

  const rows = (names: string[]) => names.filter(match).map((name) => {
    const on = has(chosen, name);
    return (
      <Row key={name} as="button" aria-pressed={on} disabled={!on && full} aria-describedby={!on && full ? fullId : undefined} onClick={() => toggle(name)}
        className="w-full text-left disabled:opacity-50"
        lead={<Ring name={name} />} title={name} trailing={<span className="flex w-6 justify-center">{on && <Check className="size-5 text-brand-ink" aria-hidden="true" />}</span>} />
    );
  });
  const groups = [
    { label: 'Conditions', names: [...offeredConditions, ...own] },
    { label: 'Effects', names: [...offeredEffects] },
  ].filter((g) => g.names.some(match));

  return (
    <Modal
      open
      onClose={onClose}
      title="Add condition"
      icon={Plus}
      size="sm"
      phoneSheet
      fitContent
      footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onDone(added, removed)}>Done</Button></>}
    >
      <form onSubmit={(e) => { e.preventDefault(); addOwn(); }}>
        <SearchBox
          sync
          type="text"
          value={query}
          onChange={setQuery}
          maxLength={TOKEN_LIMITS.maxConditionLength}
          aria-label="Add a condition"
          placeholder={offeredConditions.length > 0 ? 'Search or type your own' : 'A condition, such as Frightened 2'}
        />
      </form>
      {/* Always there, empty until the token is full, so a screen reader reads the note out when it appears. */}
      <Hint id={fullId} role="status" className={full ? 'mt-3 text-center' : ''}>{full ? CONDITIONS_FULL_NOTE : null}</Hint>
      {/* Only the list scrolls: the search stays, and the buttons under it. To the card's edge, so the bar lies on no row. */}
      <div ref={scroll.ref} className={cn('block-col -mx-u16 flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-u16', scrollFade(scroll.more, { axis: 'y' }))}>
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} className="block-col flex flex-col gap-3">
            <BlockHeader tone="sub">{g.label}</BlockHeader>
            <div>{rows(g.names)}</div>
          </div>
        ))}
        {typed !== '' && !has([...offered, ...own], typed) && (
          <button type="button" onClick={addOwn} disabled={full} aria-describedby={full ? fullId : undefined} className={cn('block w-full rounded-[10px] text-left hover:bg-fill disabled:opacity-50', groups.length > 0 ? 'pt-3' : 'pt-4')}>
            <AddLine>{`Add “${typed}”`}</AddLine>
          </button>
        )}
      </div>
    </Modal>
  );
}

interface ConditionsGroupProps {
  conditions: string[];
  offeredConditions: readonly string[];
  offeredEffects: readonly string[];
  /** Null where the eye is left out: a bound character's conditions reach its owner through the sheet. */
  isDmOnly: ((name: string) => boolean) | null;
  onDmOnly: (name: string) => void;
  onRemove: (name: string) => void;
  onApply: (added: string[], removed: string[]) => void;
}

export default function ConditionsGroup({ conditions, offeredConditions, offeredEffects, isDmOnly, onDmOnly, onRemove, onApply }: ConditionsGroupProps) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <BlockHeader tone="sub" count={conditions.length}>Conditions</BlockHeader>
      <div>
        {conditions.length >= TOKEN_LIMITS.maxConditions && <Hint className="-mt-1 pb-3 text-center">{CONDITIONS_FULL_NOTE}</Hint>}
        {conditions.map((c) => {
            const dm = isDmOnly?.(c) ?? false;
            return (
              <Row
                key={c}
                lead={<Ring name={c} />}
                title={c}
                line={dm ? 'DM only' : undefined}
                className="[&>.row-acts]:-mr-2!"
                actions={<>
                  {isDmOnly && (
                    <IconButton ghost size="box" className="hit-44 size-10! [&>svg]:size-4.5!" icon={dm ? EyeOff : Eye} label={`DM only: ${c}`} aria-pressed={dm} title={dm ? 'DM only. Show it to the players.' : 'Hide it from the players.'} onClick={() => onDmOnly(c)} />
                  )}
                  <IconButton ghost size="box" className="hit-44 size-10! [&>svg]:size-4.5!" icon={X} label={`Remove ${c}`} title={`Remove ${c}.`} onClick={() => onRemove(c)} />
                </>}
              />
            );
          })}
        <button type="button" onClick={() => setAdding(true)} className="block w-full border-t border-hairline pt-3 text-left hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand first:border-t-0 first:pt-0">
          <AddLine>Add condition</AddLine>
        </button>
      </div>
      {adding && (
        <ConditionWindow
          conditions={conditions}
          offeredConditions={offeredConditions}
          offeredEffects={offeredEffects}
          onClose={() => setAdding(false)}
          onDone={(added, removed) => { setAdding(false); onApply(added, removed); }}
        />
      )}
    </>
  );
}
