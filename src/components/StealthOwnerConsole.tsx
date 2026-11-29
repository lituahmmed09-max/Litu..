import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  Activity,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Film,
  Flag,
  Headphones,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquareOff,
  Music,
  Scale,
  Search,
  Send,
  Share2,
  ShieldAlert,
  Smartphone,
  Star,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  compressImageToJpegBase64,
  formatCountdown,
  formatRelativeTime,
  getCommentLimitState,
  isStealthOwner,
  readAudioAsBase64,
  toMillis,
} from '../lib/utils';
import {
  DurationUnit,
  InspectedUserActivity,
  ownerAddStoryMusic,
  ownerClearCommentLimit,
  ownerDeletePost,
  ownerDeleteStory,
  ownerDeleteStoryMusic,
  ownerInspectUserActivity,
  ownerModerateStory,
  ownerRemoveUserAccount,
  ownerResolveAppeal,
  ownerResolveReport,
  ownerSetCommentLimit,
  ownerSetNameCooldown,
  ownerSetPostFeatured,
  ownerSetPostModeration,
  ownerSetUserAccountStatus,
  ownerUpdateTicketStatus,
  replySupportTicket,
} from '../lib/zynkoApi';
import {
  AppealDoc,
  DEFAULT_COMMENT_LIMIT_NOTE,
  MediaMimeType,
  PostDoc,
  PublicProfile,
  ReportDoc,
  StoryDoc,
  StoryMusicDoc,
  SupportMessageDoc,
  SupportTicketDoc,
  UserDoc,
} from '../types/zynko';
import { Avatar, MediaRenderer } from './MediaRenderer';

interface StealthOwnerConsoleProps {
  currentUser: User;
  profiles: PublicProfile[];
  posts: PostDoc[];
  stories: StoryDoc[];
  storyMusic: StoryMusicDoc[];
  onImageClick: (src: string) => void;
  onToast: (msg: string) => void;
}

type OwnerTab =
  | 'devices'
  | 'users'
  | 'posts'
  | 'stories'
  | 'support'
  | 'appeals'
  | 'reports';

export const StealthOwnerConsole: React.FC<StealthOwnerConsoleProps> = ({
  currentUser,
  profiles,
  posts,
  stories,
  storyMusic,
  onImageClick,
  onToast,
}) => {
  const [tab, setTab] = useState<OwnerTab>('devices');
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [appeals, setAppeals] = useState<AppealDoc[]>([]);
  const [search, setSearch] = useState('');
  const [postFilter, setPostFilter] = useState<
    'all' | 'videos' | 'featured' | 'removed'
  >('all');
  const [nowMs, setNowMs] = useState(Date.now());

  // Comment limit modal state
  const [limitTarget, setLimitTarget] = useState<UserDoc | null>(null);
  const [limitAmount, setLimitAmount] = useState(10);
  const [limitUnit, setLimitUnit] = useState<DurationUnit>('minutes');
  const [limitNote, setLimitNote] = useState(DEFAULT_COMMENT_LIMIT_NOTE);
  const [savingLimit, setSavingLimit] = useState(false);

  // User inspector modal state
  const [inspectTarget, setInspectTarget] = useState<UserDoc | null>(null);
  const [inspectData, setInspectData] = useState<InspectedUserActivity | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectTab, setInspectTab] = useState<
    'likes' | 'comments' | 'shares' | 'watch'
  >('likes');

  // Support desk state
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketMessages, setTicketMessages] = useState<SupportMessageDoc[]>([]);
  const [ticketReplyText, setTicketReplyText] = useState('');
  const [ticketReplyPhotos, setTicketReplyPhotos] = useState<string[]>([]);
  const [sendingTicketReply, setSendingTicketReply] = useState(false);

  // Story music upload state
  const [musicTitle, setMusicTitle] = useState('');
  const [musicArtist, setMusicArtist] = useState('');
  const [musicAudioBase64, setMusicAudioBase64] = useState('');
  const [musicMimeType, setMusicMimeType] = useState<MediaMimeType>('audio/mp4');
  const [uploadingMusic, setUploadingMusic] = useState(false);

  const verifiedOwner = isStealthOwner(currentUser);

  // Live 1s ticker for comment limit countdowns
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!verifiedOwner) return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users')),
      (snap) => {
        setUsers(
          snap.docs.map((d) => ({
            userId: d.id,
            ...(d.data() as Omit<UserDoc, 'userId'>),
          }))
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'users', true);
      }
    );

    const unsubReports = onSnapshot(
      query(collection(db, 'reports')),
      (snap) => {
        const list: ReportDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ReportDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setReports(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'reports', true);
      }
    );

    const unsubTickets = onSnapshot(
      query(collection(db, 'support_tickets')),
      (snap) => {
        const list: SupportTicketDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupportTicketDoc, 'id'>),
        }));
        list.sort(
          (a, b) =>
            toMillis(b.updatedAt || b.createdAt) -
            toMillis(a.updatedAt || a.createdAt)
        );
        setTickets(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'support_tickets', true);
      }
    );

    const unsubAppeals = onSnapshot(
      query(collection(db, 'appeals')),
      (snap) => {
        const list: AppealDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AppealDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setAppeals(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appeals', true);
      }
    );

    return () => {
      unsubUsers();
      unsubReports();
      unsubTickets();
      unsubAppeals();
    };
  }, [verifiedOwner]);

  // Listen to selected support ticket thread
  useEffect(() => {
    if (!selectedTicketId || !verifiedOwner) {
      setTicketMessages([]);
      return;
    }
    const q = query(
      collection(db, 'support_tickets', selectedTicketId, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: SupportMessageDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupportMessageDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setTicketMessages(list);
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `support_tickets/${selectedTicketId}/messages`,
          true
        );
      }
    );
    return () => unsub();
  }, [selectedTicketId, verifiedOwner]);

  const profileMap = useMemo(() => {
    const map = new Map<string, PublicProfile>();
    profiles.forEach((p) => map.set(p.userId, p));
    return map;
  }, [profiles]);

  const usersMap = useMemo(() => {
    const map = new Map<string, UserDoc>();
    users.forEach((u) => map.set(u.userId, u));
    return map;
  }, [users]);

  const openUserInspector = async (targetUid: string) => {
    const foundUser =
      usersMap.get(targetUid) ||
      ({
        userId: targetUid,
        email: '',
        darkMode: false,
        language: 'en',
        blockedUserIds: [],
        whoCanSendRequests: 'EVERYONE',
        defaultPostVisibility: 'PUBLIC',
        accountStatus: 'ACTIVE',
        deviceId: '',
        deviceModel: '',
      } as UserDoc);

    setInspectTarget(foundUser);
    setInspectData(null);
    setInspectLoading(true);
    try {
      const data = await ownerInspectUserActivity(currentUser, targetUid, posts);
      setInspectData(data);
    } catch {
      onToast('Could not load full user activity');
    } finally {
      setInspectLoading(false);
    }
  };

  const openCommentLimitModal = (acc: UserDoc) => {
    setLimitTarget(acc);
    setLimitAmount(10);
    setLimitUnit('minutes');
    setLimitNote(acc.commentLimitNote || DEFAULT_COMMENT_LIMIT_NOTE);
  };

  const handleApplyCommentLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitTarget || savingLimit) return;
    setSavingLimit(true);
    try {
      await ownerSetCommentLimit(
        currentUser,
        limitTarget.userId,
        limitAmount,
        limitUnit,
        limitNote
      );
      onToast('Comment limit applied');
      setLimitTarget(null);
    } finally {
      setSavingLimit(false);
    }
  };

  const deviceGroups = useMemo(() => {
    const groups = new Map<
      string,
      { deviceId: string; deviceModel: string; accounts: UserDoc[] }
    >();

    for (const u of users) {
      const key = u.deviceId || 'unknown_device';
      const existing = groups.get(key);
      if (existing) {
        existing.accounts.push(u);
      } else {
        groups.set(key, {
          deviceId: key,
          deviceModel: u.deviceModel || 'Unknown Device',
          accounts: [u],
        });
      }
    }

    const q = search.trim().toLowerCase();
    return Array.from(groups.values())
      .filter((g) => {
        if (!q) return true;
        return (
          g.deviceId.toLowerCase().includes(q) ||
          g.deviceModel.toLowerCase().includes(q) ||
          g.accounts.some((a) => {
            const prof = profileMap.get(a.userId);
            return (
              a.email?.toLowerCase().includes(q) ||
              a.userId.toLowerCase().includes(q) ||
              prof?.name.toLowerCase().includes(q) ||
              prof?.username.toLowerCase().includes(q)
            );
          })
        );
      })
      .sort((a, b) => b.accounts.length - a.accounts.length);
  }, [users, search, profileMap]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      const prof = profileMap.get(u.userId);
      return (
        u.email?.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q) ||
        u.deviceId?.toLowerCase().includes(q) ||
        prof?.name.toLowerCase().includes(q) ||
        prof?.username.toLowerCase().includes(q) ||
        prof?.customProfileNumber?.toLowerCase().includes(q)
      );
    });
  }, [users, search, profileMap]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      if (
        postFilter === 'videos' &&
        !p.mediaTypes?.some((t) => t.startsWith('video'))
      ) {
        return false;
      }
      if (postFilter === 'featured' && !p.featured) return false;
      if (postFilter === 'removed' && p.moderationStatus !== 'REMOVED') return false;
      if (!q) return true;
      return (
        p.caption?.toLowerCase().includes(q) ||
        p.authorName?.toLowerCase().includes(q) ||
        p.authorUsername?.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [posts, postFilter, search]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (!q) return true;
      return (
        t.subject?.toLowerCase().includes(q) ||
        t.name?.toLowerCase().includes(q) ||
        t.email?.toLowerCase().includes(q) ||
        t.message?.toLowerCase().includes(q) ||
        t.userId?.toLowerCase().includes(q)
      );
    });
  }, [tickets, search]);

  const selectedTicket =
    tickets.find((t) => t.id === selectedTicketId) || null;

  const handleAddTicketReplyPhotos = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const encoded = await Promise.all(
      files.map((f) => compressImageToJpegBase64(f, 1100, 0.72))
    );
    setTicketReplyPhotos((prev) => [...prev, ...encoded]);
    e.target.value = '';
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (!ticketReplyText.trim() && ticketReplyPhotos.length === 0) return;
    setSendingTicketReply(true);
    try {
      await replySupportTicket({
        ticketId: selectedTicket.id,
        senderId: currentUser.uid,
        senderName: 'Zynko Support (Owner)',
        isOwner: true,
        text: ticketReplyText.trim() || 'Attachment sent',
        photoBase64List: ticketReplyPhotos,
      });
      setTicketReplyText('');
      setTicketReplyPhotos([]);
      onToast('Support reply sent');
    } finally {
      setSendingTicketReply(false);
    }
  };

  const handleMusicFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const b64 = await readAudioAsBase64(file);
      setMusicAudioBase64(b64);
      setMusicMimeType(file.type.includes('webm') ? 'audio/webm' : 'audio/mp4');
      if (!musicTitle) {
        setMusicTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Audio too large (max 680KB)');
    }
    e.target.value = '';
  };

  const handleUploadMusic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!musicTitle.trim() || uploadingMusic) return;
    setUploadingMusic(true);
    try {
      await ownerAddStoryMusic(currentUser, {
        title: musicTitle,
        artist: musicArtist || 'Zynko Library',
        audioBase64: musicAudioBase64 || undefined,
        mimeType: musicMimeType,
      });
      setMusicTitle('');
      setMusicArtist('');
      setMusicAudioBase64('');
      onToast('Story music track added');
    } finally {
      setUploadingMusic(false);
    }
  };

  if (!verifiedOwner) return null;

  const multiAccountDevicesCount = deviceGroups.filter(
    (g) => g.accounts.length > 1
  ).length;
  const openTicketsCount = tickets.filter((t) => t.status !== 'RESOLVED').length;
  const pendingAppealsCount = appeals.filter((a) => a.status === 'PENDING').length;
  const pendingReportsCount = reports.filter((r) => r.status !== 'RESOLVED').length;

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-bold text-xl text-zinc-900 dark:text-zinc-50">
                Owner Control Center
              </h1>
              <p className="text-xs text-zinc-500">
                Verified session · {users.length} accounts · {deviceGroups.length} devices ({multiAccountDevicesCount} multi-account)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl overflow-x-auto max-w-full">
            {(
              [
                { id: 'devices', label: 'Devices', icon: Smartphone },
                { id: 'users', label: `Users (${users.length})`, icon: Users },
                { id: 'posts', label: `Posts (${posts.length})`, icon: Film },
                { id: 'stories', label: `Stories (${stories.length})`, icon: Layers },
                {
                  id: 'support',
                  label: `Support (${openTicketsCount})`,
                  icon: Headphones,
                },
                {
                  id: 'appeals',
                  label: `Appeals (${pendingAppealsCount})`,
                  icon: Scale,
                },
                {
                  id: 'reports',
                  label: `Reports (${pendingReportsCount})`,
                  icon: Flag,
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    tab === item.id
                      ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email, uid, deviceId, username, number, ticket, or caption..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
        </div>
      </div>

      {/* Multi-Account Device Groups */}
      {tab === 'devices' && (
        <div className="space-y-3">
          {deviceGroups.map((group) => {
            const isMulti = group.accounts.length > 1;
            return (
              <div
                key={group.deviceId}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-100 dark:border-zinc-800">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                        {group.deviceModel}
                      </span>
                      {isMulti && (
                        <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                          · {group.accounts.length} accounts on device
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 truncate mt-0.5">
                      deviceId: {group.deviceId}
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                    {group.accounts.length} account
                    {group.accounts.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                  {group.accounts.map((acc) => {
                    const prof = profileMap.get(acc.userId);
                    return (
                      <div
                        key={acc.userId}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            name={prof?.name || acc.email || 'User'}
                            avatarUrl={prof?.avatarUrl}
                            avatarMediaId={prof?.avatarMediaId}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                              {prof?.name || 'No public profile'}{' '}
                              {prof?.username ? (
                                <span className="text-xs text-zinc-500">
                                  @{prof.username}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-zinc-500 truncate">
                              {acc.email} ·{' '}
                              <span
                                className={
                                  acc.accountStatus === 'ACTIVE'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400 font-medium'
                                }
                              >
                                {acc.accountStatus || 'ACTIVE'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <UserActionButtons
                          currentUser={currentUser}
                          acc={acc}
                          prof={prof}
                          nowMs={nowMs}
                          onOpenCommentLimit={() => openCommentLimitModal(acc)}
                          onInspect={() => openUserInspector(acc.userId)}
                          onToast={onToast}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Users Directory */}
      {tab === 'users' && (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl divide-y divide-zinc-100 dark:divide-zinc-800">
          {filteredUsers.map((acc) => {
            const prof = profileMap.get(acc.userId);
            const limit = getCommentLimitState(acc, nowMs);
            return (
              <div
                key={acc.userId}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    name={prof?.name || acc.email || 'User'}
                    avatarUrl={prof?.avatarUrl}
                    avatarMediaId={prof?.avatarMediaId}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                      {prof?.name || acc.email}{' '}
                      {prof?.username && (
                        <span className="text-xs font-normal text-zinc-500">
                          @{prof.username}
                        </span>
                      )}
                      {prof?.customProfileNumber && (
                        <span className="text-xs font-mono text-indigo-500 ml-1.5">
                          #{prof.customProfileNumber}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500 truncate">
                      {acc.email} · {acc.deviceModel || 'Unknown'} ·{' '}
                      <span
                        className={
                          acc.accountStatus === 'ACTIVE'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400 font-semibold'
                        }
                      >
                        {acc.accountStatus || 'ACTIVE'}
                      </span>
                      {limit.limited && (
                        <span className="ml-2 text-amber-600 dark:text-amber-400 font-medium">
                          · Comment Limit:{' '}
                          {limit.permanent
                            ? 'Permanent'
                            : limit.untilMs
                              ? formatCountdown(limit.untilMs, nowMs)
                              : ''}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-400 truncate">
                      uid: {acc.userId}
                    </div>
                  </div>
                </div>

                <UserActionButtons
                  currentUser={currentUser}
                  acc={acc}
                  prof={prof}
                  nowMs={nowMs}
                  onOpenCommentLimit={() => openCommentLimitModal(acc)}
                  onInspect={() => openUserInspector(acc.userId)}
                  onToast={onToast}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Posts & Videos Moderation */}
      {tab === 'posts' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl w-fit">
            {(
              [
                { id: 'all', label: 'All Posts' },
                { id: 'videos', label: 'Videos' },
                { id: 'featured', label: 'Featured' },
                { id: 'removed', label: 'Hidden' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPostFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  postFilter === f.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredPosts.map((post) => (
            <div
              key={post.id}
              className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {post.authorName} (@{post.authorUsername})
                  </div>
                  <div className="text-xs text-zinc-500">
                    {formatRelativeTime(post.createdAt)} · {post.visibility} ·{' '}
                    <span
                      className={
                        post.moderationStatus === 'REMOVED'
                          ? 'text-red-500 font-semibold'
                          : 'text-emerald-600'
                      }
                    >
                      {post.moderationStatus || 'ACTIVE'}
                    </span>
                    {post.featured ? ' · Featured' : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await ownerSetPostFeatured(
                        currentUser,
                        post.id,
                        !post.featured
                      );
                      onToast(post.featured ? 'Post unfeatured' : 'Post featured');
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer ${
                      post.featured
                        ? 'bg-indigo-600 text-white'
                        : 'border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    {post.featured ? 'Unfeature' : 'Feature'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const next =
                        post.moderationStatus === 'REMOVED' ? 'ACTIVE' : 'REMOVED';
                      await ownerSetPostModeration(currentUser, post.id, next);
                      onToast(next === 'REMOVED' ? 'Post hidden' : 'Post restored');
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1 cursor-pointer"
                  >
                    {post.moderationStatus === 'REMOVED' ? (
                      <>
                        <Eye className="w-3.5 h-3.5" /> Restore
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" /> Hide
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await ownerDeletePost(currentUser, post.id, post.mediaIds);
                      onToast('Post deleted permanently');
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {post.caption && (
                <p className="text-sm text-zinc-700 dark:text-zinc-300">
                  {post.caption}
                </p>
              )}

              {post.mediaIds?.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {post.mediaIds.map((mId, idx) => (
                    <MediaRenderer
                      key={`${mId}_${idx}`}
                      mediaId={mId}
                      mimeTypeHint={post.mediaTypes?.[idx]}
                      className="!max-h-64"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Stories & Story Music Moderation */}
      {tab === 'stories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-3">
            <h2 className="font-display font-bold text-sm text-zinc-900 dark:text-zinc-100">
              Active &amp; Recent Stories ({stories.length})
            </h2>
            {stories.length === 0 ? (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 text-center text-xs text-zinc-500">
                No stories found.
              </div>
            ) : (
              stories.map((story) => (
                <div
                  key={story.id}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {story.authorName} (@{story.authorUsername}) · {story.type}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {formatRelativeTime(story.createdAt)} ·{' '}
                        {story.viewsCount || 0} views ·{' '}
                        <span
                          className={
                            story.moderationStatus === 'REMOVED'
                              ? 'text-red-500 font-semibold'
                              : 'text-emerald-600'
                          }
                        >
                          {story.moderationStatus || 'ACTIVE'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const next =
                            story.moderationStatus === 'REMOVED'
                              ? 'ACTIVE'
                              : 'REMOVED';
                          await ownerModerateStory(currentUser, story.id, next);
                          onToast(
                            next === 'REMOVED' ? 'Story hidden' : 'Story restored'
                          );
                        }}
                        className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-amber-600 cursor-pointer"
                      >
                        {story.moderationStatus === 'REMOVED' ? 'Restore' : 'Hide'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerDeleteStory(currentUser, story.id);
                          onToast('Story deleted');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {story.caption && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-300">
                      {story.caption}
                    </p>
                  )}

                  {story.mediaIds?.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {story.mediaIds.slice(0, 6).map((mId, idx) => (
                        <MediaRenderer
                          key={`${mId}_${idx}`}
                          mediaId={mId}
                          mimeTypeHint={story.mediaTypes?.[idx]}
                          onImageClick={onImageClick}
                          className="!max-h-36"
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="font-display font-bold text-sm text-zinc-900 dark:text-zinc-100">
                  Story Music Library ({storyMusic.length})
                </h2>
              </div>

              <form onSubmit={handleUploadMusic} className="space-y-2.5">
                <input
                  type="text"
                  required
                  value={musicTitle}
                  onChange={(e) => setMusicTitle(e.target.value)}
                  placeholder="Track title (e.g., Midnight Echo)"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
                />
                <input
                  type="text"
                  value={musicArtist}
                  onChange={(e) => setMusicArtist(e.target.value)}
                  placeholder="Artist name"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
                />
                <label className="w-full px-3 py-2 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-xs text-zinc-600 dark:text-zinc-300 flex items-center justify-center gap-2 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800">
                  <Upload className="w-4 h-4" />
                  {musicAudioBase64
                    ? 'Audio loaded (ready)'
                    : 'Upload Audio Clip (MP3/M4A <= 680KB)'}
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleMusicFileSelect}
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!musicTitle.trim() || uploadingMusic}
                  className="w-full min-h-[40px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {uploadingMusic ? 'Adding...' : 'Add Story Music Track'}
                </button>
              </form>

              <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                {storyMusic.map((track) => (
                  <div
                    key={track.id}
                    className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {track.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {track.artist || 'Zynko Library'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerDeleteStoryMusic(currentUser, track.id);
                          onToast('Track removed');
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {track.mediaId && (
                      <MediaRenderer
                        mediaId={track.mediaId}
                        mimeTypeHint="audio/mp4"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer Service Support Desk */}
      {tab === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[680px] overflow-y-auto zynko-scroll">
            {filteredTickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No support tickets yet.
              </div>
            ) : (
              filteredTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTicketId(t.id)}
                  className={`w-full p-4 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50 space-y-1.5 cursor-pointer ${
                    selectedTicketId === t.id
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {t.subject}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                        t.status === 'RESOLVED'
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : t.status === 'IN_PROGRESS'
                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate">
                    {t.name} ({t.email}) · {formatRelativeTime(t.updatedAt || t.createdAt)}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl flex flex-col min-h-[480px] max-h-[680px] overflow-hidden">
            {!selectedTicket ? (
              <div className="flex-1 flex flex-col items-center justify-center text-xs text-zinc-500 p-8">
                <Headphones className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mb-2" />
                Select a customer service ticket to inspect photos and reply live.
              </div>
            ) : (
              <>
                <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                      {selectedTicket.subject}
                    </h3>
                    <p className="text-xs text-zinc-500 truncate">
                      {selectedTicket.name} · {selectedTicket.email}
                      {selectedTicket.userId ? ` · uid: ${selectedTicket.userId}` : ' · Pre-login guest'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedTicket.userId && (
                      <button
                        type="button"
                        onClick={() => openUserInspector(selectedTicket.userId!)}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        Inspect User
                      </button>
                    )}
                    <select
                      value={selectedTicket.status}
                      onChange={async (e) => {
                        const status = e.target.value as SupportTicketDoc['status'];
                        await ownerUpdateTicketStatus(
                          currentUser,
                          selectedTicket.id,
                          status
                        );
                        onToast(`Ticket marked ${status}`);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                    </select>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto zynko-scroll p-4 space-y-3">
                  {ticketMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.isOwner ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 space-y-2 ${
                          msg.isOwner
                            ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                        }`}
                      >
                        <div className="text-[10px] opacity-75 font-semibold">
                          {msg.senderName} · {formatRelativeTime(msg.createdAt)}
                        </div>
                        {msg.text && (
                          <p className="text-xs sm:text-sm whitespace-pre-wrap">
                            {msg.text}
                          </p>
                        )}
                        {msg.attachmentMediaIds &&
                          msg.attachmentMediaIds.length > 0 && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {msg.attachmentMediaIds.map((mId, i) => (
                                <MediaRenderer
                                  key={`${mId}_${i}`}
                                  mediaId={mId}
                                  mimeTypeHint="image/jpeg"
                                  onImageClick={onImageClick}
                                  className="!max-h-40 rounded-xl"
                                />
                              ))}
                            </div>
                          )}
                        {msg.attachmentsInline &&
                          msg.attachmentsInline.length > 0 && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {msg.attachmentsInline.map((b64, i) => {
                                const src = `data:image/jpeg;base64,${b64}`;
                                return (
                                  <img
                                    key={i}
                                    src={src}
                                    alt="Ticket attachment"
                                    onClick={() => onImageClick(src)}
                                    className="w-full max-h-40 object-cover rounded-xl cursor-zoom-in"
                                  />
                                );
                              })}
                            </div>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleSendTicketReply}
                  className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2"
                >
                  {ticketReplyPhotos.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {ticketReplyPhotos.map((b64, idx) => (
                        <div key={idx} className="relative w-12 h-12 shrink-0">
                          <img
                            src={`data:image/jpeg;base64,${b64}`}
                            alt=""
                            className="w-full h-full object-cover rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setTicketReplyPhotos((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-black text-white flex items-center justify-center"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <label className="min-h-[40px] min-w-[40px] rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center cursor-pointer text-zinc-500">
                      <ImageIcon className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleAddTicketReplyPhotos}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      value={ticketReplyText}
                      onChange={(e) => setTicketReplyText(e.target.value)}
                      placeholder="Reply to customer as Support..."
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs sm:text-sm focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={
                        sendingTicketReply ||
                        (!ticketReplyText.trim() &&
                          ticketReplyPhotos.length === 0)
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Appeals Queue */}
      {tab === 'appeals' && (
        <div className="space-y-2.5">
          {appeals.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-zinc-500">
              No appeals submitted.
            </div>
          ) : (
            appeals.map((ap) => (
              <div
                key={ap.id}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {ap.userName || ap.email || ap.userId} ·{' '}
                    <span className="text-indigo-600 dark:text-indigo-400">
                      {ap.type}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-700 dark:text-zinc-300">
                    {ap.reason}
                  </p>
                  <div className="text-[11px] font-mono text-zinc-500">
                    uid: {ap.userId} · {formatRelativeTime(ap.createdAt)} · Status:{' '}
                    {ap.status}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openUserInspector(ap.userId)}
                    className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium cursor-pointer"
                  >
                    Inspect User
                  </button>
                  {ap.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerResolveAppeal(
                            currentUser,
                            ap,
                            'APPROVED',
                            'Approved by Owner'
                          );
                          onToast('Appeal approved & restriction cleared');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerResolveAppeal(
                            currentUser,
                            ap,
                            'REJECTED',
                            'Declined by Owner'
                          );
                          onToast('Appeal rejected');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Reports Queue */}
      {tab === 'reports' && (
        <div className="space-y-2.5">
          {reports.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-zinc-500">
              No reports submitted.
            </div>
          ) : (
            reports.map((rep) => (
              <div
                key={rep.id}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {rep.targetType}: {rep.reason}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    targetId: {rep.targetId} · reporter: {rep.reporterId} ·{' '}
                    {rep.status || 'PENDING'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {rep.targetType === 'POST' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await ownerSetPostModeration(
                          currentUser,
                          rep.targetId,
                          'REMOVED'
                        );
                        await ownerResolveReport(currentUser, rep.id);
                        onToast('Post hidden and report resolved');
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-medium cursor-pointer"
                    >
                      Hide Post
                    </button>
                  )}
                  {rep.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await ownerResolveReport(currentUser, rep.id);
                        onToast('Report resolved');
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Comment Limit Modal */}
      {limitTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleApplyCommentLimit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquareOff className="w-5 h-5 text-amber-500" />
                <h2 className="font-display font-bold text-base">
                  Set Comment Limit
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLimitTarget(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-zinc-500">
              Target:{' '}
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {profileMap.get(limitTarget.userId)?.name || limitTarget.email}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Duration Amount
                </label>
                <input
                  type="number"
                  min={1}
                  disabled={limitUnit === 'permanent'}
                  value={limitAmount}
                  onChange={(e) => setLimitAmount(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm disabled:opacity-40"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Unit
                </label>
                <select
                  value={limitUnit}
                  onChange={(e) => setLimitUnit(e.target.value as DurationUnit)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm"
                >
                  <option value="seconds">Seconds</option>
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                  <option value="months">Months</option>
                  <option value="permanent">Permanent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Custom Warning Note
              </label>
              <textarea
                rows={3}
                value={limitNote}
                onChange={(e) => setLimitNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  await ownerClearCommentLimit(currentUser, limitTarget.userId);
                  onToast('Comment limit removed');
                  setLimitTarget(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-xs font-medium cursor-pointer"
              >
                Restore Comments
              </button>
              <button
                type="submit"
                disabled={savingLimit}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingLimit ? 'Saving...' : 'Apply Limit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner User Inspector Modal */}
      {inspectTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Activity className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-base truncate">
                    User Activity Inspector
                  </h2>
                  <p className="text-xs text-zinc-500 truncate">
                    {profileMap.get(inspectTarget.userId)?.name ||
                      inspectTarget.email ||
                      inspectTarget.userId}{' '}
                    ({inspectTarget.userId})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Name Cooldown Owner Controls */}
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-zinc-500" />
                <span>
                  20-day Name Cooldown:{' '}
                  <strong>
                    {inspectTarget.enforceNameCooldown ? 'Enabled' : 'Off'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const next = !inspectTarget.enforceNameCooldown;
                    await ownerSetNameCooldown(
                      currentUser,
                      inspectTarget.userId,
                      next,
                      false
                    );
                    setInspectTarget({
                      ...inspectTarget,
                      enforceNameCooldown: next,
                    });
                    onToast(`Name cooldown ${next ? 'enabled' : 'disabled'}`);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 font-medium cursor-pointer"
                >
                  Toggle Cooldown
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await ownerSetNameCooldown(
                      currentUser,
                      inspectTarget.userId,
                      Boolean(inspectTarget.enforceNameCooldown),
                      true
                    );
                    onToast('Name change timer reset');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
                >
                  Reset 20d Timer
                </button>
              </div>
            </div>

            <div className="px-4 pt-3 flex items-center gap-1.5">
              {(
                [
                  {
                    id: 'likes',
                    label: `Likes (${inspectData?.likedPosts.length || 0})`,
                    icon: Heart,
                  },
                  {
                    id: 'comments',
                    label: `Comments (${inspectData?.comments.length || 0})`,
                    icon: MessageCircle,
                  },
                  {
                    id: 'shares',
                    label: `Shares (${inspectData?.sharedPosts.length || 0})`,
                    icon: Share2,
                  },
                  {
                    id: 'watch',
                    label: `Watch History (${inspectData?.watchHistory.length || 0})`,
                    icon: Film,
                  },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInspectTab(t.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                      inspectTab === t.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto zynko-scroll p-4 space-y-2">
              {inspectLoading || !inspectData ? (
                <div className="py-12 flex items-center justify-center text-zinc-500 text-xs gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading user activity...
                </div>
              ) : inspectTab === 'likes' ? (
                inspectData.likedPosts.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-6">
                    No liked posts recorded.
                  </p>
                ) : (
                  inspectData.likedPosts.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-xs space-y-0.5"
                    >
                      <div className="font-semibold">
                        Post by {item.authorName || item.authorId} ·{' '}
                        {formatRelativeTime(item.likedAt)}
                      </div>
                      <p className="text-zinc-600 dark:text-zinc-300 line-clamp-2">
                        {item.caption || '(Media post)'}
                      </p>
                    </div>
                  ))
                )
              ) : inspectTab === 'comments' ? (
                inspectData.comments.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-6">
                    No comments found on recent posts.
                  </p>
                ) : (
                  inspectData.comments.map((c) => (
                    <div
                      key={c.commentId}
                      className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-xs space-y-0.5"
                    >
                      <div className="font-semibold">
                        Comment: &ldquo;{c.text}&rdquo;
                      </div>
                      <div className="text-zinc-500">
                        On post: {c.postCaption || c.postId}
                      </div>
                    </div>
                  ))
                )
              ) : inspectTab === 'shares' ? (
                inspectData.sharedPosts.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-6">
                    No shared posts recorded.
                  </p>
                ) : (
                  inspectData.sharedPosts.map((sp) => (
                    <div
                      key={sp.id}
                      className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-xs space-y-0.5"
                    >
                      <div className="font-semibold">
                        {sp.sharedCaption || 'Shared post'} ·{' '}
                        {formatRelativeTime(sp.createdAt)}
                      </div>
                      <p className="text-zinc-500 line-clamp-2">{sp.caption}</p>
                    </div>
                  ))
                )
              ) : inspectData.watchHistory.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">
                  No video watch history recorded.
                </p>
              ) : (
                inspectData.watchHistory.map((wh) => (
                  <div
                    key={wh.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-xs space-y-0.5"
                  >
                    <div className="font-semibold">
                      Watched video by {wh.authorName || wh.authorId} ·{' '}
                      {formatRelativeTime(wh.watchedAt)}
                    </div>
                    <p className="text-zinc-500 line-clamp-2">
                      {wh.caption || wh.postId}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const UserActionButtons: React.FC<{
  currentUser: User;
  acc: UserDoc;
  prof?: PublicProfile;
  nowMs: number;
  onOpenCommentLimit: () => void;
  onInspect: () => void;
  onToast: (msg: string) => void;
}> = ({
  currentUser,
  acc,
  prof,
  nowMs,
  onOpenCommentLimit,
  onInspect,
  onToast,
}) => {
  const isSelf = acc.userId === currentUser.uid;
  if (isSelf) {
    return (
      <span className="text-xs text-zinc-400 font-medium">Owner Session</span>
    );
  }
  const isLocked = acc.accountStatus === 'LOCKED';
  const isBanned = acc.accountStatus === 'BANNED';
  const limit = getCommentLimitState(acc, nowMs);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={onInspect}
        className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
      >
        <Activity className="w-3.5 h-3.5" />
        Inspect
      </button>

      <button
        type="button"
        onClick={onOpenCommentLimit}
        className={`min-h-[34px] px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer ${
          limit.limited
            ? 'bg-amber-600 text-white'
            : 'border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
        }`}
      >
        <MessageSquareOff className="w-3.5 h-3.5" />
        {limit.limited ? 'Limited' : 'Comment Limit'}
      </button>

      <button
        type="button"
        onClick={async () => {
          const next = isLocked ? 'ACTIVE' : 'LOCKED';
          await ownerSetUserAccountStatus(currentUser, acc.userId, next);
          onToast(next === 'LOCKED' ? 'Account locked' : 'Account unlocked');
        }}
        className="min-h-[34px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-1 cursor-pointer"
      >
        {isLocked ? (
          <>
            <Unlock className="w-3.5 h-3.5 text-emerald-500" /> Unlock
          </>
        ) : (
          <>
            <Lock className="w-3.5 h-3.5 text-amber-500" /> Lock
          </>
        )}
      </button>

      <button
        type="button"
        onClick={async () => {
          const next = isBanned ? 'ACTIVE' : 'BANNED';
          await ownerSetUserAccountStatus(currentUser, acc.userId, next);
          onToast(next === 'BANNED' ? 'Account banned' : 'Account restored');
        }}
        className={`min-h-[34px] px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer ${
          isBanned
            ? 'bg-emerald-600 text-white'
            : 'bg-amber-600/15 text-amber-700 dark:text-amber-300'
        }`}
      >
        <Ban className="w-3.5 h-3.5" />
        {isBanned ? 'Unban' : 'Ban'}
      </button>

      <button
        type="button"
        onClick={async () => {
          await ownerRemoveUserAccount(
            currentUser,
            acc.userId,
            prof?.usernameLower
          );
          onToast('User account removed');
        }}
        className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Remove
      </button>
    </div>
  );
};
