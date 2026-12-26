// Added for Mistwarden on 2026-12-25.
// The admin panel's questions that list what happens (design rules 5), taken out of AdminPage. What each row says is what
// the server does: routes/assets.ts (delete), routes/users.ts (role), routes/admin.ts (sign-in lock, restore).
import {
  Database, DatabaseBackup, EyeOff, File, FileText, Images, KeyRound, LogOut, Map as MapIcon, Music, CircleUser, Shield,
  ShieldCheck, ShieldOff, Swords, Trash2, User as UserIcon, UserRound, LockOpen, type LucideIcon,
} from 'lucide-react';
import { Change, ListGroup } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { AssetType, PlatformRole, type AdminListedUser, type Asset, type User } from '@/types';
import { assetScopeLabel } from '@/utils/assetUrl';

const ASSET_SYMBOL: Record<AssetType, LucideIcon> = {
  [AssetType.MAP]: MapIcon, [AssetType.TOKEN]: CircleUser, [AssetType.AUDIO]: Music, [AssetType.AVATAR]: UserIcon,
  [AssetType.DOCUMENT]: FileText, [AssetType.OTHER]: File,
};

const symbol = (Icon: LucideIcon) => <Icon aria-hidden="true" />;

export function AssetDeleteDialog({ asset, onConfirm, onCancel }: { asset: Asset | null; onConfirm: () => void; onCancel: () => void }) {
  return (
    <ConfirmDialog
      isOpen={asset !== null}
      title="Delete asset"
      icon={Trash2}
      subtitle={asset?.name}
      message={asset ? 'The file is removed from the server. This cannot be undone.' : ''}
      confirmLabel="Delete"
      variant="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
      list
    >
      {asset && (
        <ListGroup
          name="Deleted"
          note="If something still uses it, you will be shown where before it is deleted."
          rows={[{
            id: asset.id,
            symbol: symbol(ASSET_SYMBOL[asset.type]),
            title: asset.name,
            parts: [
              `${assetScopeLabel(asset.scope)} ${asset.type.toLowerCase()}`,
              `Uploaded by ${asset.uploadedBy?.displayName ?? 'a deleted account'}`,
              asset.campaign && `In the campaign "${asset.campaign.name}"`,
            ].filter(Boolean),
          }]}
        />
      )}
    </ConfirmDialog>
  );
}

export function RoleChangeDialog({ user, onConfirm, onCancel }: { user: User | null; onConfirm: (user: User) => void; onCancel: () => void }) {
  const admin = user?.platformRole === PlatformRole.ADMIN;
  const signOut = { id: 'sessions', symbol: symbol(LogOut), title: 'Signed out', parts: ['On every device', 'New sign-in needed'] };
  return (
    <ConfirmDialog
      isOpen={user !== null}
      title={admin ? 'Remove admin rights' : 'Make administrator'}
      icon={admin ? ShieldOff : Shield}
      message={
        admin
          ? `${user.displayName} becomes a regular user.`
          : "An administrator can manage everyone's accounts, campaigns and files."
      }
      confirmLabel={admin ? 'Remove rights' : 'Make administrator'}
      variant={admin ? 'quiet' : 'warning'}
      onConfirm={() => user && onConfirm(user)}
      onCancel={onCancel}
      list
    >
      {user && (
        <>
          <ListGroup
            name="Role"
            rows={[{
              id: 'role', symbol: symbol(UserRound), title: user.displayName, parts: [user.email],
              trailing: <Change words from={admin ? 'Admin' : 'User'} to={admin ? 'User' : 'Admin'} />,
            }]}
          />
          {admin ? (
            <ListGroup name="Loses" rows={[{ id: 'panel', symbol: symbol(Shield), title: 'Admin Panel', parts: ['No more access'] }]} />
          ) : (
            <ListGroup
              name="Can then"
              rows={[
                { id: 'all', symbol: symbol(Shield), title: 'Manage the instance', parts: ['Users, campaigns, assets, settings'] },
                { id: 'delete', symbol: symbol(Trash2), title: "Delete others' work" },
                { id: 'restore', symbol: symbol(DatabaseBackup), title: 'Restore backups' },
              ]}
            />
          )}
          <ListGroup
            name="At once"
            rows={[
              signOut,
              ...(!admin && !user.mfaEnabled ? [{ id: 'mfa', symbol: symbol(ShieldCheck), title: 'Two-factor authentication', parts: ['7 days to set it up'] }] : []),
            ]}
          />
        </>
      )}
    </ConfirmDialog>
  );
}

export function SignInLockDialog({ user, until, isLoading, onConfirm, onCancel }: { user: AdminListedUser | null; until: string; isLoading?: boolean; onConfirm: (user: AdminListedUser) => void; onCancel: () => void }) {
  return (
    <ConfirmDialog
      isOpen={user !== null}
      title="Clear sign-in lock"
      icon={LockOpen}
      message={user?.signInLockedUntil ? 'Once cleared, the next correct password signs in at once.' : ''}
      confirmLabel="Clear lock"
      variant="warning"
      isLoading={isLoading}
      onConfirm={() => user && onConfirm(user)}
      onCancel={onCancel}
      list
    >
      {user?.signInLockedUntil && (
        <ListGroup
          name="Locked"
          note={`Too many wrong passwords or sign-in codes locked it. If ${user.displayName} did not make those attempts, someone may be guessing the password: consider resetting it as well.`}
          rows={[{ id: user.id, symbol: symbol(KeyRound), title: user.displayName, parts: [user.email, `Until ${until}`] }]}
        />
      )}
    </ConfirmDialog>
  );
}

export function RestoreDialog({ isOpen, isLoading, onConfirm, onCancel }: { isOpen: boolean; isLoading?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="Restore backup"
      icon={DatabaseBackup}
      message="The backup replaces the whole database. Changes made after it are gone from the app."
      confirmLabel="Restore backup"
      variant="danger"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
      list
    >
      <ListGroup
        name="Replaced"
        rows={[
          { id: 'database', symbol: symbol(Database), title: 'Database', parts: ["With the backup's", 'Upgraded if older'] },
          { id: 'fights', symbol: symbol(Swords), title: 'Running fights', parts: ["With the backup's"] },
          { id: 'uploads', symbol: symbol(Images), title: 'Uploaded files', parts: ['Backup files copied over yours', 'Later changes to them lost', 'None deleted'] },
        ]}
      />
      <ListGroup
        name="Ends"
        rows={[
          { id: 'sessions', symbol: symbol(LogOut), title: 'All sign-ins', parts: ['You included'] },
          { id: 'rolls', symbol: symbol(EyeOff), title: 'Stealth and roll requests', parts: ['Cleared'] },
        ]}
      />
      <ListGroup
        name="Saved first"
        rows={[{ id: 'safety', symbol: symbol(DatabaseBackup), title: 'The database as it is now', parts: ['To the backup list', 'Without uploads'] }]}
      />
    </ConfirmDialog>
  );
}
