// Modified for Mistwarden on 2026-12-25: on the shared page frame with the raised tab bar; each tab is its own file under components/admin.
// Modified for Mistwarden on 2026-12-25: the questions that list what happens moved to components/admin/AdminDialogs.
// Modified for Mistwarden on 2026-12-20: a retired default theme is shown as the one that took its place.
// Modified for Mistwarden on 2026-12-04: the deployment guide link points at the Mistwarden repository.
// ============================================
// AdminPage
//
// Platform administration — Admin role only.
// Protected by ProtectedRoute requireRole={PlatformRole.ADMIN} in App.tsx.
//
// Tabs: Overview | Users | Library | Assets | Settings | Appearance | Backups | Activity
// Every tab stays mounted and keeps what it loaded; it loads when first opened
// and draws nothing while another tab is open.
//
// Modified for Mistwarden on 2026-11-24: Mistwarden theme, font and name as defaults.
// Modified for Mistwarden on 2026-12-06: Create User's role choice is a segment row.
// Modified for Mistwarden on 2026-12-06: tab header buttons one size, icons in buttons 16 px, two-line Signed in as on a phone.
// ============================================

import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Activity, BarChart3, BookOpen, HardDrive, Layers, Palette, Settings, Shield, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { adminService } from '@/services/admin.service';
import type { AdminSystemSettings, AdminServerConfig } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import PageFrame from '@/components/ui/PageFrame';
import HeadTabs, { type HeadTab } from '@/components/sheet-head/HeadTabs';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import DashboardTab from '@/components/admin/DashboardTab';
import UsersTab from '@/components/admin/UsersTab';
import AdminLibraryTab from '@/components/admin/AdminLibraryTab';
import AssetsTab from '@/components/admin/AssetsTab';
import SettingsTab from '@/components/admin/SettingsTab';
import AppearanceTab from '@/components/admin/AppearanceTab';
import BackupsTab from '@/components/admin/BackupsTab';
import ActivityTab from '@/components/admin/ActivityTab';

type Tab = 'dashboard' | 'users' | 'library' | 'assets' | 'settings' | 'appearance' | 'backups' | 'activity';

const TABS: HeadTab<Tab>[] = [
  { id: 'dashboard', label: 'Overview', icon: BarChart3 },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'library', label: 'Library', icon: BookOpen },
  { id: 'assets', label: 'Assets', icon: Layers },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'backups', label: 'Backups', icon: HardDrive },
  { id: 'activity', label: 'Activity', icon: Activity },
];
/** The tabs whose first element is a group head. */
const GROUPS_FIRST: Tab[] = ['dashboard', 'settings', 'appearance', 'activity'];

export default function AdminPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // A page that sends an administrator here can name the tab in the route's state (the Invite player window: Users).
  const asked = (useLocation().state as { tab?: unknown } | null)?.tab;
  const [activeTab, setActiveTab] = useState<Tab>(() => TABS.find((t) => t.id === asked)?.id ?? 'dashboard');
  // Accounts that wait for approval, on the Users tab.
  const [waiting, setWaiting] = useState(0);
  // Where the open tab draws its Refresh in the board's head.
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);

  // What two tabs read: the settings (Settings, Appearance) and what the server's environment sets (Users, Settings).
  const [settings, setSettings] = useState<AdminSystemSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsLoadError, setSettingsLoadError] = useState('');
  const [serverConfig, setServerConfig] = useState<AdminServerConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(false);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsLoadError('');
    try {
      setSettings(await adminService.getSettings());
    } catch (err: unknown) {
      setSettingsLoadError(apiErrorMessage(err) ?? 'The settings could not be loaded.');
    } finally {
      setSettingsLoading(false);
    }
  }, []);
  const loadServerConfig = useCallback(async () => {
    setConfigLoading(true);
    try {
      setServerConfig(await adminService.getConfig());
    } catch {
      // non-fatal — config panel just won't show
    } finally {
      setConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    // The Users tab needs smtp.configured to decide whether inviting is possible.
    if ((activeTab === 'users' || activeTab === 'settings') && !serverConfig && !configLoading) loadServerConfig();
    if ((activeTab === 'settings' || activeTab === 'appearance') && !settings && !settingsLoading) loadSettings();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loads what a tab needs as it is opened, not as its data arrives
  }, [activeTab]);

  const retrySettings = () => void loadSettings();
  const shared = { headSlot };

  return (
    <PageFrame
      icon={Shield}
      title="Admin"
      subtitle="Server administration"
      name="Dashboard"
      back={{ label: 'Dashboard', onClick: () => navigate('/dashboard') }}
      headActions={<span ref={setHeadSlot} className="contents" />}
      tabs={<HeadTabs id="admin" label="Admin tabs" flush wrap tabs={TABS.map((tab) => (tab.id === 'users' ? { ...tab, badge: waiting } : tab))} active={activeTab} onSelect={setActiveTab} />}
    >
      {/* A tab that opens with a group head takes its 28 px from the head alone; search and note rows get 16. */}
      <div {...sheetTabPanel('admin', activeTab)} className={cn('pb-4', !GROUPS_FIRST.includes(activeTab) && 'pt-4')}>
        <DashboardTab active={activeTab === 'dashboard'} {...shared} onWaiting={setWaiting} />
        <UsersTab active={activeTab === 'users'} {...shared} userId={user?.id} serverConfig={serverConfig} onOpenAssets={() => setActiveTab('assets')} onOpenSettings={() => setActiveTab('settings')} onWaiting={setWaiting} />
        {activeTab === 'library' && <AdminLibraryTab />}
        <AssetsTab active={activeTab === 'assets'} {...shared} />
        <SettingsTab
          active={activeTab === 'settings'}
          settings={settings}
          setSettings={setSettings}
          settingsLoading={settingsLoading}
          settingsLoadError={settingsLoadError}
          onRetry={retrySettings}
          serverConfig={serverConfig}
          configLoading={configLoading}
        />
        <AppearanceTab active={activeTab === 'appearance'} settings={settings} settingsLoading={settingsLoading} settingsLoadError={settingsLoadError} onRetry={retrySettings} />
        <BackupsTab active={activeTab === 'backups'} {...shared} />
        <ActivityTab active={activeTab === 'activity'} {...shared} />
      </div>
    </PageFrame>
  );
}
