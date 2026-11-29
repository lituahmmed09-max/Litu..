import { User } from 'firebase/auth';
import {
  NAME_COOLDOWN_DAYS,
  OWNER_EMAIL,
  PublicProfile,
  TimestampLike,
  UserDoc,
} from '../types/zynko';

export function isStealthOwner(user: User | null | undefined): boolean {
  if (!user) return false;
  return user.email?.toLowerCase() === OWNER_EMAIL && user.emailVerified === true;
}

export function toMillis(ts: TimestampLike): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object') {
    if (typeof ts.toMillis === 'function') {
      return ts.toMillis();
    }
    if (typeof ts.seconds === 'number') {
      return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1_000_000);
    }
  }
  return 0;
}

export function formatRelativeTime(ts: TimestampLike): string {
  const ms = toMillis(ts);
  if (!ms) return 'Just now';
  const diff = Math.max(0, Date.now() - ms);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatCountdown(targetMs: number, nowMs = Date.now()): string {
  const diff = Math.max(0, targetMs - nowMs);
  if (diff <= 0) return '00s';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (mins > 0) return `${pad(mins)}m ${pad(secs)}s`;
  return `${pad(secs)}s`;
}

export function pairId(uid1: string, uid2: string): string {
  return [uid1, uid2].sort().join('_');
}

export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/#[a-zA-Z0-9_]+/g) || [];
  const seen = new Set<string>();
  const res: string[] = [];
  for (const m of matches) {
    const clean = m.toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      res.push(clean);
    }
  }
  return res;
}

export function getCanonicalProfileUrl(profile: PublicProfile | null | undefined): string {
  if (!profile) return 'https://www.zynko.com';
  const slug = profile.username || profile.customProfileNumber || profile.userId;
  return `https://www.zynko.com/${slug}`;
}

export function getCustomNumberProfileUrl(profile: PublicProfile | null | undefined): string {
  if (!profile) return 'https://www.zynko.com';
  const slug = profile.customProfileNumber || profile.username || profile.userId;
  return `https://www.zynko.com/${slug}`;
}

export function parseInitialRoute(): {
  postId?: string;
  profileIdentifier?: string;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const postId = params.get('post') || undefined;
    const uParam = params.get('u') || params.get('profile') || undefined;
    if (postId) return { postId };
    if (uParam) return { profileIdentifier: uParam };

    const hash = window.location.hash.replace(/^#\/?/, '').trim();
    if (hash && !hash.includes('=')) {
      return { profileIdentifier: hash };
    }

    const segments = window.location.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      if (
        last &&
        last !== 'index.html' &&
        !last.endsWith('.html') &&
        !last.startsWith('ais-')
      ) {
        // On GitHub Pages root /<repoName>/, ignore if there is only 1 segment matching repo folder unless ?u= or matched against profile
        return { profileIdentifier: last };
      }
    }
  } catch {
    // Ignore URL parse errors
  }
  return {};
}

export function getCommentLimitState(
  userDoc: UserDoc | null | undefined,
  nowMs = Date.now()
): {
  limited: boolean;
  permanent: boolean;
  untilMs: number | null;
  expired: boolean;
  note: string;
} {
  if (!userDoc) {
    return { limited: false, permanent: false, untilMs: null, expired: false, note: '' };
  }
  const note =
    userDoc.commentLimitNote ||
    'Your Comment Limit Time.. Limit Close And Comment Automatic Unblock';
  if (userDoc.commentLimitPermanent) {
    return { limited: true, permanent: true, untilMs: null, expired: false, note };
  }
  if (userDoc.commentLimitUntil && userDoc.commentLimitUntil > nowMs) {
    return {
      limited: true,
      permanent: false,
      untilMs: userDoc.commentLimitUntil,
      expired: false,
      note,
    };
  }
  if (userDoc.commentLimitUntil && userDoc.commentLimitUntil <= nowMs) {
    return {
      limited: false,
      permanent: false,
      untilMs: userDoc.commentLimitUntil,
      expired: true,
      note,
    };
  }
  return { limited: false, permanent: false, untilMs: null, expired: false, note: '' };
}

export function getNameCooldownDaysRemaining(
  userDoc: UserDoc | null | undefined,
  profile: PublicProfile | null | undefined
): number {
  const enforce = userDoc?.enforceNameCooldown ?? profile?.enforceNameCooldown ?? false;
  if (!enforce) return 0;
  const lastMs = toMillis(userDoc?.lastNameChangedAt || profile?.lastNameChangedAt);
  if (!lastMs) return 0;
  const cooldownMs = NAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
  const remaining = lastMs + cooldownMs - Date.now();
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / (24 * 60 * 60 * 1000));
}

export function getOrCreateWebDeviceInfo(): { deviceId: string; deviceModel: string } {
  const storageKey = 'zynko_web_device_id';
  let deviceId = '';
  try {
    deviceId = localStorage.getItem(storageKey) || '';
    if (!deviceId) {
      const randomPart =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      deviceId = `web_${randomPart}`;
      localStorage.setItem(storageKey, deviceId);
    }
  } catch {
    deviceId = 'web_ephemeral_browser';
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';

  let os = 'Web';
  if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua)) os = 'iPad';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Linux/.test(ua)) os = 'Linux';

  return { deviceId, deviceModel: `${browser} on ${os}` };
}

export async function compressImageToJpegBase64(
  file: File,
  maxDimension = 1200,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let currentQuality = quality;
        let dataUrl = canvas.toDataURL('image/jpeg', currentQuality);
        while (dataUrl.length > 700_000 && currentQuality > 0.32) {
          currentQuality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', currentQuality);
        }
        const base64 = dataUrl.split(',')[1] || '';
        resolve(base64);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function readVideoAsBase64(file: File): Promise<string> {
  const MAX_RAW_BYTES = 680 * 1024;
  if (file.size > MAX_RAW_BYTES) {
    throw new Error(
      `Video is ${(file.size / 1024).toFixed(0)} KB. Maximum supported size for direct Firestore sharing is 680 KB.`
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read video file.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.readAsDataURL(file);
  });
}

export async function readAudioAsBase64(blob: Blob): Promise<string> {
  const MAX_RAW_BYTES = 680 * 1024;
  if (blob.size > MAX_RAW_BYTES) {
    throw new Error(
      `Audio is ${(blob.size / 1024).toFixed(0)} KB. Keep audio clips under 680 KB.`
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read audio clip.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.readAsDataURL(blob);
  });
}

export function normalizeUsername(input: string): string {
  return input.replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30);
}

export function normalizeCustomProfileNumber(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 30);
}
