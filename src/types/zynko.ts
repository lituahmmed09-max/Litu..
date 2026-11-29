export const OWNER_EMAIL = 'lituahmmed85@gmail.com';
export const ANDROID_APK_URL = 'https://zynko.vercel.app';
export const DEFAULT_COMMENT_LIMIT_NOTE =
  'Your Comment Limit Time.. Limit Close And Comment Automatic Unblock';
export const NAME_COOLDOWN_DAYS = 20;

export type AccountStatus = 'ACTIVE' | 'LOCKED' | 'BANNED' | 'REMOVED';
export type PostVisibility = 'PUBLIC' | 'FRIENDS' | 'ONLY_ME';
export type RequestPolicy = 'EVERYONE' | 'FRIENDS_OF_FRIENDS' | 'NOBODY';
export type ModerationStatus = 'ACTIVE' | 'REMOVED';
export type MediaMimeType = 'image/jpeg' | 'video/mp4' | 'audio/mp4' | 'audio/webm';
export type CollageLayout = 'COLLAGE' | 'GRID';

export type TimestampLike =
  | number
  | string
  | Date
  | { toMillis?: () => number; seconds?: number; nanoseconds?: number }
  | null
  | undefined;

export interface UserDoc {
  userId: string;
  email: string;
  darkMode: boolean;
  language: string;
  blockedUserIds: string[];
  whoCanSendRequests: RequestPolicy;
  defaultPostVisibility: PostVisibility;
  accountStatus: AccountStatus;
  profileLocked?: boolean;
  enforceNameCooldown?: boolean;
  lastNameChangedAt?: TimestampLike;
  commentLimitUntil?: number | null;
  commentLimitPermanent?: boolean;
  commentLimitNote?: string;
  deviceId: string;
  deviceModel: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface PublicProfile {
  userId: string;
  name: string;
  username: string;
  usernameLower: string;
  customProfileNumber?: string;
  bio: string;
  location: string;
  avatarMediaId: string;
  avatarUrl: string;
  coverMediaId: string;
  profileLocked?: boolean;
  enforceNameCooldown?: boolean;
  lastNameChangedAt?: TimestampLike;
  friendsCount: number;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  online: boolean;
  lastSeen?: TimestampLike;
  accountStatus: AccountStatus;
  whoCanSendRequests: RequestPolicy;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface PostDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl: string;
  authorAvatarMediaId: string;
  caption: string;
  sharedCaption?: string;
  sharedPostId?: string;
  hashtags?: string[];
  mediaIds: string[];
  mediaTypes: string[];
  mediaLayout?: CollageLayout;
  commentsEnabled?: boolean;
  pinnedCommentId?: string;
  visibility: PostVisibility;
  audienceUids: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  moderationStatus: ModerationStatus;
  featured: boolean;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface CommentDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarMediaId?: string;
  text: string;
  replyToCommentId?: string;
  replyToAuthorName?: string;
  createdAt?: TimestampLike;
}

export interface FriendRequestDoc {
  id: string;
  fromUid: string;
  toUid: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface FriendshipDoc {
  id: string;
  userIds: string[];
  uid1?: string;
  uid2?: string;
  createdAt?: TimestampLike;
}

export interface FollowDoc {
  id: string;
  followerId: string;
  followingId: string;
  createdAt?: TimestampLike;
}

export interface NotificationDoc {
  id: string;
  recipientId?: string;
  userId?: string;
  toUid?: string;
  actorId: string;
  actorName?: string;
  actorUsername?: string;
  actorAvatarUrl?: string;
  actorAvatarMediaId?: string;
  type: string;
  postId?: string;
  message?: string;
  read: boolean;
  createdAt?: TimestampLike;
}

export interface ReportDoc {
  id: string;
  reporterId: string;
  targetType: 'POST' | 'USER' | 'STORY';
  targetId: string;
  targetAuthorId?: string;
  reason: string;
  details?: string;
  status?: 'PENDING' | 'RESOLVED';
  createdAt?: TimestampLike;
}

export interface ConversationDoc {
  id: string;
  participantIds: string[];
  lastMessage?: string;
  lastSenderId?: string;
  lastMessageAt?: TimestampLike;
  updatedAt?: TimestampLike;
  createdAt?: TimestampLike;
}

export interface MessageDoc {
  id: string;
  conversationId?: string;
  senderId: string;
  senderName?: string;
  text: string;
  mediaId?: string;
  mediaType?: string;
  sticker?: string;
  storyRefId?: string;
  createdAt?: TimestampLike;
}

export interface GroupDoc {
  id: string;
  name: string;
  description?: string;
  avatarMediaId?: string;
  memberIds: string[];
  adminIds: string[];
  createdBy: string;
  lastMessage?: string;
  lastSenderName?: string;
  lastMessageAt?: TimestampLike;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface StoryTextOverlay {
  text: string;
  x: number;
  y: number;
  color: string;
  fontStyle: 'sans' | 'serif' | 'mono';
}

export interface StoryDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl?: string;
  authorAvatarMediaId?: string;
  type: 'TEXT' | 'PHOTO' | 'VIDEO' | 'COLLAGE';
  layout?: CollageLayout;
  mediaIds: string[];
  mediaTypes: string[];
  caption?: string;
  backgroundGradient?: string;
  textOverlay?: StoryTextOverlay | null;
  musicId?: string;
  musicTitle?: string;
  musicArtist?: string;
  musicMediaId?: string;
  viewsCount?: number;
  reactionsCount?: number;
  moderationStatus?: ModerationStatus;
  expiresAt?: number;
  createdAt?: TimestampLike;
}

export interface StoryViewDoc {
  userId: string;
  userName?: string;
  userUsername?: string;
  userAvatarUrl?: string;
  userAvatarMediaId?: string;
  viewedAt?: TimestampLike;
}

export interface StoryReactionDoc {
  userId: string;
  userName?: string;
  emoji: string;
  createdAt?: TimestampLike;
}

export interface StoryMusicDoc {
  id: string;
  title: string;
  artist?: string;
  mediaId?: string;
  audioUrl?: string;
  createdAt?: TimestampLike;
}

export interface WatchHistoryDoc {
  id: string;
  postId: string;
  authorId?: string;
  authorName?: string;
  authorUsername?: string;
  caption?: string;
  mediaId?: string;
  watchedAt?: TimestampLike;
}

export interface LikedPostDoc {
  id: string;
  postId: string;
  authorId?: string;
  authorName?: string;
  caption?: string;
  likedAt?: TimestampLike;
}

export interface SupportTicketDoc {
  id: string;
  userId?: string;
  email: string;
  name: string;
  subject: string;
  message: string;
  attachmentMediaIds?: string[];
  attachmentsInline?: string[];
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface SupportMessageDoc {
  id: string;
  senderId: string;
  senderName: string;
  isOwner?: boolean;
  text: string;
  attachmentMediaIds?: string[];
  attachmentsInline?: string[];
  createdAt?: TimestampLike;
}

export interface AppealDoc {
  id: string;
  userId: string;
  email?: string;
  userName?: string;
  type: 'ACCOUNT_STATUS' | 'COMMENT_LIMIT';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  ownerNote?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface MediaDoc {
  id: string;
  ownerId: string;
  mimeType: MediaMimeType;
  dataBase64: string;
  createdAt?: TimestampLike;
}
