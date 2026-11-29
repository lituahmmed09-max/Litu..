import { User } from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AccountStatus,
  CollageLayout,
  DEFAULT_COMMENT_LIMIT_NOTE,
  LikedPostDoc,
  MediaMimeType,
  ModerationStatus,
  PostDoc,
  PostVisibility,
  PublicProfile,
  RequestPolicy,
  StoryDoc,
  StoryTextOverlay,
  WatchHistoryDoc,
} from '../types/zynko';
import { db, handleFirestoreError, OperationType } from './firebase';
import { uploadMediaToFirestore } from './mediaCache';
import { extractHashtags, getOrCreateWebDeviceInfo, isStealthOwner, pairId, toMillis } from './utils';

export async function ensureUserDoc(firebaseUser: User): Promise<void> {
  const uid = firebaseUser.uid;
  const userRef = doc(db, 'users', uid);
  const { deviceId, deviceModel } = getOrCreateWebDeviceInfo();

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        userId: uid,
        email: firebaseUser.email || '',
        darkMode: false,
        language: 'en',
        blockedUserIds: [],
        whoCanSendRequests: 'EVERYONE',
        defaultPostVisibility: 'PUBLIC',
        accountStatus: 'ACTIVE',
        profileLocked: false,
        enforceNameCooldown: false,
        deviceId,
        deviceModel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: firebaseUser.email || snap.data().email || '',
        deviceId,
        deviceModel,
        updatedAt: serverTimestamp(),
      });
    }

    const profileRef = doc(db, 'public_profiles', uid);
    const profileSnap = await getDoc(profileRef);
    if (profileSnap.exists()) {
      await updateDoc(profileRef, {
        online: true,
        lastSeen: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function setPresenceOffline(uid: string): Promise<void> {
  try {
    const profileRef = doc(db, 'public_profiles', uid);
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      await updateDoc(profileRef, {
        online: false,
        lastSeen: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking
  }
}

export async function updateUserSettings(
  uid: string,
  updates: Partial<{
    darkMode: boolean;
    language: string;
    whoCanSendRequests: RequestPolicy;
    defaultPostVisibility: PostVisibility;
    profileLocked: boolean;
    enforceNameCooldown: boolean;
  }>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    const profileUpdates: Record<string, unknown> = {};
    if (updates.whoCanSendRequests !== undefined) {
      profileUpdates.whoCanSendRequests = updates.whoCanSendRequests;
    }
    if (updates.profileLocked !== undefined) {
      profileUpdates.profileLocked = updates.profileLocked;
    }
    if (updates.enforceNameCooldown !== undefined) {
      profileUpdates.enforceNameCooldown = updates.enforceNameCooldown;
    }
    if (Object.keys(profileUpdates).length > 0) {
      const profileRef = doc(db, 'public_profiles', uid);
      const snap = await getDoc(profileRef);
      if (snap.exists()) {
        await updateDoc(profileRef, {
          ...profileUpdates,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function checkUsernameAvailable(
  username: string,
  currentUid?: string
): Promise<boolean> {
  const lower = username.trim().toLowerCase();
  if (!lower || lower.length < 3) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', lower));
    if (!snap.exists()) return true;
    return snap.data().userId === currentUid;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `usernames/${lower}`, true);
    return false;
  }
}

export async function checkCustomProfileNumberAvailable(
  customNumber: string,
  currentUid?: string
): Promise<boolean> {
  const clean = customNumber.trim().toLowerCase();
  if (!clean) return true;
  if (clean.length < 2) return false;
  try {
    const q = query(
      collection(db, 'public_profiles'),
      where('customProfileNumber', '==', customNumber.trim()),
      limit(2)
    );
    const snap = await getDocs(q);
    if (snap.empty) return true;
    return snap.docs.every((d) => d.id === currentUid);
  } catch {
    return true;
  }
}

export async function savePublicProfile(params: {
  uid: string;
  email: string;
  name: string;
  username: string;
  customProfileNumber?: string;
  bio: string;
  location: string;
  avatarUrl: string;
  avatarMediaId?: string;
  coverMediaId?: string;
  whoCanSendRequests: RequestPolicy;
  profileLocked?: boolean;
  enforceNameCooldown?: boolean;
  previousName?: string;
  previousUsernameLower?: string;
  isNewProfile?: boolean;
}): Promise<void> {
  const usernameClean = params.username.trim();
  const usernameLower = usernameClean.toLowerCase();
  const customNumClean = (params.customProfileNumber || '').trim();

  const available = await checkUsernameAvailable(usernameClean, params.uid);
  if (!available) {
    throw new Error('That username is already taken. Please choose another.');
  }

  if (customNumClean) {
    const numAvailable = await checkCustomProfileNumberAvailable(customNumClean, params.uid);
    if (!numAvailable) {
      throw new Error('That custom profile number is already in use.');
    }
  }

  const nameChanged =
    !params.isNewProfile &&
    params.previousName !== undefined &&
    params.previousName.trim() !== params.name.trim();

  try {
    const batch = writeBatch(db);
    if (params.previousUsernameLower && params.previousUsernameLower !== usernameLower) {
      batch.delete(doc(db, 'usernames', params.previousUsernameLower));
    }

    batch.set(doc(db, 'usernames', usernameLower), {
      userId: params.uid,
      username: usernameClean,
      createdAt: serverTimestamp(),
    });

    const profileRef = doc(db, 'public_profiles', params.uid);
    const baseProfile: Record<string, unknown> = {
      userId: params.uid,
      name: params.name.trim(),
      username: usernameClean,
      usernameLower,
      customProfileNumber: customNumClean,
      bio: params.bio.trim(),
      location: params.location.trim(),
      avatarMediaId: params.avatarMediaId || '',
      avatarUrl: params.avatarUrl || '',
      coverMediaId: params.coverMediaId || '',
      whoCanSendRequests: params.whoCanSendRequests,
      profileLocked: Boolean(params.profileLocked),
      enforceNameCooldown: Boolean(params.enforceNameCooldown),
      online: true,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (nameChanged || params.isNewProfile) {
      baseProfile.lastNameChangedAt = Date.now();
    }

    if (params.isNewProfile) {
      batch.set(profileRef, {
        ...baseProfile,
        friendsCount: 0,
        followersCount: 0,
        followingCount: 0,
        postsCount: 0,
        accountStatus: 'ACTIVE',
        createdAt: serverTimestamp(),
      });
    } else {
      batch.set(profileRef, baseProfile, { merge: true });
    }

    const userPatch: Record<string, unknown> = {
      userId: params.uid,
      email: params.email,
      whoCanSendRequests: params.whoCanSendRequests,
      profileLocked: Boolean(params.profileLocked),
      enforceNameCooldown: Boolean(params.enforceNameCooldown),
      updatedAt: serverTimestamp(),
    };
    if (nameChanged || params.isNewProfile) {
      userPatch.lastNameChangedAt = Date.now();
    }

    batch.set(doc(db, 'users', params.uid), userPatch, { merge: true });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `public_profiles/${params.uid}`);
  }
}

export async function createNotificationSafe(payload: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorUsername?: string;
  actorAvatarUrl?: string;
  actorAvatarMediaId?: string;
  type: string;
  postId?: string;
  message: string;
}): Promise<void> {
  if (!payload.recipientId || payload.recipientId === payload.actorId) return;
  try {
    await addDoc(collection(db, 'notifications'), {
      recipientId: payload.recipientId,
      userId: payload.recipientId,
      actorId: payload.actorId,
      actorName: payload.actorName,
      actorUsername: payload.actorUsername || '',
      actorAvatarUrl: payload.actorAvatarUrl || '',
      actorAvatarMediaId: payload.actorAvatarMediaId || '',
      type: payload.type,
      postId: payload.postId || '',
      message: payload.message,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking
  }
}

export async function createPost(params: {
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl: string;
  authorAvatarMediaId: string;
  caption: string;
  visibility: PostVisibility;
  friendIds: string[];
  mediaItems: Array<{ mimeType: MediaMimeType; dataBase64: string }>;
  mediaLayout?: CollageLayout;
  commentsEnabled?: boolean;
  sharedCaption?: string;
  sharedPostId?: string;
}): Promise<string> {
  try {
    const mediaIds: string[] = [];
    const mediaTypes: string[] = [];

    for (const item of params.mediaItems) {
      const id = await uploadMediaToFirestore(params.authorId, item.mimeType, item.dataBase64);
      mediaIds.push(id);
      mediaTypes.push(item.mimeType);
    }

    const audienceUids =
      params.visibility === 'FRIENDS'
        ? Array.from(new Set([params.authorId, ...params.friendIds]))
        : params.visibility === 'ONLY_ME'
          ? [params.authorId]
          : [];

    const hashtags = extractHashtags(`${params.caption} ${params.sharedCaption || ''}`);

    const docRef = await addDoc(collection(db, 'posts'), {
      authorId: params.authorId,
      authorName: params.authorName,
      authorUsername: params.authorUsername,
      authorAvatarUrl: params.authorAvatarUrl,
      authorAvatarMediaId: params.authorAvatarMediaId,
      caption: params.caption.trim(),
      sharedCaption: params.sharedCaption?.trim() || '',
      sharedPostId: params.sharedPostId || '',
      hashtags,
      mediaIds,
      mediaTypes,
      mediaLayout: params.mediaLayout || 'COLLAGE',
      commentsEnabled: params.commentsEnabled !== false,
      pinnedCommentId: '',
      visibility: params.visibility,
      audienceUids,
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      moderationStatus: 'ACTIVE',
      featured: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const profileRef = doc(db, 'public_profiles', params.authorId);
    const pSnap = await getDoc(profileRef);
    if (pSnap.exists()) {
      await updateDoc(profileRef, {
        postsCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'posts');
    throw error;
  }
}

export async function togglePostLike(params: {
  post: PostDoc;
  uid: string;
  actorName: string;
  actorUsername: string;
  actorAvatarUrl: string;
  actorAvatarMediaId: string;
  currentlyLiked: boolean;
}): Promise<void> {
  const likeRef = doc(db, 'posts', params.post.id, 'likes', params.uid);
  const postRef = doc(db, 'posts', params.post.id);
  const likedHistoryRef = doc(db, 'users', params.uid, 'likedPosts', params.post.id);

  try {
    if (params.currentlyLiked) {
      await deleteDoc(likeRef);
      await deleteDoc(likedHistoryRef).catch(() => {});
      const nextCount = Math.max(0, (params.post.likesCount || 1) - 1);
      await updateDoc(postRef, {
        likesCount: nextCount,
      });
    } else {
      await setDoc(likeRef, {
        userId: params.uid,
        createdAt: serverTimestamp(),
      });
      await setDoc(likedHistoryRef, {
        postId: params.post.id,
        authorId: params.post.authorId,
        authorName: params.post.authorName,
        caption: params.post.caption || '',
        likedAt: serverTimestamp(),
      }).catch(() => {});
      await updateDoc(postRef, {
        likesCount: increment(1),
      });
      await createNotificationSafe({
        recipientId: params.post.authorId,
        actorId: params.uid,
        actorName: params.actorName,
        actorUsername: params.actorUsername,
        actorAvatarUrl: params.actorAvatarUrl,
        actorAvatarMediaId: params.actorAvatarMediaId,
        type: 'LIKE',
        postId: params.post.id,
        message: `${params.actorName} liked your post.`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${params.post.id}/likes/${params.uid}`);
  }
}

export async function addPostComment(params: {
  post: PostDoc;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl: string;
  authorAvatarMediaId: string;
  text: string;
  replyToCommentId?: string;
  replyToAuthorId?: string;
  replyToAuthorName?: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'posts', params.post.id, 'comments'), {
      authorId: params.authorId,
      authorName: params.authorName,
      authorUsername: params.authorUsername,
      authorAvatarUrl: params.authorAvatarUrl,
      authorAvatarMediaId: params.authorAvatarMediaId,
      text: params.text.trim(),
      replyToCommentId: params.replyToCommentId || '',
      replyToAuthorName: params.replyToAuthorName || '',
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'posts', params.post.id), {
      commentsCount: increment(1),
    });

    if (params.replyToAuthorId && params.replyToAuthorId !== params.authorId) {
      await createNotificationSafe({
        recipientId: params.replyToAuthorId,
        actorId: params.authorId,
        actorName: params.authorName,
        actorUsername: params.authorUsername,
        actorAvatarUrl: params.authorAvatarUrl,
        actorAvatarMediaId: params.authorAvatarMediaId,
        type: 'REPLY',
        postId: params.post.id,
        message: `${params.authorName} replied to your comment.`,
      });
    } else {
      await createNotificationSafe({
        recipientId: params.post.authorId,
        actorId: params.authorId,
        actorName: params.authorName,
        actorUsername: params.authorUsername,
        actorAvatarUrl: params.authorAvatarUrl,
        actorAvatarMediaId: params.authorAvatarMediaId,
        type: 'COMMENT',
        postId: params.post.id,
        message: `${params.authorName} commented on your post.`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${params.post.id}/comments`);
  }
}

export async function setPostCommentsEnabled(
  postId: string,
  commentsEnabled: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      commentsEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function setPostPinnedComment(
  postId: string,
  pinnedCommentId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      pinnedCommentId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePostCommentCascade(
  post: PostDoc,
  commentId: string
): Promise<void> {
  try {
    const commentsSnap = await getDocs(collection(db, 'posts', post.id, 'comments'));
    const toDeleteIds = new Set<string>([commentId]);
    // Cascade delete any replies referencing this comment
    let added = true;
    while (added) {
      added = false;
      for (const d of commentsSnap.docs) {
        const replyTo = d.data().replyToCommentId;
        if (replyTo && toDeleteIds.has(replyTo) && !toDeleteIds.has(d.id)) {
          toDeleteIds.add(d.id);
          added = true;
        }
      }
    }

    const batch = writeBatch(db);
    toDeleteIds.forEach((id) => {
      batch.delete(doc(db, 'posts', post.id, 'comments', id));
    });

    const nextCount = Math.max(0, (post.commentsCount || toDeleteIds.size) - toDeleteIds.size);
    const postUpdates: Record<string, unknown> = {
      commentsCount: nextCount,
      updatedAt: serverTimestamp(),
    };
    if (post.pinnedCommentId && toDeleteIds.has(post.pinnedCommentId)) {
      postUpdates.pinnedCommentId = '';
    }
    batch.update(doc(db, 'posts', post.id), postUpdates);

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}/comments/${commentId}`);
  }
}

export async function incrementPostShare(postId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      sharesCount: increment(1),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`, true);
  }
}

export async function deleteOwnPost(postId: string, authorId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
    const profileRef = doc(db, 'public_profiles', authorId);
    const snap = await getDoc(profileRef);
    if (snap.exists() && (snap.data().postsCount || 0) > 0) {
      await updateDoc(profileRef, { postsCount: increment(-1) }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function recordVideoWatch(uid: string, post: PostDoc): Promise<void> {
  try {
    const videoIdx = post.mediaTypes?.findIndex((t) => t.startsWith('video')) ?? -1;
    const mediaId = videoIdx >= 0 ? post.mediaIds?.[videoIdx] || '' : post.mediaIds?.[0] || '';
    await setDoc(doc(db, 'users', uid, 'watchHistory', post.id), {
      postId: post.id,
      authorId: post.authorId,
      authorName: post.authorName,
      authorUsername: post.authorUsername,
      caption: post.caption || '',
      mediaId,
      watchedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking analytics
  }
}

export async function clearAllWatchHistory(uid: string): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'watchHistory'));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/watchHistory`);
  }
}

// ============================================================================
// Block / Unblock with Permanent Cascade Removal of Likes & Comments
// ============================================================================

export async function toggleBlockUser(
  currentUid: string,
  targetUid: string,
  isBlocked: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', currentUid), {
      blockedUserIds: isBlocked ? arrayRemove(targetUid) : arrayUnion(targetUid),
      updatedAt: serverTimestamp(),
    });

    if (!isBlocked) {
      // Permanently remove all of targetUid's likes & comments on currentUid's posts
      const myPostsSnap = await getDocs(
        query(collection(db, 'posts'), where('authorId', '==', currentUid))
      );

      for (const postDocSnap of myPostsSnap.docs) {
        const postId = postDocSnap.id;
        const postData = postDocSnap.data() as PostDoc;

        // 1) Remove like from post and from users/{targetUid}/likedPosts/{postId}
        const likeRef = doc(db, 'posts', postId, 'likes', targetUid);
        const likeSnap = await getDoc(likeRef).catch(() => null);
        let removedLike = false;
        if (likeSnap && likeSnap.exists()) {
          await deleteDoc(likeRef).catch(() => {});
          removedLike = true;
        }
        await deleteDoc(doc(db, 'users', targetUid, 'likedPosts', postId)).catch(() => {});

        // 2) Remove comments by targetUid (and cascade replies to them)
        const commentsSnap = await getDocs(collection(db, 'posts', postId, 'comments')).catch(
          () => null
        );
        const deletedCommentIds = new Set<string>();
        if (commentsSnap && !commentsSnap.empty) {
          for (const c of commentsSnap.docs) {
            if (c.data().authorId === targetUid) {
              deletedCommentIds.add(c.id);
            }
          }
          // Cascade replies to those comments
          let added = true;
          while (added) {
            added = false;
            for (const c of commentsSnap.docs) {
              const rId = c.data().replyToCommentId;
              if (rId && deletedCommentIds.has(rId) && !deletedCommentIds.has(c.id)) {
                deletedCommentIds.add(c.id);
                added = true;
              }
            }
          }
        }

        if (removedLike || deletedCommentIds.size > 0) {
          const batch = writeBatch(db);
          deletedCommentIds.forEach((cid) => {
            batch.delete(doc(db, 'posts', postId, 'comments', cid));
          });
          const updates: Record<string, unknown> = {};
          if (removedLike) {
            updates.likesCount = Math.max(0, (postData.likesCount || 1) - 1);
          }
          if (deletedCommentIds.size > 0) {
            updates.commentsCount = Math.max(
              0,
              (postData.commentsCount || deletedCommentIds.size) - deletedCommentIds.size
            );
            if (postData.pinnedCommentId && deletedCommentIds.has(postData.pinnedCommentId)) {
              updates.pinnedCommentId = '';
            }
          }
          if (Object.keys(updates).length > 0) {
            batch.update(doc(db, 'posts', postId), updates);
          }
          await batch.commit().catch(() => {});
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${currentUid}`);
  }
}

// ============================================================================
// Friends & Follows
// ============================================================================

export async function sendFriendRequest(params: {
  fromProfile: PublicProfile;
  toUid: string;
}): Promise<void> {
  const reqId = `${params.fromProfile.userId}_${params.toUid}`;
  try {
    await setDoc(doc(db, 'friendRequests', reqId), {
      fromUid: params.fromProfile.userId,
      toUid: params.toUid,
      status: 'PENDING',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createNotificationSafe({
      recipientId: params.toUid,
      actorId: params.fromProfile.userId,
      actorName: params.fromProfile.name,
      actorUsername: params.fromProfile.username,
      actorAvatarUrl: params.fromProfile.avatarUrl,
      actorAvatarMediaId: params.fromProfile.avatarMediaId,
      type: 'FRIEND_REQUEST',
      message: `${params.fromProfile.name} sent you a friend request.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendRequests/${reqId}`);
  }
}

export async function cancelFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const reqId = `${fromUid}_${toUid}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${reqId}`);
  }
}

export async function acceptFriendRequest(params: {
  fromUid: string;
  toProfile: PublicProfile;
}): Promise<void> {
  const reqId = `${params.fromUid}_${params.toProfile.userId}`;
  const fId = pairId(params.fromUid, params.toProfile.userId);
  const [uid1, uid2] = [params.fromUid, params.toProfile.userId].sort();

  try {
    await updateDoc(doc(db, 'friendRequests', reqId), {
      status: 'ACCEPTED',
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'friendships', fId), {
      userIds: [uid1, uid2],
      uid1,
      uid2,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'public_profiles', params.toProfile.userId), {
      friendsCount: increment(1),
    }).catch(() => {});
    await updateDoc(doc(db, 'public_profiles', params.fromUid), {
      friendsCount: increment(1),
    }).catch(() => {});

    await createNotificationSafe({
      recipientId: params.fromUid,
      actorId: params.toProfile.userId,
      actorName: params.toProfile.name,
      actorUsername: params.toProfile.username,
      actorAvatarUrl: params.toProfile.avatarUrl,
      actorAvatarMediaId: params.toProfile.avatarMediaId,
      type: 'FRIEND_ACCEPT',
      message: `${params.toProfile.name} accepted your friend request.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendships/${fId}`);
  }
}

export async function rejectFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const reqId = `${fromUid}_${toUid}`;
  try {
    await updateDoc(doc(db, 'friendRequests', reqId), {
      status: 'REJECTED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendRequests/${reqId}`);
  }
}

export async function unfriendUser(uid1: string, uid2: string): Promise<void> {
  const fId = pairId(uid1, uid2);
  try {
    await deleteDoc(doc(db, 'friendships', fId));
    await deleteDoc(doc(db, 'friendRequests', `${uid1}_${uid2}`)).catch(() => {});
    await deleteDoc(doc(db, 'friendRequests', `${uid2}_${uid1}`)).catch(() => {});
    await updateDoc(doc(db, 'public_profiles', uid1), { friendsCount: increment(-1) }).catch(() => {});
    await updateDoc(doc(db, 'public_profiles', uid2), { friendsCount: increment(-1) }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendships/${fId}`);
  }
}

export async function toggleFollowUser(params: {
  followerProfile: PublicProfile;
  targetUid: string;
  isCurrentlyFollowing: boolean;
}): Promise<void> {
  const followId = `${params.followerProfile.userId}_${params.targetUid}`;
  try {
    if (params.isCurrentlyFollowing) {
      await deleteDoc(doc(db, 'follows', followId));
      await updateDoc(doc(db, 'public_profiles', params.followerProfile.userId), {
        followingCount: increment(-1),
      }).catch(() => {});
      await updateDoc(doc(db, 'public_profiles', params.targetUid), {
        followersCount: increment(-1),
      }).catch(() => {});
    } else {
      await setDoc(doc(db, 'follows', followId), {
        followerId: params.followerProfile.userId,
        followingId: params.targetUid,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'public_profiles', params.followerProfile.userId), {
        followingCount: increment(1),
      }).catch(() => {});
      await updateDoc(doc(db, 'public_profiles', params.targetUid), {
        followersCount: increment(1),
      }).catch(() => {});
      await createNotificationSafe({
        recipientId: params.targetUid,
        actorId: params.followerProfile.userId,
        actorName: params.followerProfile.name,
        actorUsername: params.followerProfile.username,
        actorAvatarUrl: params.followerProfile.avatarUrl,
        actorAvatarMediaId: params.followerProfile.avatarMediaId,
        type: 'FOLLOW',
        message: `${params.followerProfile.name} started following you.`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`, true);
  }
}

export async function submitReport(params: {
  reporterId: string;
  targetType: 'POST' | 'USER' | 'STORY';
  targetId: string;
  targetAuthorId?: string;
  reason: string;
  details?: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'reports'), {
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId,
      targetAuthorId: params.targetAuthorId || '',
      reason: params.reason,
      details: params.details || '',
      status: 'PENDING',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'reports');
  }
}

// ============================================================================
// Stories & Story Music
// ============================================================================

export async function createStory(params: {
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatarUrl: string;
  authorAvatarMediaId: string;
  type: StoryDoc['type'];
  layout?: CollageLayout;
  mediaItems: Array<{ mimeType: MediaMimeType; dataBase64: string }>;
  caption?: string;
  backgroundGradient?: string;
  textOverlay?: StoryTextOverlay | null;
  musicId?: string;
  musicTitle?: string;
  musicArtist?: string;
  musicMediaId?: string;
}): Promise<string> {
  try {
    const mediaIds: string[] = [];
    const mediaTypes: string[] = [];
    for (const item of params.mediaItems) {
      const id = await uploadMediaToFirestore(params.authorId, item.mimeType, item.dataBase64);
      mediaIds.push(id);
      mediaTypes.push(item.mimeType);
    }

    const now = Date.now();
    const expiresAt = now + 24 * 60 * 60 * 1000;

    const ref = await addDoc(collection(db, 'stories'), {
      authorId: params.authorId,
      authorName: params.authorName,
      authorUsername: params.authorUsername,
      authorAvatarUrl: params.authorAvatarUrl,
      authorAvatarMediaId: params.authorAvatarMediaId,
      type: params.type,
      layout: params.layout || 'COLLAGE',
      mediaIds,
      mediaTypes,
      caption: params.caption?.trim() || '',
      backgroundGradient:
        params.backgroundGradient || 'from-violet-600 via-indigo-600 to-blue-600',
      textOverlay: params.textOverlay || null,
      musicId: params.musicId || '',
      musicTitle: params.musicTitle || '',
      musicArtist: params.musicArtist || '',
      musicMediaId: params.musicMediaId || '',
      viewsCount: 0,
      reactionsCount: 0,
      moderationStatus: 'ACTIVE',
      expiresAt,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'stories');
    throw error;
  }
}

export async function recordStoryView(
  storyId: string,
  viewerUid: string,
  viewerProfile: PublicProfile | null,
  fallbackName: string
): Promise<void> {
  try {
    const viewRef = doc(db, 'stories', storyId, 'views', viewerUid);
    const snap = await getDoc(viewRef);
    if (!snap.exists()) {
      await setDoc(viewRef, {
        userId: viewerUid,
        userName: viewerProfile?.name || fallbackName || 'Zynko User',
        userUsername: viewerProfile?.username || 'zynko',
        userAvatarUrl: viewerProfile?.avatarUrl || '',
        userAvatarMediaId: viewerProfile?.avatarMediaId || '',
        viewedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'stories', storyId), {
        viewsCount: increment(1),
      }).catch(() => {});
    }
  } catch {
    // Non-blocking
  }
}

export async function reactToStory(
  storyId: string,
  uid: string,
  userName: string,
  emoji: string
): Promise<void> {
  try {
    const ref = doc(db, 'stories', storyId, 'reactions', uid);
    const snap = await getDoc(ref);
    await setDoc(ref, {
      userId: uid,
      userName,
      emoji,
      createdAt: serverTimestamp(),
    });
    if (!snap.exists()) {
      await updateDoc(doc(db, 'stories', storyId), {
        reactionsCount: increment(1),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stories/${storyId}/reactions/${uid}`, true);
  }
}

export async function deleteOwnStory(storyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stories/${storyId}`);
  }
}

// ============================================================================
// Messenger (1-to-1 + Group Chats + Voice Notes + Stickers)
// ============================================================================

export async function sendChatMessage(params: {
  senderUid: string;
  senderName: string;
  recipientUid: string;
  text: string;
  sticker?: string;
  storyRefId?: string;
  mediaItem?: { mimeType: MediaMimeType; dataBase64: string } | null;
}): Promise<string> {
  const convId = pairId(params.senderUid, params.recipientUid);
  const participants = [params.senderUid, params.recipientUid].sort();

  try {
    let mediaId = '';
    let mediaType = '';
    if (params.mediaItem) {
      mediaId = await uploadMediaToFirestore(
        params.senderUid,
        params.mediaItem.mimeType,
        params.mediaItem.dataBase64
      );
      mediaType = params.mediaItem.mimeType;
    }

    const previewText =
      params.text.trim() ||
      (params.sticker
        ? `Sticker ${params.sticker}`
        : mediaType.startsWith('audio')
          ? 'Sent a voice note'
          : mediaType.startsWith('video')
            ? 'Sent a video'
            : mediaId
              ? 'Sent a photo'
              : '');

    await setDoc(
      doc(db, 'conversations', convId),
      {
        participantIds: participants,
        lastMessage: previewText,
        lastSenderId: params.senderUid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );

    await addDoc(collection(db, 'conversations', convId, 'messages'), {
      conversationId: convId,
      senderId: params.senderUid,
      senderName: params.senderName,
      text: params.text.trim(),
      sticker: params.sticker || '',
      storyRefId: params.storyRefId || '',
      mediaId,
      mediaType,
      createdAt: serverTimestamp(),
    });

    return convId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
    throw error;
  }
}

export async function createGroupChat(params: {
  creatorUid: string;
  name: string;
  description?: string;
  memberIds: string[];
}): Promise<string> {
  try {
    const members = Array.from(new Set([params.creatorUid, ...params.memberIds]));
    const ref = await addDoc(collection(db, 'groups'), {
      name: params.name.trim(),
      description: params.description?.trim() || '',
      avatarMediaId: '',
      memberIds: members,
      adminIds: [params.creatorUid],
      createdBy: params.creatorUid,
      lastMessage: 'Group created',
      lastSenderName: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'groups');
    throw error;
  }
}

export async function sendGroupMessage(params: {
  groupId: string;
  senderUid: string;
  senderName: string;
  text: string;
  sticker?: string;
  mediaItem?: { mimeType: MediaMimeType; dataBase64: string } | null;
}): Promise<void> {
  try {
    let mediaId = '';
    let mediaType = '';
    if (params.mediaItem) {
      mediaId = await uploadMediaToFirestore(
        params.senderUid,
        params.mediaItem.mimeType,
        params.mediaItem.dataBase64
      );
      mediaType = params.mediaItem.mimeType;
    }

    const previewText =
      params.text.trim() ||
      (params.sticker
        ? `Sticker ${params.sticker}`
        : mediaType.startsWith('audio')
          ? 'Voice note'
          : mediaType.startsWith('video')
            ? 'Video'
            : mediaId
              ? 'Photo'
              : '');

    await addDoc(collection(db, 'groups', params.groupId, 'messages'), {
      conversationId: params.groupId,
      senderId: params.senderUid,
      senderName: params.senderName,
      text: params.text.trim(),
      sticker: params.sticker || '',
      mediaId,
      mediaType,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'groups', params.groupId), {
      lastMessage: previewText,
      lastSenderName: params.senderName,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groups/${params.groupId}/messages`);
  }
}

// ============================================================================
// Customer Service & Appeals (Pre-Login & Post-Login)
// ============================================================================

export async function createSupportTicket(params: {
  userId?: string;
  email: string;
  name: string;
  subject: string;
  message: string;
  photoBase64List: string[];
}): Promise<string> {
  try {
    const attachmentMediaIds: string[] = [];
    const attachmentsInline: string[] = [];

    for (const b64 of params.photoBase64List) {
      if (params.userId) {
        try {
          const mid = await uploadMediaToFirestore(params.userId, 'image/jpeg', b64);
          attachmentMediaIds.push(mid);
          continue;
        } catch {
          // Fallback inline below if needed
        }
      }
      attachmentsInline.push(b64.slice(0, 180_000));
    }

    const docRef = await addDoc(collection(db, 'support_tickets'), {
      userId: params.userId || '',
      email: params.email.trim(),
      name: params.name.trim(),
      subject: params.subject.trim(),
      message: params.message.trim(),
      attachmentMediaIds,
      attachmentsInline,
      status: 'OPEN',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'support_tickets', docRef.id, 'messages'), {
      senderId: params.userId || 'guest',
      senderName: params.name.trim(),
      isOwner: false,
      text: params.message.trim(),
      attachmentMediaIds,
      attachmentsInline,
      createdAt: serverTimestamp(),
    });

    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'support_tickets');
    throw error;
  }
}

export async function replySupportTicket(params: {
  ticketId: string;
  senderId: string;
  senderName: string;
  isOwner: boolean;
  text: string;
  photoBase64List: string[];
}): Promise<void> {
  try {
    const attachmentMediaIds: string[] = [];
    const attachmentsInline: string[] = [];
    for (const b64 of params.photoBase64List) {
      if (params.senderId && params.senderId !== 'guest') {
        try {
          const mid = await uploadMediaToFirestore(params.senderId, 'image/jpeg', b64);
          attachmentMediaIds.push(mid);
          continue;
        } catch {
          // Fallback inline
        }
      }
      attachmentsInline.push(b64.slice(0, 180_000));
    }

    await addDoc(collection(db, 'support_tickets', params.ticketId, 'messages'), {
      senderId: params.senderId || 'guest',
      senderName: params.senderName,
      isOwner: params.isOwner,
      text: params.text.trim(),
      attachmentMediaIds,
      attachmentsInline,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'support_tickets', params.ticketId), {
      status: params.isOwner ? 'IN_PROGRESS' : 'OPEN',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `support_tickets/${params.ticketId}/messages`);
  }
}

export async function submitAppeal(params: {
  userId: string;
  email: string;
  userName: string;
  type: 'ACCOUNT_STATUS' | 'COMMENT_LIMIT';
  reason: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'appeals'), {
      userId: params.userId,
      email: params.email,
      userName: params.userName,
      type: params.type,
      reason: params.reason.trim(),
      status: 'PENDING',
      ownerNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'appeals');
  }
}

export async function clearExpiredCommentLimit(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      commentLimitUntil: null,
      commentLimitPermanent: false,
      commentLimitNote: '',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking auto-unblock
  }
}

// ============================================================================
// Stealth Owner Control Center Actions (Verified lituahmmed85@gmail.com ONLY)
// ============================================================================

function assertStealthOwner(currentUser: User | null): void {
  if (!isStealthOwner(currentUser)) {
    throw new Error('Unauthorized owner action.');
  }
}

export async function ownerSetUserAccountStatus(
  currentUser: User | null,
  targetUid: string,
  status: AccountStatus
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      accountStatus: status,
      updatedAt: serverTimestamp(),
    });
    const profRef = doc(db, 'public_profiles', targetUid);
    const snap = await getDoc(profRef);
    if (snap.exists()) {
      await updateDoc(profRef, {
        accountStatus: status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function ownerRemoveUserAccount(
  currentUser: User | null,
  targetUid: string,
  usernameLower?: string
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', targetUid),
      { accountStatus: 'REMOVED', updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.delete(doc(db, 'public_profiles', targetUid));
    if (usernameLower) {
      batch.delete(doc(db, 'usernames', usernameLower));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${targetUid}`);
  }
}

export type DurationUnit = 'seconds' | 'minutes' | 'hours' | 'days' | 'months' | 'permanent';

export async function ownerSetCommentLimit(
  currentUser: User | null,
  targetUid: string,
  amount: number,
  unit: DurationUnit,
  note: string
): Promise<void> {
  assertStealthOwner(currentUser);
  const finalNote = note.trim() || DEFAULT_COMMENT_LIMIT_NOTE;

  let untilMs: number | null = null;
  let permanent = false;
  if (unit === 'permanent') {
    permanent = true;
  } else {
    const multipliers: Record<Exclude<DurationUnit, 'permanent'>, number> = {
      seconds: 1000,
      minutes: 60 * 1000,
      hours: 60 * 60 * 1000,
      days: 24 * 60 * 60 * 1000,
      months: 30 * 24 * 60 * 60 * 1000,
    };
    untilMs = Date.now() + Math.max(1, amount) * multipliers[unit];
  }

  try {
    await updateDoc(doc(db, 'users', targetUid), {
      commentLimitUntil: untilMs,
      commentLimitPermanent: permanent,
      commentLimitNote: finalNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function ownerClearCommentLimit(
  currentUser: User | null,
  targetUid: string
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      commentLimitUntil: null,
      commentLimitPermanent: false,
      commentLimitNote: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function ownerSetNameCooldown(
  currentUser: User | null,
  targetUid: string,
  enforce: boolean,
  resetTimer = false
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    const updates: Record<string, unknown> = {
      enforceNameCooldown: enforce,
      updatedAt: serverTimestamp(),
    };
    if (resetTimer) {
      updates.lastNameChangedAt = 0;
    }
    await updateDoc(doc(db, 'users', targetUid), updates);
    const profSnap = await getDoc(doc(db, 'public_profiles', targetUid));
    if (profSnap.exists()) {
      await updateDoc(doc(db, 'public_profiles', targetUid), updates);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export interface InspectedUserActivity {
  likedPosts: LikedPostDoc[];
  watchHistory: WatchHistoryDoc[];
  comments: Array<{
    postId: string;
    postCaption: string;
    commentId: string;
    text: string;
    createdAt: unknown;
  }>;
  sharedPosts: PostDoc[];
}

export async function ownerInspectUserActivity(
  currentUser: User | null,
  targetUid: string,
  allPosts: PostDoc[]
): Promise<InspectedUserActivity> {
  assertStealthOwner(currentUser);

  const [likesSnap, watchSnap] = await Promise.all([
    getDocs(collection(db, 'users', targetUid, 'likedPosts')).catch(() => null),
    getDocs(collection(db, 'users', targetUid, 'watchHistory')).catch(() => null),
  ]);

  const likedPosts: LikedPostDoc[] =
    likesSnap?.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LikedPostDoc, 'id'>) }))
      .sort((a, b) => toMillis(b.likedAt) - toMillis(a.likedAt)) || [];

  const watchHistory: WatchHistoryDoc[] =
    watchSnap?.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<WatchHistoryDoc, 'id'>) }))
      .sort((a, b) => toMillis(b.watchedAt) - toMillis(a.watchedAt)) || [];

  const comments: InspectedUserActivity['comments'] = [];
  // Scan recent posts for comments authored by targetUid
  const postsToCheck = allPosts.slice(0, 40);
  await Promise.all(
    postsToCheck.map(async (p) => {
      try {
        const cSnap = await getDocs(
          query(collection(db, 'posts', p.id, 'comments'), where('authorId', '==', targetUid))
        );
        cSnap.docs.forEach((cd) => {
          comments.push({
            postId: p.id,
            postCaption: p.caption || '',
            commentId: cd.id,
            text: String(cd.data().text || ''),
            createdAt: cd.data().createdAt,
          });
        });
      } catch {
        // Ignore
      }
    })
  );
  comments.sort((a, b) => toMillis(b.createdAt as never) - toMillis(a.createdAt as never));

  const sharedPosts = allPosts.filter(
    (p) => p.authorId === targetUid && Boolean(p.sharedPostId || p.sharedCaption)
  );

  return { likedPosts, watchHistory, comments, sharedPosts };
}

export async function ownerSetPostFeatured(
  currentUser: User | null,
  postId: string,
  featured: boolean
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'posts', postId), {
      featured,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function ownerSetPostModeration(
  currentUser: User | null,
  postId: string,
  moderationStatus: ModerationStatus
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'posts', postId), {
      moderationStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function ownerDeletePost(
  currentUser: User | null,
  postId: string,
  mediaIds: string[] = []
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await deleteDoc(doc(db, 'posts', postId));
    for (const mId of mediaIds) {
      if (mId) {
        await deleteDoc(doc(db, 'media', mId)).catch(() => {});
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function ownerModerateStory(
  currentUser: User | null,
  storyId: string,
  moderationStatus: ModerationStatus
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      moderationStatus,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stories/${storyId}`);
  }
}

export async function ownerDeleteStory(
  currentUser: User | null,
  storyId: string
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stories/${storyId}`);
  }
}

export async function ownerAddStoryMusic(
  currentUser: User | null,
  params: { title: string; artist: string; audioBase64?: string; mimeType?: MediaMimeType }
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    let mediaId = '';
    if (params.audioBase64 && currentUser) {
      mediaId = await uploadMediaToFirestore(
        currentUser.uid,
        params.mimeType || 'audio/mp4',
        params.audioBase64
      );
    }
    await addDoc(collection(db, 'story_music'), {
      title: params.title.trim(),
      artist: params.artist.trim(),
      mediaId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'story_music');
  }
}

export async function ownerDeleteStoryMusic(
  currentUser: User | null,
  musicId: string
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await deleteDoc(doc(db, 'story_music', musicId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `story_music/${musicId}`);
  }
}

export async function ownerResolveReport(
  currentUser: User | null,
  reportId: string
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: 'RESOLVED',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function ownerUpdateTicketStatus(
  currentUser: User | null,
  ticketId: string,
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'support_tickets', ticketId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `support_tickets/${ticketId}`);
  }
}

export async function ownerResolveAppeal(
  currentUser: User | null,
  appeal: { id: string; userId: string; type: 'ACCOUNT_STATUS' | 'COMMENT_LIMIT' },
  decision: 'APPROVED' | 'REJECTED',
  ownerNote = ''
): Promise<void> {
  assertStealthOwner(currentUser);
  try {
    await updateDoc(doc(db, 'appeals', appeal.id), {
      status: decision,
      ownerNote: ownerNote.trim(),
      updatedAt: serverTimestamp(),
    });
    if (decision === 'APPROVED') {
      if (appeal.type === 'ACCOUNT_STATUS') {
        await ownerSetUserAccountStatus(currentUser, appeal.userId, 'ACTIVE');
      } else {
        await ownerClearCommentLimit(currentUser, appeal.userId);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appeals/${appeal.id}`);
  }
}
