import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CornerDownRight,
  Eye,
  EyeOff,
  Flag,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  MessageSquare,
  MessageSquareOff,
  MoreHorizontal,
  Pin,
  PinOff,
  Send,
  Share2,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatCountdown,
  formatRelativeTime,
  getCommentLimitState,
  isStealthOwner,
  toMillis,
} from '../lib/utils';
import {
  addPostComment,
  clearExpiredCommentLimit,
  createPost,
  deleteOwnPost,
  deletePostCommentCascade,
  incrementPostShare,
  ownerDeletePost,
  ownerSetPostFeatured,
  ownerSetPostModeration,
  recordVideoWatch,
  setPostCommentsEnabled,
  setPostPinnedComment,
  submitReport,
  togglePostLike,
} from '../lib/zynkoApi';
import { CommentDoc, PostDoc, PublicProfile, UserDoc } from '../types/zynko';
import { Avatar, MediaRenderer } from './MediaRenderer';
import { RichText } from './RichText';

interface PostCardProps {
  post: PostDoc;
  currentUid: string;
  currentUser: User;
  currentUserDoc: UserDoc | null;
  currentProfile: PublicProfile | null;
  authorProfile?: PublicProfile;
  friendIds: string[];
  onOpenProfile: (uid: string) => void;
  onHashtagClick: (hashtag: string) => void;
  onImageClick: (src: string) => void;
  onOpenGallery: (mediaIds: string[], index: number) => void;
  onToast: (msg: string) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUid,
  currentUser,
  currentUserDoc,
  currentProfile,
  authorProfile,
  friendIds,
  onOpenProfile,
  onHashtagClick,
  onImageClick,
  onOpenGallery,
  onToast,
}) => {
  const [liked, setLiked] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentDoc[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<CommentDoc | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [sharingModal, setSharingModal] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());
  const watchRecordedRef = useRef(false);

  const ownerMode = isStealthOwner(currentUser);
  const isAuthor = post.authorId === currentUid;
  const commentsEnabled = post.commentsEnabled !== false;

  const limitState = getCommentLimitState(currentUserDoc, nowMs);

  // Live countdown ticker while comment limit is active
  useEffect(() => {
    if (!limitState.limited || limitState.permanent) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (limitState.untilMs && now >= limitState.untilMs) {
        clearExpiredCommentLimit(currentUid);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [limitState.limited, limitState.permanent, limitState.untilMs, currentUid]);

  // Also clear expired limit immediately if already expired
  useEffect(() => {
    if (limitState.expired) {
      clearExpiredCommentLimit(currentUid);
    }
  }, [limitState.expired, currentUid]);

  useEffect(() => {
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUid);
    const unsub = onSnapshot(
      likeRef,
      (snap) => {
        setLiked(snap.exists());
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `posts/${post.id}/likes/${currentUid}`, true);
      }
    );
    return () => unsub();
  }, [post.id, currentUid]);

  useEffect(() => {
    if (!showComments) return;
    const q = query(
      collection(db, 'posts', post.id, 'comments'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: CommentDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CommentDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setComments(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `posts/${post.id}/comments`, true);
      }
    );
    return () => unsub();
  }, [post.id, showComments]);

  const actorName = currentProfile?.name || currentUser.displayName || 'Zynko User';
  const actorUsername = currentProfile?.username || 'zynko';
  const actorAvatarUrl = currentProfile?.avatarUrl || currentUser.photoURL || '';
  const actorAvatarMediaId = currentProfile?.avatarMediaId || '';

  const handleLike = async () => {
    await togglePostLike({
      post,
      uid: currentUid,
      actorName,
      actorUsername,
      actorAvatarUrl,
      actorAvatarMediaId,
      currentlyLiked: liked,
    });
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsEnabled || limitState.limited) return;
    if (!commentText.trim() || submittingComment) return;
    setSubmittingComment(true);
    try {
      await addPostComment({
        post,
        authorId: currentUid,
        authorName: actorName,
        authorUsername: actorUsername,
        authorAvatarUrl: actorAvatarUrl,
        authorAvatarMediaId: actorAvatarMediaId,
        text: commentText,
        replyToCommentId: replyTarget?.id,
        replyToAuthorId: replyTarget?.authorId,
        replyToAuthorName: replyTarget?.authorName,
      });
      setCommentText('');
      setReplyTarget(null);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleCopyShareLink = async () => {
    await incrementPostShare(post.id);
    const url = `${window.location.origin}${window.location.pathname}?post=${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Post link copied');
    } catch {
      onToast('Share recorded');
    }
    setSharingModal(false);
  };

  const handleRepostToFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    await incrementPostShare(post.id);
    await createPost({
      authorId: currentUid,
      authorName: actorName,
      authorUsername: actorUsername,
      authorAvatarUrl: actorAvatarUrl,
      authorAvatarMediaId: actorAvatarMediaId,
      caption: post.caption,
      sharedCaption: shareNote || `Shared @${post.authorUsername}'s post`,
      sharedPostId: post.id,
      visibility: currentUserDoc?.defaultPostVisibility || 'PUBLIC',
      friendIds,
      mediaItems: [],
    });
    setShareNote('');
    setSharingModal(false);
    onToast('Shared to your feed');
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitReport({
      reporterId: currentUid,
      targetType: 'POST',
      targetId: post.id,
      targetAuthorId: post.authorId,
      reason: reportReason,
    });
    setReporting(false);
    setMenuOpen(false);
    onToast('Report submitted');
  };

  const handleVideoPlay = () => {
    if (watchRecordedRef.current) return;
    watchRecordedRef.current = true;
    recordVideoWatch(currentUid, post);
  };

  const displayAuthorName = authorProfile?.name || post.authorName || 'Zynko User';
  const displayUsername = authorProfile?.username || post.authorUsername || 'zynko';
  const displayAvatarUrl = authorProfile?.avatarUrl || post.authorAvatarUrl;
  const displayAvatarMediaId =
    authorProfile?.avatarMediaId || post.authorAvatarMediaId;

  const VisibilityIcon =
    post.visibility === 'FRIENDS'
      ? Users
      : post.visibility === 'ONLY_ME'
        ? Lock
        : Globe;

  const visibilityLabel =
    post.visibility === 'FRIENDS'
      ? 'Friends'
      : post.visibility === 'ONLY_ME'
        ? 'Only Me'
        : 'Public';

  // Separate pinned comment to top
  const topCommentsRaw = comments.filter((c) => !c.replyToCommentId);
  const topComments = [...topCommentsRaw].sort((a, b) => {
    if (a.id === post.pinnedCommentId) return -1;
    if (b.id === post.pinnedCommentId) return 1;
    return toMillis(a.createdAt) - toMillis(b.createdAt);
  });

  const repliesByParent = new Map<string, CommentDoc[]>();
  for (const c of comments) {
    if (c.replyToCommentId) {
      const arr = repliesByParent.get(c.replyToCommentId) || [];
      arr.push(c);
      repliesByParent.set(c.replyToCommentId, arr);
    }
  }

  const photoMediaIds = (post.mediaIds || []).filter(
    (_, idx) => !post.mediaTypes?.[idx]?.startsWith('video')
  );
  const isGridLayout = post.mediaLayout === 'GRID';

  return (
    <article className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800/80 rounded-2xl p-4 sm:p-5 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenProfile(post.authorId)}
          className="flex items-center gap-3 text-left min-w-0 group cursor-pointer"
        >
          <Avatar
            name={displayAuthorName}
            avatarUrl={displayAvatarUrl}
            avatarMediaId={displayAvatarMediaId}
            online={authorProfile?.online}
            size="md"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 group-hover:underline truncate">
                {displayAuthorName}
              </span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                @{displayUsername}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {post.featured && (
                <>
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Featured
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {post.moderationStatus === 'REMOVED' && (
                <>
                  <span className="font-medium text-red-600 dark:text-red-400">
                    Hidden
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{formatRelativeTime(post.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <VisibilityIcon className="w-3 h-3" />
                {visibilityLabel}
              </span>
            </div>
          </div>
        </button>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Post options"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 w-56 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-lg py-1.5 z-20 text-xs">
              {isAuthor && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await setPostCommentsEnabled(post.id, !commentsEnabled);
                      onToast(
                        commentsEnabled ? 'Comments turned off' : 'Comments turned on'
                      );
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    {commentsEnabled ? (
                      <>
                        <MessageSquareOff className="w-4 h-4 text-amber-500" />
                        Turn Comments Off
                      </>
                    ) : (
                      <>
                        <MessageSquare className="w-4 h-4 text-emerald-500" />
                        Turn Comments On
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await deleteOwnPost(post.id, post.authorId);
                      onToast('Post deleted');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-red-600 dark:text-red-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete Post
                  </button>
                </>
              )}

              {!isAuthor && (
                <button
                  type="button"
                  onClick={() => setReporting(true)}
                  className="w-full px-3.5 py-2.5 text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  Report Post
                </button>
              )}

              {ownerMode && (
                <div className="border-t border-zinc-100 dark:border-zinc-800 mt-1 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await ownerSetPostFeatured(currentUser, post.id, !post.featured);
                      onToast(post.featured ? 'Removed from featured' : 'Marked featured');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-indigo-600 dark:text-indigo-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Star className="w-4 h-4" />
                    {post.featured ? 'Unfeature Post' : 'Feature Post'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      const next =
                        post.moderationStatus === 'REMOVED' ? 'ACTIVE' : 'REMOVED';
                      await ownerSetPostModeration(currentUser, post.id, next);
                      onToast(next === 'REMOVED' ? 'Post hidden' : 'Post restored');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-amber-600 dark:text-amber-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    {post.moderationStatus === 'REMOVED' ? (
                      <>
                        <Eye className="w-4 h-4" /> Restore Post
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-4 h-4" /> Hide Post
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await ownerDeletePost(currentUser, post.id, post.mediaIds);
                      onToast('Post permanently deleted');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-red-600 dark:text-red-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Owner Delete
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Report Form */}
      {reporting && (
        <form
          onSubmit={handleReportSubmit}
          className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 space-y-2"
        >
          <div className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
            Report reason
          </div>
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
          >
            <option>Spam or misleading</option>
            <option>Harassment or hate speech</option>
            <option>Inappropriate media</option>
            <option>Scam or impersonation</option>
          </select>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setReporting(false);
                setMenuOpen(false);
              }}
              className="px-3 py-1.5 text-xs text-zinc-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
            >
              Submit Report
            </button>
          </div>
        </form>
      )}

      {/* Shared Caption (if reposted) */}
      {post.sharedCaption && (
        <p className="text-sm text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed break-words">
          <RichText text={post.sharedCaption} onHashtagClick={onHashtagClick} />
        </p>
      )}

      {/* Caption */}
      {post.caption && (
        <div
          className={
            post.sharedCaption
              ? 'p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-800 text-sm text-zinc-700 dark:text-zinc-300'
              : 'text-sm sm:text-[15px] text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed break-words'
          }
        >
          <RichText text={post.caption} onHashtagClick={onHashtagClick} />
        </div>
      )}

      {/* Unlimited Collage / Grid / Video Media */}
      {post.mediaIds && post.mediaIds.length > 0 && (
        <div className="space-y-2">
          {post.mediaIds.length === 1 ? (
            <MediaRenderer
              mediaId={post.mediaIds[0]}
              mimeTypeHint={post.mediaTypes?.[0]}
              onVideoPlay={handleVideoPlay}
              onImageClick={(src) =>
                photoMediaIds.length > 0
                  ? onOpenGallery(photoMediaIds, 0)
                  : onImageClick(src)
              }
            />
          ) : isGridLayout ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {post.mediaIds.slice(0, 6).map((mediaId, idx) => {
                const isVideo = post.mediaTypes?.[idx]?.startsWith('video');
                const extraCount = post.mediaIds.length - 6;
                return (
                  <div
                    key={`${mediaId}_${idx}`}
                    onClick={() => {
                      if (!isVideo) {
                        const pIdx = photoMediaIds.indexOf(mediaId);
                        onOpenGallery(photoMediaIds, Math.max(0, pIdx));
                      }
                    }}
                    className="relative aspect-square rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-800 cursor-pointer"
                  >
                    <MediaRenderer
                      mediaId={mediaId}
                      mimeTypeHint={post.mediaTypes?.[idx]}
                      onVideoPlay={handleVideoPlay}
                    />
                    {idx === 5 && extraCount > 0 && (
                      <div className="absolute inset-0 bg-black/60 text-white font-display font-bold text-lg flex items-center justify-center">
                        +{extraCount}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Editorial Collage Layout */
            <div className="grid grid-cols-6 gap-1.5">
              {post.mediaIds.slice(0, 5).map((mediaId, idx) => {
                const isVideo = post.mediaTypes?.[idx]?.startsWith('video');
                const total = Math.min(post.mediaIds.length, 5);
                const spanClass =
                  total === 2
                    ? 'col-span-3 aspect-square'
                    : total === 3
                      ? idx === 0
                        ? 'col-span-6 aspect-video'
                        : 'col-span-3 aspect-square'
                      : total === 4
                        ? idx < 2
                          ? 'col-span-3 aspect-[4/3]'
                          : 'col-span-3 aspect-[4/3]'
                        : idx < 2
                          ? 'col-span-3 aspect-[4/3]'
                          : 'col-span-2 aspect-square';
                const extraCount = post.mediaIds.length - 5;

                return (
                  <div
                    key={`${mediaId}_${idx}`}
                    onClick={() => {
                      if (!isVideo) {
                        const pIdx = photoMediaIds.indexOf(mediaId);
                        onOpenGallery(photoMediaIds, Math.max(0, pIdx));
                      }
                    }}
                    className={`relative rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-800 cursor-pointer ${spanClass}`}
                  >
                    <MediaRenderer
                      mediaId={mediaId}
                      mimeTypeHint={post.mediaTypes?.[idx]}
                      onVideoPlay={handleVideoPlay}
                    />
                    {idx === 4 && extraCount > 0 && (
                      <div className="absolute inset-0 bg-black/60 text-white font-display font-bold text-lg flex items-center justify-center">
                        +{extraCount}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Action Bar */}
      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleLike}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
            liked
              ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          <span className="tabular-nums">{Math.max(0, post.likesCount || 0)}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
            showComments
              ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
        >
          {commentsEnabled ? (
            <MessageCircle className="w-4 h-4" />
          ) : (
            <MessageSquareOff className="w-4 h-4" />
          )}
          <span className="tabular-nums">{Math.max(0, post.commentsCount || 0)}</span>
        </button>

        <button
          type="button"
          onClick={() => setSharingModal((v) => !v)}
          className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Share2 className="w-4 h-4" />
          <span className="tabular-nums">{Math.max(0, post.sharesCount || 0)}</span>
        </button>
      </div>

      {/* Share Options Drawer */}
      {sharingModal && (
        <form
          onSubmit={handleRepostToFeed}
          className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Share this post
            </span>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Copy Direct Link
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={shareNote}
              onChange={(e) => setShareNote(e.target.value)}
              placeholder="Add a comment or #hashtag to your share..."
              className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Share to Feed
            </button>
          </div>
        </form>
      )}

      {/* Comments & Author Controls Drawer */}
      {showComments && (
        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
          {!commentsEnabled && (
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 text-xs text-zinc-500 flex items-center gap-2">
              <MessageSquareOff className="w-4 h-4 shrink-0" />
              <span>Comments have been turned off by the author.</span>
            </div>
          )}

          {topComments.length === 0 ? (
            commentsEnabled && (
              <p className="text-xs text-zinc-400 py-1">
                No comments yet. Start the conversation.
              </p>
            )
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto zynko-scroll pr-1">
              {topComments.map((comment) => {
                const replies = repliesByParent.get(comment.id) || [];
                const isPinned = post.pinnedCommentId === comment.id;
                const canDeleteComment = isAuthor || comment.authorId === currentUid;

                return (
                  <div key={comment.id} className="space-y-2">
                    <div className="flex gap-2.5">
                      <Avatar
                        name={comment.authorName}
                        avatarUrl={comment.authorAvatarUrl}
                        avatarMediaId={comment.authorAvatarMediaId}
                        size="xs"
                      />
                      <div
                        className={`flex-1 min-w-0 rounded-2xl px-3.5 py-2 ${
                          isPinned
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60'
                            : 'bg-zinc-50 dark:bg-zinc-800/70'
                        }`}
                      >
                        {isPinned && (
                          <div className="flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mb-0.5">
                            <Pin className="w-3 h-3" />
                            Pinned by author
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(comment.authorId)}
                            className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:underline truncate cursor-pointer"
                          >
                            {comment.authorName || 'User'}
                          </button>
                          <span className="text-[11px] text-zinc-400 shrink-0">
                            {formatRelativeTime(comment.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-200 mt-0.5 break-words">
                          <RichText text={comment.text} onHashtagClick={onHashtagClick} />
                        </p>
                        <div className="flex items-center gap-3 mt-1">
                          {commentsEnabled && !limitState.limited && (
                            <button
                              type="button"
                              onClick={() => setReplyTarget(comment)}
                              className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              Reply
                            </button>
                          )}
                          {isAuthor && (
                            <button
                              type="button"
                              onClick={async () => {
                                await setPostPinnedComment(
                                  post.id,
                                  isPinned ? '' : comment.id
                                );
                                onToast(isPinned ? 'Comment unpinned' : 'Comment pinned');
                              }}
                              className="text-[11px] font-medium text-zinc-500 hover:text-indigo-600 flex items-center gap-1 cursor-pointer"
                            >
                              {isPinned ? (
                                <>
                                  <PinOff className="w-3 h-3" /> Unpin
                                </>
                              ) : (
                                <>
                                  <Pin className="w-3 h-3" /> Pin
                                </>
                              )}
                            </button>
                          )}
                          {canDeleteComment && (
                            <button
                              type="button"
                              onClick={async () => {
                                await deletePostCommentCascade(post, comment.id);
                                onToast('Comment deleted');
                              }}
                              className="text-[11px] font-medium text-zinc-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {replies.length > 0 && (
                      <div className="pl-8 space-y-2">
                        {replies.map((reply) => {
                          const canDeleteReply = isAuthor || reply.authorId === currentUid;
                          return (
                            <div key={reply.id} className="flex gap-2">
                              <Avatar
                                name={reply.authorName}
                                avatarUrl={reply.authorAvatarUrl}
                                avatarMediaId={reply.authorAvatarMediaId}
                                size="xs"
                              />
                              <div className="flex-1 min-w-0 bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {reply.authorName}
                                  </span>
                                  <span className="text-[11px] text-zinc-400">
                                    {formatRelativeTime(reply.createdAt)}
                                  </span>
                                </div>
                                <p className="text-xs text-zinc-700 dark:text-zinc-200 mt-0.5 break-words">
                                  {reply.replyToAuthorName && (
                                    <span className="text-indigo-600 dark:text-indigo-400 font-medium mr-1">
                                      @{reply.replyToAuthorName}
                                    </span>
                                  )}
                                  <RichText text={reply.text} onHashtagClick={onHashtagClick} />
                                </p>
                                {canDeleteReply && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await deletePostCommentCascade(post, reply.id);
                                      onToast('Reply deleted');
                                    }}
                                    className="text-[10px] font-medium text-zinc-500 hover:text-red-600 mt-1 cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {limitState.limited ? (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Commenting Restricted</span>
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-200">
                {limitState.note}
              </p>
              <div className="text-xs font-mono font-semibold text-amber-900 dark:text-amber-100 tabular-nums">
                {limitState.permanent
                  ? 'Duration: Permanent until restored by Owner'
                  : limitState.untilMs
                    ? `Unblocks in: ${formatCountdown(limitState.untilMs, nowMs)}`
                    : ''}
              </div>
            </div>
          ) : (
            commentsEnabled && (
              <>
                {replyTarget && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-xs text-indigo-700 dark:text-indigo-300">
                    <span className="flex items-center gap-1.5 truncate">
                      <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                      Replying to {replyTarget.authorName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTarget(null)}
                      className="font-medium hover:underline shrink-0 ml-2"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <form onSubmit={handleCommentSubmit} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={1500}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      replyTarget
                        ? `Reply to ${replyTarget.authorName}...`
                        : 'Write a comment (supports #hashtags)...'
                    }
                    className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="submit"
                    disabled={!commentText.trim() || submittingComment}
                    aria-label="Send comment"
                    className="min-h-[42px] min-w-[42px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:opacity-95 disabled:opacity-45 text-white flex items-center justify-center transition-opacity cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )
          )}
        </div>
      )}
    </article>
  );
};
