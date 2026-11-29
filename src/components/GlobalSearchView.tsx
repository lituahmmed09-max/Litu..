import React, { useMemo } from 'react';
import { User } from 'firebase/auth';
import { Hash, Search, Users, X } from 'lucide-react';
import { GroupDoc, PostDoc, PublicProfile, UserDoc } from '../types/zynko';
import { Avatar } from './MediaRenderer';
import { PostCard } from './PostCard';

export type SearchTab = 'posts' | 'users' | 'groups';

interface GlobalSearchViewProps {
  queryText: string;
  onQueryChange: (val: string) => void;
  activeTab: SearchTab;
  onTabChange: (tab: SearchTab) => void;
  profiles: PublicProfile[];
  groups: GroupDoc[];
  posts: PostDoc[];
  currentUid: string;
  currentUser: User;
  currentUserDoc: UserDoc | null;
  currentProfile: PublicProfile | null;
  friendIds: string[];
  blockedIds: string[];
  onOpenProfile: (uid: string) => void;
  onOpenGroup: (groupId: string) => void;
  onHashtagClick: (tag: string) => void;
  onImageClick: (src: string) => void;
  onOpenGallery: (mediaIds: string[], index: number) => void;
  onToast: (msg: string) => void;
}

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  queryText,
  onQueryChange,
  activeTab,
  onTabChange,
  profiles,
  groups,
  posts,
  currentUid,
  currentUser,
  currentUserDoc,
  currentProfile,
  friendIds,
  blockedIds,
  onOpenProfile,
  onOpenGroup,
  onHashtagClick,
  onImageClick,
  onOpenGallery,
  onToast,
}) => {
  const profilesMap = useMemo(() => {
    const map = new Map<string, PublicProfile>();
    profiles.forEach((p) => map.set(p.userId, p));
    return map;
  }, [profiles]);

  const q = queryText.trim().toLowerCase();

  const matchingUsers = useMemo(() => {
    return profiles.filter((p) => {
      if (p.accountStatus === 'BANNED' || p.accountStatus === 'REMOVED') return false;
      if (blockedIds.includes(p.userId)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        (p.customProfileNumber || '').toLowerCase().includes(q) ||
        (p.bio || '').toLowerCase().includes(q) ||
        (p.location || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, blockedIds, q]);

  const matchingGroups = useMemo(() => {
    return groups.filter((g) => {
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q)
      );
    });
  }, [groups, q]);

  const matchingPosts = useMemo(() => {
    return posts.filter((p) => {
      if (p.moderationStatus === 'REMOVED') return false;
      if (blockedIds.includes(p.authorId)) return false;
      if (p.authorId !== currentUid) {
        if (p.visibility === 'ONLY_ME') return false;
        if (p.visibility === 'FRIENDS' && !friendIds.includes(p.authorId)) return false;
      }
      if (!q) return true;
      return (
        (p.caption || '').toLowerCase().includes(q) ||
        (p.sharedCaption || '').toLowerCase().includes(q) ||
        (p.authorName || '').toLowerCase().includes(q) ||
        (p.authorUsername || '').toLowerCase().includes(q) ||
        (p.hashtags || []).some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [posts, blockedIds, currentUid, friendIds, q]);

  // Trending hashtags extracted from visible posts
  const trendingHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of posts) {
      if (p.moderationStatus === 'REMOVED') continue;
      const matches = `${p.caption || ''} ${p.sharedCaption || ''}`.match(/#[a-zA-Z0-9_]+/g) || [];
      for (const m of matches) {
        const clean = m.toLowerCase();
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [posts]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search users, groups, posts, or #hashtags..."
            className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl">
          {(
            [
              { id: 'posts', label: `Posts (${matchingPosts.length})` },
              { id: 'users', label: `Users (${matchingUsers.length})` },
              { id: 'groups', label: `Groups (${matchingGroups.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                activeTab === t.id
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-sm'
                  : 'text-zinc-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {trendingHashtags.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pt-1 text-xs">
            <span className="text-zinc-400 flex items-center gap-1 shrink-0">
              <Hash className="w-3.5 h-3.5" /> Trending:
            </span>
            {trendingHashtags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onHashtagClick(tag)}
                className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline shrink-0 cursor-pointer"
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === 'posts' && (
        <div className="space-y-4">
          {matchingPosts.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-zinc-500">
              No matching posts or hashtags found.
            </div>
          ) : (
            matchingPosts.map((post) => (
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

      {activeTab === 'users' && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl divide-y divide-zinc-100 dark:divide-zinc-800">
          {matchingUsers.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">No matching users.</div>
          ) : (
            matchingUsers.map((u) => (
              <button
                key={u.userId}
                type="button"
                onClick={() => onOpenProfile(u.userId)}
                className="w-full p-4 flex items-center gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left cursor-pointer"
              >
                <Avatar
                  name={u.name}
                  avatarUrl={u.avatarUrl}
                  avatarMediaId={u.avatarMediaId}
                  online={u.online}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{u.name}</div>
                  <div className="text-xs text-zinc-500 truncate">
                    @{u.username}
                    {u.customProfileNumber ? ` · #${u.customProfileNumber}` : ''}
                    {u.location ? ` · ${u.location}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {activeTab === 'groups' && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl divide-y divide-zinc-100 dark:divide-zinc-800">
          {matchingGroups.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">No matching groups.</div>
          ) : (
            matchingGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onOpenGroup(g.id)}
                className="w-full p-4 flex items-center gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left cursor-pointer"
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{g.name}</div>
                  <div className="text-xs text-zinc-500 truncate">
                    {g.memberIds.length} members · {g.lastMessage || 'Active group'}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
