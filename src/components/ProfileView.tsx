import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Ban,
  Check,
  Copy,
  Edit3,
  Flag,
  Hash,
  Link2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  Settings,
  Shield,
  Sun,
  Unlock,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { getCanonicalProfileUrl, getCustomNumberProfileUrl } from '../lib/utils';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  sendFriendRequest,
  submitReport,
  toggleBlockUser,
  toggleFollowUser,
  unfriendUser,
  updateUserSettings,
} from '../lib/zynkoApi';
import { PostDoc, PostVisibility, PublicProfile, UserDoc } from '../types/zynko';
import { Avatar, MediaRenderer } from './MediaRenderer';
import { PostCard } from './PostCard';

interface ProfileViewProps {
  targetProfile: PublicProfile;
  currentUid: string;
  currentUser: User;
  currentUserDoc: UserDoc | null;
  currentProfile: PublicProfile | null;
  posts: PostDoc[];
  profilesMap: Map<string, PublicProfile>;
  friendIds: string[];
  isFriend: boolean;
  isFollowing: boolean;
  hasOutgoingRequest: boolean;
  hasIncomingRequest: boolean;
  isBlocked: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onEditProfile: () => void;
  onOpenSettings: () => void;
  onStartChat: (uid: string) => void;
  onOpenProfile: (uid: string) => void;
  onHashtagClick: (hashtag: string) => void;
  onImageClick: (src: string) => void;
  onOpenGallery: (mediaIds: string[], index: number) => void;
  onSignOut: () => void;
  onToast: (msg: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  targetProfile,
  currentUid,
  currentUser,
  currentUserDoc,
  currentProfile,
  posts,
  profilesMap,
  friendIds,
  isFriend,
  isFollowing,
  hasOutgoingRequest,
  hasIncomingRequest,
  isBlocked,
  darkMode,
  onToggleDarkMode,
  onEditProfile,
  onOpenSettings,
  onStartChat,
  onOpenProfile,
  onHashtagClick,
  onImageClick,
  onOpenGallery,
  onSignOut,
  onToast,
}) => {
  const isOwn = targetProfile.userId === currentUid;
  const isLockedFromViewer = Boolean(targetProfile.profileLocked) && !isOwn && !isFriend;
  const [defaultVis, setDefaultVis] = useState<PostVisibility>(
    currentUserDoc?.defaultPostVisibility || 'PUBLIC'
  );
  const [copiedKey, setCopiedKey] = useState<'username' | 'number' | null>(null);

  const canonicalUrl = getCanonicalProfileUrl(targetProfile);
  const customNumUrl = targetProfile.customProfileNumber
    ? getCustomNumberProfileUrl(targetProfile)
    : null;

  const copyLink = async (url: string, key: 'username' | 'number') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      onToast(`Copied ${url}`);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onToast(url);
    }
  };

  return (
    <div className="space-y-4">
      {/* Profile Card */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl overflow-hidden">
        {/* Cover */}
        <div className="h-32 sm:h-44 bg-gradient-to-r from-violet-600/25 via-indigo-600/20 to-blue-600/25 dark:from-violet-950/60 dark:via-indigo-950/50 dark:to-blue-950/60 relative">
          {!isLockedFromViewer && targetProfile.coverMediaId && (
            <MediaRenderer
              mediaId={targetProfile.coverMediaId}
              className="!rounded-none !h-full !max-h-none object-cover"
            />
          )}
          {targetProfile.profileLocked && (
            <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-sm text-white text-[11px] font-medium flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Locked Profile
            </div>
          )}
        </div>

        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-10 sm:-mt-12 relative z-10">
            <Avatar
              name={targetProfile.name}
              avatarUrl={targetProfile.avatarUrl}
              avatarMediaId={targetProfile.avatarMediaId}
              online={isLockedFromViewer ? false : targetProfile.online}
              size="xl"
              className="ring-4 ring-white dark:ring-zinc-900 rounded-full"
            />

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {isOwn ? (
                <>
                  <button
                    type="button"
                    onClick={onEditProfile}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                    Edit Profile
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Settings className="w-4 h-4" />
                    Settings
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  {currentProfile && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleFollowUser({
                          followerProfile: currentProfile,
                          targetUid: targetProfile.userId,
                          isCurrentlyFollowing: isFollowing,
                        })
                      }
                      className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                        isFollowing
                          ? 'border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
                          : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      }`}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}

                  {isFriend ? (
                    <button
                      type="button"
                      onClick={() => unfriendUser(currentUid, targetProfile.userId)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4 text-emerald-500" />
                      Friends
                    </button>
                  ) : hasIncomingRequest && currentProfile ? (
                    <button
                      type="button"
                      onClick={() =>
                        acceptFriendRequest({
                          fromUid: targetProfile.userId,
                          toProfile: currentProfile,
                        })
                      }
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium cursor-pointer"
                    >
                      Accept Request
                    </button>
                  ) : hasOutgoingRequest ? (
                    <button
                      type="button"
                      onClick={() =>
                        cancelFriendRequest(currentUid, targetProfile.userId)
                      }
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-500 flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserMinus className="w-4 h-4" />
                      Cancel Request
                    </button>
                  ) : (
                    targetProfile.whoCanSendRequests !== 'NOBODY' &&
                    currentProfile && (
                      <button
                        type="button"
                        onClick={async () => {
                          await sendFriendRequest({
                            fromProfile: currentProfile,
                            toUid: targetProfile.userId,
                          });
                          onToast('Friend request sent');
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        Add Friend
                      </button>
                    )
                  )}

                  {!isBlocked && (
                    <button
                      type="button"
                      onClick={() => onStartChat(targetProfile.userId)}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Message
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="mt-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display font-bold text-2xl text-zinc-900 dark:text-zinc-50">
                {targetProfile.name}
              </h1>
              {targetProfile.customProfileNumber && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-xs font-mono font-medium">
                  <Hash className="w-3 h-3" />
                  {targetProfile.customProfileNumber}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>@{targetProfile.username}</span>
              {!isLockedFromViewer && targetProfile.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {targetProfile.location}
                  </span>
                </>
              )}
            </div>

            {!isLockedFromViewer && targetProfile.bio && (
              <p className="text-sm text-zinc-700 dark:text-zinc-300 pt-1 leading-relaxed">
                {targetProfile.bio}
              </p>
            )}
          </div>

          {/* Shareable Zynko Profile Links */}
          <div className="mt-4 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-xs text-zinc-600 dark:text-zinc-300">
              <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="font-mono truncate">{canonicalUrl}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copyLink(canonicalUrl, 'username')}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'username' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Copy Profile Link
              </button>
              {customNumUrl && customNumUrl !== canonicalUrl && (
                <button
                  type="button"
                  onClick={() => copyLink(customNumUrl, 'number')}
                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'number' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Hash className="w-3.5 h-3.5" />
                  )}
                  Copy #{targetProfile.customProfileNumber}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 pt-4 mt-4 border-t border-zinc-100 dark:border-zinc-800 text-center">
            <div>
              <div className="font-display font-bold text-base text-zinc-900 dark:text-zinc-100 tabular-nums">
                {Math.max(0, targetProfile.friendsCount || 0)}
              </div>
              <div className="text-[11px] text-zinc-500">Friends</div>
            </div>
            <div>
              <div className="font-display font-bold text-base text-zinc-900 dark:text-zinc-100 tabular-nums">
                {Math.max(0, targetProfile.followersCount || 0)}
              </div>
              <div className="text-[11px] text-zinc-500">Followers</div>
            </div>
            <div>
              <div className="font-display font-bold text-base text-zinc-900 dark:text-zinc-100 tabular-nums">
                {Math.max(0, targetProfile.followingCount || 0)}
              </div>
              <div className="text-[11px] text-zinc-500">Following</div>
            </div>
            <div>
              <div className="font-display font-bold text-base text-zinc-900 dark:text-zinc-100 tabular-nums">
                {isLockedFromViewer ? '—' : posts.length}
              </div>
              <div className="text-[11px] text-zinc-500">Posts</div>
            </div>
          </div>

          {!isOwn && (
            <div className="flex items-center justify-end gap-4 pt-3 mt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
              <button
                type="button"
                onClick={async () => {
                  await toggleBlockUser(currentUid, targetProfile.userId, isBlocked);
                  onToast(
                    isBlocked
                      ? 'User unblocked (removed likes/comments remain permanent)'
                      : 'User blocked & their likes/comments on your posts were permanently removed'
                  );
                }}
                className="text-zinc-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                {isBlocked ? 'Unblock' : 'Block'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await submitReport({
                    reporterId: currentUid,
                    targetType: 'USER',
                    targetId: targetProfile.userId,
                    reason: 'Profile review requested',
                  });
                  onToast('User reported');
                }}
                className="text-zinc-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
                Report
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Own Quick Controls Card */}
      {isOwn && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-100 flex items-center gap-2 cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
              {darkMode ? 'Light Mode' : 'Dark Mode'}
            </button>

            <button
              type="button"
              onClick={async () => {
                const next = !targetProfile.profileLocked;
                await updateUserSettings(currentUid, { profileLocked: next });
                onToast(
                  next
                    ? 'Profile locked (Friends only)'
                    : 'Profile unlocked'
                );
              }}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 cursor-pointer ${
                targetProfile.profileLocked
                  ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100'
              }`}
            >
              {targetProfile.profileLocked ? (
                <Lock className="w-4 h-4" />
              ) : (
                <Unlock className="w-4 h-4" />
              )}
              {targetProfile.profileLocked ? 'Profile Locked' : 'Lock Profile'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">Default visibility:</span>
            <select
              value={defaultVis}
              onChange={async (e) => {
                const next = e.target.value as PostVisibility;
                setDefaultVis(next);
                await updateUserSettings(currentUid, { defaultPostVisibility: next });
                onToast('Default visibility updated');
              }}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-100"
            >
              <option value="PUBLIC">Public</option>
              <option value="FRIENDS">Friends</option>
              <option value="ONLY_ME">Only Me</option>
            </select>
          </div>
        </div>
      )}

      {/* User's Posts or Locked Profile Notice */}
      {isLockedFromViewer ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-8 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <h2 className="font-display font-bold text-base text-zinc-900 dark:text-zinc-100">
            {targetProfile.name} locked their profile
          </h2>
          <p className="text-xs text-zinc-500 max-w-sm mx-auto leading-relaxed">
            Only friends can view {targetProfile.name}&apos;s posts, cover photo, bio details, and activity. Add them as a friend to connect.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-8 text-center text-sm text-zinc-500">
              No posts shared yet.
            </div>
          ) : (
            posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUid={currentUid}
                currentUser={currentUser}
                currentUserDoc={currentUserDoc}
                currentProfile={currentProfile}
                authorProfile={profilesMap.get(post.authorId)}
                friendIds={friendIds}
                onOpenProfile={onOpenProfile}
                onHashtagClick={onHashtagClick}
                onImageClick={onImageClick}
                onOpenGallery={onOpenGallery}
                onToast={onToast}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
