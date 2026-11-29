import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Ban,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Mic,
  Send,
  Smile,
  Square,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  compressImageToJpegBase64,
  formatRelativeTime,
  pairId,
  readAudioAsBase64,
  readVideoAsBase64,
  toMillis,
} from '../lib/utils';
import {
  createGroupChat,
  sendChatMessage,
  sendGroupMessage,
} from '../lib/zynkoApi';
import {
  ConversationDoc,
  GroupDoc,
  MediaMimeType,
  MessageDoc,
  PublicProfile,
} from '../types/zynko';
import { Avatar, MediaRenderer } from './MediaRenderer';

interface MessengerViewProps {
  currentUid: string;
  currentName: string;
  conversations: ConversationDoc[];
  groups: GroupDoc[];
  profiles: PublicProfile[];
  blockedIds: string[];
  initialTargetUid?: string | null;
  initialGroupId?: string | null;
  onOpenProfile?: (uid: string) => void;
  onImageClick: (src: string) => void;
}

const STICKERS = ['💜', '🔥', '😂', '🎉', '✨', '🙌', '🥳', '💯', '😍', '🤝'];

export const MessengerView: React.FC<MessengerViewProps> = ({
  currentUid,
  currentName,
  conversations,
  groups,
  profiles,
  blockedIds,
  initialTargetUid,
  initialGroupId,
  onOpenProfile,
  onImageClick,
}) => {
  const [threadMode, setThreadMode] = useState<'dm' | 'group'>(
    initialGroupId ? 'group' : 'dm'
  );
  const [selectedUid, setSelectedUid] = useState<string | null>(
    initialTargetUid || null
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    initialGroupId || null
  );

  const [messages, setMessages] = useState<MessageDoc[]>([]);
  const [text, setText] = useState('');
  const [pendingMedia, setPendingMedia] = useState<{
    mimeType: MediaMimeType;
    dataBase64: string;
    previewUrl: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [showNewPicker, setShowNewPicker] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [error, setError] = useState('');

  // Group creation state
  const [groupName, setGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const bottomRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const vidRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialTargetUid) {
      setThreadMode('dm');
      setSelectedUid(initialTargetUid);
      setSelectedGroupId(null);
    }
  }, [initialTargetUid]);

  useEffect(() => {
    if (initialGroupId) {
      setThreadMode('group');
      setSelectedGroupId(initialGroupId);
      setSelectedUid(null);
    }
  }, [initialGroupId]);

  const [extraProfiles, setExtraProfiles] = useState<Map<string, PublicProfile>>(
    () => new Map()
  );
  const fetchedUidsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const missing = new Set<string>();
    const existingIds = new Set(profiles.map((p) => p.userId));
    conversations.forEach((conv) => {
      conv.participantIds?.forEach((id) => {
        if (id && id !== currentUid && !existingIds.has(id) && !fetchedUidsRef.current.has(id)) {
          missing.add(id);
        }
      });
    });
    if (selectedUid && !existingIds.has(selectedUid) && !fetchedUidsRef.current.has(selectedUid)) {
      missing.add(selectedUid);
    }
    if (missing.size === 0) return;

    missing.forEach(async (uid) => {
      fetchedUidsRef.current.add(uid);
      try {
        const profSnap = await getDoc(doc(db, 'public_profiles', uid));
        if (profSnap.exists()) {
          const data = profSnap.data() as PublicProfile;
          setExtraProfiles((prev) => {
            const next = new Map(prev);
            next.set(uid, { ...data, userId: uid });
            return next;
          });
          return;
        }
      } catch {
        // Ignore and try users doc
      }
      try {
        const userSnap = await getDoc(doc(db, 'users', uid));
        if (userSnap.exists()) {
          const u = userSnap.data() as Record<string, unknown>;
          const fallbackName = String(
            u.name || u.displayName || u.username || (typeof u.email === 'string' ? u.email.split('@')[0] : '') || `User ${uid.slice(0, 6)}`
          );
          setExtraProfiles((prev) => {
            const next = new Map(prev);
            next.set(uid, {
              userId: uid,
              name: fallbackName,
              username: String(u.username || uid.slice(0, 8)),
              usernameLower: String(u.username || uid.slice(0, 8)).toLowerCase(),
              bio: String(u.bio || ''),
              location: String(u.location || ''),
              avatarMediaId: String(u.avatarMediaId || ''),
              avatarUrl: String(u.avatarUrl || u.photoUrl || u.photoURL || ''),
              coverMediaId: String(u.coverMediaId || ''),
              friendsCount: 0,
              followersCount: 0,
              followingCount: 0,
              postsCount: 0,
              online: Boolean(u.online),
              accountStatus: (u.accountStatus as PublicProfile['accountStatus']) || 'ACTIVE',
              whoCanSendRequests: 'EVERYONE',
            });
            return next;
          });
        }
      } catch {
        // Ignore
      }
    });
  }, [conversations, profiles, currentUid, selectedUid]);

  const profileMap = useMemo(() => {
    const map = new Map<string, PublicProfile>();
    extraProfiles.forEach((p, k) => map.set(k, p));
    profiles.forEach((p) => map.set(p.userId, p));
    return map;
  }, [profiles, extraProfiles]);

  const activeConvId =
    threadMode === 'dm' && selectedUid ? pairId(currentUid, selectedUid) : null;

  useEffect(() => {
    const targetPath =
      threadMode === 'group' && selectedGroupId
        ? collection(db, 'groups', selectedGroupId, 'messages')
        : activeConvId
          ? collection(db, 'conversations', activeConvId, 'messages')
          : null;

    if (!targetPath) {
      setMessages([]);
      return;
    }

    const q = query(targetPath, limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: MessageDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MessageDoc, 'id'>),
        }));
        list.sort((a, b) => {
          const aTs = toMillis(a.createdAt || (a as unknown as { timestamp?: number }).timestamp);
          const bTs = toMillis(b.createdAt || (b as unknown as { timestamp?: number }).timestamp);
          return aTs - bTs;
        });
        setMessages(list);
        setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'messages', true);
      }
    );
    return () => unsub();
  }, [threadMode, activeConvId, selectedGroupId]);

  const isBlockedThread =
    threadMode === 'dm' && selectedUid ? blockedIds.includes(selectedUid) : false;

  const handleAttachImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const base64 = await compressImageToJpegBase64(file, 1024, 0.78);
      setPendingMedia({
        mimeType: 'image/jpeg',
        dataBase64: base64,
        previewUrl: `data:image/jpeg;base64,${base64}`,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to attach image.');
    }
    e.target.value = '';
  };

  const handleAttachVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const base64 = await readVideoAsBase64(file);
      setPendingMedia({
        mimeType: 'video/mp4',
        dataBase64: base64,
        previewUrl: `data:video/mp4;base64,${base64}`,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to attach video.');
    }
    e.target.value = '';
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/mp4' });
        try {
          const b64 = await readAudioAsBase64(blob);
          setPendingMedia({
            mimeType: 'audio/mp4',
            dataBase64: b64,
            previewUrl: URL.createObjectURL(blob),
          });
        } catch (err: unknown) {
          setError(err instanceof Error ? err.message : 'Voice note too large.');
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  const handleSend = async (e: React.FormEvent, sticker?: string) => {
    e.preventDefault();
    if (isBlockedThread || sending) return;
    if (!sticker && !text.trim() && !pendingMedia) return;

    setSending(true);
    setError('');
    try {
      if (threadMode === 'dm' && selectedUid) {
        await sendChatMessage({
          senderUid: currentUid,
          senderName: currentName,
          recipientUid: selectedUid,
          text: sticker ? '' : text,
          sticker,
          mediaItem: pendingMedia
            ? { mimeType: pendingMedia.mimeType, dataBase64: pendingMedia.dataBase64 }
            : null,
        });
      } else if (threadMode === 'group' && selectedGroupId) {
        await sendGroupMessage({
          groupId: selectedGroupId,
          senderUid: currentUid,
          senderName: currentName,
          text: sticker ? '' : text,
          sticker,
          mediaItem: pendingMedia
            ? { mimeType: pendingMedia.mimeType, dataBase64: pendingMedia.dataBase64 }
            : null,
        });
      }
      if (!sticker) {
        setText('');
        setPendingMedia(null);
      }
      setShowStickers(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Message failed to send.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    const gid = await createGroupChat({
      creatorUid: currentUid,
      name: groupName,
      memberIds: groupMembers,
    });
    setGroupName('');
    setGroupMembers([]);
    setShowCreateGroup(false);
    setThreadMode('group');
    setSelectedGroupId(gid);
    setSelectedUid(null);
  };

  const selectedProfile = selectedUid ? profileMap.get(selectedUid) : null;
  const selectedSenderFallbackName = useMemo(() => {
    if (!selectedUid) return '';
    const msg = messages.find((m) => m.senderId === selectedUid && m.senderName);
    return msg?.senderName || '';
  }, [messages, selectedUid]);
  const selectedGroup = groups.find((g) => g.id === selectedGroupId) || null;
  const hasSelection = Boolean(selectedUid || selectedGroupId);

  const availablePeople = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return Array.from(profileMap.values()).filter(
      (p) =>
        p.userId !== currentUid &&
        p.accountStatus !== 'BANNED' &&
        p.accountStatus !== 'REMOVED' &&
        !blockedIds.includes(p.userId) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q) ||
          p.userId.toLowerCase().includes(q))
    );
  }, [profileMap, currentUid, blockedIds, pickerSearch]);

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-11rem)] md:h-[calc(100vh-7.5rem)] min-h-[500px]">
      {/* Left Pane: Chats & Groups */}
      <div
        className={`md:col-span-5 lg:col-span-4 border-r border-zinc-200/80 dark:border-zinc-800/80 flex flex-col min-h-0 ${
          hasSelection ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-zinc-100 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display font-bold text-lg text-zinc-900 dark:text-zinc-50">
              Messenger
            </h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowCreateGroup((v) => !v);
                  setShowNewPicker(false);
                }}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Group
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNewPicker((v) => !v);
                  setShowCreateGroup(false);
                }}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                Chat
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-xs font-medium">
            <button
              type="button"
              onClick={() => setThreadMode('dm')}
              className={`py-1.5 rounded-lg cursor-pointer ${
                threadMode === 'dm'
                  ? 'bg-white dark:bg-zinc-900 shadow-sm text-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-500'
              }`}
            >
              Direct ({conversations.length})
            </button>
            <button
              type="button"
              onClick={() => setThreadMode('group')}
              className={`py-1.5 rounded-lg cursor-pointer ${
                threadMode === 'group'
                  ? 'bg-white dark:bg-zinc-900 shadow-sm text-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-500'
              }`}
            >
              Groups ({groups.length})
            </button>
          </div>
        </div>

        {showNewPicker && (
          <div className="p-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 space-y-2">
            <input
              type="text"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Pick someone to message..."
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
            />
            <div className="max-h-40 overflow-y-auto space-y-1 zynko-scroll">
              {availablePeople.map((p) => (
                <button
                  key={p.userId}
                  type="button"
                  onClick={() => {
                    setThreadMode('dm');
                    setSelectedUid(p.userId);
                    setSelectedGroupId(null);
                    setShowNewPicker(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white dark:hover:bg-zinc-800 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Avatar
                    name={p.name}
                    avatarUrl={p.avatarUrl}
                    avatarMediaId={p.avatarMediaId}
                    online={p.online}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{p.name}</div>
                    <div className="text-[11px] text-zinc-500 truncate">@{p.username}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {showCreateGroup && (
          <form
            onSubmit={handleCreateGroup}
            className="p-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 space-y-2"
          >
            <input
              type="text"
              required
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name..."
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
            />
            <div className="max-h-32 overflow-y-auto space-y-1 zynko-scroll">
              {availablePeople.map((p) => (
                <label
                  key={p.userId}
                  className="flex items-center gap-2 px-2 py-1 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={groupMembers.includes(p.userId)}
                    onChange={(e) =>
                      setGroupMembers((prev) =>
                        e.target.checked
                          ? [...prev, p.userId]
                          : prev.filter((id) => id !== p.userId)
                      )
                    }
                  />
                  <span className="truncate">{p.name}</span>
                </label>
              ))}
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Create Group ({groupMembers.length + 1})
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto zynko-scroll divide-y divide-zinc-100 dark:divide-zinc-800/60">
          {threadMode === 'dm' ? (
            conversations.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No direct conversations yet.
              </div>
            ) : (
              conversations.map((conv) => {
                const otherUid =
                  conv.participantIds?.find((id) => id !== currentUid) ||
                  (conv.id.includes('_')
                    ? conv.id.split('_').find((part) => part !== currentUid)
                    : '') ||
                  conv.participantIds?.[0] ||
                  '';
                const other = profileMap.get(otherUid);
                const convAny = conv as unknown as Record<string, unknown>;
                const participantNames = convAny.participantNames as
                  | Record<string, string>
                  | undefined;
                const displayName =
                  other?.name ||
                  participantNames?.[otherUid] ||
                  (otherUid ? `ID: ${otherUid.slice(0, 10)}` : 'Zynko User');
                const previewMsg =
                  conv.lastMessage ||
                  (convAny.lastText as string | undefined) ||
                  (convAny.lastMessageText as string | undefined) ||
                  'Start a conversation';
                const isSelected = otherUid === selectedUid;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedUid(otherUid);
                      setSelectedGroupId(null);
                    }}
                    className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <Avatar
                      name={displayName}
                      avatarUrl={other?.avatarUrl}
                      avatarMediaId={other?.avatarMediaId}
                      online={other?.online}
                      size="md"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm truncate">
                          {displayName}
                          <span className="ml-1.5 text-[11px] font-normal text-zinc-500">
                            {other?.username
                              ? `@${other.username}`
                              : otherUid
                                ? `(${otherUid.slice(0, 6)})`
                                : ''}
                          </span>
                        </span>
                        <span className="text-[11px] text-zinc-400 shrink-0">
                          {formatRelativeTime(conv.lastMessageAt || conv.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {conv.lastSenderId === currentUid ? 'You: ' : ''}
                        {previewMsg}
                      </p>
                    </div>
                  </button>
                );
              })
            )
          ) : groups.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No group chats yet. Tap Group to create one.
            </div>
          ) : (
            groups.map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => {
                  setSelectedGroupId(grp.id);
                  setSelectedUid(null);
                }}
                className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  grp.id === selectedGroupId
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 text-white font-semibold flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{grp.name}</span>
                    <span className="text-[11px] text-zinc-400 shrink-0">
                      {grp.memberIds.length} members
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 truncate mt-0.5">
                    {grp.lastMessage || 'Group active'}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Pane: Thread */}
      <div
        className={`md:col-span-7 lg:col-span-8 flex flex-col min-h-0 ${
          hasSelection ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!hasSelection ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-zinc-500">
            Select a conversation or group chat.
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedUid(null);
                  setSelectedGroupId(null);
                }}
                aria-label="Back"
                className="md:hidden min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              {threadMode === 'dm' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedUid && onOpenProfile) onOpenProfile(selectedUid);
                  }}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <Avatar
                    name={
                      selectedProfile?.name ||
                      selectedSenderFallbackName ||
                      (selectedUid ? `ID: ${selectedUid.slice(0, 8)}` : 'Zynko User')
                    }
                    avatarUrl={selectedProfile?.avatarUrl}
                    avatarMediaId={selectedProfile?.avatarMediaId}
                    online={selectedProfile?.online}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {selectedProfile?.name ||
                        selectedSenderFallbackName ||
                        (selectedUid ? `ID: ${selectedUid.slice(0, 10)}` : 'Zynko User')}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {selectedProfile?.online
                        ? 'Online now'
                        : selectedProfile?.username
                          ? `@${selectedProfile.username}`
                          : selectedUid
                            ? `ID: ${selectedUid}`
                            : 'zynko'}
                    </div>
                  </div>
                </button>
              ) : (
                <>
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 text-white flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {selectedGroup?.name || 'Group Chat'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {selectedGroup?.memberIds.length || 0} members
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 zynko-scroll bg-zinc-50/50 dark:bg-zinc-950/30">
              {messages.length === 0 ? (
                <div className="text-center text-xs text-zinc-400 py-8">
                  Start the conversation.
                </div>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === currentUid;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      {!mine && threadMode === 'group' && (
                        <span className="text-[10px] text-zinc-500 px-1 mb-0.5">
                          {msg.senderName}
                        </span>
                      )}
                      {msg.sticker ? (
                        <div className="text-4xl py-1 px-2">{msg.sticker}</div>
                      ) : (
                        <div
                          className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm space-y-2 ${
                            mine
                              ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white rounded-br-md'
                              : 'bg-white dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-900 dark:text-zinc-100 rounded-bl-md'
                          }`}
                        >
                          {msg.mediaId && (
                            <MediaRenderer
                              mediaId={msg.mediaId}
                              mimeTypeHint={msg.mediaType}
                              onImageClick={onImageClick}
                              className="!max-h-60"
                            />
                          )}
                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {msg.text}
                            </p>
                          )}
                        </div>
                      )}
                      <span className="text-[10px] text-zinc-400 mt-1 px-1">
                        {formatRelativeTime(msg.createdAt)}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {isBlockedThread ? (
              <div className="p-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center gap-2 text-xs text-zinc-500">
                <Ban className="w-4 h-4 text-red-500" />
                <span>You have blocked this user. Unblock to resume messaging.</span>
              </div>
            ) : (
              <>
                {pendingMedia && (
                  <div className="px-4 pt-2 flex items-center gap-2 border-t border-zinc-100 dark:border-zinc-800">
                    <div className="relative rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-800 p-1">
                      {pendingMedia.mimeType.startsWith('audio') ? (
                        <audio src={pendingMedia.previewUrl} controls className="h-8 w-52" />
                      ) : pendingMedia.mimeType === 'video/mp4' ? (
                        <video src={pendingMedia.previewUrl} className="w-16 h-16 object-cover rounded-lg" />
                      ) : (
                        <img
                          src={pendingMedia.previewUrl}
                          alt="Preview"
                          className="w-16 h-16 object-cover rounded-lg"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingMedia(null)}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

                {showStickers && (
                  <div className="px-4 py-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2 overflow-x-auto">
                    {STICKERS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={(e) => handleSend(e, s)}
                        className="text-2xl p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                {error && <div className="px-4 py-1 text-xs text-red-500">{error}</div>}

                <form
                  onSubmit={(e) => handleSend(e)}
                  className="p-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-1"
                >
                  <input
                    ref={imgRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAttachImage}
                    className="hidden"
                  />
                  <input
                    ref={vidRef}
                    type="file"
                    accept="video/mp4,video/*"
                    onChange={handleAttachVideo}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imgRef.current?.click()}
                    aria-label="Send photo"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => vidRef.current?.click()}
                    aria-label="Send video"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <Film className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    aria-label="Voice note"
                    className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center cursor-pointer ${
                      recording
                        ? 'bg-red-600 text-white'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStickers((v) => !v)}
                    aria-label="Stickers"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    maxLength={3000}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={recording ? 'Recording voice note...' : 'Write a message...'}
                    className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!text.trim() && !pendingMedia)}
                    aria-label="Send message"
                    className="min-h-[42px] min-w-[42px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 disabled:opacity-45 text-white flex items-center justify-center cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                </form>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
