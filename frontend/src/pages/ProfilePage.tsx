// ============================================
// Profile Page
// Protected route - requires authentication
// Modified for Mistwarden on 2026-12-15: the sections stand in the shared BLOCKS rhythm, their rows are the app's row.
// Modified for Mistwarden on 2026-12-25: the shared page frame, two columns of row groups; edit, avatar and two-factor actions behind "...".
// Modified for Mistwarden on 2026-11-24: Mistwarden is the fallback theme.
// ============================================

import { useState, useRef, useCallback, useEffect, useId } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { profileService } from '@/services/profile.service';
import { api } from '@/services/api';
import MFASection from '@/components/profile/MFASection';
import ChangeEmailForm from '@/components/profile/ChangeEmailForm';
import ThemePicker, { DEFAULT_CUSTOM_COLORS, type ThemePickerColors } from '@/components/appearance/ThemePicker';
import { AssetType } from '@/types';
import type { UserPreferences } from '@/types';
import { useServerConfigQuery } from '@/hooks/queries';
import { getUploadLimit, formatUploadLimit } from '@/utils/uploadLimits';
import {
  Upload,
  Loader2,
  UserRound,
  Trash2,
  KeyRound,
  ZoomIn,
  ZoomOut,
  Image as ImageIcon,
  NotebookPen,
  MessageSquare,
  FileText,
  HardDrive,
  LibraryBig,
  Crown,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal, { DIALOG_ACTIONS } from '@/components/ui/Modal';
import { AboutButton } from '@/components/common/AboutDialog';
import { cn } from '@/utils/cn';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { SIDEWAYS_QUERY } from '@/constants/layout';
import { apiErrorMessage } from '@/utils/errors';
import { isStrongPassword } from '@/utils/validation';
import { DISPLAY_NAME_MIN_LENGTH, DISPLAY_NAME_MAX_LENGTH } from '@/constants/accountLimits';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { FIELD, SettingsField } from '@/components/ui/SettingsBlocks';
import PageFrame from '@/components/ui/PageFrame';
import PasswordInput from '@/components/profile/PasswordInput';
import { useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { EndMore } from '@/components/common/rowParts';

/** How long a dragged custom colour has to stay put before it is saved. */
const PREFS_SAVE_DELAY_MS = 400;

// ============================================
// Avatar Crop Modal
// Canvas-based square crop with pan + zoom
// ============================================

interface AvatarCropModalProps {
  imageSrc: string;
  onConfirm: (croppedBlob: Blob) => void;
  onClose: () => void;
}

/** The preview canvas's own pixels; it is drawn smaller where the screen is. */
const CANVAS_SIZE = 300;
/** How far one arrow key moves the picture, in screen pixels; with Shift, five times as far. */
const NUDGE_PX = 10;
const NUDGES = new Map<string, { x: number; y: number }>([
  ['ArrowLeft', { x: -1, y: 0 }],
  ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowUp', { x: 0, y: -1 }],
  ['ArrowDown', { x: 0, y: 1 }],
]);

function AvatarCropModal({ imageSrc, onConfirm, onClose }: AvatarCropModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  // On a phone on its side the picture and its controls sit side by side.
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const hintId = useId();

  // Crop state: offset = top-left of the visible area in image coords, zoom = scale
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  /** The pointer moving the picture, where it went down and where the picture was then. */
  const drag = useRef<{ pointerId: number; x: number; y: number; offset: { x: number; y: number } } | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  // Load image and initialize centering
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imageRef.current = img;
      // Center the image at zoom=1, cropping to square
      const minDim = Math.min(img.naturalWidth, img.naturalHeight);
      setZoom(1);
      setOffset({
        x: (img.naturalWidth - minDim) / 2,
        y: (img.naturalHeight - minDim) / 2,
      });
      setImgLoaded(true);
    };
    img.src = imageSrc;
  }, [imageSrc]);

  // Redraw canvas whenever state changes
  useEffect(() => {
    if (!imgLoaded || !imageRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    const img = imageRef.current;
    const minDim = Math.min(img.naturalWidth, img.naturalHeight);
    // visibleSize: how many image pixels fit in the canvas view at this zoom
    const visibleSize = minDim / zoom;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.drawImage(
      img,
      offset.x,
      offset.y,
      visibleSize,
      visibleSize,
      0,
      0,
      CANVAS_SIZE,
      CANVAS_SIZE,
    );
  }, [imgLoaded, zoom, offset]);

  const clampOffset = useCallback(
    (x: number, y: number): { x: number; y: number } => {
      if (!imageRef.current) return { x, y };
      const img = imageRef.current;
      const minDim = Math.min(img.naturalWidth, img.naturalHeight);
      const visibleSize = minDim / zoom;
      return {
        x: Math.max(0, Math.min(x, img.naturalWidth - visibleSize)),
        y: Math.max(0, Math.min(y, img.naturalHeight - visibleSize)),
      };
    },
    [zoom],
  );

  /**
   * How many of the picture's pixels one screen pixel over the crop area is.
   * The canvas is drawn at the size the screen leaves it, so this is read
   * from the canvas as drawn.
   */
  const picturePerScreenPixel = (): number => {
    const img = imageRef.current;
    if (!img) return 0;
    const visibleSize = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
    const shown = canvasRef.current?.getBoundingClientRect().width || CANVAS_SIZE;
    return visibleSize / shown;
  };

  // Pointer events, so a finger and a pen move the picture as a mouse does.
  // The crop area takes no touch gestures of its own (touch-none), so a drag
  // there never scrolls the page; pointer capture keeps the drag going when
  // the pointer leaves it.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgLoaded || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, offset: { ...offset } };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const scale = picturePerScreenPixel();
    const dx = (e.clientX - start.x) * scale;
    const dy = (e.clientY - start.y) * scale;
    setOffset(clampOffset(start.offset.x - dx, start.offset.y - dy));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  };

  // The arrow keys move the picture as a drag that way does.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const way = NUDGES.get(e.key);
    if (!way || !imgLoaded) return;
    e.preventDefault();
    const step = NUDGE_PX * (e.shiftKey ? 5 : 1) * picturePerScreenPixel();
    setOffset(clampOffset(offset.x - way.x * step, offset.y - way.y * step));
  };

  const handleZoomChange = (newZoom: number) => {
    if (!imageRef.current) return;
    // Keep center of view stable when zooming
    const img = imageRef.current;
    const minDim = Math.min(img.naturalWidth, img.naturalHeight);
    const oldVisible = minDim / zoom;
    const newVisible = minDim / newZoom;
    const dx = (oldVisible - newVisible) / 2;
    setZoom(newZoom);
    setOffset(clampOffset(offset.x + dx, offset.y + dx));
  };

  const handleConfirm = () => {
    if (!canvasRef.current) return;
    // Render final crop at 512×512
    const out = document.createElement('canvas');
    out.width = 512;
    out.height = 512;
    const ctx = out.getContext('2d');
    if (!ctx || !imageRef.current) return;
    const img = imageRef.current;
    const minDim = Math.min(img.naturalWidth, img.naturalHeight);
    const visibleSize = minDim / zoom;
    ctx.drawImage(img, offset.x, offset.y, visibleSize, visibleSize, 0, 0, 512, 512);
    out.toBlob(
      (blob) => {
        if (blob) onConfirm(blob);
      },
      'image/jpeg',
      0.9,
    );
  };

  // The window fits a phone 360 px tall on its side, with a finger as the
  // pointer. Modal is at most 90dvh (324 px there); its padding (16 px) and
  // head (the 40 px tile, 16 px, the line, 16 px) take 105, leaving 219 for
  // the picture beside its controls. The picture takes 90dvh less 8.75rem,
  // 184; the controls are the 44 px slider, the hint and the buttons in one
  // 44 px row, 12 px apart, so they stay shorter. Held upright the controls go
  // under the picture: padding and head take 105, and the controls with the
  // gap above them at most 176, so the picture takes 90dvh less 18.75rem
  // (300), and at most the width there is. The test of this window holds the
  // classes.
  return (
    <Modal icon={ImageIcon} open onClose={onClose} title="Crop avatar" size={sideways ? 'lg' : 'sm'}>
      <div className={sideways ? 'flex items-center gap-4' : 'space-y-4'}>
        <div className={sideways ? 'shrink-0' : 'flex justify-center'}>
          {/* A surface of its own for the arrow keys, as the map is: a screen
              reader names it and passes the keys to it. */}
          <div
            tabIndex={0}
            data-autofocus
            role="application"
            aria-label="Picture to crop"
            aria-describedby={hintId}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            onKeyDown={handleKeyDown}
            className={cn(
              'relative aspect-square rounded-full overflow-hidden border-2 border-moss-green/30',
              'touch-none cursor-grab active:cursor-grabbing focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand',
              // The dialog's head is a 44 px row since 2026-12-14 (Modal): 12 px more than the 32 px it was, taken from the picture.
              sideways ? 'w-[min(300px,calc(90dvh-8.75rem))]' : 'w-[min(300px,100%,calc(90dvh-18.75rem))]'
            )}
          >
            <canvas
              ref={canvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              className="block size-full"
            />
            {!imgLoaded && (
              <div className="absolute inset-0 flex items-center justify-center bg-moss-green/10">
                <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-hidden="true" />
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          {/* Zoom slider */}
          <div className="flex items-center gap-3">
            <ZoomOut className="w-4 h-4 text-stone-gray shrink-0" aria-hidden="true" />
            <label htmlFor="avatar-zoom" className="sr-only">Zoom</label>
            <input
              id="avatar-zoom"
              type="range"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              className="flex-1 min-w-0 accent-moss-green touch-target"
            />
            <ZoomIn className="w-4 h-4 text-stone-gray shrink-0" aria-hidden="true" />
          </div>
          <p id={hintId} className="text-sm text-ink-muted">
            Saved as 512 by 512 JPEG. Drag the picture or use the arrow keys to move it, slide to zoom.
          </p>
          <div className={DIALOG_ACTIONS}>
            <Button onClick={onClose} variant="soft">Cancel</Button>
            <Button onClick={handleConfirm} disabled={!imgLoaded} variant="soft-accent">
              Apply and upload
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ============================================
// Main Page
// ============================================

export default function ProfilePage() {
  const { user, logout, refreshUser, changePassword } = useAuth();
  const { data: serverConfig } = useServerConfigQuery();
  const { appearance: systemAppearance, applyUserPreferences } = useTheme();
  const navigate = useNavigate();
  // Opened from a table's ⋯, the way back leads to that table.
  const table: unknown = (useLocation().state as { table?: unknown } | null)?.table;
  const back = typeof table === 'string' && table.startsWith('/campaigns/') ? { label: 'Campaign', to: table } : { label: 'Dashboard', to: '/dashboard' };
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Profile info edit ──
  const [editingProfile, setEditingProfile] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError, setProfileError] = useState('');

  // ── Avatar crop ──
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [avatarSuccess, setAvatarSuccess] = useState('');

  // ── Change password ──
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [emailOpen, setEmailOpen] = useState(false);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError, setPwError] = useState('');

  // ── Preferences (per-user, backend-persisted) ──
  const [prefs, setPrefs] = useState<UserPreferences>({});
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState('');
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The preferences as last set here, for a save made before React re-renders.
  const prefsRef = useRef<UserPreferences>({});
  // Changes not yet sent, and the timer that sends them (see savePref).
  const unsentPrefsRef = useRef<Partial<UserPreferences>>({});
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which save is the latest: an answer to an older one is ignored.
  const saveCountRef = useRef(0);

  // ── Delete account ──
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // ── Hydrate fields when user loads ──
  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio ?? '');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fills the fields once per signed-in user; a refreshed user object must keep what is being typed
  }, [user?.id]);

  // ── Logout ──
  const handleLogout = async () => {
    await logout();
    navigate('/auth/login');
  };

  // ──────────────────────────────────────────
  // Profile save
  // ──────────────────────────────────────────

  const startEditProfile = () => {
    setDisplayName(user?.displayName ?? '');
    setBio(user?.bio ?? '');
    setProfileError('');
    setProfileSuccess('');
    setEditingProfile(true);
  };

  const cancelEditProfile = () => {
    setEditingProfile(false);
    setProfileError('');
    setProfileSuccess('');
  };

  const saveProfile = async () => {
    const trimmedName = displayName.trim();
    if (trimmedName.length < DISPLAY_NAME_MIN_LENGTH) {
      setProfileError('Display name is required.');
      return;
    }
    if (trimmedName.length > DISPLAY_NAME_MAX_LENGTH) {
      setProfileError(`Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer`);
      return;
    }
    if (bio.length > 500) {
      setProfileError('Bio must be 500 characters or less.');
      return;
    }

    setProfileSaving(true);
    setProfileError('');
    try {
      await profileService.updateProfile(user!.id, {
        displayName: trimmedName,
        bio: bio.trim() || null,
      });
      await refreshUser();
      setProfileSuccess('Profile updated!');
      setTimeout(() => { setProfileSuccess(''); setEditingProfile(false); }, 1500);
    } catch (err) {
      setProfileError(apiErrorMessage(err) || 'Failed to update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  // ──────────────────────────────────────────
  // Avatar upload with crop
  // ──────────────────────────────────────────

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAvatarError('Please select an image file (JPEG, PNG, or WebP).');
      return;
    }
    // Generous bound on the source image — it is cropped and re-encoded below,
    // and the result is checked against the server's AVATAR limit before upload.
    if (file.size > 10 * 1024 * 1024) {
      setAvatarError('Image must be smaller than 10MB.');
      return;
    }
    setAvatarError('');
    setAvatarSuccess('');
    // Load into crop modal
    const reader = new FileReader();
    reader.onloadend = () => setCropSrc(reader.result as string);
    reader.readAsDataURL(file);
    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCropConfirm = async (blob: Blob) => {
    setCropSrc(null);

    // The server enforces MAX_AVATAR_SIZE_MB — catch it here so the user gets a
    // clear message instead of a rejected upload.
    const avatarLimit = getUploadLimit(serverConfig, AssetType.AVATAR);
    if (blob.size > avatarLimit) {
      setAvatarError(
        `Cropped avatar is ${formatUploadLimit(blob.size)}, above the ${formatUploadLimit(avatarLimit)} limit. Try a smaller crop or a lower-resolution image.`
      );
      return;
    }

    setAvatarUploading(true);
    try {
      const file = new File([blob], 'avatar.jpg', { type: 'image/jpeg' });
      // Show preview immediately
      setAvatarPreview(URL.createObjectURL(blob));
      await profileService.uploadAvatar(user!.id, user!.displayName, file);
      await refreshUser();
      setAvatarSuccess('Avatar updated!');
      setTimeout(() => setAvatarSuccess(''), 3000);
    } catch (err) {
      setAvatarError(apiErrorMessage(err) || 'Failed to upload avatar.');
      setAvatarPreview(null);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarError('');
    setAvatarSuccess('');
    setAvatarUploading(true);
    try {
      await profileService.removeAvatar(user!.id);
      setAvatarPreview(null);
      await refreshUser();
      setAvatarSuccess('Avatar removed');
      setTimeout(() => setAvatarSuccess(''), 3000);
    } catch (err) {
      setAvatarError(apiErrorMessage(err) || 'Failed to remove avatar.');
    } finally {
      setAvatarUploading(false);
    }
  };

  // ──────────────────────────────────────────
  // Change password
  // ──────────────────────────────────────────

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (!pwCurrent) { setPwError('Current password is required.'); return; }
    if (!isStrongPassword(pwNew)) { setPwError('New password must be at least 12 characters with uppercase, lowercase, number, and special character.'); return; }
    if (pwNew !== pwConfirm) { setPwError('Passwords do not match.'); return; }
    if (pwNew === pwCurrent) { setPwError('New password must differ from current password.'); return; }

    setPwSaving(true);
    try {
      await changePassword(pwCurrent, pwNew);
      setPwSuccess('Password changed successfully!');
      setPwCurrent('');
      setPwNew('');
      setPwConfirm('');
      setTimeout(() => setPwSuccess(''), 4000);
    } catch (err) {
      setPwError(apiErrorMessage(err) || 'Failed to change password.');
    } finally {
      setPwSaving(false);
    }
  };

  // ──────────────────────────────────────────
  // Preferences (backend-persisted, per-user)
  // ──────────────────────────────────────────

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const fetched = await api.getUserPreferences(user.id);
        if (cancelled) return;
        prefsRef.current = fetched ?? {};
        setPrefs(prefsRef.current);
      } catch (err) {
        if (!cancelled) setPrefsError(apiErrorMessage(err) || 'Failed to load preferences.');
      } finally {
        if (!cancelled) setPrefsLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  /**
   * Send preferences to the server. Only the latest save's answer is used:
   * one that comes back after a newer save was sent would put an older value
   * back on screen.
   */
  const sendPrefs = useCallback(
    async (updates: Partial<UserPreferences>) => {
      if (!user?.id) return;
      const count = ++saveCountRef.current;
      setPrefsSaving(true);
      try {
        const persisted = await api.updateUserPreferences(user.id, updates);
        if (count !== saveCountRef.current) return;
        prefsRef.current = persisted;
        setPrefs(persisted);
        // Refresh AuthContext so user.preferences in /auth/me stays in sync —
        // ThemeSyncBridge will see the new value but treat it as a no-op
        // since applyUserPreferences was already called when it changed.
        await refreshUser();

        setPrefsSaved(true);
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        savedTimerRef.current = setTimeout(() => setPrefsSaved(false), 2000);
      } catch (err) {
        if (count === saveCountRef.current) setPrefsError(apiErrorMessage(err) || 'Failed to save preferences.');
      } finally {
        if (count === saveCountRef.current) setPrefsSaving(false);
      }
    },
    [user?.id, refreshUser]
  );

  /** Send the changes waiting on the timer now, if there are any. */
  const sendUnsentPrefs = useCallback(() => {
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    sendTimerRef.current = null;
    const unsent = unsentPrefsRef.current;
    unsentPrefsRef.current = {};
    if (Object.keys(unsent).length > 0) void sendPrefs(unsent);
  }, [sendPrefs]);

  /**
   * Apply a partial preferences update at once (the UI and the theme repaint
   * immediately, and applyUserPreferences updates the localStorage cache so
   * reloads paint without flash), then save it. A colour being dragged in
   * the colour picker changes many times a second, so `wait` holds the save
   * until the changes stop for PREFS_SAVE_DELAY_MS, and sends them as one.
   * On failure the error is shown and the value kept; reloading the page
   * reconciles.
   */
  const savePref = useCallback(
    (updates: Partial<UserPreferences>, { wait = false }: { wait?: boolean } = {}) => {
      if (!user?.id) return;
      setPrefsError('');
      const merged: UserPreferences = { ...prefsRef.current, ...updates };
      prefsRef.current = merged;
      setPrefs(merged);
      applyUserPreferences(merged);

      unsentPrefsRef.current = { ...unsentPrefsRef.current, ...updates };
      if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
      if (wait) {
        sendTimerRef.current = setTimeout(sendUnsentPrefs, PREFS_SAVE_DELAY_MS);
      } else {
        sendUnsentPrefs();
      }
    },
    [user?.id, applyUserPreferences, sendUnsentPrefs]
  );

  // Leaving the page sends a change still waiting on the timer.
  const sendUnsentPrefsRef = useRef(sendUnsentPrefs);
  sendUnsentPrefsRef.current = sendUnsentPrefs;
  useEffect(() => () => sendUnsentPrefsRef.current(), []);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  // ──────────────────────────────────────────
  // Delete account
  // ──────────────────────────────────────────

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError('');
    if (deleteConfirmText !== 'DELETE') {
      setDeleteError('Type DELETE to confirm');
      return;
    }
    if (!deletePassword) {
      setDeleteError('Password is required.');
      return;
    }
    setDeleting(true);
    try {
      await profileService.deleteAccount(deletePassword);
      await logout();
      navigate('/auth/login');
    } catch (err) {
      setDeleteError(apiErrorMessage(err) || 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  };

  // ──────────────────────────────────────────
  // Avatar display URL
  // ──────────────────────────────────────────

  const avatarDisplayUrl = avatarPreview || user?.avatarUrl || null;

  // ──────────────────────────────────────────
  // Render
  // ──────────────────────────────────────────

  const pickAvatar = () => fileInputRef.current?.click();
  const removable = Boolean(avatarDisplayUrl && !avatarPreview);
  const role = user?.platformRole ? user.platformRole.charAt(0) + user.platformRole.slice(1).toLowerCase() : '';

  return (
    <PageFrame
      icon={UserRound}
      title="Profile & Settings"
      subtitle="Manage your account and preferences."
      name={back.label}
      back={{ label: back.label, onClick: () => navigate(back.to) }}
    >
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
        <div className="min-w-0">
          <RowGroup title="Profile information" icon={UserRound} headAs="h2" {...handlers}>
            {editingProfile ? (
              <form onSubmit={(e) => { e.preventDefault(); void saveProfile(); }}>
                <SettingsField label="Display name" htmlFor="profile-display-name" className="fields-mid">
                  <input
                    id="profile-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    className={`input-field ${FIELD}`}
                    autoFocus
                  />
                  <p className="text-right text-sm text-ink-muted">{displayName.length} of {DISPLAY_NAME_MAX_LENGTH}</p>
                </SettingsField>
                <SettingsField label={<>Bio <span className="font-normal text-ink-muted">(optional)</span></>} htmlFor="profile-bio" className="fields-mid">
                  <textarea
                    id="profile-bio"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    maxLength={500}
                    rows={5}
                    placeholder="Tell the table a bit about yourself."
                    className={cn('input-field', FIELD, 'resize-none')}
                  />
                  <p className="text-right text-sm text-ink-muted">{bio.length} of 500</p>
                </SettingsField>
                {profileError && <p role="alert" className="pt-3 text-sm text-danger-ink">{profileError}</p>}
                {profileSuccess && <p role="status" className="pt-3 text-sm text-success-ink">{profileSuccess}</p>}
                <div className="flex gap-2 pt-4 *:flex-1">
                  <Button type="button" variant="soft" onClick={cancelEditProfile} disabled={profileSaving}>Cancel</Button>
                  <Button type="submit" variant="soft-accent" loading={profileSaving}>Save changes</Button>
                </div>
              </form>
            ) : (
              <>
                {!emailOpen && (
                  <Row
                    data-menu="me"
                    lead={(
                      // A button, so Tab reaches it and the focus comes back to it when the crop window closes.
                      <button
                        type="button"
                        aria-label={avatarDisplayUrl ? 'Change avatar' : 'Choose avatar'}
                        onClick={pickAvatar}
                        className="group touch-hit relative grid size-10 cursor-pointer place-items-center overflow-hidden rounded-full bg-fill text-base font-bold text-ink-secondary focus-visible:outline-2 focus-visible:outline-brand"
                      >
                        {avatarDisplayUrl
                          ? <img src={avatarDisplayUrl} alt="" className="size-full object-cover" />
                          : <span aria-hidden="true">{user?.displayName.charAt(0).toUpperCase()}</span>}
                        <span className={cn('absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100', avatarUploading && 'opacity-100')}>
                          {avatarUploading
                            ? <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                            : <Upload className="size-5" aria-hidden="true" />}
                        </span>
                      </button>
                    )}
                    title={<span className="wrap-anywhere">{user?.displayName}</span>}
                    line={<span className="wrap-anywhere">{user?.bio || 'No bio yet.'}</span>}
                    trailing={<EndMore name={user?.displayName ?? ''} menuKey="me" open={menu?.key === 'me'} onPress={toggleMenu} />}
                  />
                )}
                {user && (
                  <ChangeEmailForm
                    userId={user.id}
                    currentEmail={user.email}
                    sendsEmail={serverConfig?.smtp?.configured}
                    onChanged={refreshUser}
                    onOpenChange={setEmailOpen}
                  />
                )}
                {!emailOpen && <Row title="Role" trailing={<span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{role}</span>} />}
              </>
            )}
            {avatarError && <p role="alert" className="pt-3 text-sm text-danger-ink">{avatarError}</p>}
            {avatarSuccess && <p role="status" className="pt-3 text-sm text-success-ink">{avatarSuccess}</p>}
          </RowGroup>

          <MFASection>
            <Row
              title={<span role="heading" aria-level={3}>Sign out</span>}
              line="On this device."
              trailing={<Button onClick={handleLogout} variant="soft" className="touch-hit h-10!">Sign out</Button>}
            />
          </MFASection>

          <RowGroup
            title="Change password"
            icon={KeyRound}
            headAs="h2"
            note={pwError
              ? <span role="alert" className="text-danger-ink">{pwError}</span>
              : pwSuccess ? <span role="status" className="text-success-ink">{pwSuccess}</span> : undefined}
          >
            <form onSubmit={handleChangePassword}>
              <SettingsField label="Current password" htmlFor="profile-pw-current">
                <PasswordInput
                  id="profile-pw-current"
                  what="current password"
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  placeholder="Current password"
                  autoComplete="current-password"
                />
              </SettingsField>
              <SettingsField label="New password" htmlFor="profile-pw-new">
                <PasswordInput
                  id="profile-pw-new"
                  what="new password"
                  value={pwNew}
                  onChange={(e) => setPwNew(e.target.value)}
                  placeholder="At least 12 characters"
                  autoComplete="new-password"
                />
              </SettingsField>
              <SettingsField label="Confirm new password" htmlFor="profile-pw-confirm">
                <input
                  id="profile-pw-confirm"
                  type="password"
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  className={cn('input-field', FIELD, pwConfirm && pwNew !== pwConfirm && 'border-danger/60')}
                  placeholder="Repeat new password"
                  autoComplete="new-password"
                />
                {pwConfirm && pwNew !== pwConfirm && <p className="text-sm text-danger-ink">Passwords do not match.</p>}
              </SettingsField>
              <Button
                type="submit"
                variant={pwCurrent && pwNew && pwConfirm ? 'soft-accent' : 'soft'}
                loading={pwSaving}
                disabled={!pwCurrent || !pwNew || !pwConfirm}
                className="mt-4 w-full"
              >
                {pwSaving ? 'Changing' : 'Change password'}
              </Button>
            </form>
          </RowGroup>
        </div>

        <div className="min-w-0">
          {prefsError && <p role="alert" className="pt-7 text-sm text-danger-ink">{prefsError}</p>}
          {!prefsLoaded ? (
            <RowGroup title="Color theme" headAs="h2">
              <p className="text-sm text-ink-muted">Loading your preferences</p>
            </RowGroup>
          ) : (
            <ThemePicker
              themeId={prefs.themeId ?? systemAppearance?.themeId ?? 'mistwarden'}
              fontId={prefs.fontId ?? systemAppearance?.fontId ?? 'default'}
              customColors={
                (prefs.customThemeColors ??
                  (systemAppearance?.themeId === 'custom' && systemAppearance?.customThemeColors
                    ? (systemAppearance.customThemeColors as unknown as ThemePickerColors)
                    : DEFAULT_CUSTOM_COLORS))
              }
              note={prefsSaving ? 'Saving your choice.' : prefsSaved ? 'Saved.' : 'Saved to your account as soon as you pick.'}
              onChange={(next) => {
                const updates: Partial<UserPreferences> = {
                  themeId: next.themeId,
                  fontId: next.fontId,
                };
                // Only persist customThemeColors when 'custom' is selected;
                // for preset themes, explicitly clear to keep storage tidy.
                updates.customThemeColors = next.themeId === 'custom' ? next.customColors : null;
                // A custom colour changing while the theme and font stay is
                // the colour picker being dragged: saved once it stops.
                const colourOnly = next.themeId === 'custom' && prefs.themeId === 'custom' && next.fontId === (prefs.fontId ?? next.fontId);
                savePref(updates, { wait: colourOnly });
              }}
            />
          )}

          <RowGroup
            title="Delete account"
            icon={Trash2}
            headAs="h2"
            className="[&>.group-head_.group-word_*]:text-danger-ink!"
            note={deleteConfirmOpen
              ? 'This cannot be undone. What stays is no longer linked to you.'
              : 'Permanently delete your account, characters, personal notes and personal files. This cannot be undone.'}
          >
            {!deleteConfirmOpen ? (
              <Button variant="soft" icon={Trash2} onClick={() => setDeleteConfirmOpen(true)} className="w-full text-danger-ink!">
                Delete account
              </Button>
            ) : (
              <form onSubmit={handleDeleteAccount}>
                <RowGroup title="Deleted">
                  <div className="row-list">
                    <Row lead={<RingSymbol><UserRound /></RingSymbol>} title="Your account and profile" />
                    <Row lead={<RingSymbol><NotebookPen /></RingSymbol>} title="Characters, personal notes and saved rolls" />
                    <Row lead={<RingSymbol><ImageIcon /></RingSymbol>} title="Your avatar and unused files" line="Personal files you uploaded that nothing uses." />
                  </div>
                </RowGroup>
                <RowGroup title="Stays">
                  <div className="row-list pb-7">
                    <Row lead={<RingSymbol><MessageSquare /></RingSymbol>} title="Chat messages and dice rolls" line="They stay where they are. A whisper is still read by the other person in it." />
                    <Row lead={<RingSymbol><FileText /></RingSymbol>} title="Files and documents in campaigns" line="Files you uploaded into a campaign and documents you shared into one stay there." />
                    <Row lead={<RingSymbol><HardDrive /></RingSymbol>} title="Personal files a campaign uses" line="One used in a single campaign of yours becomes that campaign's. Any other stays with no owner, and no campaign shows it until an administrator moves it." />
                    <Row lead={<RingSymbol><LibraryBig /></RingSymbol>} title="Templates and creatures" line="Character templates you published stay in the shared library, and saved tokens and creatures you made stay in their campaigns. Delete any you want gone first." />
                    <Row lead={<RingSymbol><Crown /></RingSymbol>} title="Campaigns you own" line="They pass to whoever runs them as DM. One you run yourself has to be handed to another DM, or deleted, first." />
                  </div>
                </RowGroup>
                {deleteError && <p role="alert" className="pb-6 text-sm text-danger-ink">{deleteError}</p>}
                <SettingsField label={<>Type <strong>DELETE</strong> to confirm</>} htmlFor="profile-delete-word">
                  <input
                    id="profile-delete-word"
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    className={`input-field ${FIELD}`}
                    placeholder="DELETE"
                    autoComplete="off"
                  />
                </SettingsField>
                <SettingsField label="Your password" htmlFor="profile-delete-password">
                  <input
                    id="profile-delete-password"
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className={`input-field ${FIELD}`}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                  />
                </SettingsField>
                <div className={cn(DIALOG_ACTIONS, 'pt-4')}>
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => { setDeleteConfirmOpen(false); setDeletePassword(''); setDeleteConfirmText(''); setDeleteError(''); }}
                    disabled={deleting}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="danger"
                    loading={deleting}
                    disabled={deleteConfirmText !== 'DELETE' || !deletePassword}
                  >
                    {deleting ? 'Deleting' : 'Delete my account'}
                  </Button>
                </div>
              </form>
            )}
          </RowGroup>
        </div>
      </div>

      <div className="flex justify-center pt-6 pb-4">
        <AboutButton />
      </div>

      {menu && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${user?.displayName}`}
          sheetTitle={user?.displayName}
          asPanel
          items={[
            { kind: 'command', id: 'edit', label: 'Edit profile', run: startEditProfile },
            { kind: 'command', id: 'avatar', label: avatarDisplayUrl ? 'Change avatar' : 'Choose avatar', disabled: avatarUploading, run: pickAvatar },
            ...(removable ? [{ kind: 'command' as const, id: 'remove', label: 'Remove avatar', tone: 'danger' as const, disabled: avatarUploading, run: () => void handleRemoveAvatar() }] : []),
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleAvatarFileChange}
        className="hidden"
      />

      {/* Avatar crop modal (portal-like rendering — outside section flow) */}
      {cropSrc && (
        <AvatarCropModal
          imageSrc={cropSrc}
          onConfirm={handleCropConfirm}
          onClose={() => setCropSrc(null)}
        />
      )}
    </PageFrame>
  );
}
