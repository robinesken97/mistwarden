// Added for Mistwarden on 2026-12-25.
/**
 * What a roll on a random table gave (RollTables.tsx; the approved drawing is /dev/flows?f=tables&s=result). A result with coins or items
 * is shared out here and given in one request (loot/give): every sheet or none. A result is given once: its `requestId` stays the
 * same however often Give is pressed, and the server answers a repeat without giving again.
 */
import { useState } from 'react';
import { Coins, Dices, Package, Zap } from 'lucide-react';
import api from '@/services/api';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { ListBody, ListGroup, RingSymbol, Value } from '@/components/common/ChangeList';
import { listed } from '@/components/campaign/combat/CombatCards';
import { GHOST_IN_ROW } from './map/cardParts';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { usePending } from '@/hooks/usePending';
import { useGameStore } from '@/stores/gameStore';
import { Hint } from '@/components/ui/Block';
import { asSentence } from '@/utils/format';
import EffectTargets, { targetRefs } from './EffectTargets';
import type { AppliedTo, Coin, GiveLootRequest, TableRoll } from '@/types/rollTables';
import { apiErrorMessage } from '@/utils/errors';
import { randomId } from '@/utils/uuid';
import { PartsLine } from '@/components/ui/TermParts';
import { UnitCoin } from '@/components/ui/Price';
import { formatCount } from '@/utils/format';

const COINS: readonly Coin[] = ['pp', 'gp', 'ep', 'sp', 'cp'];
const times = (name: string, count: number) => (count === 1 ? name : `${name} × ${count}`);

/** What a result does to a creature, a few words each. */
const doesWords = ({ damage = [], healing = 0, effects = [] }: Pick<TableRoll, 'damage' | 'healing' | 'effects'>): string[] => [
  ...damage.filter((d) => d.amount > 0).map((d) => `${d.amount}${d.type ? ` ${d.type}` : ''} damage`),
  ...(healing > 0 ? [`${healing} hit points back`] : []),
  ...effects.map((e) => e.name),
];

/** A step's second line: which table it was where there are several, the dice in its text, and what it gave. */
function stepLine(step: TableRoll['steps'][number], several: boolean): string {
  const where = several ? `${step.tableName}, ${step.die} came up ${step.roll}` : '';
  const { coins = [], items = [], creatures = [], damage = [], healing, effects = [] } = step.given ?? {};
  const what = [
    ...(step.dice ?? []).map((d) => `${d.expression} came up ${d.total}`),
    ...coins.filter((c) => c.amount > 0).map((c) => `${c.amount} ${c.coin}`),
    ...[...items, ...creatures].filter((i) => i.count > 0).map((i) => times(i.name, i.count)),
    ...doesWords({ damage, healing, effects }),
  ].join(', ');
  return where && what ? `${where}: ${what}` : where || what || step.tableName;
}

export default function RollTableResult({ campaignId, name, roll, share, gives, rolling, problem, onRoll, onGiven, onClose }: {
  campaignId: string;
  name: string;
  roll: TableRoll;
  /** The roll was made for the table to hear. */
  share: boolean;
  /** Whether this campaign's characters can be given things (5E). */
  gives: boolean;
  rolling: boolean;
  /** Why it could not be rolled again. */
  problem?: string;
  /** Roll again, told or not as this one. */
  onRoll: () => void;
  onGiven: (text: string) => void;
  onClose: () => void;
}) {
  const { coins = {}, items = [] } = roll;
  const found = COINS.flatMap((coin) => (coins[coin] ? [[coin, coins[coin]] as const] : []));
  const loot = gives && found.length + items.length > 0;
  return loot
    ? <Treasure campaignId={campaignId} name={name} roll={roll} found={found} onGiven={onGiven} onClose={onClose} />
    : (
      <Modal open onClose={onClose} title={name} icon={Dices} size="sm" phoneSheet fitContent
        footer={(
          <>
            <Button type="button" variant="soft" onClick={onClose}>Close</Button>
            <Button type="button" variant="soft-accent" onClick={onRoll} loading={rolling}>{share ? 'Roll and tell' : 'Roll again'}</Button>
          </>
        )}>
        <ListBody lead={<span role="status">{`${cameUp(roll)} ${roll.shared ? 'The table reads it in the chat.' : 'Only you see it, "Roll and tell" posts it in the chat.'}`}</span>} problem={problem ?? roll.shareError}>
          <Rolled roll={roll} />
          {gives && <Happens campaignId={campaignId} roll={roll} />}
        </ListBody>
      </Modal>
    );
}

const cameUp = ({ steps: [first] }: TableRoll) => (first ? `${first.die} came up ${first.roll}.` : 'The table gave nothing.');

function Rolled({ roll }: { roll: TableRoll }) {
  if (roll.steps.length === 0) return null;
  return (
    <RowGroup title="Rolled" note={roll.truncated || roll.missing?.length ? 'A further table was not rolled.' : undefined}>
      {roll.steps.map((step, i) => (
        <Row key={i} lead={<RingSymbol><Dices aria-hidden="true" /></RingSymbol>} title={step.result} line={stepLine(step, roll.steps.length > 1)} />
      ))}
    </RowGroup>
  );
}

/** What the result does to creatures: whom it happens to, until the DM applies it, then what was done to each. Applied once for its `requestId`, as a gift is. */
function Happens({ campaignId, roll }: { campaignId: string; roll: TableRoll }) {
  const { damage, healing, effects } = roll;
  const words = doesWords(roll);
  const tokens = useGameStore((s) => s.tokens);
  const [targetIds, setTargetIds] = useState<string[]>(() => [...useGameStore.getState().selectedTokenIds]);
  const [applied, setApplied] = useState<AppliedTo[] | null>(roll.applied ?? null);
  const [requestId] = useState(randomId);
  const [problem, setProblem] = useState<string | null>(roll.applyError ?? null);
  const applying = usePending();
  if (words.length === 0) return null;
  if (applied) {
    return (
      <RowGroup title="Applied">
        {applied.map(({ name, done, problems }, i) => (
          <Row key={i} lead={<RingSymbol><Zap aria-hidden="true" /></RingSymbol>} title={name} line={[done.join(', '), ...problems].filter(Boolean).map(asSentence).join(' ')} />
        ))}
      </RowGroup>
    );
  }
  const targets = targetRefs(targetIds.flatMap((id) => tokens[id] ?? []));
  const apply = () => void applying.run('', async () => {
    setProblem(null);
    try {
      setApplied(await api.applyTableResult(campaignId, { requestId, targets, ...(damage && { damage }), ...(healing && { healing }), ...(effects && { effects }) }));
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'No answer from the server. Press Apply again, it is applied once.');
    }
  });
  return (
    <div className="mt-4 flex flex-col gap-3">
      <EffectTargets targetIds={targetIds} onChange={setTargetIds} />
      <Hint>{`Each of them gets ${listed(words)}. Nothing happens until you press Apply.`}</Hint>
      {problem && <p role="alert" className="text-sm text-danger-ink">{asSentence(problem)}</p>}
      <Button type="button" variant="soft-accent" onClick={apply} loading={applying.pending()} disabled={targets.length === 0}>{targets.length === 0 ? 'Apply' : `Apply to ${targets.length}`}</Button>
    </div>
  );
}

/** A character's coins: the number, then the coin with its unit (rules §5, variant D). */
const coinAmount = (coin: Coin, amount: string) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="[text-box:trim-both_cap_alphabetic]">{amount}</span> <UnitCoin coin={coin} size={24} /></span>
);

function Treasure({ campaignId, name, roll, found, onGiven, onClose }: {
  campaignId: string; name: string; roll: TableRoll; found: ReadonlyArray<readonly [Coin, number]>; onGiven: (text: string) => void; onClose: () => void;
}) {
  const { characters, isSuccess, isError } = useCampaignCharacters(campaignId);
  const items = roll.items ?? [];
  const [out, setOut] = useState<readonly string[]>([]);
  const [who, setWho] = useState<Record<number, string>>({});
  const [requestId] = useState(randomId);
  const [problem, setProblem] = useState<string | null>(null);
  const giving = usePending();
  const sharing = characters.filter((c) => !out.includes(c.id));

  /** A character's coins: an equal part, and one more of what is left over for the first ones. */
  const shareOf = (id: string) => {
    const i = sharing.findIndex((c) => c.id === id);
    if (i < 0) return [];
    return found.map(([coin, total]) => [coin, Math.floor(total / sharing.length) + (i < total % sharing.length ? 1 : 0)] as const).filter(([, n]) => n > 0);
  };
  const uneven = sharing.length === 0 ? [] : found.flatMap(([coin, total]) => {
    const rest = total % sharing.length;
    return rest ? [`${total} ${coin} does not divide, ${rest === 1 ? 'one gets' : `${rest} get`} 1 ${coin} more.`] : [];
  });
  const gives: GiveLootRequest['gives'] = characters.flatMap((c) => {
    const coins = shareOf(c.id);
    const own = items.filter((_, i) => who[i] === c.id)
      .map(({ name: item, count, value, itemId }) => (itemId ? { itemId, quantity: count } : { name: item, quantity: count, ...(value !== undefined && { value }) }));
    return coins.length + own.length === 0 ? [] : [{ characterId: c.id, ...(coins.length && { coins: Object.fromEntries(coins) }), ...(own.length && { items: own }) }];
  });

  const nobodys = items.reduce((sum, item, i) => sum + (who[i] ? 0 : item.count), 0);

  const give = () => void giving.run('', async () => {
    setProblem(null);
    try {
      await api.giveLoot(campaignId, { requestId, gives });
      onGiven(`Given to ${listed(characters.filter((c) => gives.some((g) => g.characterId === c.id)).map((c) => c.name))}.`);
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'No answer from the server. Press Give again, it is given once.');
    }
  });

  const lead = [
    cameUp(roll),
    roll.shared && 'The table reads the text in the chat.',
    isSuccess && characters.length === 0 ? 'No 5E character in this campaign yet.' : 'Nothing is on a sheet until you press Give.',
  ].filter(Boolean).join(' ');
  return (
    <Modal open onClose={onClose} title={name} icon={Dices} size="sm" phoneSheet fitContent closeDisabled={giving.pending()}
      footer={(
        <>
          <Button type="button" variant="soft" onClick={onClose} disabled={giving.pending()}>Close</Button>
          <Button type="button" variant="soft-accent" onClick={give} loading={giving.pending()} disabled={gives.length === 0}>Give</Button>
        </>
      )}>
      <ListBody lead={<span role="status">{lead}</span>} problem={problem ?? (isError ? 'The characters could not be loaded.' : roll.shareError)}>
        <Rolled roll={roll} />
        <Happens campaignId={campaignId} roll={roll} />
        {found.length > 0 && (
          <ListGroup name="Coins" note={uneven.join(' ') || undefined}
            rows={characters.map((c) => ({
              id: c.id,
              title: c.name,
              symbol: <TokenSymbolAvatar name={c.name} type="player" disposition="friendly" characterId={c.id} className="size-10" />,
              bare: true,
              trailing: (
                <div className="flex items-center gap-4">
                  <Value words>{shareOf(c.id).length ? <PartsLine spoken center className="text-base!" parts={shareOf(c.id).map(([coin, n]) => coinAmount(coin, `+${n}`))} /> : coinAmount(found[0][0], '0')}</Value>
                  <OnOff label={`${c.name} shares the coins`} checked={sharing.includes(c)} onChange={(on) => setOut(on ? out.filter((id) => id !== c.id) : [...out, c.id])} />
                </div>
              ),
            }))} />
        )}
        <ListGroup name="Items" note={nobodys > 0 ? nobodys === 1 ? '1 thing goes to nobody yet.' : `${formatCount(nobodys)} things go to nobody yet.` : undefined} rows={items.map((item, i) => ({
          id: String(i),
          title: item.name,
          symbol: item.value === undefined ? <Package className="size-5" aria-hidden="true" /> : <Coins className="size-5" aria-hidden="true" />,
          parts: [`× ${item.count}`, ...(item.value === undefined ? [] : [`${formatCount(item.value)} gp each`])],
          trailing: (
            <Select aria-label={`Who gets ${item.name}`} value={who[i] ?? ''} onChange={(e) => setWho({ ...who, [i]: e.target.value })} className={`${GHOST_IN_ROW} max-w-40`}>
              <option value="">Nobody</option>
              {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          ),
        }))} />
      </ListBody>
    </Modal>
  );
}
