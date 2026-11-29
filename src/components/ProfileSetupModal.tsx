import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  Check,
  Clock,
  Hash,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Shield,
  X,
} from 'lucide-react';
import { uploadMediaToFirestore } from '../lib/mediaCache';
import {
  compressImageToJpegBase64,
  getNameCooldownDaysRemaining,
  normalizeCustomProfileNumber,
  normalizeUsername,
} from '../lib/utils';
import {
  checkCustomProfileNumberAvailable,
  checkUsernameAvailable,
  savePublicProfile,
} from '../lib/zynkoApi';
import { PublicProfile, RequestPolicy, UserDoc } from '../types/zynko';
import { Avatar, MediaRenderer } from './MediaRenderer';

interface ProfileSetupModalProps {
  firebaseUser: User;
  existingProfile?: PublicProfile | null;
  userDoc?: UserDoc | null;
  onComplete: () => void;
  onCancel?: () => void;
}

export const ProfileSetupModal: React.FC<ProfileSetupModalProps> = ({
  firebaseUser,
  existingProfile,
  userDoc,
  onComplete,
  onCancel,
}) => {
  const isEditing = Boolean(existingProfile);
  const cooldownDays = getNameCooldownDaysRemaining(userDoc, existingProfile);

  const [name, setName] = useState(
    existingProfile?.name || firebaseUser.displayName || ''
  );
  const [username, setUsername] = useState(
    existingProfile?.username ||
      normalizeUsername((firebaseUser.email || '').split('@')[0] || '')
  );
  const [customProfileNumber, setCustomProfileNumber] = useState(
    existingProfile?.customProfileNumber || ''
  );
  const [bio, setBio] = useState(existingProfile?.bio || '');
  const [location, setLocation] = useState(existingProfile?.location || '');
  const [whoCanSendRequests, setWhoCanSendRequests] = useState<RequestPolicy>(
    existingProfile?.whoCanSendRequests || 'EVERYONE'
  );
  const [profileLocked, setProfileLocked] = useState<boolean>(
    Boolean(existingProfile?.profileLocked)
  );
  const [enforceNameCooldown, setEnforceNameCooldown] = useState<boolean>(
    Boolean(userDoc?.enforceNameCooldown ?? existingProfile?.enforceNameCooldown)
  );
  const [avatarMediaId, setAvatarMediaId] = useState(
    existingProfile?.avatarMediaId || ''
  );
  const [avatarUrl, setAvatarUrl] = useState(
    existingProfile?.avatarUrl || firebaseUser.photoURL || ''
  );
  const [coverMediaId, setCoverMediaId] = useState(
    existingProfile?.coverMediaId || ''
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [checkingUsername, setCheckingUsername] = useState(false);
  const [usernameValid, setUsernameValid] = useState<boolean | null>(null);
  const [customNumValid, setCustomNumValid] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const clean = username.trim();
    if (clean.length < 3) {
      setUsernameValid(null);
      return;
    }
    if (existingProfile && clean.toLowerCase() === existingProfile.usernameLower) {
      setUsernameValid(true);
      return;
    }
    let active = true;
    setCheckingUsername(true);
    const timer = setTimeout(async () => {
      const ok = await checkUsernameAvailable(clean, firebaseUser.uid);
      if (active) {
        setUsernameValid(ok);
        setCheckingUsername(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [username, firebaseUser.uid, existingProfile]);

  useEffect(() => {
    const clean = customProfileNumber.trim();
    if (!clean) {
      setCustomNumValid(null);
      return;
    }
    if (existingProfile && clean === existingProfile.customProfileNumber) {
      setCustomNumValid(true);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      const ok = await checkCustomProfileNumberAvailable(clean, firebaseUser.uid);
      if (active) setCustomNumValid(ok);
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [customProfileNumber, firebaseUser.uid, existingProfile]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const base64 = await compressImageToJpegBase64(file, 512, 0.8);
      const mediaId = await uploadMediaToFirestore(
        firebaseUser.uid,
        'image/jpeg',
        base64
      );
      setAvatarMediaId(mediaId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to upload avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    setError('');
    try {
      const base64 = await compressImageToJpegBase64(file, 1280, 0.78);
      const mediaId = await uploadMediaToFirestore(
        firebaseUser.uid,
        'image/jpeg',
        base64
      );
      setCoverMediaId(mediaId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to upload cover.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Please enter your display name (at least 2 characters).');
      return;
    }
    if (
      isEditing &&
      cooldownDays > 0 &&
      existingProfile &&
      name.trim() !== existingProfile.name
    ) {
      setError(`Name change is on cooldown for ${cooldownDays} more day(s).`);
      return;
    }
    const cleanUser = normalizeUsername(username);
    if (cleanUser.length < 3) {
      setError('Username must be at least 3 characters (letters, numbers, . or _).');
      return;
    }
    if (usernameValid === false) {
      setError('That username is already taken.');
      return;
    }
    if (customNumValid === false) {
      setError('That custom profile number is already taken.');
      return;
    }

    setSaving(true);
    try {
      await savePublicProfile({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        name: name.trim(),
        username: cleanUser,
        customProfileNumber: customProfileNumber.trim(),
        bio,
        location,
        avatarUrl,
        avatarMediaId,
        coverMediaId,
        whoCanSendRequests,
        profileLocked,
        enforceNameCooldown,
        previousName: existingProfile?.name,
        previousUsernameLower: existingProfile?.usernameLower,
        isNewProfile: !isEditing,
      });
      onComplete();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="w-full sm:max-w-lg bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto zynko-scroll">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-xl text-zinc-900 dark:text-zinc-50">
              {isEditing ? 'Edit Profile' : 'Complete Your Zynko Profile'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Customize your profile link, privacy, and appearance.
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Cover Preview */}
          <div className="relative h-24 rounded-2xl bg-gradient-to-r from-violet-600/20 via-indigo-500/20 to-blue-600/20 overflow-hidden border border-zinc-200 dark:border-zinc-800">
            {coverMediaId && (
              <MediaRenderer
                mediaId={coverMediaId}
                className="!rounded-none !h-full !max-h-none object-cover"
              />
            )}
            <label className="absolute bottom-2 right-2 px-3 py-1.5 rounded-xl bg-black/65 hover:bg-black/80 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer">
              {uploadingCover ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              <span>{uploadingCover ? 'Uploading...' : 'Cover'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleCoverUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex items-center gap-4">
            <Avatar
              name={name || 'Zynko'}
              avatarUrl={avatarUrl}
              avatarMediaId={avatarMediaId}
              size="lg"
            />
            <div className="space-y-1">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer min-h-[40px]">
                {uploadingAvatar ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                <span>{uploadingAvatar ? 'Uploading...' : 'Change Avatar'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Display Name
              </label>
              {cooldownDays > 0 && (
                <span className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Locked for {cooldownDays}d
                </span>
              )}
            </div>
            <input
              type="text"
              required
              disabled={isEditing && cooldownDays > 0}
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex Rahman"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm disabled:opacity-60"
            />
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 pt-0.5 cursor-pointer">
              <input
                type="checkbox"
                checked={enforceNameCooldown}
                onChange={(e) => setEnforceNameCooldown(e.target.checked)}
                className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-600"
              />
              <span>Enable 20-day cooldown between display name changes</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Username
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-zinc-400">
                  @
                </span>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={username}
                  onChange={(e) => setUsername(normalizeUsername(e.target.value))}
                  placeholder="alex_r"
                  className="w-full pl-8 pr-9 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2">
                  {checkingUsername ? (
                    <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                  ) : usernameValid === true ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : usernameValid === false ? (
                    <X className="w-4 h-4 text-red-500" />
                  ) : null}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <Hash className="w-3.5 h-3.5 text-zinc-400" />
                Custom Profile Number
              </label>
              <input
                type="text"
                maxLength={24}
                value={customProfileNumber}
                onChange={(e) =>
                  setCustomProfileNumber(normalizeCustomProfileNumber(e.target.value))
                }
                placeholder="e.g. 10042"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm"
              />
              {customNumValid === false && (
                <p className="text-[11px] text-red-500">Number already in use.</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Bio
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell people a little about yourself..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                Location
              </label>
              <input
                type="text"
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Dhaka, BD"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <Shield className="w-3.5 h-3.5 text-zinc-400" />
                Friend Requests
              </label>
              <select
                value={whoCanSendRequests}
                onChange={(e) => setWhoCanSendRequests(e.target.value as RequestPolicy)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm"
              >
                <option value="EVERYONE">Everyone</option>
                <option value="FRIENDS_OF_FRIENDS">Friends of Friends</option>
                <option value="NOBODY">Nobody</option>
              </select>
            </div>
          </div>

          {/* Lock Profile toggle */}
          <label className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-3 cursor-pointer">
            <div className="flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Lock Profile (Friends-Only Privacy)
                </div>
                <div className="text-[11px] text-zinc-500">
                  Only your friends can see your posts, bio details, and photos.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={profileLocked}
              onChange={(e) => setProfileLocked(e.target.checked)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-600"
            />
          </label>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={
              saving ||
              uploadingAvatar ||
              uploadingCover ||
              usernameValid === false ||
              customNumValid === false
            }
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 hover:opacity-95 disabled:opacity-50 text-white font-medium text-sm transition-opacity cursor-pointer"
          >
            {saving ? 'Saving Profile...' : isEditing ? 'Save Changes' : 'Start Using Zynko'}
          </button>
        </form>
      </div>
    </div>
  );
};
