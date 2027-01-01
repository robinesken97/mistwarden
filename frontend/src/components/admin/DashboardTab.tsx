// Added for Mistwarden on 2026-12-25: the Overview tab of the Admin page, out of pages/AdminPage.
/** What runs on this server: the counts, the health of its parts and its uploads by type. */

import WarningCard from '@/components/admin/WarningCard';
import { Fragment, useState, useEffect, useCallback, type ReactNode } from 'react';
import { BarChart3, BookOpen, ChevronRight, Gamepad2, HardDrive, Layers, Map as MapIcon, Shield, Swords, UserRound, Users, type LucideIcon, Activity, Server, Database, Radio } from 'lucide-react';
import { useLiveConnectionCheck } from '@/hooks/useLiveConnectionCheck';
import { adminService } from '@/services/admin.service';
import type { SystemStats, AdminHealth } from '@/types';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { formatFileSize } from '@/utils/format';
import { cn } from '@/utils/cn';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol, Value } from '@/components/common/ChangeList';
import { ADMIN_SIZES, HeadRefresh, LoadError, LoadingRows, TYPE_ICONS } from './adminShared';

export default function DashboardTab({ active, headSlot, onWaiting }: { active: boolean; headSlot: HTMLElement | null; /** Told how many accounts wait for approval. */ onWaiting: (count: number) => void }) {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState('');
  // What the server says about itself, for the status card; when it could
  // not be asked, whether the request reached the server at all.
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [healthFailed, setHealthFailed] = useState<{ reachedServer: boolean } | null>(null);
  // Counts the answers, so the card checks live connections after each one:
  // a check open while the server counts them would be counted.
  const [healthAnswers, setHealthAnswers] = useState(0);


  // ============================================
  // Data loaders
  // ============================================

  const loadHealth = useCallback(async () => {
    try {
      setHealth(await adminService.getHealth());
      setHealthFailed(null);
    } catch (err: unknown) {
      setHealth(null);
      setHealthFailed({ reachedServer: apiErrorStatus(err) !== undefined });
    } finally {
      setHealthAnswers((answers) => answers + 1);
    }
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    void loadHealth();
    try {
      const read = await adminService.getStats();
      setStats(read);
      onWaiting(read.pendingApprovals ?? 0);
    } catch (err: unknown) {
      setStatsError(apiErrorMessage(err) ?? (err instanceof Error ? err.message : 'Failed to load stats.'));
    } finally {
      setStatsLoading(false);
    }
  }, [loadHealth, onWaiting]);

  useEffect(() => {
    if (active && !stats && !statsLoading) loadStats();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loads what the tab needs as it is opened, not as its data arrives
  }, [active]);

  if (!active) return null;

  const uploads = stats?.uploadsDisk;
  const storage = stats ? formatFileSize(stats.totalStorageBytes, ADMIN_SIZES) : '\u2014';
  // Symbol in the ring, the figure in one value column at the row's end (rules §2).
  const fact = (Icon: LucideIcon, name: string, value: number | string | undefined, line?: ReactNode) => (
    <Row lead={<RingSymbol grey><Icon aria-hidden="true" /></RingSymbol>} title={name} line={line} trailing={<Value words>{value ?? '\u2014'}</Value>} />
  );

  return (
    <>
      <HeadRefresh slot={headSlot} onRefresh={() => void loadStats()} busy={statsLoading} />
      {statsError && (stats
        ? <p role="alert" className="pt-4 text-sm text-danger-ink">{statsError}</p>
        : <div className="pt-4"><LoadError message={statsError} onRetry={() => void loadStats()} /></div>)}
      {statsLoading && !stats ? (
        <RowGroup title="System overview" icon={BarChart3} headAs="h2"><LoadingRows label="Loading the dashboard" count={6} /></RowGroup>
      ) : (
        <>
          {/* No per-user storage quota is enforced: this warning is the check, before uploads, backups or the database fail. */}
          {uploads?.warning && (
            <WarningCard role="alert" aria-label="Disk nearly full" className="mt-4" icon={HardDrive}
              title={`The disk that holds your uploads is ${uploads.usedPercent}% full (${formatFileSize(uploads.freeBytes, ADMIN_SIZES)} free).`}
            >
              When it fills, uploads fail, and backups and the database stop working too if they are on the same disk.
              Delete files nobody needs from the Assets tab, delete old backups, or move the uploads folder to a larger disk.
            </WarningCard>
          )}
          <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
            <RowGroup title="System overview" icon={BarChart3} headAs="h2">
              {fact(Users, 'Users', stats?.userCount)}
              {fact(Swords, 'Campaigns', stats?.campaignCount, stats ? `${stats.activeCampaignCount} active` : undefined)}
              {fact(Gamepad2, 'Sessions', stats?.sessionCount, stats ? `${stats.activeSessionCount} live` : undefined)}
              {fact(UserRound, 'Characters', stats?.characterCount)}
              {fact(MapIcon, 'Maps', stats?.mapCount)}
              {fact(HardDrive, 'Storage', storage, uploads && <span className={cn(uploads.warning && 'text-danger-ink')}>{formatFileSize(uploads.freeBytes, ADMIN_SIZES)} free on disk</span>)}
            </RowGroup>
            {/* Stacked on a phone: the air of the row above counts towards the head's 28 px. */}
            <div className="max-md:[&>.row-group:first-child>.group-head]:[--sub-above:var(--row-air)]">
              <HealthCard health={health} failed={healthFailed} answers={healthAnswers} />
              {stats && stats.assetBreakdown.length > 0 && (
                <RowGroup title="Assets by type" icon={Layers} headAs="h2">
                  {stats.assetBreakdown.map((row) => (
                    <Fragment key={row.type}>
                      {fact(TYPE_ICONS[row.type as keyof typeof TYPE_ICONS] ?? Layers, typeName(row.type), files(row.count), formatFileSize(row.sizeBytes, ADMIN_SIZES))}
                    </Fragment>
                  ))}
                  {fact(Layers, 'Total', files(stats.assetBreakdown.reduce((s, r) => s + r.count, 0)), formatFileSize(stats.totalStorageBytes, ADMIN_SIZES))}
                </RowGroup>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

/** "MAP" as the table writes it: "Map". */
const typeName = (type: string) => type.charAt(0) + type.slice(1).toLowerCase();

// ============================================
// Health
// ============================================

type PartState = 'working' | 'polling only' | 'down' | 'not known' | 'checking';

const PART_TEXT: Record<PartState, string> = {
  working: 'Working',
  'polling only': 'Polling only',
  down: 'Down',
  'not known': 'Not known',
  checking: 'Checking.',
};

const PART_COLOUR: Record<PartState, string> = {
  working: 'text-success-ink',
  'polling only': 'text-warning-ink',
  down: 'text-danger-ink',
  'not known': 'text-ink-muted',
  checking: 'text-ink-muted',
};

/** The deployment guide, where the card's hints send a self-hoster. */
const DEPLOYMENT_GUIDE = 'https://github.com/robinesken97/mistwarden/blob/main/docs/DEPLOYMENT.md';

/**
 * The dashboard's status card. API and DB are as GET /api/admin/health says;
 * when that could not be asked, the API is down if the request never reached
 * the server, and the database is not known. WS is this browser's own check
 * of live connections, made after each of those answers: the server can only
 * say that its live-connection service runs, which stays true behind a proxy
 * that refuses WebSocket connections.
 */
function HealthCard({ health, failed, answers }: { health: AdminHealth | null; failed: { reachedServer: boolean } | null; answers: number }) {
  const live = useLiveConnectionCheck(answers);
  const api: PartState = health || failed?.reachedServer ? 'working' : failed ? 'down' : 'not known';
  const database = health?.services.database;
  const parts: [string, PartState, LucideIcon][] = [
    ['Server', api, Server],
    ['Database', database === 'ok' ? 'working' : database === 'error' ? 'down' : 'not known', Database],
    ['Live connection', live, Radio],
  ];
  const status = !health
    ? failed ? 'Unknown' : 'Checking.'
    : health.status === 'degraded' || live === 'down' || live === 'polling only'
      ? 'Degraded'
      : live === 'checking' ? 'Checking.' : 'Healthy';
  const tone = status === 'Healthy' ? 'text-success-ink' : status === 'Degraded' ? 'text-danger-ink' : 'text-ink-muted';
  // The last answer of the WS check, kept while the next one runs, so a
  // screen reader hears it once and not again when a check ends the same.
  const [heard, setHeard] = useState<PartState | null>(null);
  if (live !== 'checking' && live !== heard) setHeard(live);

  const word = (text: string, colour: string) => <span className={cn('text-sm font-semibold whitespace-nowrap [text-box:trim-both_cap_alphabetic]', colour)}>{text}</span>;
  const guide = live === 'polling only'
    ? { section: 'minimum-proxy-requirements', words: "Check your proxy's WebSocket settings" }
    : live === 'down' ? { section: 'live-features-dont-work-dice-token-movement-chat', words: 'Troubleshoot live connections' } : null;

  return (
    <RowGroup title="Health" icon={Shield} headAs="h2">
      <Row lead={<RingSymbol grey><Activity aria-hidden="true" /></RingSymbol>} title="Status" line={health ? `${health.connections} live ${health.connections === 1 ? 'connection' : 'connections'}` : undefined}
        trailing={<>{word(status, tone)}<span role="status" className="sr-only">{heard ? `Live connection: ${PART_TEXT[heard]}` : ''}</span></>} />
      {parts.map(([label, state, Icon]) => (
        <Row
          key={label}
          lead={<RingSymbol grey><Icon aria-hidden="true" /></RingSymbol>}
          title={label}
          line={label === 'Live connection' && guide ? (live === 'down' ? 'Tables cannot connect.' : 'Tables work, but slower.') : undefined}
          trailing={word(PART_TEXT[state], PART_COLOUR[state])}
        />
      ))}
      {guide && (
        // A link to the deployment guide, opened in a new tab.
        <Row
          lead={<RingSymbol grey><BookOpen aria-hidden="true" /></RingSymbol>}
          title={guide.words}
          line="Opens the deployment guide."
          trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />}
          fill="hover:before:bg-ink/[.06]"
        >
          <a href={`${DEPLOYMENT_GUIDE}#${guide.section}`} target="_blank" rel="noopener noreferrer" className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <span className="sr-only">{guide.words} (opens in a new tab)</span>
          </a>
        </Row>
      )}
    </RowGroup>
  );
}
