// Added for Mistwarden on 2026-12-25: the Users tab of the Admin page, out of pages/AdminPage.
/** The accounts: who waits for approval, everyone else, and what an administrator does with one. */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronDown, Clock, Copy, Check, KeyRound, Loader2, Mail, Send, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { adminService } from '@/services/admin.service';
import { api } from '@/services/api';
import { PlatformRole, type User, type AdminListedUser, type AdminServerConfig, type DeletionBlocker } from '@/types';
import { apiErrorMessage, apiDeletionBlockers } from '@/utils/errors';
import { copyText } from '@/utils/clipboard';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import Modal, { DIALOG_ACTIONS, ModalLead } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { FieldLabel, Tag } from '@/components/ui/SettingsBlocks';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { Avatar } from '@/components/common/Avatar';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RowMore, SearchBox, useRowMenu } from '@/components/campaign/panelList';
import type { MenuItem } from '@/components/ui/menu';
import { RoleChangeDialog, SignInLockDialog } from './AdminDialogs';
import DeletionBlockers from './DeletionBlockers';
import { HeadRefresh, LoadingRows, MORE_SLOT, daysAgo, facts, formatLockTime, shortDay } from './adminShared';

interface UsersTabProps {
  active: boolean;
  headSlot: HTMLElement | null;
  /** The signed-in administrator, whose own row offers no action. */
  userId: string | undefined;
  serverConfig: AdminServerConfig | null;
  onOpenAssets: () => void;
}

export default function UsersTab({ active, headSlot, userId, serverConfig, onOpenAssets }: UsersTabProps) {
  const { showToast } = useToast();
  // ---- Users ----
  const [users, setUsers] = useState<AdminListedUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebounce(userSearch, 250);

  // Delete flow
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteError, setDeleteError] = useState('');
  // Campaigns the user runs, which the server says must be handed over or deleted first.
  const [deleteBlockers, setDeleteBlockers] = useState<DeletionBlocker[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);

  // Reset password flow
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [isSendingResetLink, setIsSendingResetLink] = useState(false);
  const [resetLinkSent, setResetLinkSent] = useState(false);
  const [resetLinkError, setResetLinkError] = useState('');
  const [copied, setCopied] = useState(false);

  // Role change
  const [roleChangingId, setRoleChangingId] = useState<string | null>(null);
  // The user whose role chip was clicked, until the change is confirmed or cancelled.
  const [roleChangeTarget, setRoleChangeTarget] = useState<User | null>(null);

  // Create user modal
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createUserForm, setCreateUserForm] = useState({ email: '', displayName: '', platformRole: 'USER' });
  const [creatingUser, setCreatingUser] = useState(false);
  const [createUserError, setCreateUserError] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserPasswordCopied, setNewUserPasswordCopied] = useState(false);
  // 'create' generates a temporary password; 'invite' emails a set-password link
  const [createUserMode, setCreateUserMode] = useState<'create' | 'invite'>('create');
  // Success message shown after an invite or an emailed create
  const [createUserSuccess, setCreateUserSuccess] = useState('');
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
  const [resendInviteResult, setResendInviteResult] = useState<{ id: string; message: string } | null>(null);

  // MFA reset per-row (inline confirm)
  const [resetMfaConfirmId, setResetMfaConfirmId] = useState<string | null>(null);
  const [isResettingMfa, setIsResettingMfa] = useState(false);
  const [resetMfaError, setResetMfaError] = useState('');

  // User approval
  const [approvingUserId, setApprovingUserId] = useState<string | null>(null);

  // Clearing a sign-in lock, after the confirmation
  const [lockToClear, setLockToClear] = useState<AdminListedUser | null>(null);
  const [clearingLock, setClearingLock] = useState(false);

  const [togglingGlobalAssets, setTogglingGlobalAssets] = useState<string | null>(null);
  const [togglingTemplateEditor, setTogglingTemplateEditor] = useState<string | null>(null);

  // ---- Delete user — asset warning ----
  const [deletingUserAssetCount, setDeletingUserAssetCount] = useState<number>(0);
  const [loadingDeleteWarning, setLoadingDeleteWarning] = useState<string | null>(null);


  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError('');
    try {
      setUsers(await adminService.getUsers());
    } catch (err: unknown) {
      setUsersError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active && users.length === 0 && !usersLoading) loadUsers();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loads what the tab needs as it is opened, not as its data arrives
  }, [active]);

  const handleToggleTemplateEditor = async (u: User) => {
    setTogglingTemplateEditor(u.id);
    const next = !u.templateEditor;
    // Optimistic update
    setUsers(prev => prev.map(x => x.id === u.id ? { ...x, templateEditor: next } : x));
    try {
      const updated = await adminService.updateUser(u.id, { templateEditor: next });
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, ...updated } : x));
      showToast(`Template editing ${next ? 'enabled' : 'disabled'} for ${u.displayName}`, 'success');
    } catch (err: unknown) {
      // Revert on error
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, templateEditor: !next } : x));
      const e = err as { response?: { data?: { message?: string } } };
      showToast(apiErrorMessage(e) ?? 'Failed to update permission.', 'error');
    } finally {
      setTogglingTemplateEditor(null);
    }
  };

  const handleToggleGlobalAssets = async (u: User) => {
    setTogglingGlobalAssets(u.id);
    const next = !u.globalAssetManager;
    // Optimistic update
    setUsers(prev => prev.map(x => x.id === u.id ? { ...x, globalAssetManager: next } : x));
    try {
      const updated = await adminService.updateUser(u.id, { globalAssetManager: next });
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, ...updated } : x));
      showToast(`Global Assets ${next ? 'enabled' : 'disabled'} for ${u.displayName}`, 'success');
    } catch (err: unknown) {
      // Revert on error
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, globalAssetManager: !next } : x));
      const e = err as { response?: { data?: { message?: string } } };
      showToast(apiErrorMessage(e) ?? 'Failed to update permission.', 'error');
    } finally {
      setTogglingGlobalAssets(null);
    }
  };

  const handleRoleChange = async (u: User) => {
    setRoleChangeTarget(null);
    setRoleChangingId(u.id);
    try {
      const newRole = u.platformRole === PlatformRole.ADMIN
        ? PlatformRole.USER
        : PlatformRole.ADMIN;
      const updated = await adminService.updateUser(u.id, { platformRole: newRole });
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, ...updated } : x));
      showToast(`Role updated to ${newRole}`, 'success');
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      showToast(apiErrorMessage(e) ?? 'Failed to change role.', 'error');
    } finally {
      setRoleChangingId(null);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    setIsResetting(true);
    setResetError('');
    try {
      const pwd = await adminService.resetUserPassword(resetTarget.id);
      setTempPassword(pwd);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setResetError(apiErrorMessage(e) ?? 'Failed to reset password.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleSendPasswordResetLink = async () => {
    if (!resetTarget) return;
    setIsSendingResetLink(true);
    setResetLinkError('');
    try {
      await adminService.sendPasswordResetLink(resetTarget.id);
      setResetLinkSent(true);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setResetLinkError(apiErrorMessage(e) ?? 'Failed to send reset link.');
    } finally {
      setIsSendingResetLink(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    setIsDeleting(true);
    setDeleteError('');
    try {
      const deletedName = deletingUser.displayName;
      await adminService.deleteUser(deletingUser.id);
      setUsers(prev => prev.filter(u => u.id !== deletingUser.id));
      setDeletingUser(null);
      setDeleteEmail('');
      showToast(`User "${deletedName}" deleted`, 'success');
    } catch (err: unknown) {
      setDeleteError(apiErrorMessage(err) ?? 'Failed to delete user.');
      setDeleteBlockers(apiDeletionBlockers(err) ?? []);
    } finally {
      setIsDeleting(false);
    }
  };

  const clearDeleteBlocker = (campaignId: string) => {
    const left = deleteBlockers.filter((c) => c.id !== campaignId);
    setDeleteBlockers(left);
    if (left.length === 0) setDeleteError('');
  };

  // copyText also works over plain HTTP, where navigator.clipboard is missing.
  const handleCopyToClipboard = async (text: string, setCopiedFn: (v: boolean) => void) => {
    if (await copyText(text)) {
      setCopiedFn(true);
      setTimeout(() => setCopiedFn(false), 2000);
    } else {
      showToast('Could not copy the password. Select it and copy it yourself.', 'warning');
    }
  };

  const closeResetModal = () => {
    setResetTarget(null);
    setTempPassword('');
    setResetError('');
    setCopied(false);
    setResetLinkSent(false);
    setResetLinkError('');
  };

  const closeDeleteModal = () => {
    setDeletingUser(null);
    setDeleteEmail('');
    setDeleteError('');
    setDeleteBlockers([]);
    setDeletingUserAssetCount(0);
  };

  const openDeleteModal = async (u: User) => {
    closeResetModal();
    setResetMfaConfirmId(null);
    setDeleteEmail('');
    setDeleteError('');
    setDeletingUserAssetCount(0);
    setLoadingDeleteWarning(u.id);
    try {
      // A list with no type leaves documents out, so they are counted apart.
      const [files, documents] = await Promise.all([
        api.listAssets({ uploadedBy: u.id, scope: 'USER', limit: 1 }),
        api.listAssets({ uploadedBy: u.id, scope: 'USER', type: 'DOCUMENT', limit: 1 }),
      ]);
      setDeletingUserAssetCount(files.pagination.total + documents.pagination.total);
    } catch {
      // non-fatal — just proceed without warning
    } finally {
      setLoadingDeleteWarning(null);
    }
    setDeletingUser(u);
  };

  const handleCreateUser = async () => {
    setCreatingUser(true);
    setCreateUserError('');
    try {
      const payload = {
        email: createUserForm.email.trim(),
        displayName: createUserForm.displayName.trim() || undefined,
        platformRole: createUserForm.platformRole,
      };

      if (createUserMode === 'invite') {
        const { user: newUser, expiresInDays } = await adminService.inviteUser(payload);
        setCreateUserSuccess(
          `Invitation sent to ${newUser.email}. The link expires in ${expiresInDays} days.`
        );
        setUsers(prev => [newUser, ...prev]);
      } else {
        const { user: newUser, emailSent, temporaryPassword } = await adminService.createUser(payload);
        if (emailSent) {
          // The user has their password by email; the admin doesn't need it
          setCreateUserSuccess(`User created. Sign-in details were emailed to ${newUser.email}.`);
        } else {
          setNewUserPassword(temporaryPassword ?? '');
        }
        setUsers(prev => [newUser, ...prev]);
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setCreateUserError(
        apiErrorMessage(e) ??
          (createUserMode === 'invite' ? 'Failed to send invitation.' : 'Failed to create user.')
      );
    } finally {
      setCreatingUser(false);
    }
  };

  const handleResendInvite = async (userId: string) => {
    setResendingInviteId(userId);
    setResendInviteResult(null);
    try {
      const { message } = await adminService.resendInvite(userId);
      setResendInviteResult({ id: userId, message });
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setResendInviteResult({
        id: userId,
        message: apiErrorMessage(e) ?? 'Failed to resend invitation.',
      });
    } finally {
      setResendingInviteId(null);
    }
  };

  const closeCreateUserModal = () => {
    setCreateUserOpen(false);
    setCreateUserForm({ email: '', displayName: '', platformRole: 'USER' });
    setCreateUserError('');
    setNewUserPassword('');
    setNewUserPasswordCopied(false);
    setCreateUserSuccess('');
  };

  const handleResetMfa = async (userId: string) => {
    setIsResettingMfa(true);
    setResetMfaError('');
    try {
      await adminService.resetMfa(userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, mfaEnabled: false } : u));
      setResetMfaConfirmId(null);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setResetMfaError(apiErrorMessage(e) ?? 'Failed to reset MFA.');
    } finally {
      setIsResettingMfa(false);
    }
  };

  const handleClearSignInLock = async (target: AdminListedUser) => {
    setClearingLock(true);
    try {
      await adminService.clearSignInLock(target.id);
      setUsers(prev => prev.map(u => u.id === target.id ? { ...u, signInLockedUntil: null } : u));
      showToast(`Sign-in lock cleared for ${target.displayName}`, 'success');
    } catch (err: unknown) {
      showToast(apiErrorMessage(err) ?? 'Failed to clear the sign-in lock.', 'error');
    } finally {
      setClearingLock(false);
      setLockToClear(null);
    }
  };

  const handleApproveUser = async (userId: string) => {
    setApprovingUserId(userId);
    try {
      await adminService.approveUser(userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, isApproved: true } : u));
      showToast('User approved!', 'success');
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      showToast(apiErrorMessage(e) ?? 'Failed to approve user.', 'error');
    } finally {
      setApprovingUserId(null);
    }
  };

  // Filtered users (client-side search)
  // ============================================

  const filteredUsers = useMemo(() => {
    const q = debouncedUserSearch.toLowerCase();
    if (!q) return users;
    return users.filter(u =>
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q)
    );
  }, [users, debouncedUserSearch]);

  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  // On a phone a row's press shows the facts its closed line leaves out.
  const [openId, setOpenId] = useState<string | null>(null);
  const menuUser = users.find((u) => u.id === menu?.key);

  const openRoleChange = (u: User) => setRoleChangeTarget(u);
  const openReset = (u: User) => {
    closeDeleteModal();
    setResetMfaConfirmId(null);
    setResetTarget(u);
    setTempPassword('');
    setResetError('');
  };

  const userMenu = (u: AdminListedUser): MenuItem[] => {
    const isSelf = u.id === userId;
    const items: MenuItem[] = [];
    const add = (id: string, label: string, run: () => void, more: Partial<MenuItem> = {}) =>
      items.push({ kind: 'command', id, label, run, ...more } as MenuItem);
    if (u.platformRole !== PlatformRole.ADMIN) {
      add('global', 'Global assets', () => void handleToggleGlobalAssets(u), { checked: u.globalAssetManager, disabled: isSelf || togglingGlobalAssets === u.id, title: 'Can upload and delete global assets.' });
      add('templates', 'Templates', () => void handleToggleTemplateEditor(u), { checked: u.templateEditor, disabled: isSelf || togglingTemplateEditor === u.id, title: "Can edit and delete anyone's character template." });
    }
    // A waiting account's row holds Approve where the role stands.
    if (u.isApproved === false) add('role', u.platformRole === PlatformRole.ADMIN ? 'Remove admin rights' : 'Make administrator', () => openRoleChange(u), { disabled: isSelf });
    if (!u.lastLoginAt && serverConfig?.smtp.configured) add('invite', 'Resend invitation', () => void handleResendInvite(u.id), { disabled: resendingInviteId === u.id, title: 'Email a fresh invitation link (invalidates any previous one).' });
    if (u.signInLockedUntil) add('lock', 'Clear sign-in lock', () => setLockToClear(u), { title: 'Let this account sign in again at once (asks to confirm).' });
    if (u.mfaEnabled) add('mfa', 'Reset MFA', () => { closeResetModal(); closeDeleteModal(); setResetMfaError(''); setResetMfaConfirmId(u.id); }, { disabled: isSelf, title: isSelf ? 'Cannot reset your own MFA here.' : undefined });
    add('password', 'Reset password', () => openReset(u), { disabled: isSelf, title: isSelf ? 'Cannot reset your own password here.' : undefined });
    items.push({ kind: 'separator', id: 'before-delete' });
    add('delete', 'Delete user', () => void openDeleteModal(u), { tone: 'danger', disabled: isSelf || loadingDeleteWarning === u.id, title: isSelf ? 'Cannot delete your own account.' : undefined });
    return items;
  };

  const pending = filteredUsers.filter((u) => u.isApproved === false);
  const accounts = filteredUsers.filter((u) => u.isApproved !== false);
  const mfaUser = users.find((u) => u.id === resetMfaConfirmId);
  const smtp = !!serverConfig?.smtp.configured;

  const userRow = (u: AdminListedUser) => {
    const isSelf = u.id === userId;
    const isPending = u.isApproved === false;
    const open = openId === u.id;
    const wide = open ? undefined : 'max-sm:hidden!';
    const fact = (words: string) => <span className={wide}>{words}</span>;
    return (
      <Row
        key={u.id}
        data-menu={u.id}
        className="relative"
        fill={open ? 'max-sm:before:bg-fill max-sm:before:ring-1 max-sm:before:ring-inset max-sm:before:ring-brand/50' : undefined}
        lead={<span className="size-10"><Avatar name={u.displayName} /></span>}
        title={
          <>
            {u.displayName}
            {isSelf && <> <Tag>You</Tag></>}
            {u.signInLockedUntil && (
              <> <span title="Too many wrong passwords or sign-in codes. The account cannot sign in until then, or until the lock is cleared." className="relative z-10 inline-flex h-5 items-center rounded-full bg-warning/15 px-2 text-xs font-medium whitespace-nowrap text-warning-ink">Locked until {formatLockTime(u.signInLockedUntil)}</span></>
            )}
          </>
        }
        line={facts(
          u.email,
          isPending ? `Signed up ${daysAgo(u.createdAt)}` : fact(`Joined ${shortDay(u.createdAt)}`),
          !isPending && (u.lastLoginAt ? `Last login ${daysAgo(u.lastLoginAt)}` : 'Never signed in'),
          !isPending && fact(u.mfaEnabled ? 'MFA on' : 'MFA off'),
          u.templateEditor && fact('Templates'),
          u.globalAssetManager && fact('Global assets'),
          resendInviteResult?.id === u.id && <span role="status">{resendInviteResult.message}</span>,
        )}
        trailing={
          <>
            <span className="relative z-10 flex w-24 shrink-0 justify-center">
              {isPending ? (
                <Button variant="soft" className="h-10!" loading={approvingUserId === u.id} title="Approve this account" onClick={() => void handleApproveUser(u.id)}>Approve</Button>
              ) : (
                <button
                  type="button"
                  onClick={() => openRoleChange(u)}
                  disabled={isSelf || roleChangingId === u.id}
                  aria-label={`Change role of ${u.displayName} (currently ${u.platformRole})`}
                  title={isSelf ? 'Cannot change your own role.' : 'Change role (asks to confirm)'}
                  className="touch-target inline-flex h-10 items-center gap-1 rounded-lg px-2 text-base text-ink-secondary enabled:hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {roleChangingId === u.id && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  {u.platformRole === PlatformRole.ADMIN ? 'Admin' : 'User'}
                  {!isSelf && <ChevronDown className="size-4 shrink-0" aria-hidden="true" />}
                </button>
              )}
            </span>
            <span className={MORE_SLOT}><span className="-mr-3.5"><RowMore name={u.displayName} menuKey={u.id} open={menu?.key === u.id} onPress={toggleMenu} /></span></span>
          </>
        }
      >
        <button type="button" aria-expanded={open} aria-label={`Details of ${u.displayName}`} onClick={() => setOpenId(open ? null : u.id)} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:hidden" />
      </Row>
    );
  };

  const passwordBox = (password: string, done: boolean, setDone: (v: boolean) => void) => (
    <div className="flex items-center gap-2 rounded-ui bg-surface-dark p-2 pl-4">
      <code className="min-w-0 flex-1 font-mono text-xl break-all text-ink select-all">{password}</code>
      <Button variant="soft" icon={done ? Check : Copy} onClick={() => void handleCopyToClipboard(password, setDone)}>{done ? 'Copied' : 'Copy'}</Button>
    </div>
  );
  const SHOWN_ONCE = 'Share this temporary password securely. It is shown only once, and they will be asked to change it at their first sign-in.';

  if (!active) return null;

  return (
    <>
      <HeadRefresh slot={headSlot} onRefresh={() => void loadUsers()} busy={usersLoading} />
      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-60 flex-1"><SearchBox aria-label="Search by name or email" placeholder="Search by name or email" value={userSearch} onChange={setUserSearch} /></div>
        <div className="flex gap-2 max-sm:w-full [&>button]:h-11 [&>button]:max-sm:flex-1">
          {/* Only offered when email can be delivered: the invitation link is the sole way into an invited account. */}
          {smtp && <Button variant="soft" icon={Mail} onClick={() => { setCreateUserMode('invite'); setCreateUserOpen(true); }}>Invite user</Button>}
          <Button variant="primary" icon={UserPlus} onClick={() => { setCreateUserMode('create'); setCreateUserOpen(true); }}>Create user</Button>
        </div>
      </div>
      {usersError && <p role="alert" className="mt-4 text-sm text-danger-ink">{usersError}</p>}

      <div {...handlers}>
        {usersLoading && users.length === 0 ? (
          <RowGroup title="Accounts" icon={Users} headAs="h2"><LoadingRows label="Loading users" /></RowGroup>
        ) : (
          <>
            {pending.length > 0 && <RowGroup title="Waiting for approval" icon={Clock} headAs="h2" count={pending.length}>{pending.map(userRow)}</RowGroup>}
            <RowGroup title="Accounts" icon={Users} headAs="h2" count={accounts.length}>
              {accounts.map(userRow)}
              {filteredUsers.length === 0 && (
                <Row title={userSearch ? 'No users match' : 'No users found'} line={userSearch ? 'Try another name or email.' : undefined} />
              )}
            </RowGroup>
          </>
        )}
      </div>

      {menu && menuUser && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuUser.displayName}`} sheetTitle={menuUser.displayName} asPanel items={userMenu(menuUser)} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}

      <Modal
        open={createUserOpen}
        onClose={closeCreateUserModal}
        title={createUserMode === 'invite' ? 'Invite user' : 'Create user'}
        icon={createUserMode === 'invite' ? Mail : UserPlus}
        closeDisabled={!!newUserPassword || creatingUser}
      >
        {createUserSuccess ? (
          /* Invited, or created with the details emailed: no password to show */
          <>
            <p role="status" className="text-sm text-ink">{createUserSuccess}</p>
            <p className="mt-2 text-sm text-ink-muted">They choose their own password, so no one else ever sees it.</p>
            <Button variant="primary" className="mt-4 w-full" onClick={closeCreateUserModal}>Done</Button>
          </>
        ) : newUserPassword ? (
          <>
            <ModalLead>{SHOWN_ONCE}</ModalLead>
            {passwordBox(newUserPassword, newUserPasswordCopied, setNewUserPasswordCopied)}
            <Button variant="primary" className="mt-4 w-full" onClick={closeCreateUserModal}>Done</Button>
          </>
        ) : (
          <>
            <ModalLead>
              {createUserMode === 'invite'
                ? 'They receive an email with a link to choose their own password. No password is created, so nobody else ever sees one.'
                : smtp
                  ? 'A temporary password is generated and emailed to them. They must replace it before they can use the account.'
                  : 'A temporary password is generated for you to pass on. They must replace it before they can use the account.'}
            </ModalLead>
            {createUserError && <p role="alert" className="mb-3 text-sm text-danger-ink">{createUserError}</p>}
            <FieldLabel htmlFor="create-user-email">Email</FieldLabel>
            <Input id="create-user-email" type="email" className="mt-3 h-11 text-base" value={createUserForm.email} onChange={(e) => setCreateUserForm((f) => ({ ...f, email: e.target.value }))} placeholder="new.player@example.org" data-autofocus />
            <FieldLabel htmlFor="create-user-name" className="mt-6">Display name <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
            <Input id="create-user-name" className="mt-3 h-11 text-base" value={createUserForm.displayName} onChange={(e) => setCreateUserForm((f) => ({ ...f, displayName: e.target.value }))} placeholder="Defaults to email username" maxLength={50} />
            <div className="mt-6">
              <ChoiceSegments label="Platform role" value={createUserForm.platformRole} options={[['USER', 'User'], ['ADMIN', 'Admin']] as const} onChange={(platformRole) => setCreateUserForm((f) => ({ ...f, platformRole }))} />
            </div>
            <div className={cn(DIALOG_ACTIONS, 'pt-4')}>
              <Button variant="soft" onClick={closeCreateUserModal} disabled={creatingUser}>Cancel</Button>
              <Button variant="primary" onClick={() => void handleCreateUser()} loading={creatingUser} disabled={creatingUser || !createUserForm.email.trim()}>
                {createUserMode === 'invite' ? 'Send invitation' : 'Create user'}
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal open={!!resetTarget} onClose={closeResetModal} title="Reset password" icon={KeyRound}>
        {tempPassword ? (
          <>
            <ModalLead>{SHOWN_ONCE}</ModalLead>
            {passwordBox(tempPassword, copied, setCopied)}
            <Button variant="primary" className="mt-4 w-full" onClick={closeResetModal}>Done</Button>
          </>
        ) : (
          <>
            <ModalLead>Generate a temporary password to share with {resetTarget?.displayName} directly, or send a reset link to {resetTarget?.email}.</ModalLead>
            {resetError && <p role="alert" className="mb-2 text-sm text-danger-ink">{resetError}</p>}
            <Button variant="soft" className="h-11 w-full" icon={KeyRound} loading={isResetting} disabled={isResetting || isSendingResetLink} onClick={() => void handleResetPassword()}>Generate temporary password</Button>
            {resetLinkSent ? (
              <p role="status" className="mt-3 text-sm text-success-ink">Reset link sent to {resetTarget?.email}</p>
            ) : (
              <Button variant="soft" className="mt-2 h-11 w-full" icon={Send} loading={isSendingResetLink} disabled={isSendingResetLink || isResetting} onClick={() => void handleSendPasswordResetLink()}>Send reset link</Button>
            )}
            {resetLinkError && <p role="alert" className="mt-2 text-sm text-danger-ink">{resetLinkError}</p>}
            <Button variant="soft" className="mt-4 h-11 w-full" onClick={closeResetModal}>Cancel</Button>
          </>
        )}
      </Modal>

      <Modal open={!!deletingUser} onClose={closeDeleteModal} title={`Delete ${deletingUser?.displayName ?? ''}?`} icon={Trash2}>
        {deletingUser && (
          <>
            <ModalLead>This action is permanent. Type their email address to confirm.</ModalLead>
            {deletingUserAssetCount > 0 && (
              <p className="mb-4 text-sm text-warning-ink">
                This user has <strong>{deletingUserAssetCount}</strong> personal file{deletingUserAssetCount !== 1 ? 's' : ''}. Their avatar, and any of them nothing uses and no campaign shares, are deleted with the account.
                The rest stay, owned by no one, and a file a campaign uses can then be seen by admins alone.
                To keep one usable, move it to Global or into the campaign from the <button type="button" className="underline" onClick={() => { closeDeleteModal(); onOpenAssets(); }}>Assets tab</button> first.
              </p>
            )}
            {deleteError && <p role="alert" className="mb-3 text-sm text-danger-ink">{deleteError}</p>}
            {deleteBlockers.length > 0 && <DeletionBlockers campaigns={deleteBlockers} onCleared={clearDeleteBlocker} onError={setDeleteError} />}
            <FieldLabel htmlFor="delete-user-email" className="mt-4">Type {deletingUser.email} to confirm</FieldLabel>
            <Input id="delete-user-email" type="email" className="mt-3 h-11 text-base" placeholder={deletingUser.email} value={deleteEmail} onChange={(e) => setDeleteEmail(e.target.value)} />
            <div className={cn(DIALOG_ACTIONS, 'pt-4')}>
              <Button variant="soft" onClick={closeDeleteModal}>Cancel</Button>
              <Button variant="soft" className="text-danger-ink!" loading={isDeleting} disabled={deleteEmail !== deletingUser.email || isDeleting} onClick={() => void handleDeleteUser()}>Delete</Button>
            </div>
          </>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!mfaUser}
        title="Reset MFA"
        icon={Shield}
        message={`Reset MFA for ${mfaUser?.displayName ?? ''}? This clears their authenticator app enrollment. They sign in with their password alone until they set it up again. An administrator is asked to set it up within 7 days.`}
        confirmLabel="Reset MFA"
        variant="danger"
        isLoading={isResettingMfa}
        problem={resetMfaError || undefined}
        onConfirm={() => mfaUser && void handleResetMfa(mfaUser.id)}
        onCancel={() => { setResetMfaConfirmId(null); setResetMfaError(''); }}
      />

      <RoleChangeDialog user={roleChangeTarget} onConfirm={handleRoleChange} onCancel={() => setRoleChangeTarget(null)} />
      <SignInLockDialog
        user={lockToClear}
        until={lockToClear?.signInLockedUntil ? formatLockTime(lockToClear.signInLockedUntil) : ''}
        isLoading={clearingLock}
        onConfirm={handleClearSignInLock}
        onCancel={() => setLockToClear(null)}
      />
    </>
  );
}
