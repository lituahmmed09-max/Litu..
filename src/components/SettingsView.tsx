import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import {
  Download,
  Film,
  Headphones,
  Heart,
  History,
  Lock,
  LogOut,
  Moon,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { formatRelativeTime, getCommentLimitState, toMillis } from '../lib/utils';
import {
  clearAllWatchHistory,
  submitAppeal,
  updateUserSettings,
} from '../lib/zynkoApi';
import {
  ANDROID_APK_URL,
  LikedPostDoc,
  PostVisibility,
  PublicProfile,
  RequestPolicy,
  UserDoc,
  WatchHistoryDoc,
} from '../types/zynko';

interface SettingsViewProps {
  currentUid: string;
  userDoc: UserDoc | null;
  profile: PublicProfile | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenPost: (postId: string) => void;
  onOpenSupport: () => void;
  onSignOut: () => void;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUid,
  userDoc,
  profile,
  darkMode,
  onToggleDarkMode,
  onOpenPost,
  onOpenSupport,
  onSignOut,
  onToast,
}) => {
  const [watchHistory, setWatchHistory] = useState<WatchHistoryDoc[]>([]);
  const [likedPosts, setLikedPosts] = useState<LikedPostDoc[]>([]);
  const [historyTab, setHistoryTab] = useState<'watch' | 'likes'>('watch');
  const [appealText, setAppealText] = useState('');
  const [appealSent, setAppealSent] = useState(false);

  const limitState = getCommentLimitState(userDoc);

  useEffect(() => {
    const unsubWatch = onSnapshot(
      query(collection(db, 'users', currentUid, 'watchHistory')),
      (snap) => {
        const list: WatchHistoryDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WatchHistoryDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(b.watchedAt) - toMillis(a.watchedAt));
        setWatchHistory(list);
      },
      () => {}
    );

    const unsubLikes = onSnapshot(
      query(collection(db, 'users', currentUid, 'likedPosts')),
      (snap) => {
        const list: LikedPostDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LikedPostDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(b.likedAt) - toMillis(a.likedAt));
        setLikedPosts(list);
      },
      () => {}
    );

    return () => {
      unsubWatch();
      unsubLikes();
    };
  }, [currentUid]);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealText.trim()) return;
    await submitAppeal({
      userId: currentUid,
      email: userDoc?.email || '',
      userName: profile?.name || 'Zynko User',
      type: limitState.limited ? 'COMMENT_LIMIT' : 'ACCOUNT_STATUS',
      reason: appealText,
    });
    setAppealText('');
    setAppealSent(true);
    onToast('Appeal submitted for Owner review');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-5 space-y-4">
        <h1 className="font-display font-bold text-xl">Settings &amp; Activity</h1>

        {/* Android App Download Card */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Zynko for Android</div>
              <div className="text-xs text-white/80">
                Get the native Android APK synced with your live account.
              </div>
            </div>
          </div>
          <a
            href={ANDROID_APK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-indigo-700 font-semibold text-xs flex items-center gap-1.5 hover:bg-white/90 transition-colors"
          >
            <Download className="w-4 h-4" />
            Download Zynko Android App (APK)
          </a>
        </div>

        {/* Account & Privacy Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              Appearance
            </span>
            <span className="text-zinc-500">{darkMode ? 'Dark' : 'Light'}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const next = !(profile?.profileLocked ?? userDoc?.profileLocked);
              await updateUserSettings(currentUid, { profileLocked: next });
              onToast(next ? 'Profile locked (Friends-only)' : 'Profile unlocked');
            }}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-indigo-500" />
              Lock Profile
            </span>
            <span className="text-zinc-500">
              {profile?.profileLocked ? 'Locked' : 'Public'}
            </span>
          </button>

          <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">Default Post Visibility</span>
            <select
              value={userDoc?.defaultPostVisibility || 'PUBLIC'}
              onChange={async (e) => {
                await updateUserSettings(currentUid, {
                  defaultPostVisibility: e.target.value as PostVisibility,
                });
                onToast('Default visibility saved');
              }}
              className="bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1.5 rounded-lg"
            >
              <option value="PUBLIC">Public</option>
              <option value="FRIENDS">Friends</option>
              <option value="ONLY_ME">Only Me</option>
            </select>
          </div>

          <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2 text-xs">
            <span className="font-medium">Friend Requests</span>
            <select
              value={userDoc?.whoCanSendRequests || 'EVERYONE'}
              onChange={async (e) => {
                await updateUserSettings(currentUid, {
                  whoCanSendRequests: e.target.value as RequestPolicy,
                });
                onToast('Privacy updated');
              }}
              className="bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1.5 rounded-lg"
            >
              <option value="EVERYONE">Everyone</option>
              <option value="FRIENDS_OF_FRIENDS">Friends of Friends</option>
              <option value="NOBODY">Nobody</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={onOpenSupport}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Headphones className="w-4 h-4" />
            Customer Service
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Appeal Box when restricted */}
      {limitState.limited && (
        <form
          onSubmit={handleSubmitAppeal}
          className="bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-900 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
            <ShieldAlert className="w-4 h-4" />
            Submit Comment Limit Appeal
          </div>
          {appealSent ? (
            <p className="text-xs text-emerald-600">Appeal submitted to Owner Support.</p>
          ) : (
            <>
              <textarea
                rows={2}
                value={appealText}
                onChange={(e) => setAppealText(e.target.value)}
                placeholder="Explain why your comment limit should be reviewed..."
                className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-medium cursor-pointer"
              >
                Submit Appeal
              </button>
            </>
          )}
        </form>
      )}

      {/* Activity & History */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="font-display font-bold text-lg">Activity &amp; History</h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-xs font-medium">
              <button
                type="button"
                onClick={() => setHistoryTab('watch')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'watch'
                    ? 'bg-white dark:bg-zinc-900 shadow-sm text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Watch History ({watchHistory.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('likes')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'likes'
                    ? 'bg-white dark:bg-zinc-900 shadow-sm text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
                Liked Posts ({likedPosts.length})
              </button>
            </div>

            {historyTab === 'watch' && watchHistory.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await clearAllWatchHistory(currentUid);
                  onToast('Watch history cleared');
                }}
                className="px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All
              </button>
            )}
          </div>
        </div>

        {historyTab === 'watch' ? (
          watchHistory.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">
              No video watch history yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {watchHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenPost(item.postId)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40 px-2 rounded-xl cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {item.caption || `Video by ${item.authorName || 'Zynko User'}`}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {item.authorName} · Watched {formatRelativeTime(item.watchedAt)}
                    </div>
                  </div>
                  <Film className="w-4 h-4 text-indigo-500 shrink-0" />
                </button>
              ))}
            </div>
          )
        ) : likedPosts.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4 text-center">
            No liked posts recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {likedPosts.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenPost(item.postId)}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40 px-2 rounded-xl cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">
                    {item.caption || `Post by ${item.authorName || 'Zynko User'}`}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {item.authorName} · Liked {formatRelativeTime(item.likedAt)}
                  </div>
                </div>
                <Heart className="w-4 h-4 text-rose-500 fill-current shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
