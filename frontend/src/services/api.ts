// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
import type { Hoard, RolledWeather, WeatherRollRequest } from '@/types/dmRolls';
import type { CampaignScore, MemberScores } from '@/types/scores';
import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';
import type { DowntimeApplied, DowntimeApplyRequest, DowntimePreview, DowntimeRequest } from '@/types/downtime';
import type { CreatureRef } from '@/types/effects';
import type { AppliedTo, ApplyResultRequest, CampaignTable, GiveLootRequest, LibraryTable, LibraryTableHead, TableRef, TableRoll } from '@/types/rollTables';
import type { NightFight } from '@/types/beforeFight';
import type { MapTravelRequest, TravelApplied, TravelApplyRequest, TravelConfirmed, TravelConfirmRequest, TravelPreview, TravelRequest, TravelSceneRequest } from '@/types/travel';
import type { CurseRef, IdentifyRequest, IdentifyResult, ItemCurse, ItemLoreEntry, ItemSecretEntry, LoreRequest, MindContestRequest, MindContestResult, MindControlRequest, MindControlResult, RowRef, ShowLoreRequest } from '@/types/itemSecrets';
import { handleUnauthorized } from '@/services/unsavedWork';
import { loadPage } from '@/services/pageLoad';
import { pageSocket } from '@/services/pageSocket';
import { rememberSignInNotice } from '@/services/signInNotice';
import { signInPath } from '@/utils/returnTo';
import type { CharacterHpInfo } from '@/utils/characterHp';
import type { WallSegment, WallsAdded } from '@/types/walls';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import type { CharacterOptions } from '@/types/characterOptions';
import type { AdminLibraryEntry, HeldEntries, ShownEntryKind } from '@/types/dmOnly';
import type { AdminLibrary, BookImportBody, BookImportReport, CampaignLibrarySources, LibraryEdition, LibrarySource, LibrarySourceCounts, ShownVersionBody } from '@/types/librarySources';
import type { AdminFeatureMapping, FeatureMappingInput, LibraryTablesReport, StoredEncounterTable } from '@/types/libraryData';
import type { EventPrompt, EventPromptInput } from '@/types/eventPrompts';
import type { EncounterRating, XpAwardRequest, XpAwarded, XpPreview } from '@/types/initiativeTools';
import type { SpellImportReport, SpellInput, SpellSeedStatus, SpellSummary, SpellTemplate } from '@/types/spells';
import type { DieDo } from '@/utils/rules/fifthEdition';
import type { ChoiceView, ResyncResult, LearnSpells, MappingRow, OriginLibrary } from '@/utils/rules/effects';
import type { OriginNames } from '@/utils/featureGroups';
import type { ItemInput, ItemSummary, ItemTemplate } from '@/types/items';
import type { AiDraftResult, AiDraftSummary, AiHelpStatus, BackstoryRequest } from '@/types/aiHelp';
import type {
  User,
  AdminListedUser,
  InvitableUserSearch,
  AuthResponse,
  MFARequiredResponse,
  MFASetupResponse,
  MFAVerifyResponse,
  MFALoginResponse,
  LoginRequest,
  RegisterRequest,
  MFAVerifyRequest,
  MFALoginVerifyRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  ChangePasswordRequest,
  Campaign,
  CreateCampaignRequest,
  UpdateCampaignRequest,
  Character,
  CharacterSummary,
  CreateCharacterRequest,
  UpdateCharacterRequest,
  Asset,
  AssetListResponse,
  AssetZipImportJob,
  CampaignMap,
  CreateMapRequest,
  UpdateMapRequest,
  DuplicateMapRequest,
  CreateTokenRequest,
  PlaceSummonsRequest,
  UpdateTokenRequest,
  Token,
  CreatureTemplate,
  CharacterTemplate,
  CharacterTemplateSummary,
  TokenTemplate,
  CampaignImportPreview,
  CampaignImportResult,

  CampaignLogPage,
  DiceRolledEvent,
  Session,
  OpenSession,
  SessionSummary,
  CampaignRecap,
  DiceMacro,
  PersonalNote,
  PersonalNoteSummary,
  NoteKind,
  CampaignInvitation,
  CampaignInvitationSummary,
  InviteLinkOverview,
  MadeInviteLink,
  OpenedInviteLink,
  ApiError,
  SystemStats,
  AdminHealth,
  AdminSystemSettings,
  AdminActivityData,
  AdminServerConfig,
  AdminBackup,
  CreatedBackup,
  OrphanedFilesReport,
  OrphanedFilesDeletion,
  LeftCampaignSummary,
  LeftCampaignDetail,
  AppearanceSettings,
  UserPreferences,
  ServerConfig,
  RosterMember,
  GmOverviewCharacter,
  CampaignMembership,
  AssignableCampaignRole,
  StandInView,
  CreatureImportReport,
  CreaturePictureMatches,
} from '@/types';
import { withKnownCreatureChoices, withKnownTemplateChoices } from '@/utils/knownChoices';
import { saveBlob } from '@/utils/download';

/** How the practice fight has to stand for a step of the tour (backend services/practiceCampaign.ts PRACTICE_MOMENTS). */
export type PracticeMoment = 'start' | 'fight' | 'damage' | 'save' | 'turn' | 'reaction';

/** The answer of POST /api/characters/:id/feature-sync (utils/rules/effects/resync.ts). */
export type FeatureSync = Omit<ResyncResult, 'sheet'> & { dryRun: boolean; character?: Character };

/** One change of POST /api/characters/:id/choices (backend validators/characterChoices.ts); the app sends a picker's whole draft as a list of them. */
export type ChoiceChange =
  | { action: 'pick'; feature: string; option: string; detail?: string }
  | { action: 'unpick'; feature: string; option: string }
  | { action: 'swap'; feature: string; out: string; option: string; detail?: string }
  /** A spell a picked option lets the character learn (Pact of the Tome's cantrips), by its library id; `forget` takes one back by name. */
  | { action: 'learn'; feature: string; option: string; spellId: string }
  | { action: 'forget'; feature: string; option: string; spell: string };

// ============================================
// API Client Configuration
// ============================================

// Use relative URL in development to leverage Vite's proxy (Docker support)
// Use absolute URL in production
// Empty string = relative URLs (Nginx proxies /api/* to backend in production,
// Vite dev server proxies in development)
const API_BASE_URL = import.meta.env.VITE_API_URL || '';

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * A 401 to this request is the caller's to show, not a lost sign-in.
     * Set on the calls that check the current password or a code while
     * signed in, which the server answers 401 when it is wrong.
     */
    skipAuthRedirect?: boolean;
  }
}

/** The request option for a call whose 401 means a wrong password or code. */
const CREDENTIAL_CHECK = { skipAuthRedirect: true } as const;

/** What a finished restore answers: the safety copy is the backup of the database as it was, in the backup list. */
export interface RestoreReply {
  message: string;
  safetyBackup: string;
}

/** Where a campaign's library is read, or with null the instance's alone (Mistwarden, builder without a campaign). */

class ApiClient {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      timeout: 30000,
      withCredentials: true, // Important: sends cookies with requests
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.setupInterceptors();
  }

  private setupInterceptors() {
    // Request interceptor
    this.client.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        if (pageSocket.id) config.headers.set('X-Socket-Id', pageSocket.id);
        return config;
      },
      (error: AxiosError) => {
        return Promise.reject(error);
      }
    );

    // Response interceptor
    this.client.interceptors.response.use(
      (response) => response,
      (error: AxiosError<ApiError>) => {
        // Handle common errors
        if (error.response) {
          const { status, data } = error.response;

          // Unauthorized - redirect to login, but only from protected pages,
          // and not while an editor holds unsaved changes (see unsavedWork).
          // On a public page a 401 is expected, because nobody has signed in
          // yet. The route list lives in utils/publicRoutes so it can be tested
          // against App.tsx — see the note there on why a missing entry breaks
          // tokenised links rather than merely redirecting them.
          //
          // A call that checks the current password or a code answers 401 for
          // a wrong one; that request is marked, and its form says so.
          //
          // A sign-in that has reached its 30-day limit says so, and the
          // sign-in page shows that sentence.
          if (status === 401 && !error.config?.skipAuthRedirect) {
            handleUnauthorized(window.location.pathname, () => {
              const reply = data as { code?: unknown; message?: unknown } | undefined;
              if (reply?.code === 'SIGN_IN_EXPIRED' && typeof reply.message === 'string') {
                rememberSignInNotice(reply.message);
              }
              // Back to this page once signed in again.
              loadPage(signInPath(`${window.location.pathname}${window.location.search}`));
            });
          }

          // Forbidden
          if (status === 403) {
            // The account must replace an admin-issued password before it can
            // do anything else. Covers tabs left open when the flag was set.
            const code = (data as { code?: string })?.code;
            if (code === 'PASSWORD_CHANGE_REQUIRED') {
              if (window.location.pathname !== '/auth/change-password') {
                loadPage('/auth/change-password');
              }
            } else if (code === 'MFA_ENROLMENT_REQUIRED') {
              // An administrator past the two-factor deadline may do nothing
              // else until it is set up.
              if (window.location.pathname !== '/auth/mfa-setup') {
                loadPage('/auth/mfa-setup');
              }
            } else {
              console.error('Permission denied:', data.message);
            }
          }

          // Rate limited
          if (status === 429) {
            console.error('Rate limit exceeded:', data.message);
          }
        } else if (error.request) {
          // Network error
          console.error('Network error:', error.message);
        }

        return Promise.reject(error);
      }
    );
  }

  // ============================================
  // Authentication
  // ============================================

  async register(data: RegisterRequest): Promise<AuthResponse> {
    const response = await this.client.post<AuthResponse>('/api/auth/register', data);
    return response.data;
  }

  async login(data: LoginRequest): Promise<AuthResponse | MFARequiredResponse> {
    const response = await this.client.post<AuthResponse | MFARequiredResponse>('/api/auth/login', data);
    return response.data;
  }

  async logout(): Promise<{ message: string }> {
    const response = await this.client.post('/api/auth/logout');
    return response.data;
  }

  async getCurrentUser(): Promise<{ user: User }> {
    const response = await this.client.get<{ user: User }>('/api/auth/me');
    return response.data;
  }

  async pingSession(): Promise<void> {
    await this.client.get('/api/auth/ping');
  }

  async getRegistrationStatus(): Promise<{ allowRegistration: boolean }> {
    const response = await this.client.get<{ allowRegistration: boolean }>('/api/auth/registration-status');
    return response.data;
  }

  async getAppearance(): Promise<AppearanceSettings> {
    const response = await this.client.get<AppearanceSettings>('/api/auth/appearance');
    return response.data;
  }

  /**
   * Server-enforced upload limits (from the MAX_*_SIZE_MB environment variables).
   * Fetched at runtime so limit changes don't require rebuilding the SPA.
   */
  async getServerConfig(): Promise<ServerConfig> {
    const response = await this.client.get<ServerConfig>('/api/config');
    return response.data;
  }

  /** Mistwarden: the instance's feature mappings, readable by any signed-in user (backend routes/featureMappings.ts). */
  async listFeatureMappings(campaignId: string | null = null): Promise<MappingRow[]> {
    // With the campaign its DM is sent those of DM only entries too.
    const response = await this.client.get<{ mappings: MappingRow[] }>('/api/feature-mappings', campaignId ? { params: { campaignId } } : undefined);
    return response.data.mappings;
  }

  /** Mistwarden: the library rows the names of a sheet point at, as inferOrigin reads them. */
  async getFeatureOrigins(names: OriginNames, campaignId: string | null, characterId: string | null = null): Promise<OriginLibrary> {
    const params = { class: names.classes, subclass: names.subclasses, race: names.race, background: names.background, campaignId: campaignId ?? undefined, ...(characterId && { characterId }) };
    const response = await this.client.get<{ library: OriginLibrary }>('/api/feature-mappings/origins', { params, paramsSerializer: { indexes: null } });
    return response.data.library;
  }

  /** What a sheet has of the library's DM only entries, for whoever may read the sheet. */
  async getHeldEntries(characterId: string): Promise<HeldEntries> {
    const response = await this.client.get<HeldEntries>(`/api/characters/${characterId}/library`);
    return response.data;
  }

  /** DM: show a DM only entry to the campaign's players, or hide it again. */
  async setShownEntry(campaignId: string, kind: ShownEntryKind, id: string, shown: boolean): Promise<void> {
    await this.client.put(`/api/campaigns/${campaignId}/sources/entries/shown`, { kind, id, shown });
  }

  /** Mistwarden: the instance's fillable sheet form PDF, as bytes. */
  async getSheetForm(): Promise<ArrayBuffer> {
    const response = await this.client.get<ArrayBuffer>('/api/sheet-form', { responseType: 'arraybuffer' });
    return response.data;
  }

  /** Mistwarden, admin: uploads the sheet form PDF, replacing the one there; the server checks it is a fillable form. */
  async uploadSheetForm(file: File): Promise<{ fieldCount: number }> {
    const body = new FormData();
    body.append('file', file);
    const response = await this.client.put('/api/sheet-form', body, { headers: { 'Content-Type': 'multipart/form-data' } });
    return response.data;
  }

  async deleteSheetForm(): Promise<void> {
    await this.client.delete('/api/sheet-form');
  }

  async forgotPassword(data: ForgotPasswordRequest): Promise<{ message: string }> {
    const response = await this.client.post('/api/auth/forgot-password', data);
    return response.data;
  }

  async resetPassword(data: ResetPasswordRequest): Promise<{ message: string; /** The account's, after an invitation only. */ email?: string }> {
    const response = await this.client.post('/api/auth/reset-password', data);
    return response.data;
  }

  async changePassword(data: ChangePasswordRequest): Promise<{ message: string }> {
    const response = await this.client.post('/api/auth/change-password', data, CREDENTIAL_CHECK);
    return response.data;
  }

  async deleteAccount(password: string): Promise<{ message: string }> {
    const response = await this.client.delete('/api/auth/account', { data: { password }, ...CREDENTIAL_CHECK });
    return response.data;
  }

  // ============================================
  // Setup
  // ============================================

  async checkSetupStatus(): Promise<{ setupCompleted: boolean; hasUsers: boolean; needsSetup: boolean }> {
    const response = await this.client.get('/api/setup/status');
    return response.data;
  }

  async initializeSetup(data: {
    setupToken: string;
    email: string;
    password: string;
    displayName: string;
    instanceName?: string;
    allowRegistration?: boolean;
  }): Promise<{ message: string; user: User }> {
    const response = await this.client.post('/api/setup/init', data);
    return response.data;
  }

  // ============================================
  // MFA
  // ============================================

  async mfaSetup(password: string): Promise<MFASetupResponse> {
    const response = await this.client.post<MFASetupResponse>('/api/auth/mfa/setup', { password }, CREDENTIAL_CHECK);
    return response.data;
  }

  async mfaVerifySetup(data: MFAVerifyRequest): Promise<MFAVerifyResponse> {
    const response = await this.client.post<MFAVerifyResponse>('/api/auth/mfa/verify', data, CREDENTIAL_CHECK);
    return response.data;
  }

  async mfaVerifyLogin(data: MFALoginVerifyRequest): Promise<MFALoginResponse> {
    const response = await this.client.post<MFALoginResponse>('/api/auth/mfa/verify-login', data);
    return response.data;
  }

  async mfaDisable(password: string, token: string): Promise<{ message: string }> {
    const response = await this.client.post('/api/auth/mfa/disable', { password, token }, CREDENTIAL_CHECK);
    return response.data;
  }

  async mfaRegenerateBackupCodes(password: string): Promise<MFAVerifyResponse> {
    const response = await this.client.post<MFAVerifyResponse>('/api/auth/mfa/backup-codes', { password }, CREDENTIAL_CHECK);
    return response.data;
  }

  // ============================================
  // Users
  // ============================================

  async listUsers(): Promise<{ users: AdminListedUser[] }> {
    const response = await this.client.get<{ users: AdminListedUser[] }>('/api/users');
    return response.data;
  }

  async getUser(id: string): Promise<{ user: User }> {
    const response = await this.client.get<{ user: User }>(`/api/users/${id}`);
    return response.data;
  }

  /**
   * Change an account. A change to your own email address carries
   * `currentPassword`, and the server answers a wrong one 401, which the
   * caller shows.
   */
  async updateUser(
    id: string,
    data: Partial<User> & { currentPassword?: string }
  ): Promise<{ message: string; user: User }> {
    const response = await this.client.put(
      `/api/users/${id}`,
      data,
      data.currentPassword !== undefined ? CREDENTIAL_CHECK : undefined
    );
    return response.data;
  }

  async deleteUser(id: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/users/${id}`);
    return response.data;
  }

  async adminResetUserPassword(id: string): Promise<{ message: string; temporaryPassword: string }> {
    const response = await this.client.post(`/api/users/${id}/reset-password`);
    return response.data;
  }

  async adminSendPasswordResetLink(id: string): Promise<{ message: string }> {
    const response = await this.client.post(`/api/users/${id}/send-reset-link`);
    return response.data;
  }

  // ============================================
  // User Preferences (per-user theme/font/dice/etc.)
  // ============================================

  async getUserPreferences(userId: string): Promise<UserPreferences> {
    const response = await this.client.get<{ preferences: UserPreferences }>(
      `/api/users/${userId}/preferences`
    );
    return response.data.preferences ?? {};
  }

  async updateUserPreferences(
    userId: string,
    prefs: Partial<UserPreferences>
  ): Promise<UserPreferences> {
    const response = await this.client.put<{ preferences: UserPreferences }>(
      `/api/users/${userId}/preferences`,
      prefs
    );
    return response.data.preferences ?? {};
  }

  // ============================================
  // Admin
  // ============================================

  async getAdminStats(): Promise<SystemStats> {
    const response = await this.client.get<SystemStats>('/api/admin/stats');
    return response.data;
  }

  /** How many accounts wait for approval. */
  async getPendingApprovals(): Promise<{ count: number }> {
    const response = await this.client.get<{ count: number }>('/api/admin/pending-approvals');
    return response.data;
  }

  async getAdminHealth(): Promise<AdminHealth> {
    const response = await this.client.get<AdminHealth>('/api/admin/health');
    return response.data;
  }

  async getAdminSettings(): Promise<AdminSystemSettings> {
    const response = await this.client.get<{ settings: AdminSystemSettings }>('/api/admin/settings');
    return response.data.settings;
  }

  async updateAdminSettings(data: Partial<Omit<AdminSystemSettings, 'id'>>): Promise<AdminSystemSettings> {
    const response = await this.client.put<{ message: string; settings: AdminSystemSettings }>(
      '/api/admin/settings',
      data
    );
    return response.data.settings;
  }

  async getAdminActivity(): Promise<AdminActivityData> {
    const response = await this.client.get<AdminActivityData>('/api/admin/activity');
    return response.data;
  }

  /**
   * Create a user with a temporary password. `temporaryPassword` is only
   * returned when the welcome email could not be sent (no SMTP, or delivery
   * failed) — otherwise the user has it and the admin does not need it.
   */
  async createAdminUser(data: {
    email: string;
    displayName?: string;
    platformRole?: string;
  }): Promise<{ message: string; user: User; emailSent: boolean; temporaryPassword?: string }> {
    const response = await this.client.post('/api/admin/users', data);
    return response.data;
  }

  /** Invite a user by email — no password is created or returned. */
  async inviteAdminUser(data: {
    email: string;
    displayName?: string;
    platformRole?: string;
  }): Promise<{ message: string; user: User; expiresInDays: number }> {
    const response = await this.client.post('/api/admin/users/invite', data);
    return response.data;
  }

  /** Issue a fresh invitation link, invalidating any outstanding one. */
  async resendAdminUserInvite(userId: string): Promise<{ message: string; expiresInDays: number }> {
    const response = await this.client.post(`/api/admin/users/${userId}/resend-invite`);
    return response.data;
  }

  async resetAdminUserMfa(userId: string): Promise<{ message: string }> {
    const response = await this.client.post(`/api/admin/users/${userId}/reset-mfa`);
    return response.data;
  }

  /** Forget an account's wrong passwords and sign-in codes, so it can sign in at once. */
  async clearAdminUserSignInLock(userId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/admin/users/${userId}/sign-in-lock`);
    return response.data;
  }

  async approveAdminUser(userId: string): Promise<{ message: string }> {
    const response = await this.client.post(`/api/admin/users/${userId}/approve`);
    return response.data;
  }

  async getAdminConfig(): Promise<AdminServerConfig> {
    const response = await this.client.get<AdminServerConfig>('/api/admin/config');
    return response.data;
  }

  async testAdminSmtp(): Promise<{ message: string }> {
    const response = await this.client.post('/api/admin/smtp/test');
    return response.data;
  }

  async createAdminBackup(): Promise<CreatedBackup> {
    // Dumping and zipping the whole database takes minutes on a large
    // instance; the bundled nginx allows this route ten minutes.
    const response = await this.client.post<CreatedBackup>('/api/admin/backups', undefined, { timeout: LONG_ADMIN_REQUEST_MS });
    return response.data;
  }

  async listAdminBackups(): Promise<AdminBackup[]> {
    const response = await this.client.get<{ backups: AdminBackup[] }>('/api/admin/backups');
    return response.data.backups;
  }

  getAdminBackupDownloadUrl(filename: string): string {
    return `${API_BASE_URL}/api/admin/backups/${encodeURIComponent(filename)}/download`;
  }

  async deleteAdminBackup(filename: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/admin/backups/${encodeURIComponent(filename)}`);
    return response.data;
  }

  async listOrphanedFiles(): Promise<OrphanedFilesReport> {
    const response = await this.client.get<OrphanedFilesReport>('/api/admin/orphaned-files');
    return response.data;
  }

  async deleteOrphanedFiles(paths: string[]): Promise<OrphanedFilesDeletion> {
    const response = await this.client.delete<OrphanedFilesDeletion>('/api/admin/orphaned-files', { data: { paths } });
    return response.data;
  }

  async restoreAdminBackup(file: File): Promise<RestoreReply> {
    const formData = new FormData();
    formData.append('backup', file);
    // A restore writes a safety copy of the current database, then loads the
    // backup and migrates it: minutes on a large instance, and the bundled
    // nginx allows this route ten minutes. Giving up sooner reported a
    // restore as failed while the server went on to replace the database.
    const response = await this.client.post<RestoreReply>('/api/admin/backups/restore', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // No limit of the page's own: it would count the upload, which nginx's
      // ten minutes do not, and a slow upload then ran the page out of time
      // while the server went on restoring. nginx still ends a restore that
      // goes silent for ten minutes.
      timeout: 0,
    });
    return response.data;
  }

  // ============================================
  // Campaigns
  // ============================================

  async listCampaigns(): Promise<{ campaigns: Campaign[] }> {
    const response = await this.client.get<{ campaigns: Campaign[] }>('/api/campaigns');
    return response.data;
  }

  async adminListAllCampaigns(): Promise<{ campaigns: Campaign[] }> {
    const response = await this.client.get<{ campaigns: Campaign[] }>('/api/campaigns/admin/all');
    return response.data;
  }

  async createCampaign(data: CreateCampaignRequest): Promise<{ message: string; campaign: Campaign }> {
    const response = await this.client.post('/api/campaigns', data);
    return response.data;
  }

  async getCampaign(id: string): Promise<{ campaign: Campaign }> {
    const response = await this.client.get<{ campaign: Campaign }>(`/api/campaigns/${id}`);
    return response.data;
  }

  async updateCampaign(id: string, data: UpdateCampaignRequest): Promise<{ message: string; campaign: Campaign }> {
    const response = await this.client.put(`/api/campaigns/${id}`, data);
    return response.data;
  }

  async deleteCampaign(id: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${id}`);
    return response.data;
  }

  /** The caller's practice campaign: the one they run, or a new one. */
  async openPracticeCampaign(): Promise<{ message: string; campaign: Campaign }> {
    const response = await this.client.post('/api/campaigns/practice');
    return response.data;
  }

  /** Put a practice campaign back as it was made (its GM only). */
  async resetPracticeCampaign(campaignId: string): Promise<{ message: string; mapId: string }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/practice/reset`);
    return response.data;
  }

  /** Put the practice campaign's fight alone back to its start, or to the moment a step of the tour needs (its GM only). */
  async restartPracticeFight(campaignId: string, moment: PracticeMoment = 'start'): Promise<{ message: string; mapId: string }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/practice/fight`, { moment });
    return response.data;
  }

  /**
   * Search the people who can be invited to a campaign by display name. A
   * search of INVITE_SEARCH_MIN_LENGTH (in constants/inviteSearchLimits.ts)
   * or more characters finds names that contain it, and a shorter one finds
   * only names that are exactly it. The server answers nobody for an empty
   * search, and at most INVITE_SEARCH_MAX_RESULTS matches, with `hasMore`
   * when there were more.
   */
  async listInvitableUsers(campaignId: string, search: string): Promise<InvitableUserSearch> {
    const response = await this.client.get<InvitableUserSearch>(`/api/campaigns/${campaignId}/invitable-users`, {
      params: { search },
    });
    return response.data;
  }

  /**
   * Invite a user to a campaign.
   *
   * `sendEmail` is opt-in and defaults to false: the invitation always appears
   * on the invitee's dashboard, and an email only goes out if the GM asked for
   * one. `emailSent` reports what actually happened, since a server with no
   * SMTP configured will decline to send even when asked.
   */
  async inviteUserToCampaign(
    campaignId: string,
    userId: string,
    sendEmail = false,
    expiresInDays?: number
  ): Promise<{ message: string; emailSent: boolean }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/invite`, { userId, sendEmail, expiresInDays });
    return response.data;
  }

  /** The campaign's invitations that still stand (GM only). */
  async listCampaignInvitations(campaignId: string): Promise<{ invitations: CampaignInvitationSummary[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/invitations`);
    return response.data;
  }

  /** Withdraw a pending invitation (GM only); the player no longer has it. */
  async withdrawCampaignInvitation(campaignId: string, invitationId: string): Promise<{ message: string; inviteLinkEnded?: boolean }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/invitations/${invitationId}`);
    return response.data;
  }

  /** The campaign's invitation link and who waits for approval (GM only). */
  async getInviteLink(campaignId: string): Promise<InviteLinkOverview> {
    const response = await this.client.get<InviteLinkOverview>(`/api/campaigns/${campaignId}/invite-link`);
    return response.data;
  }

  /** Make the campaign's invitation link, which ends the one before (GM only). */
  async createInviteLink(campaignId: string, expiresInDays: number, maxUses: number): Promise<MadeInviteLink> {
    const response = await this.client.post<MadeInviteLink>(`/api/campaigns/${campaignId}/invite-link`, { expiresInDays, maxUses });
    return response.data;
  }

  /** Turn the campaign's invitation link off (GM only). */
  async endInviteLink(campaignId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/invite-link`);
  }

  /** Remove a member (GM only). `inviteLinkEnded`: a working invitation link went off with it. */
  async removeCampaignMember(campaignId: string, userId: string): Promise<{ message: string; inviteLinkEnded?: boolean }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/members/${userId}`);
    return response.data;
  }

  /**
   * Leave a campaign as a player or a spectator. Refused (409) for its owner
   * and its GM; `message` is the sentence the leaver's socket is told too.
   */
  async leaveCampaign(campaignId: string): Promise<{ message: string }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/leave`);
    return response.data;
  }

  /** A member's colour at the table: one's own, or anyone's for the GM. */
  async changeCampaignMemberColor(campaignId: string, userId: string, color: string): Promise<void> {
    await this.client.put(`/api/campaigns/${campaignId}/members/${userId}/color`, { color });
  }

  /**
   * Make a member a player or a spectator (GM only). Refused for the GM and
   * for someone no longer in the campaign, with a message that says which.
   * Every open page of the campaign hears `campaign.role.changed`.
   */
  async changeCampaignMemberRole(
    campaignId: string,
    userId: string,
    role: AssignableCampaignRole,
  ): Promise<{ message: string; membership: CampaignMembership }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/members/${userId}/role`, { role });
    return response.data;
  }

  /** Mistwarden: name the player who plays a character while its owner is away, for the open session or until taken back (GM). */
  async nameStandIn(campaignId: string, characterId: string, standIn: StandInView): Promise<void> {
    await this.client.put(`/api/campaigns/${campaignId}/characters/${characterId}/stand-in`, standIn);
  }

  async endStandIn(campaignId: string, characterId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/characters/${characterId}/stand-in`);
  }

  /**
   * Hand the GM role to another member. The outgoing GM becomes a player in the
   * same action, and campaign ownership does not move.
   */
  async transferGM(
    campaignId: string,
    userId: string,
  ): Promise<{ message: string; memberships: import('@/types').CampaignMembership[] }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/gm`, { userId });
    return response.data;
  }

  async updateVibeSettings(
    campaignId: string,
    vibeSettings: import('@/types').VibeSettings,
  ): Promise<{ message: string; vibeSettings: import('@/types').VibeSettings; currentVibe: string | null }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/vibe`, { vibeSettings });
    return response.data;
  }

  /** The members and the sheets this reader may read whole; `tokenSheets`, the hit points of NPC sheets a token sent to them carries (backend services/sheetHp.ts). */
  async getCampaignCharacters(campaignId: string): Promise<{ roster: RosterMember[]; tokenSheets?: { id: string; hp: CharacterHpInfo | null }[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/characters`);
    return response.data;
  }

  async getCampaignCharacterOverview(campaignId: string): Promise<{ characters: GmOverviewCharacter[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/characters/overview`);
    return response.data;
  }

  async setCharacterLevelUpApproval(
    campaignId: string,
    characterId: string,
    approved: boolean
  ): Promise<{ character: Character }> {
    const response = await this.client.put(
      `/api/campaigns/${campaignId}/characters/${characterId}/level-up-approval`,
      { approved }
    );
    return response.data;
  }

  // ============================================
  // Campaign Invitations
  // ============================================

  async getPendingInvitations(): Promise<CampaignInvitation[]> {
    const response = await this.client.get('/api/invitations');
    return response.data;
  }

  async acceptInvitation(invitationId: string, characterIds: string[]): Promise<{ message: string; membership: CampaignMembership }> {
    const response = await this.client.post(`/api/invitations/${invitationId}/accept`, { characterIds });
    return response.data;
  }

  /** What an invitation link opens; no sign-in needed. The token goes in the body, never in an address. */
  async openInviteLink(inviteToken: string): Promise<OpenedInviteLink> {
    const response = await this.client.post<OpenedInviteLink>('/api/invitations/link', { inviteToken });
    return response.data;
  }

  /** Join the link's campaign. A member is answered the campaign too, with `joined` false. */
  async joinByInviteLink(inviteToken: string): Promise<{ campaignId: string; joined: boolean }> {
    const response = await this.client.post<{ campaignId: string; joined: boolean }>('/api/invitations/link/join', { inviteToken });
    return response.data;
  }

  async declineInvitation(invitationId: string): Promise<{ message: string }> {
    const response = await this.client.post(`/api/invitations/${invitationId}/decline`);
    return response.data;
  }

  // ============================================
  // Sessions
  // ============================================

  // ============================================
  // Documents
  //
  // Shared, not private: a campaign's members read what its GM shares. The
  // server decides who may read, edit or share each one; these calls only ask.
  // ============================================

  // Gallery (Mistwarden, 2026-11-27)
  // Mistwarden, 2026-12-05: the Atmosphere panel's playlists (GM only).
  /** Mistwarden: read a pasted YouTube link for its video id and title (null when YouTube could not be asked). */
  async lookupYouTube(campaignId: string, url: string): Promise<{ videoId: string; title: string | null }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/youtube/lookup`, { url });
    return response.data;
  }

  async listPlaylists(campaignId: string): Promise<{ playlists: import('@/types').AtmospherePlaylist[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/playlists`);
    return response.data;
  }

  async createPlaylist(
    campaignId: string,
    body: { name: string; shuffle?: boolean; tracks: Array<{ assetId: string; durationSeconds?: number | null }> }
  ): Promise<{ playlist: import('@/types').AtmospherePlaylist }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/playlists`, body);
    return response.data;
  }

  async updatePlaylist(
    campaignId: string,
    playlistId: string,
    body: { name?: string; shuffle?: boolean; tracks?: Array<{ assetId: string; durationSeconds?: number | null }> }
  ): Promise<{ playlist: import('@/types').AtmospherePlaylist }> {
    const response = await this.client.patch(`/api/campaigns/${campaignId}/playlists/${playlistId}`, body);
    return response.data;
  }

  async deletePlaylist(campaignId: string, playlistId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/playlists/${playlistId}`);
  }

  // Mistwarden: the user's own playlists, kept in the Dashboard and played in every campaign they run.
  async listOwnPlaylists(): Promise<{ playlists: import('@/types').AtmospherePlaylist[] }> {
    const response = await this.client.get('/api/playlists');
    return response.data;
  }

  async createOwnPlaylist(
    body: { name: string; shuffle?: boolean; tracks: Array<{ assetId: string; durationSeconds?: number | null }> }
  ): Promise<{ playlist: import('@/types').AtmospherePlaylist }> {
    const response = await this.client.post('/api/playlists', body);
    return response.data;
  }

  async updateOwnPlaylist(
    playlistId: string,
    body: { name?: string; shuffle?: boolean; tracks?: Array<{ assetId: string; durationSeconds?: number | null }> }
  ): Promise<{ playlist: import('@/types').AtmospherePlaylist }> {
    const response = await this.client.patch(`/api/playlists/${playlistId}`, body);
    return response.data;
  }

  async deleteOwnPlaylist(playlistId: string): Promise<void> {
    await this.client.delete(`/api/playlists/${playlistId}`);
  }

  // Mistwarden, 2026-12-05: the Atmosphere panel's moods (GM only).
  async listMoods(campaignId: string): Promise<{ moods: import('@/types').AtmosphereMood[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/moods`);
    return response.data;
  }

  async createMood(campaignId: string, body: Omit<import('@/types').AtmosphereMood, 'id'>): Promise<{ mood: import('@/types').AtmosphereMood }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/moods`, body);
    return response.data;
  }

  async updateMood(campaignId: string, moodId: string, body: Partial<Omit<import('@/types').AtmosphereMood, 'id'>>): Promise<{ mood: import('@/types').AtmosphereMood }> {
    const response = await this.client.patch(`/api/campaigns/${campaignId}/moods/${moodId}`, body);
    return response.data;
  }

  async deleteMood(campaignId: string, moodId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/moods/${moodId}`);
  }

  async listGallery(campaignId: string): Promise<import('@/types').GalleryList> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/gallery`);
    return response.data;
  }

  async addGalleryPicture(
    campaignId: string,
    body: { assetId: string; name: string; folder?: string }
  ): Promise<{ picture: import('@/types').GalleryPicture }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/gallery`, body);
    return response.data;
  }

  async updateGalleryPicture(
    campaignId: string,
    pictureId: string,
    body: { name?: string; folder?: string; shownToAll?: boolean; shownTo?: string[] }
  ): Promise<{ picture: import('@/types').GalleryPicture }> {
    const response = await this.client.patch(`/api/campaigns/${campaignId}/gallery/${pictureId}`, body);
    return response.data;
  }

  async removeGalleryPicture(campaignId: string, pictureId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/gallery/${pictureId}`);
    return response.data;
  }

  /** GM only: the gallery's folders in this order. Answers them as listGallery orders them. */
  async orderGalleryFolders(campaignId: string, folders: string[]): Promise<{ folders: string[] }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/gallery/folders`, { folders });
    return response.data;
  }

  /** GM only: move every picture in `from` to `to` (merging if `to` exists). 404 when `from` holds no picture. */
  async renameGalleryFolder(campaignId: string, from: string, to: string): Promise<import('@/types').GalleryFolderRenameResult> {
    const response = await this.client.patch(`/api/campaigns/${campaignId}/gallery/folders/rename`, { from, to });
    return response.data;
  }

  /**
   * The documents a campaign's members may read: shared in by the GM, or
   * created for the campaign. Any member can list.
   */
  async listCampaignDocuments(
    campaignId: string,
  ): Promise<{ documents: import('@/types').CampaignDocument[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/documents`);
    return response.data;
  }

  /** Share a document with a campaign. GM only; the GM must already be able to read it. A global one files under Rules, the rest under Handouts, unless `folder` says. */
  async linkCampaignDocument(campaignId: string, assetId: string, opts: { folder?: string | null; hidden?: boolean; shownTo?: string[] } = {}): Promise<{ link: { id: string } }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/documents`, { assetId, ...opts });
    return response.data;
  }

  /**
   * File a campaign document in a folder, or change who sees it: everyone
   * (`hidden: false`), some members (`hidden: true` with their user ids in
   * `shownTo`) or nobody (`hidden: true` alone). GM only.
   */
  async updateCampaignDocument(
    campaignId: string,
    assetId: string,
    patch: { folder?: string | null; hidden?: boolean; shownTo?: string[] },
  ): Promise<{ link: { id: string; folder: string; hidden: boolean; shownTo: string[] } }> {
    const response = await this.client.patch(`/api/campaigns/${campaignId}/documents/${assetId}`, patch);
    return response.data;
  }

  /** Stop sharing a document with a campaign. The document itself is untouched. */
  async unlinkCampaignDocument(campaignId: string, assetId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/documents/${assetId}`);
    return response.data;
  }

  /**
   * Create a text or Markdown document from typed content. The same scope rules
   * as an upload apply; the content is stored as typed and never interpreted.
   */
  async createDocument(body: {
    name: string;
    format: 'txt' | 'md';
    content: string;
    description?: string;
    scope?: 'USER' | 'CAMPAIGN' | 'GLOBAL';
    campaignId?: string;
  }): Promise<{ asset: import('@/types').Asset }> {
    const response = await this.client.post('/api/assets/documents', body);
    return response.data;
  }

  /** Replace a text or Markdown document's content. Uploader or admin only. */
  async updateDocumentContent(assetId: string, content: string): Promise<{ asset: import('@/types').Asset }> {
    const response = await this.client.put(`/api/assets/documents/${assetId}/content`, { content });
    return response.data;
  }

  /**
   * The URL a document is read from. Same-origin, so a browser can show it in
   * an iframe under the current Content Security Policy.
   */
  getDocumentUrl(assetId: string): string {
    return this.getAssetUrl(assetId, 'documents');
  }

  // ============================================
  // Personal notes and dice macros
  //
  // Private to the signed-in user; the server scopes every one of these by the
  // session's own id, so there is no user parameter to pass or to get wrong.
  // ============================================

  /**
   * Your own saved dice macros for this campaign, oldest first, the order they
   * appear as buttons, which stays put when one is edited.
   */
  async listDiceMacros(campaignId: string): Promise<{ macros: import('@/types').DiceMacro[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/macros`);
    return response.data;
  }

  /** An empty or null character name or purpose is stored as none. */
  async createDiceMacro(
    campaignId: string,
    body: { name: string; expression: string; characterName?: string | null; purpose?: string | null },
  ): Promise<{ macro: import('@/types').DiceMacro }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/macros`, body);
    return response.data;
  }

  /** A field left out is kept; an empty or null character name or purpose clears it. */
  async updateDiceMacro(
    campaignId: string,
    macroId: string,
    body: { name?: string; expression?: string; characterName?: string | null; purpose?: string | null },
  ): Promise<{ macro: import('@/types').DiceMacro }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/macros/${macroId}`, body);
    return response.data;
  }

  async deleteDiceMacro(campaignId: string, macroId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/macros/${macroId}`);
    return response.data;
  }

  /** The caller's notes for a campaign, newest first. Titles only, no bodies. */
  /** The caller's notes in order, and their folders in order. */
  async listNotes(campaignId: string): Promise<{ notes: PersonalNoteSummary[]; folders: string[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/notes`);
    return response.data;
  }

  /** The order of the caller's note folders; answers them in their new order. */
  async orderNoteFolders(campaignId: string, folders: string[]): Promise<{ folders: string[] }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/notes/folders`, { folders });
    return response.data;
  }

  // Mistwarden, 2026-11-27: a GM's writing help.
  async writeWithAi(campaignId: string, kind: 'npc' | 'read-aloud' | 'note', prompt: string): Promise<{ text: string }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/ai/write`, { kind, prompt }, { timeout: 70_000 });
    return response.data;
  }

  // Mistwarden, 2026-12-13: a player's writing help.
  async getAiHelpStatus(campaignId: string): Promise<AiHelpStatus> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/ai/player-help`);
    return response.data;
  }

  async writeBackstory(campaignId: string, body: BackstoryRequest): Promise<AiDraftResult> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/ai/backstory`, body, { timeout: 70_000 });
    return response.data;
  }

  async summarizeSession(campaignId: string, body: { noteId: string; useNotes: boolean; useLog: boolean }): Promise<AiDraftResult> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/ai/session-summary`, body, { timeout: 70_000 });
    return response.data;
  }

  async listAiDrafts(campaignId: string): Promise<{ drafts: AiDraftSummary[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/ai/drafts`);
    return response.data;
  }

  /** One note, with its Markdown source. */
  async getNote(campaignId: string, noteId: string): Promise<{ note: PersonalNote }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/notes/${noteId}`);
    return response.data;
  }

  async createNote(
    campaignId: string,
    title: string,
    content = '',
    folder: string | null = null,
    kind?: NoteKind
  ): Promise<{ note: PersonalNote }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/notes`, { title, content, folder, ...(kind && { kind }) });
    return response.data;
  }

  async updateNote(
    campaignId: string,
    noteId: string,
    patch: { title?: string; content?: string; folder?: string | null; position?: number; kind?: NoteKind; shared?: boolean }
  ): Promise<{ note: PersonalNote }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/notes/${noteId}`, patch);
    return response.data;
  }

  async deleteNote(campaignId: string, noteId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/notes/${noteId}`);
    return response.data;
  }

  /** Campaigns the caller has left that still hold their notes or dice macros. */
  async listLeftCampaigns(): Promise<{ campaigns: LeftCampaignSummary[] }> {
    const response = await this.client.get('/api/campaigns/left');
    return response.data;
  }

  /** The caller's note titles and dice macros in one campaign they have left. */
  async getLeftCampaign(campaignId: string): Promise<LeftCampaignDetail> {
    const response = await this.client.get(`/api/campaigns/left/${campaignId}`);
    return response.data;
  }

  /** One of the caller's notes, with its text, from a campaign they have left. */
  async getLeftCampaignNote(campaignId: string, noteId: string): Promise<{ note: PersonalNote }> {
    const response = await this.client.get(`/api/campaigns/left/${campaignId}/notes/${noteId}`);
    return response.data;
  }

  /**
   * Every one of the caller's notes, with its text, from a campaign they have
   * left, in one request. Up to 1,000 notes of 100,000 characters, so the
   * answer can be large; the Download button is the only caller.
   */
  async getLeftCampaignNotes(campaignId: string): Promise<{ notes: PersonalNote[] }> {
    // No limit of the page's own: the shared 30 seconds count the download,
    // and at the cap the answer is up to 100 MB before compression. The server
    // writes it out as it reads, and the proxy drops a connection that goes
    // silent for 60 seconds.
    const response = await this.client.get(`/api/campaigns/left/${campaignId}/notes`, { timeout: 0 });
    return response.data;
  }

  /** Every one of the caller's own notes in a campaign they are in, with its text, and their dice macros. Never anyone else's. */
  async downloadMyNotes(campaignId: string): Promise<{ notes: PersonalNote[]; macros: DiceMacro[] }> {
    // No limit of the page's own, as for a left campaign's notes.
    const response = await this.client.get(`/api/campaigns/${campaignId}/notes/download`, { timeout: 0 });
    return response.data;
  }

  /** The campaign's notes: the DM's lore, what a former DM shared, and every session's recap. DM only; no player's note is in it. */
  async downloadCampaignNotes(campaignId: string): Promise<{ notes: Array<PersonalNote & { author: string }>; sessions: CampaignRecap[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/notes/download/campaign`, { timeout: 0 });
    return response.data;
  }

  /** Past sessions and the notes recorded when each ended. Newest first. */
  async listSessions(campaignId: string): Promise<{ sessions: SessionSummary[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/sessions`);
    return response.data;
  }

  /** Rewrite a past session's recap. An empty string clears it. GM only. */
  async updateSessionNotes(
    campaignId: string,
    sessionId: string,
    notes: string
  ): Promise<{ session: SessionSummary }> {
    const response = await this.client.put(
      `/api/campaigns/${campaignId}/sessions/${sessionId}/notes`,
      { notes }
    );
    return response.data;
  }

  async startSession(campaignId: string): Promise<{ message: string; session: Session }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/sessions`);
    return response.data;
  }

  async pauseSession(campaignId: string, sessionId: string): Promise<{ message: string }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/sessions/${sessionId}/pause`);
    return response.data;
  }

  async endSession(
    campaignId: string,
    sessionId: string,
    notes?: string,
  ): Promise<{ message: string; stateSaved: boolean }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/sessions/${sessionId}/end`, {
      // Nothing reads a saved state, so none is asked for.
      saveState: false,
      notes,
    });
    return response.data;
  }

  /** Open the last ended session again. Refused once a newer one was started. GM only. */
  async reopenSession(campaignId: string, sessionId: string): Promise<{ message: string; session: OpenSession }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/sessions/${sessionId}/reopen`);
    return response.data;
  }

  async resumeSession(campaignId: string): Promise<{ message: string; session: OpenSession }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/resume`);
    return response.data;
  }

  // ============================================
  // Characters
  // ============================================

  /** The user's characters without their sheets; getCharacter fetches one with its sheet. */
  async listCharacters(): Promise<{ characters: CharacterSummary[] }> {
    const response = await this.client.get<{ characters: CharacterSummary[] }>('/api/characters');
    return response.data;
  }

  async createCharacter(data: CreateCharacterRequest): Promise<{ message: string; character: Character }> {
    const response = await this.client.post('/api/characters', data);
    return response.data;
  }

  async getCharacter(id: string): Promise<{ character: Character }> {
    const response = await this.client.get<{ character: Character }>(`/api/characters/${id}`);
    return response.data;
  }

  async updateCharacter(id: string, data: UpdateCharacterRequest): Promise<{ message: string; character: Character; /** The abilities whose bonuses stayed as stored: the DM's to change. */ scoreBonusesKept?: string[] }> {
    const response = await this.client.put(`/api/characters/${id}`, data);
    return response.data;
  }

  /** The DM's mark on a campaign's sheet: an NPC's or a player's character. It sends nothing else, so it overwrites no save. */
  async setCharacterNpc(id: string, npc: boolean): Promise<void> {
    await this.client.put(`/api/characters/${id}`, { npc });
  }

  async deleteCharacter(id: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/characters/${id}`);
    return response.data;
  }

  async assignCharacterToCampaign(id: string, campaignId: string | null): Promise<{ message: string; character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/assign`, { campaignId });
    return response.data;
  }

  /** Mistwarden: a 5E character's choices (Fighting Style, Invocations, Metamagic ...): each with its picks, its open slots and its options; the owner's and the GM's to read. */
  async getCharacterChoices(id: string): Promise<{ choices: ChoiceView[] }> {
    const response = await this.client.get<{ choices: ChoiceView[] }>(`/api/characters/${id}/choices`);
    return response.data;
  }

  /** Mistwarden: a picker's changes to one choice (picks, picks taken back, a swap, spells a pick lets the character learn), made in order as one: the server checks the count, the group and the prerequisites and writes them all, or refuses and writes none. Answers the character and the choice as it now stands (`learn`: spells a pick lets the character learn). */
  async changeCharacterChoice(id: string, changes: readonly ChoiceChange[]): Promise<{ character: Character; choice: ChoiceView; learn?: LearnSpells }> {
    const response = await this.client.post<{ character: Character; choice: ChoiceView; learn?: LearnSpells }>(`/api/characters/${id}/choices`, { changes });
    return response.data;
  }

  /** Mistwarden: a picked option put into an item of the inventory, or (no `item`) taken out of the one it is in. */
  async imbueItem(id: string, change: { feature: string; option: string; item?: { index: number; name: string } }): Promise<{ character: Character; choice: ChoiceView }> {
    const response = await this.client.post<{ character: Character; choice: ChoiceView }>(`/api/characters/${id}/choices`, { action: 'imbue', ...change });
    return response.data;
  }

  /** Mistwarden: a 5E character's features brought up to the instance's and the SRD's mappings; a `dryRun` only says what would change. The owner's and the GM's. Answers the character where it changed. */
  async syncFeatures(id: string, dryRun: boolean): Promise<FeatureSync> {
    const response = await this.client.post<FeatureSync>(`/api/characters/${id}/feature-sync`, { dryRun });
    return response.data;
  }

  /** Spends one foretold d20 of a 5E character, taken out of its stored list by the server (a value it does not hold is refused). */
  async spendForetold(id: string, value: number): Promise<{ character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/foretold/spend`, { value });
    return response.data;
  }

  /** Spends one die granted to a 5E character (`grantedDice[index]`, still that die), taken off its sheet by the server. */
  async getCampaignScores(campaignId: string): Promise<{ members: MemberScores[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/scores`);
    return response.data;
  }

  async setCampaignScores(campaignId: string, userId: string, scores: CampaignScore[]): Promise<{ scores: CampaignScore[] }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/scores/${userId}`, { scores });
    return response.data;
  }

  /** Hands one Inspiration to another player's character. */
  async giveInspiration(id: string, to: string): Promise<{ character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/inspiration/give`, { to });
    return response.data;
  }

  async spendGrantedDie(id: string, index: number, die: { die: number; from: string; featureName: string }, kind?: string): Promise<{ character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/granted-dice/spend`, { index, ...die, ...(kind && { kind }) });
    return response.data;
  }

  /** Takes a granted die whose time is over off the sheet, without a roll. */
  async dropGrantedDie(id: string, { index, die, from, featureName }: { index: number; die: number; from: string; featureName: string }, copies: number): Promise<{ character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/granted-dice/spend`, { index, die, from, featureName, drop: true, copies });
    return response.data;
  }

  /**
   * Pays for a feature's dice action ('die') or for an extra d20 ('extraD20') of a 5E character, for a roll of `kind`; the server reads
   * the action off the sheet. `die` says what a dice action rolls (add and reduce roll `sides`, set20 and reroll none).
   */
  async spendFeatureDie(id: string, use: 'die' | 'extraD20', featureIndex: number, featureName: string, kind: string, picks?: number): Promise<{ character: Character; die?: { do: DieDo; sides?: number; flat?: number } }> {
    const response = await this.client.post(`/api/characters/${id}/feature-dice/spend`, { use, featureIndex, featureName, kind, ...(picks && { picks }) });
    return response.data;
  }

  async copyCharacter(id: string): Promise<{ message: string; character: Character }> {
    const response = await this.client.post(`/api/characters/${id}/copy`);
    return response.data;
  }

  async validateCharacter(id: string): Promise<{ isValid: boolean; errors?: Array<{ path: string; message: string; code: string }> }> {
    const response = await this.client.get(`/api/characters/${id}/validate`);
    return response.data;
  }

  // ============================================
  // Assets
  // ============================================

  async listAssets(params?: {
    type?: string;
    scope?: string;
    campaignId?: string;
    page?: number;
    limit?: number;
    search?: string;
    uploadedBy?: string;
    /** Only what the caller may put on a map or token; see GET /api/assets. */
    usable?: boolean;
    /** Newest first when left out. */
    sort?: 'name' | 'size';
  }): Promise<AssetListResponse> {
    const response = await this.client.get<AssetListResponse>('/api/assets', { params });
    return response.data;
  }

  /**
   * Upload a picture, sound, PDF or other file (up to 50 MB for a map picture
   * or PDF). Serves map pictures, PDFs, token art, avatars and sheet portraits.
   */
  /**
   * `onProgress` is told the share of the request sent so far, 0 to 100, as
   * the browser reports it.
   */
  async uploadAsset(formData: FormData, onProgress?: (percent: number) => void): Promise<{ message: string; asset: Asset }> {
    const response = await this.client.post('/api/assets/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: onProgress
        ? (event) => {
            if (event.total) onProgress(Math.round((event.loaded / event.total) * 100));
          }
        : undefined,
      // No limit of the page's own: the shared 30 seconds count the upload
      // itself, so a 50 MB file on a connection slower than about 14 Mbit/s
      // was cut off with "Failed to upload asset" before it had arrived.
      // Nothing queues on the server for this route; the proxy drops an upload
      // that goes silent for 60 seconds, and the backend allows a request an
      // hour, so those are the limits.
      timeout: 0,
    });
    return response.data;
  }

  /**
   * Start a ZIP import of pictures into the asset library. Answers once the
   * archive has arrived; `onProgress` is told the share sent, 0 to 100. No
   * limit of the page's own, as for an upload: the archive may be 500 MB.
   */
  async importAssetZip(formData: FormData, onProgress?: (percent: number) => void): Promise<{ job: AssetZipImportJob }> {
    const response = await this.client.post('/api/assets/import-zip', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: onProgress
        ? (event) => {
            if (event.total) onProgress(Math.round((event.loaded / event.total) * 100));
          }
        : undefined,
      timeout: 0,
    });
    return response.data;
  }

  /** A ZIP import's progress, to the user who started it. */
  async getAssetZipImport(jobId: string): Promise<{ job: AssetZipImportJob }> {
    const response = await this.client.get<{ job: AssetZipImportJob }>(`/api/assets/import-zip/${jobId}`);
    return response.data;
  }

  /**
   * Write a new picture over a picture drawn in the app, under the same id:
   * Paint's Save. Answers the asset and `imageUrl`, the picture's address
   * with a version new on every save, to give the map. No limit of the
   * page's own, as for an upload.
   */
  async replaceDrawnPicture(id: string, formData: FormData): Promise<{ message: string; asset: Asset; imageUrl: string }> {
    const response = await this.client.put(`/api/assets/${id}/picture`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
    });
    return response.data;
  }

  async getAsset(id: string): Promise<{ asset: Asset }> {
    const response = await this.client.get<{ asset: Asset }>(`/api/assets/${id}`);
    return response.data;
  }

  /**
   * Delete an asset.
   *
   * Answers 409 with `ASSET_IN_USE` and where it is used while something
   * still names it, having deleted nothing. Pass `force` only after the person
   * has seen that list and chosen to delete anyway; see useAssetDelete.
   */
  async deleteAsset(id: string, options?: { force?: boolean }): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/assets/${id}`, {
      params: options?.force ? { force: 'true' } : undefined,
    });
    return response.data;
  }

  /** The framing of up to 100 token pictures, by id; one the caller may not read is left out. */
  async getAssetFramings(ids: string[]): Promise<{ framings: Record<string, import('@/hooks/useAssetFraming').AssetFraming> }> {
    const response = await this.client.get('/api/assets/framing', { params: { ids: ids.join(',') } });
    return response.data;
  }

  /** Set how a token picture sits in its circle, or how its card cuts it, null for the automatic cut (its owner, its campaign's GM or an admin). */
  async setAssetFraming(id: string, framing: import('@/utils/framing').Framing | { card: import('@/utils/pictureCut').CardFraming | null }): Promise<{ message: string; asset: Asset }> {
    const response = await this.client.patch(`/api/assets/${id}/framing`, framing);
    return response.data;
  }

  async patchAssetScope(id: string, scope: string, campaignId?: string): Promise<{ message: string; asset: Asset }> {
    const response = await this.client.patch(`/api/assets/${id}/scope`, { scope, campaignId });
    return response.data;
  }

  getAssetUrl(id: string, type: import('@/utils/assetUrl').AssetDirectory): string {
    return `${API_BASE_URL}/api/assets/${type}/${id}`;
  }

  /**
   * A map or token picture's thumbnail, at most 512 pixels, for cards and
   * pickers; the full picture for one that has none.
   */
  getAssetThumbnailUrl(id: string, type: 'maps' | 'tokens'): string {
    return `${API_BASE_URL}/api/assets/${type}/${id}/thumbnail`;
  }

  /** The address that downloads an asset under its original file name. */
  getAssetDownloadUrl(id: string): string {
    return `${API_BASE_URL}/api/assets/${encodeURIComponent(id)}/download`;
  }

  /**
   * The address to load a stored picture reference from. Token templates keep
   * the reference as sent, which from their editor's upload is the asset's bare
   * id, so a bare id is given its serving address and an address is used as it
   * is.
   */
  storedAssetSrc(stored: string, type: import('@/utils/assetUrl').AssetDirectory): string {
    return stored.startsWith('/') || stored.startsWith('http') ? stored : this.getAssetUrl(stored, type);
  }

  // ============================================
  // Maps & Tokens
  // ============================================

  /** `folders`, the scenes' folders in order, is the GM's alone. */
  async listMaps(campaignId: string): Promise<{ maps: CampaignMap[]; folders?: string[] }> {
    const response = await this.client.get<{ maps: CampaignMap[]; folders?: string[] }>(`/api/campaigns/${campaignId}/maps`);
    return response.data;
  }

  /** The order of the Scenes panel's folders (GM); answers them in their new order. */
  async orderSceneFolders(campaignId: string, folders: string[]): Promise<{ folders: string[] }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/maps/folders`, { folders });
    return response.data;
  }

  async createMap(campaignId: string, data: CreateMapRequest): Promise<{ map: CampaignMap }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps`, data);
    return response.data;
  }

  async getMap(campaignId: string, mapId: string): Promise<{ map: CampaignMap; spiritVisible?: boolean }> {
    const response = await this.client.get<{ map: CampaignMap; spiritVisible?: boolean }>(`/api/campaigns/${campaignId}/maps/${mapId}`);
    return response.data;
  }

  async updateMap(campaignId: string, mapId: string, data: UpdateMapRequest): Promise<{ map: CampaignMap }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/maps/${mapId}`, data);
    return response.data;
  }

  /**
   * Add many wall segments to a map in one request (GM only); the server
   * gives each its id. Those the map refuses are skipped and listed, each
   * with its place in the list and why.
   */
  async addWalls(campaignId: string, mapId: string, segments: Array<Omit<WallSegment, 'id'>>): Promise<WallsAdded> {
    const response = await this.client.post<WallsAdded>(`/api/campaigns/${campaignId}/maps/${mapId}/walls/batch`, { segments });
    return response.data;
  }

  /**
   * Save a map as a Universal VTT file. It is fetched first and saved once
   * it has arrived, so a refusal (a map with no picture, or one that is not
   * a PNG, JPEG, WebP or GIF image) rejects like any other request, with its
   * message readable by `apiErrorMessage`; a plain download link saved the
   * server's error as the file. The map's picture is inside the file, so it
   * is fetched without the shared client's thirty-second limit.
   */
  async downloadUVTTExport(campaignId: string, mapId: string, fileName: string): Promise<void> {
    const response = await fetch(
      `${API_BASE_URL}/api/campaigns/${encodeURIComponent(campaignId)}/maps/${encodeURIComponent(mapId)}/export-uvtt`,
      { credentials: 'include' }
    );
    if (!response.ok) throw await refusalFrom(response);
    saveBlob(fileName, await response.blob());
  }

  /**
   * Import a Universal VTT file as a new map.
   *
   * Answers 409 with `UVTT_IMPORT_NEEDS_CONFIRMATION` when the file needs the
   * GM's answer first, having created nothing: its walls reach outside its
   * picture, or it carries walls for its furniture. Send the answer back in
   * `options`. See MapManager, which is where it is asked.
   */
  async importUVTT(
    campaignId: string,
    file: File,
    name?: string,
    gridSize?: number,
    options?: { confirm?: boolean; includeObjectWalls?: boolean },
  ): Promise<{ map: CampaignMap; wallCount: number; portalCount: number; totalSegments: number; lightCount: number }> {
    const formData = new FormData();
    formData.append('file', file);
    if (name) formData.append('name', name);
    if (gridSize) formData.append('gridSize', String(gridSize));
    if (options?.confirm) formData.append('confirm', 'true');
    if (options?.includeObjectWalls) formData.append('includeObjectWalls', 'true');
    // Once the upload has arrived, the server answers within 50 seconds: an
    // import waits up to 20 for its turn behind other GMs' imports and runs
    // for up to 30, and reaching either limit answers 503 saying which. A
    // limit of the page's own would count the upload too and give up before
    // that answer, so there is none; the bundled nginx allows the answer 60
    // seconds.
    const response = await this.client.post(
      `/api/campaigns/${campaignId}/maps/import-uvtt`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 0 },
    );
    return response.data;
  }

  // Mistwarden, 2026-11-28: a copy of a map in the same campaign, not shown to the table.
  async duplicateMap(campaignId: string, mapId: string, options: DuplicateMapRequest = {}): Promise<{ map: CampaignMap }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`, options);
    return response.data;
  }

  /** The same copy kept as a scene template: never active, never sent to a player. */
  async saveMapAsTemplate(campaignId: string, mapId: string, options: DuplicateMapRequest = {}): Promise<{ map: CampaignMap }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/save-as-template`, options);
    return response.data;
  }

  /** A fresh scene from a scene template; the table stays where it is. */
  async createMapFromTemplate(campaignId: string, templateId: string, options: DuplicateMapRequest = {}): Promise<{ map: CampaignMap }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${templateId}/create-from-template`, options);
    return response.data;
  }

  async deleteMap(campaignId: string, mapId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/maps/${mapId}`);
    return response.data;
  }

  async setCurrentMap(campaignId: string, mapId: string): Promise<{ message: string }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/maps/${mapId}/set-current`);
    return response.data;
  }

  async addToken(campaignId: string, mapId: string, data: CreateTokenRequest): Promise<{ message: string; token: Token }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`, data);
    return response.data;
  }

  /** The creatures of a summoning or raising spell, all of them or none (DM only). The answer names the new tokens; the tokens themselves come with the map. */
  async placeSummons(campaignId: string, mapId: string, data: PlaceSummonsRequest): Promise<{ message: string; tokenIds: string[] }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/summons`, data);
    return response.data;
  }

  /** `token` is null when the caller is not sent the token, e.g. a player's own token the GM has hidden. */
  async updateToken(campaignId: string, mapId: string, tokenId: string, data: UpdateTokenRequest): Promise<{ message: string; token: Token | null }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`, data);
    return response.data;
  }

  async deleteToken(campaignId: string, mapId: string, tokenId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`);
    return response.data;
  }

  /**
   * Move tokens from one map to another in one step. The server keeps each
   * token as it is, under its own id, and tells the table itself; a move
   * used to be a copy and a delete per token, which raced and rebuilt them.
   */
  async moveTokens(campaignId: string, mapId: string, tokenIds: string[], targetMapId: string): Promise<{ message: string; moved: Token[] }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/move`, { tokenIds, targetMapId });
    return response.data;
  }

  // ============================================
  // Creature Library
  // ============================================

  // ── Character templates ──────────────────────────────────────────────────
  // Server-wide starter sheets any user can publish and copy. Distinct from
  // GET /api/characters/templates/:system/:name, which serves the hardcoded
  // presets compiled into the backend.

  /**
   * One of the starter sheets compiled into the backend — the blank for a game
   * system, or a named preset like the level 1 fighter.
   *
   * Here rather than fetched directly so it goes through the same base URL and
   * credentials as everything else; two dialogs used to call `fetch` and so
   * ignored `VITE_API_URL` entirely.
   *
   * @param gameSystem - A GameSystem value, or 'null' for the flexible sheet.
   * @param templateName - 'blank', or a preset name such as 'fighter'.
   */
  async getStarterSheet(
    gameSystem: string,
    templateName: string
  ): Promise<{ name: string; description: string; gameSystem: string | null; data: Record<string, unknown> }> {
    const response = await this.client.get(
      `/api/characters/templates/${gameSystem}/${templateName}`
    );
    return response.data;
  }

  async listCharacterTemplates(params?: {
    search?: string;
    /** A GameSystem value, or 'flexible' for the system-agnostic ones. */
    gameSystem?: string;
    mine?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<{ templates: CharacterTemplateSummary[]; total: number; limit: number; offset: number }> {
    // The list carries no sheets; getCharacterTemplate fetches one with its sheet.
    const response = await this.client.get('/api/character-templates', { params });
    return response.data;
  }

  async getCharacterTemplate(id: string): Promise<CharacterTemplate> {
    const response = await this.client.get(`/api/character-templates/${id}`);
    return response.data;
  }

  async createCharacterTemplate(data: {
    name: string;
    description?: string | null;
    gameSystem?: string | null;
    tokenImageUrl?: string | null;
    data?: unknown;
  }): Promise<CharacterTemplate> {
    const response = await this.client.post('/api/character-templates', data);
    return response.data;
  }

  async updateCharacterTemplate(
    id: string,
    data: {
      name?: string;
      description?: string | null;
      tokenImageUrl?: string | null;
      data?: unknown;
      /** The version this save was made from; the server answers 409 if the template has changed since. Required: no save from this app is written blind. */
      updatedAt: string;
    }
  ): Promise<CharacterTemplate> {
    const response = await this.client.put(`/api/character-templates/${id}`, data);
    return response.data;
  }

  async deleteCharacterTemplate(id: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/character-templates/${id}`);
    return response.data;
  }

  async listCreatures(
    campaignId: string,
    params?: { search?: string; source?: string; cr?: string; type?: string; sort?: 'cr' | '-cr'; gameSystem?: string; limit?: number; offset?: number; /** Leaves the filter menus' entries out. */ menus?: '0' }
  ): Promise<{ creatures: CreatureTemplate[]; total: number; limit: number; offset: number; importedSources?: string[]; creatureKinds?: string[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/creatures`, { params });
    return { ...response.data, creatures: response.data.creatures.map(withKnownCreatureChoices) };
  }

  async getCreature(campaignId: string, creatureId: string): Promise<CreatureTemplate> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/creatures/${creatureId}`);
    return withKnownCreatureChoices(response.data);
  }

  async createCreature(campaignId: string, data: Partial<CreatureTemplate>): Promise<CreatureTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/creatures`, data);
    return withKnownCreatureChoices(response.data);
  }

  async updateCreature(campaignId: string, creatureId: string, data: Partial<CreatureTemplate>): Promise<CreatureTemplate> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/creatures/${creatureId}`, data);
    return withKnownCreatureChoices(response.data);
  }

  async deleteCreature(campaignId: string, creatureId: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/creatures/${creatureId}`);
    return response.data;
  }

  /** `canSeed`: whether the caller may run the SRD import, which only an administrator may. */
  async getSeedStatus(campaignId: string): Promise<{ srdCount: number; customCount: number; seedInProgress: boolean; canSeed: boolean }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/creatures/seed/status`);
    return response.data;
  }

  /** Read a Markdown file's stat blocks and, unless a dry run, store them under the tag, with the book's edition. Administrators only. */
  async importCreatureMarkdown(body: BookImportBody & { onlyUnderHeading?: string }): Promise<CreatureImportReport> {
    const response = await this.client.post('/api/creatures/import-markdown', body);
    return response.data;
  }

  async deleteImportedCreatures(sourceTag: string): Promise<{ sourceTag: string; deleted: number }> {
    const response = await this.client.delete(`/api/creatures/imported/${encodeURIComponent(sourceTag)}`);
    return response.data;
  }

  async matchCreatureTokenPictures(sourceTag?: string): Promise<CreaturePictureMatches> {
    const response = await this.client.post('/api/creatures/match-token-pictures', sourceTag ? { sourceTag } : {});
    return response.data;
  }

  async seedSrdCreatures(campaignId: string): Promise<{ message: string; fetched: number; created: number; updated: number; skipped: number; alreadyExisted: number; rejected: number }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/creatures/seed`);
    return response.data;
  }

  // ============================================
  // Spell Library
  // ============================================

  /** Every spell a campaign may use, the SRD's and the instance's included, without descriptions; campaignId null: the instance's alone. */
  async listCampaignSpells(campaignId: string | null): Promise<SpellSummary[]> {
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/spells`) : this.client.get(`/api/spells`));
    return response.data.spells;
  }

  async getCampaignSpell(campaignId: string | null, spellId: string): Promise<SpellTemplate> {
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/spells/${spellId}`) : this.client.get(`/api/spells/${spellId}`));
    return response.data;
  }

  /** Every item the reader is shown in a campaign, without descriptions. */
  async listCampaignItems(campaignId: string | null): Promise<ItemSummary[]> {
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/items`) : this.client.get(`/api/items`));
    return response.data.items;
  }

  /** One item in full; an instance item's id answers with the campaign's override of it. */
  async getCampaignItem(campaignId: string | null, itemId: string): Promise<ItemTemplate> {
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/items/${itemId}`) : this.client.get(`/api/items/${itemId}`));
    return response.data;
  }

  /** The campaign's own item, its GM's. */
  async createCampaignItem(campaignId: string, data: ItemInput): Promise<ItemTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/items`, data);
    return response.data;
  }

  async updateCampaignItem(campaignId: string, itemId: string, data: Partial<ItemInput>): Promise<ItemTemplate> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/items/${itemId}`, data);
    return response.data;
  }

  /** Deletes a campaign item; an override deleted is the server's item again. */
  async deleteCampaignItem(campaignId: string, itemId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/items/${itemId}`);
  }

  /** Copies a server item into the campaign as its own version (409, with its itemId, if it has one). */
  async overrideCampaignItem(campaignId: string, itemId: string, data?: { hidden?: boolean }): Promise<ItemTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/items/${itemId}/override`, data ?? {});
    return response.data;
  }

  /**
   * The GM gives a 5E character of the campaign `quantity` of an item. With
   * `bonus`, a base armor, shield, weapon or ammunition item is given as its
   * "+N" variant (rarity and price from the library's family row); a family
   * entry ("Armor, +1, +2, or +3") needs `baseItemId` and `bonus`, a
   * base-dependent entry (Adamantine Armor) `baseItemId` alone.
   */
  async giveItem(campaignId: string, characterId: string, data: { itemId: string; quantity: number; bonus?: 1 | 2 | 3; baseItemId?: string; unidentified?: { name: string }; curse?: ItemCurse }): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/characters/${characterId}/inventory`, data);
  }

  async createCampaignSpell(campaignId: string, data: SpellInput): Promise<SpellTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/spells`, data);
    return response.data;
  }

  async updateCampaignSpell(campaignId: string, spellId: string, data: Partial<SpellInput>): Promise<SpellTemplate> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/spells/${spellId}`, data);
    return response.data;
  }

  async deleteCampaignSpell(campaignId: string, spellId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/spells/${spellId}`);
  }

  /** The instance's own spells, an administrator's. */
  async createInstanceSpell(data: SpellInput): Promise<SpellTemplate> {
    const response = await this.client.post('/api/spells', data);
    return response.data;
  }

  async updateInstanceSpell(spellId: string, data: Partial<SpellInput>): Promise<SpellTemplate> {
    const response = await this.client.put(`/api/spells/${spellId}`, data);
    return response.data;
  }

  async deleteInstanceSpell(spellId: string): Promise<void> {
    await this.client.delete(`/api/spells/${spellId}`);
  }

  /** Read a Markdown file's spells and, unless a dry run, store them under the tag, with the book's edition. Administrators only. */
  async importSpellMarkdown(body: BookImportBody): Promise<SpellImportReport> {
    const response = await this.client.post('/api/spells/import-markdown', body);
    return response.data;
  }

  /** Read a Markdown file's items and, unless a dry run, store them under the tag. Administrators only. */
  async importItemMarkdown(body: BookImportBody): Promise<BookImportReport> {
    const response = await this.client.post('/api/items/import-markdown', body);
    return response.data;
  }

  /** Read a Markdown file's species, backgrounds or feats and, unless a dry run, store them under the tag. Administrators only. */
  async importOptionMarkdown(kind: 'species' | 'backgrounds' | 'feats', body: BookImportBody): Promise<BookImportReport> {
    const response = await (kind === 'species' ? this.client.post('/api/character-options/species/import-markdown', body)
      : kind === 'backgrounds' ? this.client.post('/api/character-options/backgrounds/import-markdown', body)
      : this.client.post('/api/character-options/feats/import-markdown', body));
    return response.data;
  }

  /** Every library source, whether this campaign lists it, and whether that is the default for the editions. Any member. */
  async getCampaignSources(campaignId: string): Promise<CampaignLibrarySources> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/sources`);
    return response.data;
  }

  /** The GM allows or turns off a source in the campaign; a 2024 source cannot be allowed in a 2014 campaign. */
  async setCampaignSource(campaignId: string, tag: string, allowed: boolean): Promise<{ tag: string; edition: LibraryEdition; allowed: boolean; isDefault: boolean }> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/sources/${encodeURIComponent(tag)}`, { allowed });
    return response.data;
  }

  /** GM: roll on one of the campaign's random tables. Told to nobody else, or with `share` its texts go to the chat. */
  async rollCampaignTable(campaignId: string, tableId: string, share = false, targets: CreatureRef[] = [], requestId?: string): Promise<TableRoll> {
    const response = await this.client.post<TableRoll>(`/api/campaigns/${campaignId}/tables/${tableId}/roll`, { ...(share && { share }), ...(targets.length > 0 && { targets }), ...(requestId && { requestId }) });
    return response.data;
  }

  /** The library's tables of the sources the campaign lists, without their rows. The DM only, as all of these. */
  async listLibraryTables(campaignId: string): Promise<LibraryTableHead[]> {
    const response = await this.client.get<{ tables: LibraryTableHead[] }>(`/api/campaigns/${campaignId}/library-tables`);
    return response.data.tables;
  }

  async getLibraryTable(campaignId: string, { source, key }: TableRef): Promise<LibraryTable> {
    const response = await this.client.get<{ table: LibraryTable }>(`/api/campaigns/${campaignId}/library-tables/${encodeURIComponent(source)}/${encodeURIComponent(key)}`);
    return response.data.table;
  }

  async rollLibraryTable(campaignId: string, { source, key }: TableRef, share = false, targets: CreatureRef[] = [], requestId?: string): Promise<TableRoll> {
    const response = await this.client.post<TableRoll>(`/api/campaigns/${campaignId}/library-tables/${encodeURIComponent(source)}/${encodeURIComponent(key)}/roll`, { ...(share && { share }), ...(targets.length > 0 && { targets }), ...(requestId && { requestId }) });
    return response.data;
  }

  /** A campaign table of its own with the library table's rows. */
  async copyLibraryTable(campaignId: string, { source, key }: TableRef): Promise<CampaignTable> {
    const response = await this.client.post<{ table: CampaignTable }>(`/api/campaigns/${campaignId}/library-tables/${encodeURIComponent(source)}/${encodeURIComponent(key)}/copy`);
    return response.data.table;
  }

  /** `table` is a file's, which the server checks. */
  async createCampaignTable(campaignId: string, table: object): Promise<CampaignTable> {
    const response = await this.client.post<{ table: CampaignTable }>(`/api/campaigns/${campaignId}/tables`, table);
    return response.data.table;
  }

  async updateCampaignTable(campaignId: string, tableId: string, table: object): Promise<CampaignTable> {
    const response = await this.client.patch<{ table: CampaignTable }>(`/api/campaigns/${campaignId}/tables/${tableId}`, table);
    return response.data.table;
  }

  async deleteCampaignTable(campaignId: string, tableId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/tables/${tableId}`);
  }

  /** What a table's result does, put on creatures: once for a `requestId`. The DM only. */
  async applyTableResult(campaignId: string, request: ApplyResultRequest): Promise<AppliedTo[]> {
    const response = await this.client.post<{ applied: AppliedTo[] }>(`/api/campaigns/${campaignId}/tables/apply`, request);
    return response.data.applied;
  }

  /** Coins and items to several characters: every sheet or none. The same `requestId` again gives nothing more. */
  async giveLoot(campaignId: string, request: GiveLootRequest): Promise<{ characterIds: string[] }> {
    const response = await this.client.post<{ characterIds: string[] }>(`/api/campaigns/${campaignId}/loot/give`, request);
    return response.data;
  }

  /** A hoard for a challenge rating ("1/4", 7), given to nobody yet. The DM only. */
  async rollHoard(campaignId: string, challengeRating: string | number): Promise<Hoard> {
    const response = await this.client.post<Hoard>(`/api/campaigns/${campaignId}/loot/hoard`, { challengeRating });
    return response.data;
  }

  /** Weather by climate and season for a scene, which `updateMap` then keeps. The DM only. */
  async rollWeather(campaignId: string, mapId: string, request: WeatherRollRequest): Promise<RolledWeather> {
    const response = await this.client.post<RolledWeather>(`/api/campaigns/${campaignId}/maps/${mapId}/weather/roll`, request);
    return response.data;
  }

  /** The days between adventures worked out: nothing is written. The DM only, in a 5E campaign. */
  async previewDowntime(campaignId: string, request: DowntimeRequest): Promise<DowntimePreview> {
    const response = await this.client.post<DowntimePreview>(`/api/campaigns/${campaignId}/downtime/preview`, request);
    return response.data;
  }

  /** The days taken from the purses. The same `downtimeId` again takes nothing twice. */
  async applyDowntime(campaignId: string, request: DowntimeApplyRequest): Promise<DowntimeApplied> {
    const response = await this.client.post<DowntimeApplied>(`/api/campaigns/${campaignId}/downtime/apply`, request);
    return response.data;
  }

  /** A day of travel worked out: nothing is rolled or written. The DM only, in a 5E campaign, as the two after it. */
  async previewTravel(campaignId: string, request: TravelRequest): Promise<TravelPreview> {
    const response = await this.client.post<TravelPreview>(`/api/campaigns/${campaignId}/travel/preview`, request);
    return response.data;
  }

  /** The party and what it has met put into a scene, which the DM then opens alone. */
  async openTravelScene(campaignId: string, mapId: string, request: TravelSceneRequest): Promise<{ map: CampaignMap }> {
    const response = await this.client.post<{ map: CampaignMap }>(`/api/campaigns/${campaignId}/maps/${mapId}/travel/scene`, request);
    return response.data;
  }

  /** What broke the long rest put beside the party on the table's map, hidden, and the fight it leads to. */
  async fightOfTheNight(campaignId: string, mapId: string): Promise<NightFight> {
    const response = await this.client.post<NightFight>(`/api/campaigns/${campaignId}/maps/${mapId}/travel/night`);
    return response.data;
  }

  /** The last walk taken back, all of it or none. */
  async takeBackTravel(campaignId: string, mapId: string): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/maps/${mapId}/travel/undo`);
  }

  /** The party walks its route on a travel map: the same day, as far as the route, the hours or an encounter lets it. */
  async travelOnMap(campaignId: string, mapId: string, request: MapTravelRequest): Promise<TravelApplied> {
    const response = await this.client.post<TravelApplied>(`/api/campaigns/${campaignId}/maps/${mapId}/travel`, request);
    return response.data;
  }

  /** The day rolled, and written where the campaign's effects are automatic. The same `dayId` again rolls and writes nothing new. */
  async applyTravel(campaignId: string, request: TravelApplyRequest): Promise<TravelApplied> {
    const response = await this.client.post<TravelApplied>(`/api/campaigns/${campaignId}/travel/apply`, request);
    return response.data;
  }

  /** The numbers of a day written on the sheets. */
  async confirmTravel(campaignId: string, request: TravelConfirmRequest): Promise<TravelConfirmed> {
    const response = await this.client.post<TravelConfirmed>(`/api/campaigns/${campaignId}/travel/confirm`, request);
    return response.data;
  }

  /** GM: what is kept about a character's unidentified and cursed items. Never asked for by a player's page. */
  async listItemSecrets(campaignId: string, characterId: string): Promise<ItemSecretEntry[]> {
    const response = await this.client.get<{ secrets: ItemSecretEntry[] }>(`/api/campaigns/${campaignId}/characters/${characterId}/item-secrets`);
    return response.data.secrets;
  }

  /** GM: the true item onto the sheet; the sheet comes again as `character.updated`. */
  async identifyItem(campaignId: string, characterId: string, secretId: string, data: IdentifyRequest): Promise<IdentifyResult> {
    const response = await this.client.post<IdentifyResult>(`/api/campaigns/${campaignId}/characters/${characterId}/item-secrets/${secretId}/identify`, data);
    return response.data;
  }

  /** GM: forget what an item truly is; its row stays as the player knows it. */
  async forgetItemSecret(campaignId: string, characterId: string, secretId: string): Promise<void> {
    await this.client.delete(`/api/campaigns/${campaignId}/characters/${characterId}/item-secrets/${secretId}`);
  }

  /** GM: set or change an item's curse. */
  async setItemCurse(campaignId: string, characterId: string, ref: CurseRef, curse: ItemCurse): Promise<void> {
    await this.client.put(`/api/campaigns/${campaignId}/characters/${characterId}/item-curses`, { ...ref, curse });
  }

  /** GM: take an item's curse away for good. */
  async removeItemCurse(campaignId: string, characterId: string, ref: CurseRef): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/characters/${characterId}/item-curses/remove`, ref);
  }

  /** GM: the row shows its curse from now on. */
  async revealItemCurse(campaignId: string, characterId: string, secretId: string, row: RowRef): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/characters/${characterId}/item-curses/reveal`, { secretId, ...row });
  }

  /** GM: what is kept of a character's sentient items and artifacts (services/itemLore.ts on the server). */
  async getItemLore(campaignId: string, characterId: string): Promise<ItemLoreEntry[]> {
    const response = await this.client.get<{ lore?: ItemLoreEntry[] }>(`/api/campaigns/${campaignId}/characters/${characterId}/item-secrets`);
    return response.data.lore ?? [];
  }

  /** GM: keep, change or take away an item's mind, or an artifact's properties. */
  async setItemLore(campaignId: string, characterId: string, request: LoreRequest): Promise<void> {
    await this.client.put(`/api/campaigns/${campaignId}/characters/${characterId}/item-lore`, request);
  }

  /** GM: what the row shows of it from now on, and no more. */
  async showItemLore(campaignId: string, characterId: string, request: ShowLoreRequest): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/characters/${characterId}/item-lore/show`, request);
  }

  /** GM: a thwarted item against its owner. */
  async contestItemMind(campaignId: string, characterId: string, request: MindContestRequest): Promise<MindContestResult> {
    return (await this.client.post<MindContestResult>(`/api/campaigns/${campaignId}/characters/${characterId}/item-lore/contest`, request)).data;
  }

  /** GM: the item tries to take control of its owner, or the owner saves again. */
  async controlItemOwner(campaignId: string, characterId: string, request: MindControlRequest): Promise<MindControlResult> {
    return (await this.client.post<MindControlResult>(`/api/campaigns/${campaignId}/characters/${characterId}/item-lore/control`, request)).data;
  }

  /** GM: Remove Curse on a row that shows one: the attunement ends, the curse stays with the item. */
  async liftItemCurse(campaignId: string, characterId: string, row: RowRef): Promise<void> {
    await this.client.post(`/api/campaigns/${campaignId}/characters/${characterId}/item-curses/lift`, row);
  }

  /** Every library source with its counts, and the names two sources share. Administrators only. */
  async getAdminLibrary(): Promise<AdminLibrary> {
    const response = await this.client.get('/api/admin/library');
    return response.data;
  }

  /** The book every list shows for a name. Administrators only. */
  async setAdminShownVersion(data: ShownVersionBody): Promise<void> {
    await this.client.put('/api/admin/library/versions', data);
  }

  /** Entries of the server's library by name; without a search those marked DM only, or open, on their own. Administrators only. */
  async listAdminLibraryEntries(search: string): Promise<{ entries: AdminLibraryEntry[]; more: boolean }> {
    const response = await this.client.get('/api/admin/library/entries', { params: search ? { search } : {} });
    return response.data;
  }

  /** Keeps one entry from players, or lets them see it. Administrators only. */
  async setLibraryEntryDmOnly(kind: AdminLibraryEntry['kind'], id: string, dmOnly: boolean): Promise<AdminLibraryEntry> {
    const response = await this.client.put(`/api/admin/library/entries/${kind}/${id}`, { dmOnly });
    return response.data;
  }

  /** A source's display title (null clears it), edition and whether it is DM only. Administrators only. */
  async updateAdminLibrarySource(tag: string, data: { name?: string | null; edition?: LibraryEdition; dmOnly?: boolean }): Promise<Omit<LibrarySource, 'counts'>> {
    const response = await this.client.patch(`/api/admin/library/${encodeURIComponent(tag)}`, data);
    return response.data;
  }

  /** Deletes a book and every server row it brought; the SRD and homebrew answer 400. Administrators only. */
  async deleteAdminLibrarySource(tag: string): Promise<{ tag: string; deleted: LibrarySourceCounts }> {
    const response = await this.client.delete(`/api/admin/library/${encodeURIComponent(tag)}`);
    return response.data;
  }

  /** The table encounters are rated by, null without one. Administrators only. */
  async getEncounterTable(): Promise<StoredEncounterTable> {
    const response = await this.client.get('/api/admin/encounter-table');
    return response.data;
  }

  /** Stores the encounter table in place of the one there. Administrators only. */
  async putEncounterTable(table: unknown): Promise<StoredEncounterTable> {
    const response = await this.client.put('/api/admin/encounter-table', table);
    return response.data;
  }

  /** Deletes the encounter table. Administrators only. */
  async deleteEncounterTable(): Promise<void> {
    await this.client.delete('/api/admin/encounter-table');
  }

  /** All roll tables of one book, in place of those stored; a dry run answers the same counts. Administrators only. */
  async putLibraryTables(body: object): Promise<LibraryTablesReport> {
    const response = await this.client.put('/api/admin/library-tables', body);
    return response.data;
  }

  /** The instance's feature mappings with their sources and dates. Administrators only. */
  async listAdminFeatureMappings(): Promise<AdminFeatureMapping[]> {
    const response = await this.client.get<{ mappings: AdminFeatureMapping[] }>('/api/admin/feature-mappings');
    return response.data.mappings;
  }

  /** Writes one feature mapping, or deletes it with `mapping` null. Administrators only. */
  async putFeatureMapping(mapping: FeatureMappingInput): Promise<{ warnings?: string[] }> {
    const response = await this.client.put('/api/admin/feature-mappings', mapping);
    return response.data;
  }

  /** The DM's house rules. The DM only. */
  async getEventPrompts(campaignId: string): Promise<EventPrompt[]> {
    const response = await this.client.get<{ prompts: EventPrompt[] }>(`/api/campaigns/${campaignId}/event-prompts`);
    return response.data.prompts;
  }

  /** Stores the whole list, and answers it as stored. The DM only. */
  async putEventPrompts(campaignId: string, prompts: EventPromptInput[]): Promise<EventPrompt[]> {
    const response = await this.client.put<{ prompts: EventPrompt[] }>(`/api/campaigns/${campaignId}/event-prompts`, { prompts });
    return response.data.prompts;
  }

  /** What creature tokens are worth, and each named character's part. Writes nothing. The DM only. */
  async previewXp(campaignId: string, tokenIds: string[], characterIds: string[]): Promise<XpPreview> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/xp/preview`, { tokenIds, characterIds });
    return response.data;
  }

  /** Adds experience points to character sheets, once a `requestId`. The DM only. */
  async awardXp(campaignId: string, award: XpAwardRequest): Promise<XpAwarded> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/xp/award`, award);
    return response.data;
  }

  /** How hard these creatures are for the campaign's characters, by the administrator's encounter budget. The DM only. */
  async rateEncounter(campaignId: string, tokenIds: string[]): Promise<EncounterRating | null> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/encounter/rate`, { tokens: tokenIds.map((tokenId) => ({ tokenId })) });
    // 204 while no encounter table is stored.
    return response.data || null;
  }

  /** The campaign's random tables, oldest first. The DM only. */
  async listCampaignTables(campaignId: string): Promise<CampaignTable[]> {
    const response = await this.client.get<{ tables: CampaignTable[] }>(`/api/campaigns/${campaignId}/tables`);
    return response.data.tables;
  }

  async deleteImportedSpells(sourceTag: string): Promise<{ sourceTag: string; deleted: number }> {
    const response = await this.client.delete(`/api/spells/imported/${encodeURIComponent(sourceTag)}`);
    return response.data;
  }

  async getSpellSeedStatus(): Promise<SpellSeedStatus> {
    const response = await this.client.get('/api/spells/seed/status');
    return response.data;
  }

  async seedSrdSpells(): Promise<{ message: string; fetched: number; created: number; updated: number; rejected: number }> {
    const response = await this.client.post('/api/spells/seed');
    return response.data;
  }

  /** `canSeed`: whether the caller may run the SRD import, which only an administrator may. */
  async getItemSeedStatus(): Promise<{ srdCount: number; seedInProgress: boolean; canSeed: boolean }> {
    const response = await this.client.get('/api/items/seed/status');
    return response.data;
  }

  async seedSrdItems(): Promise<{ message: string; fetched: number; created: number; updated: number; unchanged: number; rejected: number; skipped: number }> {
    const response = await this.client.post('/api/items/seed');
    return response.data;
  }

  /** A campaign's class library: numbers and feature names, no texts (backend routes/campaignClasses.ts). */
  async listCampaignClasses(campaignId: string | null, all = false): Promise<{ classes: ClassListRow[]; subclasses: SubclassListRow[] }> {
    const params = all ? { params: { all: 1 } } : undefined;
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/classes`, params) : this.client.get(`/api/classes`, params));
    return response.data;
  }

  /** One class with its subclasses and the texts this reader may read. */
  async getCampaignClass(campaignId: string | null, classId: string): Promise<ClassDetail> {
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/classes/${classId}`) : this.client.get(`/api/classes/${classId}`));
    return response.data;
  }

  /**
   * A campaign's species, backgrounds and feats, with the texts this reader may read (Mistwarden, character builder).
   * With `all`, a name that is both an SRD row and a book's keeps both (the Options tab's Source filter); with 'numbers' every
   * book's species and backgrounds without texts, a switched-off one's marked `unlisted` (utils/sheetDefaults.ts).
   */
  async listCampaignCharacterOptions(campaignId: string | null, all: boolean | 'numbers' = false): Promise<CharacterOptions> {
    const params = all ? { params: { [all === 'numbers' ? 'numbers' : 'all']: 1 } } : undefined;
    const response = await (campaignId ? this.client.get(`/api/campaigns/${campaignId}/character-options`, params) : this.client.get(`/api/character-options`, params));
    return response.data;
  }

  /** A class's symbol key (CLASS_ICON_KEYS); null leaves its name's own. Administrators only. */
  async setClassIcon(classId: string, icon: string | null): Promise<{ id: string; icon: string | null }> {
    const response = await this.client.patch(`/api/classes/${classId}/icon`, { icon });
    return response.data;
  }

  /** A species' or feat's symbol key (utils/optionIcons); null leaves the automatic one. Administrators only. */
  async setOptionIcon(kind: 'species' | 'feat', id: string, icon: string | null): Promise<{ id: string; icon: string | null }> {
    // Two literal addresses, so that scripts/spec-coverage.py finds both.
    const response = kind === 'feat'
      ? await this.client.patch(`/api/character-options/feats/${id}/icon`, { icon })
      : await this.client.patch(`/api/character-options/species/${id}/icon`, { icon });
    return response.data;
  }

  async getClassSeedStatus(): Promise<{ srdClasses: number; srdSubclasses: number; seedInProgress: boolean; canSeed: boolean }> {
    const response = await this.client.get('/api/classes/seed/status');
    return response.data;
  }

  async seedSrdClasses(): Promise<{ message: string; fetched: number; created: number; updated: number; unchanged: number; rejected: number }> {
    const response = await this.client.post('/api/classes/seed');
    return response.data;
  }

  async duplicateCreature(campaignId: string, creatureId: string): Promise<CreatureTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/creatures/${creatureId}/duplicate`);
    return withKnownCreatureChoices(response.data);
  }

  async listCreatureFavorites(campaignId: string): Promise<{ favoriteIds: string[]; creatures: CreatureTemplate[] }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/creatures/favorites/list`);
    return { ...response.data, creatures: response.data.creatures.map(withKnownCreatureChoices) };
  }

  async toggleCreatureFavorite(campaignId: string, creatureId: string): Promise<{ favorited: boolean }> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/creatures/${creatureId}/favorite`);
    return response.data;
  }

  // ============================================
  // Token Templates
  // ============================================

  async listTokenTemplates(
    campaignId: string,
    params?: { search?: string; type?: string; limit?: number; offset?: number }
  ): Promise<{ templates: TokenTemplate[]; total: number; limit: number; offset: number }> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/token-templates`, { params });
    return { ...response.data, templates: response.data.templates.map(withKnownTemplateChoices) };
  }

  async getTokenTemplate(campaignId: string, id: string): Promise<TokenTemplate> {
    const response = await this.client.get(`/api/campaigns/${campaignId}/token-templates/${id}`);
    return withKnownTemplateChoices(response.data);
  }

  async createTokenTemplate(campaignId: string, data: Partial<TokenTemplate>): Promise<TokenTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/token-templates`, data);
    return response.data;
  }

  async updateTokenTemplate(campaignId: string, id: string, data: Partial<TokenTemplate>): Promise<TokenTemplate> {
    const response = await this.client.put(`/api/campaigns/${campaignId}/token-templates/${id}`, data);
    return withKnownTemplateChoices(response.data);
  }

  async deleteTokenTemplate(campaignId: string, id: string): Promise<{ message: string }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/token-templates/${id}`);
    return response.data;
  }

  async saveTokenAsTemplate(campaignId: string, tokenData: Partial<TokenTemplate>): Promise<TokenTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/token-templates/from-token`, tokenData);
    return response.data;
  }

  async copyTokenTemplateToCampaign(campaignId: string, templateId: string, targetCampaignId: string): Promise<TokenTemplate> {
    const response = await this.client.post(`/api/campaigns/${campaignId}/token-templates/${templateId}/copy-to/${targetCampaignId}`);
    return withKnownTemplateChoices(response.data);
  }

  // ============================================
  // Campaign Export/Import
  // ============================================

  /**
   * Download a campaign's export archive to a file.
   *
   * An archive can be hundreds of megabytes and takes as long to arrive as
   * the connection needs, so it is not fetched through the shared client,
   * whose thirty-second limit covers the whole download and which would hold
   * all of it in the page. Where the browser lets a page write to a file the
   * user picks (Chrome and Edge on a computer), the archive streams there as
   * it arrives. Elsewhere it is handed to the browser's own download once it
   * has arrived; those browsers keep a large download on disk, not in the
   * page.
   *
   * The save dialog opens only once the server has agreed to the export, so
   * a refusal never leaves an empty file behind. Rejects like any other
   * request when the server refuses, with its message readable by
   * `apiErrorMessage`.
   */
  async downloadCampaignExport(
    campaignId: string,
    params: { includeAudio: boolean; includeNotes: boolean },
    fileName: string
  ): Promise<'saved' | 'cancelled'> {
    const response = await fetch(
      `${API_BASE_URL}/api/campaigns/${encodeURIComponent(campaignId)}/export?includeAudio=${params.includeAudio}&includeNotes=${params.includeNotes}`,
      { credentials: 'include' }
    );
    if (!response.ok) throw await refusalFrom(response);

    const pick = (window as SaveFilePickerWindow).showSaveFilePicker;
    if (pick && response.body) {
      let target: FileSystemFileHandle | null = null;
      try {
        target = await pick({
          suggestedName: fileName,
          types: [{ description: 'Mistwarden campaign archive', accept: { 'application/zip': ['.mistwarden'] } }],
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          await response.body.cancel();
          return 'cancelled';
        }
        // The browser would not open the dialog here, usually because the
        // click that asked for it was too long ago. Its download still works.
      }
      if (target) {
        await response.body.pipeTo(await target.createWritable());
        return 'saved';
      }
    }

    saveBlob(fileName, await response.blob());
    return 'saved';
  }

  // Both send the whole archive, up to 500 MB, which takes minutes on a slow
  // connection. A limit of the page's own would count that upload and give up
  // while the server carried on, so there is none: the bundled nginx still
  // ends a request whose server goes silent for five minutes.
  async previewCampaignImport(formData: FormData): Promise<CampaignImportPreview> {
    const response = await this.client.post('/api/campaigns/import/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
    });
    return response.data.preview;
  }

  async importCampaign(formData: FormData): Promise<CampaignImportResult> {
    const response = await this.client.post('/api/campaigns/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
    });
    return response.data;
  }

  // ============================================
  // Messages
  // ============================================

  /**
   * Remove the legacy "X has joined / has left" system messages from a
   * campaign's chat. GM only. These are no longer written; this clears what
   * earlier versions left behind.
   */
  async clearJoinLeaveMessages(campaignId: string): Promise<{ message: string; deleted: number }> {
    const response = await this.client.delete(`/api/campaigns/${campaignId}/messages/join-leave`);
    return response.data;
  }

  /**
   * Roll history for a campaign, newest first. The server decides what the
   * caller may see — a player never receives someone else's secret rolls — so
   * the response can be rendered as-is.
   */
  async getDiceRolls(
    campaignId: string,
    params?: { limit?: number; offset?: number }
  ): Promise<{ rolls: DiceRolledEvent[] }> {
    const response = await this.client.get<{ rolls: DiceRolledEvent[] }>(
      `/api/campaigns/${campaignId}/dice-rolls`,
      { params }
    );
    return response.data;
  }

  /** The campaign's log, newest first: rolls, combat events with their rolls, and messages, as this member is sent them. */
  async getCampaignLog(campaignId: string, params?: { limit?: number; cursor?: string }): Promise<CampaignLogPage> {
    const response = await this.client.get<CampaignLogPage>(`/api/campaigns/${campaignId}/log`, { params });
    return response.data;
  }
}

/** The File System Access save dialog, where the browser has one. */
interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
}

/**
 * A refused fetch, shaped as an axios error is, so `apiErrorMessage` and
 * `apiErrorStatus` read it the same way. A sign-in that has run out is
 * handled as the shared client handles it.
 */
async function refusalFrom(response: Response): Promise<Error> {
  let data: unknown = null;
  try {
    data = JSON.parse(await response.text());
  } catch {
    // Not JSON: a proxy's error page, which says nothing worth showing.
  }
  if (response.status === 401) {
    handleUnauthorized(window.location.pathname, () => {
      window.location.href = '/auth/login';
    });
  }
  return Object.assign(new Error(`Request failed with status code ${response.status}`), {
    response: { status: response.status, data },
  });
}

// Export singleton instance
/** The bundled nginx's proxy_read_timeout for the backup routes (nginx/locations.conf). */
const LONG_ADMIN_REQUEST_MS = 600_000;

export const api = new ApiClient();
export default api;
