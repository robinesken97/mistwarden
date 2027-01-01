// Added for Mistwarden on 2026-12-25: the Activity tab of the Admin page, out of pages/AdminPage.
/** Who is signed in, what administrators did, and the newest accounts and game sessions. */

import { useState, useEffect, useCallback } from 'react';
import { Activity, AlertCircle, AlertTriangle, ChevronRight, Eye, Gamepad2, Info, UserPlus } from 'lucide-react';
import { adminService } from '@/services/admin.service';
import { PlatformRole, type AdminActivityData, type AdminSystemLog } from '@/types';
import { cn } from '@/utils/cn';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import { Avatar } from '@/components/common/Avatar';
import { changeLines } from './AdminLogDetails';
import { HeadRefresh, LoadError, LoadingRows, dayTime, daysAgo, expiresIn, facts, formatLockTime, shortDay } from './adminShared';

/** A log line's level as its ring: symbol, colour and word. */
const LEVELS: Record<string, { word: string; icon: typeof Info; ring: string }> = {
  INFO: { word: 'Info', icon: Info, ring: 'text-info-ink' },
  WARNING: { word: 'Warning', icon: AlertTriangle, ring: 'text-warning-ink' },
  ERROR: { word: 'Error', icon: AlertCircle, ring: 'text-danger-ink' },
  CRITICAL: { word: 'Critical', icon: AlertCircle, ring: 'text-danger-ink' },
};

const roleWord = (role: PlatformRole) => (role === PlatformRole.ADMIN ? 'Admin' : 'User');
const person = (name: string) => <span className="size-10"><Avatar name={name} /></span>;

/** "today 09:14" where it opens a line: "Today 09:14". */
const startOfLine = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

export default function ActivityTab({ active, headSlot }: { active: boolean; headSlot: HTMLElement | null }) {
  const [activity, setActivity] = useState<AdminActivityData | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [openLog, setOpenLog] = useState<string | null>(null);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    setActivityError('');
    try {
      setActivity(await adminService.getActivity());
    } catch (err: unknown) {
      setActivityError(err instanceof Error ? err.message : 'Failed to load activity.');
    } finally {
      setActivityLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active && !activity && !activityLoading) loadActivity();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loads what the tab needs as it is opened, not as its data arrives
  }, [active]);

  if (!active) return null;

  const logRow = (log: AdminSystemLog) => {
    const level = LEVELS[log.level] ?? LEVELS.INFO;
    const open = openLog === log.id;
    // A line keeps only the account's id, so a deleted account names no one.
    const who = log.actor?.displayName ?? (log.userId ? 'Deleted account' : 'The server');
    return (
      <OpenRow
        key={log.id}
        label={log.message}
        expanded={open}
        onOpen={() => setOpenLog(open ? null : log.id)}
        leadTitle={level.word}
        lead={<RingSymbol grey><level.icon className={level.ring} aria-hidden="true" /></RingSymbol>}
        title={log.message}
        line={(
          <>
            {facts(startOfLine(dayTime(log.createdAt)), who)}
            {open && (
              <span className="mt-3 block">
                {log.actor && <span className="block break-all">{log.actor.email}</span>}
                <span className="block">Level: {level.word}</span>
                {changeLines(log.context).map((text) => <span key={text} className="block wrap-break-word whitespace-pre-wrap">{text}</span>)}
              </span>
            )}
          </>
        )}
        trailing={<ChevronRight className={cn('size-5 text-ink-muted', open && 'rotate-90')} aria-hidden="true" />}
      />
    );
  };

  const waiting = activityLoading && !activity;
  return (
    <>
      <HeadRefresh slot={headSlot} onRefresh={() => void loadActivity()} busy={activityLoading} />
      {activityError && <LoadError message={activityError} onRetry={() => void loadActivity()} />}
      {waiting ? (
        <RowGroup title="Currently online" icon={Eye} headAs="h2"><LoadingRows label="Loading activity" /></RowGroup>
      ) : (
        <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
          <div>
            <RowGroup title="Currently online" icon={Eye} headAs="h2" count={activity?.onlineUsers.length || undefined}>
              {!activity?.onlineUsers.length ? (
                <Row title="No active sessions right now." />
              ) : activity.onlineUsers.map((u) => (
                <Row
                  key={u.id}
                  lead={person(u.displayName)}
                  title={u.displayName}
                  line={(
                    <>
                      {facts(u.email, roleWord(u.platformRole), u.lastLoginAt && `Signed in ${dayTime(u.lastLoginAt)}`)}
                      <span className="mt-3 block">{expiresIn(u.sessionExpiry)}</span>
                    </>
                  )}
                />
              ))}
            </RowGroup>
            <RowGroup title="Recent registrations" icon={UserPlus} headAs="h2" note="The 50 most recent.">
              {!activity?.recentUsers.length ? (
                <Row title="No users yet." />
              ) : activity.recentUsers.map((u) => (
                <Row
                  key={u.id}
                  lead={person(u.displayName)}
                  title={u.displayName}
                  line={(
                    <>
                      {facts(u.email, roleWord(u.platformRole), u.mfaEnabled ? 'Two-factor on' : 'Two-factor off', `Joined ${daysAgo(u.createdAt) === 'today' ? 'today' : shortDay(u.createdAt)}`)}
                      <span className="mt-3 block">{u.lastLoginAt ? `Last login ${daysAgo(u.lastLoginAt)}` : 'Never signed in'}</span>
                    </>
                  )}
                />
              ))}
            </RowGroup>
          </div>
          <div>
            <RowGroup title="Recent admin actions" icon={Activity} headAs="h2" note="The last 100 entries.">
              {!activity?.recentLogs.length ? <Row title="No admin actions logged yet." /> : activity.recentLogs.map(logRow)}
            </RowGroup>
            <RowGroup title="Recent game sessions" icon={Gamepad2} headAs="h2" note="The 20 most recent.">
              {!activity?.recentSessions.length ? (
                <Row title="No sessions played yet." />
              ) : activity.recentSessions.map((s) => (
                <Row
                  key={s.id}
                  lead={<RingSymbol grey><Gamepad2 aria-hidden="true" /></RingSymbol>}
                  title={s.campaign.name}
                  line={facts(`Session ${s.sessionNumber}`, `Started ${dayTime(s.startedAt)}`, s.endedAt ? `Ended ${daysAgo(s.endedAt) === daysAgo(s.startedAt) ? formatLockTime(s.endedAt) : dayTime(s.endedAt)}` : 'In progress')}
                />
              ))}
            </RowGroup>
          </div>
        </div>
      )}
    </>
  );
}
