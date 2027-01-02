// Added for Mistwarden on 2027-01-01.
/**
 * Campaign scores on the Party tab: the named counters the DM keeps for each player (renown, sanity and the like).
 * The DM has a row a player and edits their list; a player sees their own, and nothing while they have none.
 */

import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import api from '@/services/api';
import { CampaignRole } from '@/types';
import type { MemberScores } from '@/types/scores';
import { apiErrorMessage } from '@/utils/errors';
import { useUnsaved } from '@/components/common/useUnsaved';

const SCORES_MAX = 20;

function ScoresDialog({ campaignId, member, onClose }: { campaignId: string; member: MemberScores; onClose: (saved?: boolean) => void }) {
  const [rows, setRows] = useState(() => member.scores.map((s, id) => ({ id, name: s.name, value: String(s.value) })));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (id: number, patch: { name?: string; value?: string }) => { setError(''); setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r))); };
  const bad = rows.some((r) => !r.name.trim() || !/^-?\d{1,6}$/.test(r.value.trim()));
  const values = JSON.stringify(rows);
  const [opened] = useState(values);
  const unsaved = useUnsaved(values !== opened, () => onClose(), { busy });
  const save = async () => {
    setBusy(true);
    try {
      await api.setCampaignScores(campaignId, member.userId, rows.map((r) => ({ name: r.name.trim(), value: Number(r.value) })));
      onClose(true);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'The scores could not be saved.');
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={unsaved.close} title={`Scores of ${member.name}`} closeDisabled={busy} phoneSheet fitContent
      footer={(
        <>
          <Button variant="soft" onClick={unsaved.close} disabled={busy}>Cancel</Button>
          <Button variant="soft-accent" onClick={() => void save()} loading={busy} disabled={busy || bad}>Save</Button>
        </>
      )}>
      {unsaved.dialog}
      <div className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <div key={r.id} className="flex items-center gap-2">
            <Input aria-label={`Name of score ${i + 1}`} placeholder="Renown" maxLength={40} value={r.name} onChange={(e) => change(r.id, { name: e.target.value })} className="min-w-0 flex-1" />
            <div className="w-24 shrink-0"><Input aria-label={`Value of score ${i + 1}`} inputMode="numeric" maxLength={7} value={r.value} onChange={(e) => change(r.id, { value: e.target.value })} className="text-center" /></div>
            <IconButton icon={Trash2} label={`Remove score ${i + 1}`} size="hit" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} />
          </div>
        ))}
        {rows.length < SCORES_MAX && (
          <Button variant="soft" onClick={() => setRows((list) => [...list, { id: Math.max(-1, ...list.map((r) => r.id)) + 1, name: '', value: '0' }])}>
            <Plus className="size-4" aria-hidden="true" />Add score
          </Button>
        )}
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </div>
    </Modal>
  );
}

export default function CampaignScores() {
  const { campaign, userRole } = useCampaign();
  const { socket } = useWebSocket();
  const [members, setMembers] = useState<MemberScores[]>([]);
  const [editing, setEditing] = useState<MemberScores | null>(null);
  const [version, setVersion] = useState(0);
  const campaignId = campaign?.id;
  const isGm = userRole === CampaignRole.GM;
  // A member who joins or changes role is one row more or less.
  const players = (campaign?.memberships ?? []).filter((m) => m.role === CampaignRole.PLAYER).length;

  useEffect(() => {
    if (!campaignId || !userRole) return;
    let live = true;
    // Within the chain, so a failure of any kind only leaves the block out.
    Promise.resolve().then(() => api.getCampaignScores(campaignId)).then((read) => { if (live) setMembers(read.members ?? []); }).catch(() => undefined);
    return () => { live = false; };
  }, [campaignId, userRole, players, version]);

  useEffect(() => {
    if (!socket) return;
    const changed = (data: { campaignId: string }) => { if (data.campaignId === campaignId) setVersion((v) => v + 1); };
    socket.on('scores.changed', changed);
    return () => socket.off('scores.changed', changed);
  }, [socket, campaignId]);

  const words = (m: MemberScores) => m.scores.map((s) => `${s.name} ${s.value}`).join(', ');
  const own = isGm ? [] : members.flatMap((m) => m.scores);
  if (!campaignId || (isGm ? members.length === 0 : own.length === 0)) return null;

  return (
    <>
      <RowGroup as="div" headAs="h4" title={isGm ? 'Scores' : 'Your scores'}>
        {isGm
          ? members.map((m) => (
            <Row key={m.userId} title={m.name} line={words(m) || 'No scores'}
              trailing={<IconButton icon={Pencil} label={`Edit the scores of ${m.name}`} size="hit" onClick={() => setEditing(m)} />} />
          ))
          : own.map((s) => <Row key={s.name} title={s.name} trailing={<span className="text-base font-bold tabular-nums text-ink">{s.value}</span>} />)}
      </RowGroup>
      {editing && <ScoresDialog campaignId={campaignId} member={editing} onClose={(saved) => { setEditing(null); if (saved) setVersion((v) => v + 1); }} />}
    </>
  );
}
