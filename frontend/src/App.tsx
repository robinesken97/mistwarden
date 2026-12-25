// Modified for Mistwarden on 2026-11-24: Mistwarden lantern, wordmark and night scene on the welcome page.
import { lazy, Suspense, useState, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { NightScene } from '@/components/common/MistwardenArt';
import AuthPage, { AUTH_BUTTON, AuthLead } from '@/components/common/AuthCard';
import { api } from '@/services/api';
import { queryClient } from '@/lib/queryClient';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import ThemeSyncBridge from '@/contexts/ThemeSyncBridge';
import { PlatformRole } from '@/types/user.types';
import ProtectedRoute from '@/components/ProtectedRoute';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import ToastContainer from '@/components/common/ToastContainer';
import Button from '@/components/ui/Button';

// Lazy-loaded pages — each becomes its own JS chunk so the browser only downloads
// code for the page the user actually visits.
const LoginPage           = lazy(() => import('@/pages/auth/LoginPage'));
const RegisterPage        = lazy(() => import('@/pages/auth/RegisterPage'));
const ForgotPasswordPage  = lazy(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage   = lazy(() => import('@/pages/auth/ResetPasswordPage'));
const ChangePasswordPage  = lazy(() => import('@/pages/auth/ChangePasswordPage'));
const MFAVerifyPage       = lazy(() => import('@/pages/auth/MFAVerifyPage'));
const MFASetupPage     = lazy(() => import('@/pages/MFASetupPage'));
const SetupWizardPage  = lazy(() => import('@/pages/SetupWizardPage'));
const DashboardPage    = lazy(() => import('@/pages/DashboardPage'));
const CampaignPage     = lazy(() => import('@/pages/CampaignPage'));
const CharactersPage   = lazy(() => import('@/pages/CharactersPage'));
const CharacterEditorPage = lazy(() => import('@/pages/CharacterEditorPage'));
const CharacterPrintPage = lazy(() => import('@/pages/CharacterPrintPage'));
const CharacterPlayPage = lazy(() => import('@/pages/CharacterPlayPage'));
const AssetLibraryPage = lazy(() => import('@/pages/AssetLibraryPage'));
const DocumentsPage    = lazy(() => import('@/pages/DocumentsPage'));
const CharacterTemplatesPage = lazy(() => import('@/pages/CharacterTemplatesPage'));
const ProfilePage      = lazy(() => import('@/pages/ProfilePage'));
const AdminPage        = lazy(() => import('@/pages/AdminPage'));
// The shared blocks for ui-check: dev builds only (import.meta.env.DEV is false in a production build, so the chunk is never made).
const Flows            = import.meta.env.DEV ? lazy(() => import('@/pages/dev/flows')) : null;
const BlocksGallery    = import.meta.env.DEV ? lazy(() => import('@/pages/dev/BlocksGallery')) : null;
const Pilot            = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Pilot')) : null;
const CreatureBlock    = import.meta.env.DEV ? lazy(() => import('@/pages/dev/CreatureBlock')) : null;
const TokenCards       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TokenCards')) : null;
const RollPopups       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/RollPopups')) : null;
const AuraZone         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/AuraZone')) : null;
const AreaHits         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/AreaHits')) : null;
const RideSheet        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/RideSheet')) : null;
const ItemVariants     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ItemVariants')) : null;
const ItemEditorDev    = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ItemEditor')) : null;
const ActTurn          = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ActTurn')) : null;
const TurnRing         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TurnRing')) : null;
const DialogAirDev     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/DialogAir')) : null;
const HeadsXDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/HeadsX')) : null;
const ModalXDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ModalX')) : null;
const MoveTele         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/MoveTele')) : null;
const SphereSquare     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SphereSquare')) : null;
const ForcedMove       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ForcedMove')) : null;
const HandDamage       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/HandDamage')) : null;
const TrigItem         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TrigItem')) : null;
const Ctrl             = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Ctrl')) : null;
const InventorySort    = import.meta.env.DEV ? lazy(() => import('@/pages/dev/InventorySort')) : null;
const Terrain          = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Terrain')) : null;
const EquipmentSheet   = import.meta.env.DEV ? lazy(() => import('@/pages/dev/EquipmentSheet')) : null;
const SpellsTab        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SpellsTab')) : null;
const SettingsDev      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SettingsDev')) : null;
const LibraryDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LibraryDev')) : null;
const ProfileDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ProfileDev')) : null;
const PrintDev         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/PrintDev')) : null;
const DashboardDev     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/DashboardDev')) : null;
const AdminDev         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/AdminDev')) : null;
const PeopleDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/PeopleDev')) : null;
const ScenesDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Scenes')) : null;
const CombatDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Combat')) : null;
const PartyDev         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/PartyDev')) : null;
const LogDev           = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LogDev')) : null;
const LogRowsDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LogRowsDev')) : null;
const LogStreamDev     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LogStreamDev')) : null;
const LogFootDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LogFootDev')) : null;
const DocumentsDev     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/DocumentsDev')) : null;
const AssetsDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Assets')) : null;
const BuilderDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Builder')) : null;
const LevelUpDev       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/LevelUp')) : null;
const NotesDev         = import.meta.env.DEV ? lazy(() => import('@/pages/dev/NotesDev')) : null;
const HandoutsDev      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/HandoutsDev')) : null;
const GmDialogs        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/GmDialogs')) : null;
const SignInPages      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SignInPages')) : null;
const TableDialogs     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TableDialogs')) : null;
const CharacterDialogs = import.meta.env.DEV ? lazy(() => import('@/pages/dev/CharacterDialogs')) : null;
const TransformDev      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Transform')) : null;
const SpellIcons       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SpellIcons')) : null;
const TargetPick       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TargetPick')) : null;
const ChoicesDev        = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Choices')) : null;
const FeatsDev          = import.meta.env.DEV ? lazy(() => import('@/pages/dev/Feats')) : null;
const ThemesTable       = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ThemesTable')) : null;
const SheetHeadDev      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SheetHeadDev')) : null;
const SheetDev          = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SheetDev')) : null;
const TargetBarDev      = import.meta.env.DEV ? lazy(() => import('@/pages/dev/TargetBarDev')) : null;
const PlayDev           = import.meta.env.DEV ? lazy(() => import('@/pages/dev/PlayDev')) : null;
const AttackEditorDev   = import.meta.env.DEV ? lazy(() => import('@/pages/dev/AttackEditorDev')) : null;
const ElementIconsDev   = import.meta.env.DEV ? lazy(() => import('@/pages/dev/ElementIcons')) : null;
const StatSkillsDev     = import.meta.env.DEV ? lazy(() => import('@/pages/dev/StatSkills')) : null;
const SheetEditorDev    = import.meta.env.DEV ? lazy(() => import('@/pages/dev/SheetEditor')) : null;
const MapTools          = import.meta.env.DEV ? lazy(() => import('@/pages/dev/MapTools')) : null;

/** Minimal full-screen spinner shown while a lazy page chunk loads. */
function PageLoader() {
  return (
    <div
      className="min-h-page flex items-center justify-center"
      aria-live="polite"
      aria-label="Loading page"
    >
      <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-hidden="true" />
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      {/* reducedMotion="user" makes every framer-motion animation (toasts, dice
          pops, modals, error slides) respect the OS "reduce motion" setting —
          transform/layout animations are suppressed, opacity/color kept. */}
      <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          {/* Sync per-user theme prefs with auth state */}
          <ThemeSyncBridge />
          {/* Skip to main content — WCAG 2.4.1 Bypass Blocks */}
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-9999
                       focus:px-4 focus:py-2 focus:bg-moss-green focus:text-brand-text focus:rounded-lg
                       focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-warm-amber"
          >
            Skip to main content
          </a>
          {/* Global toast notifications */}
          <ToastContainer />
          {/* Mistwarden: the night scene sits behind every page outside a campaign. */}
          <div className="min-h-page relative isolate">
          <NightScene />
        <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<WelcomePage />} />
          <Route path="/setup" element={<SetupWizardPage />} />
          <Route path="/auth/login" element={<LoginPage />} />
          <Route path="/auth/register" element={<RegisterPage />} />
          <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/accept-invite" element={<ResetPasswordPage invite />} />
          <Route path="/auth/mfa-verify" element={<MFAVerifyPage />} />
          <Route path="/auth/mfa-setup" element={<MFASetupPage />} />
          {/* Signed in, but the account still has to replace an admin-issued
              password — the server rejects everything else until it does */}
          <Route path="/auth/change-password" element={<ChangePasswordPage />} />

          {/* Protected Routes - Require Authentication */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/campaigns/:id/*"
            element={
              <ProtectedRoute>
                <CampaignPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/characters"
            element={
              <ProtectedRoute>
                <CharactersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/characters/:id/edit"
            element={
              <ProtectedRoute>
                <CharacterEditorPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/characters/:id/print"
            element={
              <ProtectedRoute>
                <CharacterPrintPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/characters/:id/play"
            element={
              <ProtectedRoute>
                <CharacterPlayPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/assets"
            element={
              <ProtectedRoute>
                <AssetLibraryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/documents"
            element={
              <ProtectedRoute>
                <DocumentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/character-templates"
            element={
              <ProtectedRoute>
                <CharacterTemplatesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            }
          />

          {/* Admin-Only Routes */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute requireRole={PlatformRole.ADMIN}>
                <AdminPage />
              </ProtectedRoute>
            }
          />

          {/* Dev builds only: the shared blocks for ui-check, no sign-in (publicRoutes.ts needs no entry, the 401 redirect never runs there). */}
          {Flows && <Route path="/dev/flows" element={<Flows />} />}
          {BlocksGallery && <Route path="/dev/blocks" element={<BlocksGallery />} />}
          {Pilot && <Route path="/dev/pilot" element={<Pilot />} />}
          {TokenCards && <Route path="/dev/tokens" element={<TokenCards />} />}
          {CreatureBlock && <Route path="/dev/creature" element={<CreatureBlock />} />}
          {RollPopups && <Route path="/dev/roll" element={<RollPopups />} />}
          {AuraZone && <Route path="/dev/aura-zone" element={<AuraZone />} />}
          {AreaHits && <Route path="/dev/area-hits" element={<AreaHits />} />}
          {RideSheet && <Route path="/dev/ride" element={<RideSheet />} />}
          {InventorySort && <Route path="/dev/inventory-sort" element={<InventorySort />} />}
          {ItemVariants && <Route path="/dev/items" element={<ItemVariants />} />}
          {ItemEditorDev && <Route path="/dev/item-editor" element={<ItemEditorDev />} />}
          {ActTurn && <Route path="/dev/act" element={<ActTurn />} />}
          {TurnRing && <Route path="/dev/turn-ring" element={<TurnRing />} />}
          {DialogAirDev && <Route path="/dev/dialog-air" element={<DialogAirDev />} />}
          {HeadsXDev && <Route path="/dev/heads-x" element={<HeadsXDev />} />}
          {ModalXDev && <Route path="/dev/modal-x" element={<ModalXDev />} />}
          {BuilderDev && <Route path="/dev/builder" element={<BuilderDev />} />}
          {LevelUpDev && <Route path="/dev/levelup" element={<LevelUpDev />} />}
          {MoveTele && <Route path="/dev/move-tele" element={<MoveTele />} />}
          {SphereSquare && <Route path="/dev/sphere-square" element={<SphereSquare />} />}
          {ForcedMove && <Route path="/dev/forced-move" element={<ForcedMove />} />}
          {HandDamage && <Route path="/dev/hand-damage" element={<HandDamage />} />}
          {TrigItem && <Route path="/dev/trig-item" element={<TrigItem />} />}
          {Ctrl && <Route path="/dev/ctrl" element={<Ctrl />} />}
          {Terrain && <Route path="/dev/terrain" element={<Terrain />} />}
          {EquipmentSheet && <Route path="/dev/equipment" element={<EquipmentSheet />} />}
          {SpellsTab && <Route path="/dev/spells" element={<SpellsTab />} />}
          {SettingsDev && <Route path="/dev/settings" element={<SettingsDev />} />}
          {LibraryDev && <Route path="/dev/library" element={<LibraryDev />} />}
          {ProfileDev && <Route path="/dev/profile" element={<ProfileDev />} />}
          {PrintDev && <Route path="/dev/print/:id" element={<PrintDev />} />}
          {DashboardDev && <Route path="/dev/dashboard" element={<DashboardDev />} />}
          {AdminDev && <Route path="/dev/admin" element={<AdminDev />} />}
          {PeopleDev && <Route path="/dev/characters" element={<PeopleDev />} />}
          {PeopleDev && <Route path="/dev/templates" element={<PeopleDev />} />}
          {ScenesDev && <Route path="/dev/scenes" element={<ScenesDev />} />}
          {CombatDev && <Route path="/dev/combat" element={<CombatDev />} />}
          {PartyDev && <Route path="/dev/party" element={<PartyDev />} />}
          {LogDev && <Route path="/dev/log" element={<LogDev />} />}
          {LogRowsDev && <Route path="/dev/log-rows" element={<LogRowsDev />} />}
          {LogStreamDev && <Route path="/dev/log/stream" element={<LogStreamDev />} />}
          {LogFootDev && <Route path="/dev/log/foot" element={<LogFootDev />} />}
          {DocumentsDev && <Route path="/dev/documents" element={<DocumentsDev />} />}
          {AssetsDev && <Route path="/dev/assets" element={<AssetsDev />} />}
          {NotesDev && <Route path="/dev/notes" element={<NotesDev />} />}
          {HandoutsDev && <Route path="/dev/handouts" element={<HandoutsDev />} />}
          {GmDialogs && <Route path="/dev/gm-dialogs" element={<GmDialogs />} />}
          {SignInPages && <Route path="/dev/signin" element={<SignInPages />} />}
          {TableDialogs && <Route path="/dev/table-dialogs" element={<TableDialogs />} />}
          {CharacterDialogs && <Route path="/dev/character-dialogs" element={<CharacterDialogs />} />}
          {TransformDev && <Route path="/dev/transform" element={<TransformDev />} />}
          {SpellIcons && <Route path="/dev/spell-icons" element={<SpellIcons />} />}
          {TargetPick && <Route path="/dev/target-pick" element={<TargetPick />} />}
          {ChoicesDev && <Route path="/dev/choices" element={<ChoicesDev />} />}
          {FeatsDev && <Route path="/dev/feats" element={<FeatsDev />} />}
          {ThemesTable && <Route path="/dev/themes-table" element={<ThemesTable />} />}
          {SheetHeadDev && <Route path="/dev/sheet-head" element={<SheetHeadDev />} />}
          {SheetDev && <Route path="/dev/sheet" element={<SheetDev />} />}
          {TargetBarDev && <Route path="/dev/target-bar" element={<TargetBarDev />} />}
          {PlayDev && <Route path="/dev/play/:id" element={<PlayDev />} />}
          {AttackEditorDev && <Route path="/dev/attack-editor" element={<AttackEditorDev />} />}
          {ElementIconsDev && <Route path="/dev/element-icons" element={<ElementIconsDev />} />}
          {StatSkillsDev && <Route path="/dev/stat-skills" element={<StatSkillsDev />} />}
          {SheetEditorDev && <Route path="/dev/sheet-editor" element={<SheetEditorDev />} />}
          {MapTools && <Route path="/dev/map-tools" element={<MapTools />} />}

          {/* Catch-all redirect */}
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </div>
        </AuthProvider>
      </ToastProvider>
      </ThemeProvider>
      </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

function WelcomePage() {
  const { authenticated } = useAuth();
  const navigate = useNavigate();
  const [registrationAllowed, setRegistrationAllowed] = useState(false);
  // null = still checking. On a brand-new install (no admin account yet) the
  // root URL must send the visitor straight to the setup wizard instead of a
  // login prompt they can't use.
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.checkSetupStatus()
      .then((data) => { if (!cancelled) setNeedsSetup(data.needsSetup); })
      // If the status check fails (backend unreachable), don't trap the visitor
      // on a spinner — fall through to the normal welcome screen.
      .catch(() => { if (!cancelled) setNeedsSetup(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    api.getRegistrationStatus()
      .then((data) => setRegistrationAllowed(data.allowRegistration))
      .catch(() => setRegistrationAllowed(false));
  }, []);

  if (authenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  // Wait for the setup check before deciding welcome-vs-wizard, so a fresh
  // install never flashes the login screen first.
  if (needsSetup === null) {
    return <PageLoader />;
  }

  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }

  return (
    <AuthPage>
      <AuthLead className="mt-0 text-center">The game table for your group.</AuthLead>
      <Button variant="soft-accent" className={AUTH_BUTTON} onClick={() => navigate('/auth/login')}>
        Sign in
      </Button>
      {registrationAllowed && (
        <Button variant="soft" className="mt-2 w-full" onClick={() => navigate('/auth/register')}>
          Create account
        </Button>
      )}
    </AuthPage>
  );
}

export default App;
