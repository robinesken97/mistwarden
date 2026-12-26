// The log's foot (sketch leiste-neu): the dice keys, the calculator key, and "Write a roll" in the place of the message field.
// Props only; slice C wires them. The message composer comes in as children and stays mounted, so closing the calculator keeps its draft.
import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Calculator, ChevronDown, EyeOff, List, RotateCcw } from 'lucide-react';
import type socketClient from '@/services/socket';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import { OnOff } from '@/components/ui/SettingsBlocks';
import Tooltip from '@/components/ui/Tooltip';
import { useDiceSend } from '@/hooks/useDiceSend';
import type { useDiceMacros } from '@/hooks/useDiceMacros';
import { QUICK_ROLLS, SPECIAL_ROLLS } from '@/utils/quickRolls';
import { rollLabels } from '@/utils/savedRolls';
import { dieForExpression } from '@/utils/rollFormula';
import { MAX_ROLL_CHARACTER_NAME_LENGTH, MAX_ROLL_PURPOSE_LENGTH } from '@/constants/diceLimits';
import { CampaignRole, CampaignStatus, type Campaign, type DiceMacro, type DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { RollSymbol } from '../parts';
import { savedRollSymbol } from '../rollEntry';
import SavedRollsWindow from './SavedRollsWindow';
import SecretRollWindow from './SecretRollWindow';

const CAP = '[text-box:trim-both_cap_alphabetic]';
// `min-w-0!`: finger-controls' 44 px would push each of the eight keys into its neighbour on a phone. `after` fills the 6 px gaps.
const KEY = 'relative grid h-11 w-full min-w-0! place-items-center rounded-xl after:absolute after:-inset-x-[3px] after:inset-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-[.42]';
export const SMALL = 'rounded-xl! text-sm!';
const FIELD = 'h-11 min-w-0 rounded-xl! border-ink/20! px-3! py-0! text-base focus:border-accent-ink! focus:ring-0!';

/** The big arrows' own ink box, so a button centres what is seen (design rules 3). */
const ARROW_INK = '2.8 0 18.4 24';

const [ADVANTAGE, DISADVANTAGE, ABILITY] = SPECIAL_ROLLS;

/** The dice roller's roll, for the composer's "Roll it": rolls with the same secret, character and purpose as the keys. */
export interface ComposerRoll {
  run: (expression: string) => Promise<boolean>;
  disabled: boolean;
  /** Back to the message box, which stands hidden under the open calculator. */
  closeCalculator: () => void;
}

interface LogFootProps {
  campaign: Pick<Campaign, 'status'> | null;
  role: CampaignRole | null;
  user: { id: string; displayName: string } | null;
  socket: Pick<typeof socketClient, 'isConnected' | 'rollDice' | 'onDiceRolled' | 'off'> | null;
  connected: boolean;
  /** A paused table's roll: it stays in this tab. */
  addLocalRoll: (roll: DiceRolledEvent) => void;
  saved: ReturnType<typeof useDiceMacros>;
  /** The server's flood cooldown began or ended: the log's reroll is dimmed with the keys. */
  onFlood?: (flooded: boolean) => void;
  /** The message composer (LogComposer); as a function it is handed the roll its "Roll it" makes, none for a spectator. */
  children?: ReactNode | ((roll: ComposerRoll | undefined) => ReactNode);
}

export default function LogFoot({ campaign, role, user, socket, connected, addLocalRoll, saved, onFlood, children }: LogFootProps) {
  const spectator = role === CampaignRole.SPECTATOR;
  const gm = role === CampaignRole.GM;
  const paused = campaign?.status === CampaignStatus.PAUSED && !gm;
  const { error, setError, isRolling, rateLimitCooldown, send } = useDiceSend({ socket, connected, spectator, paused, user, addLocalRoll });

  const [calculator, setCalculator] = useState(false);
  const [expression, setExpression] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [secret, setSecret] = useState(false);
  const [managing, setManaging] = useState(false);
  const open = calculator && !spectator;

  // With no connection nothing can be sent; a paused table's roll stays in this tab and needs none.
  const offline = !connected && !paused;
  const off = spectator || offline;

  const { load } = saved;
  useEffect(() => { void load(); }, [load]);
  const flood = rateLimitCooldown > 0;
  useEffect(() => { onFlood?.(flood); }, [flood, onFlood]);

  /** Every roll from here carries the calculator's secret switch, character and purpose, the dice keys' too. */
  /** Resolves false where the server refused: the secret switch then stays on. */
  const roll = (expr: string, macro?: DiceMacro) => {
    setExpression(expr);
    return send(expr, { ...rollLabels({ characterName, purpose }, macro), secret }).then((accepted) => { if (accepted && secret) setSecret(false); return accepted; });
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void roll(expression); };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter while an input method is composing confirms the candidate.
    if (e.nativeEvent.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    if (!offline) void roll(expression);
  };
  const clear = () => { setExpression(''); setCharacterName(''); setPurpose(''); setError(null); };
  const pick = (value: string) => {
    // Loaded again each time: a roll saved in another tab, or a first load that failed.
    if (value === 'manage') { void saved.load(); setManaging(true); return; }
    if (value === 'ability') { roll(ABILITY.expression); return; }
    const macro = saved.macros.find((m) => m.id === value);
    if (macro) roll(macro.expression, macro);
  };

  // What the closed calculator still adds to a dice key's roll: the key shows it, its name says it.
  const fields = open ? 0 : [characterName, purpose].filter((v) => v.trim()).length;
  const hidden = !open && secret;
  const added = [hidden && 'secret roll on', fields > 0 && `${fields} ${fields === 1 ? 'thing' : 'things'} set`].filter(Boolean).join(', ');
  const calculatorName = added ? `Calculator: ${added}.` : 'Write a roll';
  const KeyIcon = hidden ? EyeOff : Calculator;
  // A pause is said by the page's banner, so not again here.
  const note = !connected ? 'Not connected to server.' : spectator ? 'You are watching this campaign.' : null;

  return (
    <div className="flex flex-col gap-2 border-t border-hairline px-4 pb-4 pt-3 text-sm">
      {note && <p className={cn('pb-1 text-sm leading-5 text-ink-muted', CAP)}>{note}</p>}
      {rateLimitCooldown > 0 ? (
        <>
          <p className="text-sm leading-5 text-danger-ink">Wait {rateLimitCooldown} s to roll again.</p>
          {/* Said once, not at every tick. */}
          <span role="alert" className="sr-only">Too many rolls. Wait before you roll again.</span>
        </>
      ) : error && <p role="alert" className="text-sm leading-5 text-danger-ink">{error}</p>}

      <div role="group" aria-label="Dice" className="grid grid-cols-8 gap-1.5">
        {QUICK_ROLLS.map((die) => (
          <Tooltip key={die.label} content={die.label} className="grid">
            <button type="button" aria-label={die.label} onClick={() => roll(die.expression)} disabled={off || isRolling} className={cn(KEY, 'bg-fill text-xs font-bold leading-5 text-ink')}>
              {die.label === 'd100'
                ? <span className={CAP}>100</span>
                : <DieIcon face={dieForExpression(die.expression)!} size={24} className="text-ink!" />}
            </button>
          </Tooltip>
        ))}
        <Tooltip content={calculatorName} className="grid">
          <button
            type="button"
            aria-label={calculatorName}
            aria-pressed={open}
            disabled={off}
            onClick={() => setCalculator((v) => !v)}
            className={cn(KEY, 'text-accent-ink', open || fields > 0 ? 'bg-accent-ink/20 ring-1 ring-inset ring-accent-ink' : 'bg-fill')}
          >
            <KeyIcon className="size-5" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>

      {children && (
        <div className={open ? 'hidden' : 'contents'}>
          {typeof children === 'function' ? children(spectator ? undefined : {
            // A paused table's roll is made in this tab and "send" says false: it is done all the same, as the dice keys do it.
            run: (expr) => roll(expr).then((accepted) => accepted || paused),
            disabled: offline || isRolling || rateLimitCooldown > 0,
            closeCalculator: () => setCalculator(false),
          }) : children}
        </div>
      )}

      {open && (
        <form onSubmit={submit} aria-label="Write a roll" className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Input value={expression} onChange={(e) => setExpression(e.target.value)} onKeyDown={onKeyDown} readOnly={isRolling} aria-label="Dice expression" placeholder="2d6+3" autoComplete="off" autoCapitalize="off" spellCheck={false} className={cn(FIELD, 'flex-1 font-mono')} />
            <Button type="submit" variant="soft-accent" disabled={offline || isRolling || !expression.trim() || rateLimitCooldown > 0} className={cn(SMALL, 'gap-2! px-3!')}>
              {secret && <EyeOff className="size-4.5 shrink-0" aria-hidden="true" />}
              <span className={CAP}>{secret ? 'Roll secretly' : 'Roll'}</span>
            </Button>
            <Tooltip content="Clear" className="grid shrink-0">
              <button type="button" aria-label="Clear" onClick={clear} disabled={isRolling} className="grid size-11 place-items-center rounded-xl bg-fill text-ink-secondary hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60">
                <RotateCcw className="size-5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
          <div className="flex gap-2">
            {([[ADVANTAGE, 'Advantage', ArrowBigUp], [DISADVANTAGE, 'Disadvantage', ArrowBigDown]] as const).map(([preset, word, Arrow]) => (
              <Button key={word} type="button" variant="soft" onClick={() => roll(preset.expression)} disabled={offline || isRolling} className={cn(SMALL, 'min-w-0 flex-auto gap-1! px-2.5!')}>
                <Arrow viewBox={ARROW_INK} className="h-4 w-[0.767rem] shrink-0 max-[374px]:hidden" aria-hidden="true" />
                <span className={CAP}>{word}</span>
              </Button>
            ))}
            <Select
              asButton
              aria-label="Saved rolls"
              value=""
              onPick={pick}
              disabled={offline || isRolling}
              menuLook={{ align: 'end', tight: true }}
              optionLine={(value) => { const m = saved.macros.find((x) => x.id === value); return m?.purpose || m?.characterName || undefined; }}
              optionIcon={(value) => {
                if (value === 'manage') return <List className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />;
                const m = value === 'ability' ? { name: '', purpose: null, expression: ABILITY.expression } : saved.macros.find((x) => x.id === value);
                return m && <span aria-hidden="true" className="flex w-4 shrink-0 justify-center *:size-4!"><RollSymbol symbol={savedRollSymbol(m)} /></span>;
              }}
              optionValue={(value) => {
                const expression = value === 'ability' ? ABILITY.expression : saved.macros.find((x) => x.id === value)?.expression;
                return expression && <DiceTerm groups={[{ expression }]} tap={false} className={cn('justify-self-end text-sm', CAP)} />;
              }}
              className={cn(SMALL, 'flex-none px-2.5!')}
              display={(
                <span className="flex items-center gap-2.5">
                  <span className={CAP}>Saved{saved.macros.length > 0 && <span className="font-normal text-ink-muted"> {saved.macros.length}</span>}</span>
                  <ChevronDown viewBox="4.8 0 14.4 24" strokeWidth={2.4} className="h-4 w-[0.6rem] shrink-0" aria-hidden="true" />
                </span>
              )}
            >
              <option value="ability">Ability score</option>
              {saved.macros.map((m, i) => <option key={m.id} value={m.id} data-rule={i === 0 ? '' : undefined}>{m.name}</option>)}
              <option value="manage" data-action="">Manage rolls</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input value={characterName} onChange={(e) => setCharacterName(e.target.value)} onKeyDown={onKeyDown} readOnly={isRolling} aria-label="Character" placeholder="Character" maxLength={MAX_ROLL_CHARACTER_NAME_LENGTH} className={cn(FIELD, 'text-center')} />
            <Input value={purpose} onChange={(e) => setPurpose(e.target.value)} onKeyDown={onKeyDown} readOnly={isRolling} aria-label="Purpose" placeholder="Purpose" maxLength={MAX_ROLL_PURPOSE_LENGTH} className={cn(FIELD, 'text-center')} />
          </div>
          {/* Not "only you": the server sends every secret roll to the GM as well. */}
          <div className="flex items-center gap-3 pt-2">
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <span className={cn('text-base font-semibold leading-5 text-ink', CAP)}>Secret roll</span>
              <span className={cn('text-sm leading-5 text-ink-muted', CAP)}>{gm ? 'Hidden from the players.' : 'Hidden from other players.'}</span>
            </div>
            <OnOff label="Secret roll" checked={secret} onChange={setSecret} disabled={isRolling} />
          </div>
        </form>
      )}

      <SavedRollsWindow open={managing} onClose={() => setManaging(false)} saved={saved} initialExpression={expression} />
      <SecretRollWindow socket={socket} userId={user?.id} gm={gm} />
    </div>
  );
}
