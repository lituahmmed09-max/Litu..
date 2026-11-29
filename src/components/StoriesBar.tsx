import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  query,
} from 'firebase/firestore';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Grid,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Music,
  Plus,
  Send,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { getMediaById } from '../lib/mediaCache';
import {
  compressImageToJpegBase64,
  formatRelativeTime,
  readVideoAsBase64,
  toMillis,
} from '../lib/utils';
import {
  createStory,
  deleteOwnStory,
  reactToStory,
  recordStoryView,
  sendChatMessage,
} from '../lib/zynkoApi';
import {
  CollageLayout,
  MediaMimeType,
  PublicProfile,
  StoryDoc,
  StoryMusicDoc,
  StoryReactionDoc,
  StoryTextOverlay,
  StoryViewDoc,
} from '../types/zynko';
import { Avatar, buildDataUri, MediaRenderer } from './MediaRenderer';

interface StoriesBarProps {
  currentUid: string;
  currentProfile: PublicProfile | null;
  fallbackName: string;
  fallbackAvatarUrl: string;
  stories: StoryDoc[];
  storyMusic: StoryMusicDoc[];
  blockedIds: string[];
  onToast: (msg: string) => void;
  onReplySent?: (authorUid: string) => void;
}

const STORY_GRADIENTS = [
  'from-violet-600 via-indigo-600 to-blue-600',
  'from-fuchsia-600 via-purple-600 to-indigo-600',
  'from-blue-600 via-cyan-600 to-teal-500',
  'from-rose-500 via-pink-600 to-violet-600',
  'from-zinc-900 via-slate-800 to-indigo-950',
];

const REACTION_EMOJIS = ['❤️', '🔥', '😂', '😮', '😢', '👏'];

export const StoriesBar: React.FC<StoriesBarProps> = ({
  currentUid,
  currentProfile,
  fallbackName,
  fallbackAvatarUrl,
  stories,
  storyMusic,
  blockedIds,
  onToast,
}) => {
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [viewerAuthorId, setViewerAuthorId] = useState<string | null>(null);

  const activeStories = useMemo(() => {
    const now = Date.now();
    return stories
      .filter((s) => {
        if (s.moderationStatus === 'REMOVED') return false;
        if (blockedIds.includes(s.authorId)) return false;
        if (s.expiresAt) {
          const rawExp = toMillis(s.expiresAt);
          const expMs = rawExp > 0 && rawExp < 1e12 ? rawExp * 1000 : rawExp;
          if (expMs > 0 && expMs < now) return false;
        }
        const createdMs = toMillis(s.createdAt);
        if (!s.expiresAt && createdMs && now - createdMs > 24 * 60 * 60 * 1000) {
          return false;
        }
        return true;
      })
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [stories, blockedIds]);

  const groupedByAuthor = useMemo(() => {
    const map = new Map<string, StoryDoc[]>();
    for (const st of activeStories) {
      const arr = map.get(st.authorId) || [];
      arr.push(st);
      map.set(st.authorId, arr);
    }
    // Sort own stories first
    const entries = Array.from(map.entries());
    entries.sort((a, b) => {
      if (a[0] === currentUid) return -1;
      if (b[0] === currentUid) return 1;
      return toMillis(b[1][0]?.createdAt) - toMillis(a[1][0]?.createdAt);
    });
    return entries;
  }, [activeStories, currentUid]);

  return (
    <>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-3.5">
        <div className="flex items-center gap-3 overflow-x-auto zynko-scroll pb-1">
          {/* Create Story Tile */}
          <button
            type="button"
            onClick={() => setCreatorOpen(true)}
            className="flex flex-col items-center gap-1.5 shrink-0 w-18 cursor-pointer group"
          >
            <div className="w-15 h-15 rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 p-0.5 flex items-center justify-center shadow-sm group-hover:scale-[1.03] transition-transform">
              <div className="w-full h-full rounded-[14px] bg-white dark:bg-zinc-900 flex items-center justify-center">
                <Plus className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
              </div>
            </div>
            <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 truncate w-full text-center">
              Add Story
            </span>
          </button>

          {/* Author Story Rings */}
          {groupedByAuthor.map(([authorId, authorStories]) => {
            const first = authorStories[0];
            return (
              <button
                key={authorId}
                type="button"
                onClick={() => setViewerAuthorId(authorId)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-18 cursor-pointer group"
              >
                <div className="w-15 h-15 rounded-2xl bg-gradient-to-tr from-violet-600 via-indigo-500 to-sky-500 p-[2.5px] group-hover:scale-[1.03] transition-transform">
                  <div className="w-full h-full rounded-[13px] bg-white dark:bg-zinc-900 p-0.5 flex items-center justify-center overflow-hidden">
                    <Avatar
                      name={first.authorName}
                      avatarUrl={first.authorAvatarUrl}
                      avatarMediaId={first.authorAvatarMediaId}
                      size="md"
                      className="!w-full !h-full [&>img]:!rounded-[10px] [&>div]:!rounded-[10px]"
                    />
                  </div>
                </div>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 truncate w-full text-center">
                  {authorId === currentUid ? 'Your Story' : first.authorName.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {creatorOpen && (
        <StoryCreatorModal
          currentUid={currentUid}
          currentProfile={currentProfile}
          fallbackName={fallbackName}
          fallbackAvatarUrl={fallbackAvatarUrl}
          storyMusic={storyMusic}
          onClose={() => setCreatorOpen(false)}
          onCreated={() => {
            setCreatorOpen(false);
            onToast('Story published for 24h');
          }}
        />
      )}

      {viewerAuthorId && (
        <StoryViewerModal
          authorGroups={groupedByAuthor}
          initialAuthorId={viewerAuthorId}
          currentUid={currentUid}
          currentProfile={currentProfile}
          fallbackName={fallbackName}
          storyMusic={storyMusic}
          onClose={() => setViewerAuthorId(null)}
          onToast={onToast}
        />
      )}
    </>
  );
};

// ============================================================================
// Story Creator Modal (Text, Photo, Video, Unlimited Collage/Grid + Draggable Text + Music)
// ============================================================================

const StoryCreatorModal: React.FC<{
  currentUid: string;
  currentProfile: PublicProfile | null;
  fallbackName: string;
  fallbackAvatarUrl: string;
  storyMusic: StoryMusicDoc[];
  onClose: () => void;
  onCreated: () => void;
}> = ({
  currentUid,
  currentProfile,
  fallbackName,
  fallbackAvatarUrl,
  storyMusic,
  onClose,
  onCreated,
}) => {
  const [mode, setMode] = useState<'TEXT' | 'PHOTO' | 'VIDEO' | 'COLLAGE'>('TEXT');
  const [layout, setLayout] = useState<CollageLayout>('COLLAGE');
  const [gradientIdx, setGradientIdx] = useState(0);
  const [mediaItems, setMediaItems] = useState<
    Array<{ mimeType: MediaMimeType; dataBase64: string; previewUrl: string }>
  >([]);
  const [overlayText, setOverlayText] = useState('');
  const [overlayPos, setOverlayPos] = useState({ x: 50, y: 50 });
  const [overlayColor, setOverlayColor] = useState('#FFFFFF');
  const [overlayFont, setOverlayFont] = useState<'sans' | 'serif' | 'mono'>('sans');
  const [selectedMusicId, setSelectedMusicId] = useState('');
  const [dragging, setDragging] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');

  const canvasRef = useRef<HTMLDivElement>(null);

  const handlePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError('');
    try {
      const next: Array<{ mimeType: MediaMimeType; dataBase64: string; previewUrl: string }> = [];
      for (const f of files) {
        const b64 = await compressImageToJpegBase64(f, 960, 0.74);
        next.push({
          mimeType: 'image/jpeg',
          dataBase64: b64,
          previewUrl: `data:image/jpeg;base64,${b64}`,
        });
      }
      if (mode === 'PHOTO') {
        setMediaItems([next[0]]);
      } else {
        setMode('COLLAGE');
        setMediaItems((prev) => [...prev, ...next]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to process image.');
    }
    e.target.value = '';
  };

  const handleVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const b64 = await readVideoAsBase64(file);
      setMode('VIDEO');
      setMediaItems([
        {
          mimeType: 'video/mp4',
          dataBase64: b64,
          previewUrl: `data:video/mp4;base64,${b64}`,
        },
      ]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load video.');
    }
    e.target.value = '';
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.max(10, Math.min(90, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    setOverlayPos({ x, y });
  };

  const handlePublish = async () => {
    if (mode === 'TEXT' && !overlayText.trim()) {
      setError('Please enter text for your story.');
      return;
    }
    if (mode !== 'TEXT' && mediaItems.length === 0) {
      setError('Please select media for your story.');
      return;
    }
    setPublishing(true);
    setError('');
    try {
      const track = storyMusic.find((m) => m.id === selectedMusicId);
      const textOverlay: StoryTextOverlay | null = overlayText.trim()
        ? {
            text: overlayText.trim(),
            x: overlayPos.x,
            y: overlayPos.y,
            color: overlayColor,
            fontStyle: overlayFont,
          }
        : null;

      await createStory({
        authorId: currentUid,
        authorName: currentProfile?.name || fallbackName || 'Zynko User',
        authorUsername: currentProfile?.username || 'zynko',
        authorAvatarUrl: currentProfile?.avatarUrl || fallbackAvatarUrl || '',
        authorAvatarMediaId: currentProfile?.avatarMediaId || '',
        type: mediaItems.length > 1 ? 'COLLAGE' : mode,
        layout,
        mediaItems: mediaItems.map(({ mimeType, dataBase64 }) => ({
          mimeType,
          dataBase64,
        })),
        caption: overlayText.trim(),
        backgroundGradient: STORY_GRADIENTS[gradientIdx],
        textOverlay,
        musicId: track?.id,
        musicTitle: track?.title,
        musicArtist: track?.artist,
        musicMediaId: track?.mediaId,
      });
      onCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not publish story.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 overflow-hidden grid grid-cols-1 md:grid-cols-12 max-h-[94vh]">
        {/* Left: Interactive 9:16 Preview Canvas */}
        <div className="md:col-span-6 bg-zinc-950 p-4 flex items-center justify-center">
          <div
            ref={canvasRef}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDragging(false)}
            onPointerLeave={() => setDragging(false)}
            className={`relative w-full max-w-[270px] aspect-[9/16] rounded-2xl overflow-hidden bg-gradient-to-br ${STORY_GRADIENTS[gradientIdx]} select-none`}
          >
            {mediaItems.length === 1 && mediaItems[0].mimeType === 'video/mp4' ? (
              <video
                src={mediaItems[0].previewUrl}
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : mediaItems.length === 1 ? (
              <img
                src={mediaItems[0].previewUrl}
                alt="Story preview"
                className="w-full h-full object-cover"
              />
            ) : mediaItems.length > 1 ? (
              <div
                className={`w-full h-full grid gap-1 p-1 ${
                  layout === 'GRID' ? 'grid-cols-2' : 'grid-cols-6'
                }`}
              >
                {mediaItems.slice(0, 6).map((item, idx) => (
                  <img
                    key={idx}
                    src={item.previewUrl}
                    alt="Collage item"
                    className={`w-full h-full object-cover rounded-lg ${
                      layout === 'COLLAGE'
                        ? idx === 0
                          ? 'col-span-6'
                          : 'col-span-3'
                        : ''
                    }`}
                  />
                ))}
              </div>
            ) : null}

            {/* Draggable Styled Text Overlay */}
            {overlayText.trim() && (
              <div
                onPointerDown={() => setDragging(true)}
                style={{
                  left: `${overlayPos.x}%`,
                  top: `${overlayPos.y}%`,
                  color: overlayColor,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl bg-black/35 backdrop-blur-xs text-center max-w-[85%] break-words text-base font-bold cursor-grab active:cursor-grabbing ${
                  overlayFont === 'serif'
                    ? 'font-serif'
                    : overlayFont === 'mono'
                      ? 'font-mono'
                      : 'font-display'
                }`}
              >
                {overlayText}
              </div>
            )}
          </div>
        </div>

        {/* Right: Controls */}
        <div className="md:col-span-6 p-5 flex flex-col justify-between gap-4 overflow-y-auto zynko-scroll">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg">Create Story</h2>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Selector */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-[11px] font-medium">
              {(
                [
                  { id: 'TEXT', label: 'Text', icon: Type },
                  { id: 'PHOTO', label: 'Photo', icon: ImageIcon },
                  { id: 'COLLAGE', label: 'Collage', icon: LayoutGrid },
                  { id: 'VIDEO', label: 'Video', icon: Film },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMode(m.id);
                      if (m.id === 'TEXT') setMediaItems([]);
                    }}
                    className={`py-2 rounded-lg flex flex-col items-center gap-1 cursor-pointer ${
                      mode === m.id
                        ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                        : 'text-zinc-500'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            {mode === 'TEXT' && (
              <div className="flex items-center gap-2">
                {STORY_GRADIENTS.map((grad, idx) => (
                  <button
                    key={grad}
                    type="button"
                    onClick={() => setGradientIdx(idx)}
                    className={`w-7 h-7 rounded-full bg-gradient-to-br ${grad} ${
                      gradientIdx === idx ? 'ring-2 ring-offset-2 ring-indigo-600' : ''
                    }`}
                  />
                ))}
              </div>
            )}

            {(mode === 'PHOTO' || mode === 'COLLAGE') && (
              <div className="space-y-2">
                <label className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-indigo-400 text-xs font-medium text-indigo-600 dark:text-indigo-400 flex items-center justify-center gap-2 cursor-pointer hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30">
                  <ImageIcon className="w-4 h-4" />
                  {mode === 'COLLAGE'
                    ? `Add Unlimited Collage Photos (${mediaItems.length})`
                    : 'Choose Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple={mode === 'COLLAGE'}
                    onChange={handlePhotos}
                    className="hidden"
                  />
                </label>
                {mediaItems.length > 1 && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLayout('COLLAGE')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1 ${
                        layout === 'COLLAGE'
                          ? 'border-indigo-600 text-indigo-600'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" /> Collage
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayout('GRID')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1 ${
                        layout === 'GRID'
                          ? 'border-indigo-600 text-indigo-600'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5" /> Grid
                    </button>
                  </div>
                )}
              </div>
            )}

            {mode === 'VIDEO' && (
              <label className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-indigo-400 text-xs font-medium text-indigo-600 dark:text-indigo-400 flex items-center justify-center gap-2 cursor-pointer">
                <Film className="w-4 h-4" />
                Choose Short Video (MP4 ≤ 680 KB)
                <input
                  type="file"
                  accept="video/mp4,video/*"
                  onChange={handleVideo}
                  className="hidden"
                />
              </label>
            )}

            {/* Draggable Text Controls */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Draggable Styled Text (drag on preview)
              </label>
              <input
                type="text"
                maxLength={140}
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                placeholder="Type text to place on story..."
                className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {['#FFFFFF', '#FDE047', '#38BDF8', '#F472B6', '#18181B'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setOverlayColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-5 h-5 rounded-full border border-zinc-300 ${
                        overlayColor === c ? 'ring-2 ring-indigo-600' : ''
                      }`}
                    />
                  ))}
                </div>
                <select
                  value={overlayFont}
                  onChange={(e) => setOverlayFont(e.target.value as 'sans' | 'serif' | 'mono')}
                  className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs"
                >
                  <option value="sans">Sans</option>
                  <option value="serif">Serif</option>
                  <option value="mono">Mono</option>
                </select>
              </div>
            </div>

            {/* Music Selector */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <Music className="w-3.5 h-3.5 text-indigo-500" />
                Story Music
              </label>
              <select
                value={selectedMusicId}
                onChange={(e) => setSelectedMusicId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs"
              >
                <option value="">No music</option>
                {storyMusic.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} {m.artist ? `— ${m.artist}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>

          <button
            type="button"
            disabled={publishing}
            onClick={handlePublish}
            className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
            {publishing ? 'Publishing...' : 'Share Story (24h)'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Fullscreen Story Viewer
// ============================================================================

const StoryViewerModal: React.FC<{
  authorGroups: Array<[string, StoryDoc[]]>;
  initialAuthorId: string;
  currentUid: string;
  currentProfile: PublicProfile | null;
  fallbackName: string;
  storyMusic: StoryMusicDoc[];
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({
  authorGroups,
  initialAuthorId,
  currentUid,
  currentProfile,
  fallbackName,
  onClose,
  onToast,
}) => {
  const [groupIndex, setGroupIndex] = useState(() =>
    Math.max(0, authorGroups.findIndex(([id]) => id === initialAuthorId))
  );
  const [slideIndex, setSlideIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [views, setViews] = useState<StoryViewDoc[]>([]);
  const [reactions, setReactions] = useState<StoryReactionDoc[]>([]);
  const [showViewers, setShowViewers] = useState(false);
  const [musicSrc, setMusicSrc] = useState('');

  const currentGroup = authorGroups[groupIndex];
  const storiesList = currentGroup?.[1] || [];
  const story = storiesList[slideIndex];

  // Record view & load viewers/reactions/music
  useEffect(() => {
    if (!story) return;
    recordStoryView(story.id, currentUid, currentProfile, fallbackName);

    const unsubViews = onSnapshot(
      query(collection(db, 'stories', story.id, 'views')),
      (snap) => {
        setViews(snap.docs.map((d) => d.data() as StoryViewDoc));
      },
      () => {}
    );
    const unsubReacts = onSnapshot(
      query(collection(db, 'stories', story.id, 'reactions')),
      (snap) => {
        setReactions(snap.docs.map((d) => d.data() as StoryReactionDoc));
      },
      () => {}
    );

    setMusicSrc('');
    if (story.musicMediaId) {
      getMediaById(story.musicMediaId).then((m) => {
        if (m?.dataBase64) {
          setMusicSrc(buildDataUri(m.mimeType || 'audio/mp4', m.dataBase64));
        }
      });
    }

    return () => {
      unsubViews();
      unsubReacts();
    };
  }, [story?.id, currentUid]);

  if (!story) return null;

  const goNext = () => {
    if (slideIndex < storiesList.length - 1) {
      setSlideIndex((i) => i + 1);
    } else if (groupIndex < authorGroups.length - 1) {
      setGroupIndex((g) => g + 1);
      setSlideIndex(0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
    } else if (groupIndex > 0) {
      const prevGroup = authorGroups[groupIndex - 1];
      setGroupIndex((g) => g - 1);
      setSlideIndex(Math.max(0, prevGroup[1].length - 1));
    }
  };

  const handleReplyToMessenger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || story.authorId === currentUid) return;
    await sendChatMessage({
      senderUid: currentUid,
      senderName: currentProfile?.name || fallbackName,
      recipientUid: story.authorId,
      text: `Replied to your story: ${replyText.trim()}`,
      storyRefId: story.id,
    });
    setReplyText('');
    onToast('Reply sent to Messenger');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center p-0 sm:p-4">
      {musicSrc && <audio src={musicSrc} autoPlay loop className="hidden" />}

      <div className="relative w-full h-full sm:max-w-md sm:h-[88vh] sm:rounded-3xl overflow-hidden bg-zinc-900 flex flex-col">
        {/* Progress Bars */}
        <div className="absolute top-3 left-3 right-3 z-20 flex gap-1">
          {storiesList.map((s, idx) => (
            <div key={s.id} className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden">
              <div
                className={`h-full bg-white transition-all ${
                  idx < slideIndex ? 'w-full' : idx === slideIndex ? 'w-full' : 'w-0'
                }`}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="absolute top-6 left-3 right-3 z-20 flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              name={story.authorName}
              avatarUrl={story.authorAvatarUrl}
              avatarMediaId={story.authorAvatarMediaId}
              size="sm"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{story.authorName}</div>
              <div className="text-[11px] text-white/75 flex items-center gap-1.5 truncate">
                <span>{formatRelativeTime(story.createdAt)}</span>
                {story.musicTitle && (
                  <span className="inline-flex items-center gap-1 truncate">
                    · <Music className="w-3 h-3" /> {story.musicTitle}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {story.authorId === currentUid && (
              <button
                type="button"
                onClick={async () => {
                  await deleteOwnStory(story.id);
                  onToast('Story deleted');
                  onClose();
                }}
                className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-black/40 hover:bg-black/60 text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Story Canvas */}
        <div
          className={`relative flex-1 flex items-center justify-center bg-gradient-to-br ${
            story.backgroundGradient || 'from-violet-600 via-indigo-600 to-blue-600'
          }`}
        >
          {story.mediaIds && story.mediaIds.length === 1 && (
            <MediaRenderer
              mediaId={story.mediaIds[0]}
              mimeTypeHint={story.mediaTypes?.[0]}
              className="!w-full !h-full !max-h-none object-cover !rounded-none"
            />
          )}

          {story.mediaIds && story.mediaIds.length > 1 && (
            <div
              className={`w-full h-full grid gap-1 p-1 ${
                story.layout === 'GRID' ? 'grid-cols-2' : 'grid-cols-6'
              }`}
            >
              {story.mediaIds.slice(0, 6).map((mid, idx) => (
                <div
                  key={mid}
                  className={
                    story.layout === 'COLLAGE'
                      ? idx === 0
                        ? 'col-span-6 h-full'
                        : 'col-span-3 h-full'
                      : 'h-full'
                  }
                >
                  <MediaRenderer
                    mediaId={mid}
                    mimeTypeHint={story.mediaTypes?.[idx]}
                    className="!w-full !h-full !max-h-none object-cover"
                  />
                </div>
              ))}
            </div>
          )}

          {story.textOverlay?.text ? (
            <div
              style={{
                left: `${story.textOverlay.x}%`,
                top: `${story.textOverlay.y}%`,
                color: story.textOverlay.color || '#FFFFFF',
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 px-4 py-2 rounded-xl bg-black/35 text-center max-w-[85%] text-lg font-bold"
            >
              {story.textOverlay.text}
            </div>
          ) : (
            story.type === 'TEXT' &&
            story.caption && (
              <div className="px-6 text-center text-white font-display font-bold text-2xl">
                {story.caption}
              </div>
            )
          )}

          {/* Left/Right Navigation Tap Zones */}
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous story"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/30 text-white flex items-center justify-center z-10 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next story"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/30 text-white flex items-center justify-center z-10 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Footer: Reactions + Reply-to-Messenger + Viewers */}
        <div className="p-3 bg-black/85 space-y-2.5 z-20">
          {reactions.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-white/80 overflow-x-auto">
              {reactions.slice(0, 8).map((r, i) => (
                <span key={i} className="px-2 py-0.5 rounded-full bg-white/10">
                  {r.emoji} {r.userName?.split(' ')[0]}
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={async () => {
                    await reactToStory(
                      story.id,
                      currentUid,
                      currentProfile?.name || fallbackName,
                      emoji
                    );
                    onToast(`Reacted ${emoji}`);
                  }}
                  className="w-9 h-9 rounded-full hover:bg-white/15 text-lg flex items-center justify-center cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            {story.authorId === currentUid && (
              <button
                type="button"
                onClick={() => setShowViewers((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-white/15 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                {views.length}
              </button>
            )}
          </div>

          {story.authorId !== currentUid && (
            <form onSubmit={handleReplyToMessenger} className="flex items-center gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`Reply to ${story.authorName}...`}
                className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-white/15 text-white placeholder:text-white/60 text-xs focus:outline-none"
              />
              <button
                type="submit"
                disabled={!replyText.trim()}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-indigo-600 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>

        {/* Viewers Drawer */}
        {showViewers && (
          <div className="absolute inset-x-0 bottom-0 max-h-[60%] bg-zinc-900 border-t border-zinc-800 rounded-t-3xl p-4 z-30 overflow-y-auto space-y-2">
            <div className="flex items-center justify-between text-white">
              <span className="text-sm font-semibold">Viewers ({views.length})</span>
              <button type="button" onClick={() => setShowViewers(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {views.map((v) => (
              <div key={v.userId} className="flex items-center gap-2.5 py-1 text-white">
                <Avatar
                  name={v.userName}
                  avatarUrl={v.userAvatarUrl}
                  avatarMediaId={v.userAvatarMediaId}
                  size="xs"
                />
                <span className="text-xs font-medium">{v.userName}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
