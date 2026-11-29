import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Film, ImageOff, X } from 'lucide-react';
import { getMediaById } from '../lib/mediaCache';
import { MediaDoc } from '../types/zynko';

interface MediaRendererProps {
  mediaId?: string;
  mimeTypeHint?: string;
  alt?: string;
  className?: string;
  onImageClick?: (src: string) => void;
  onVideoPlay?: () => void;
}

export function buildDataUri(mimeType: string, dataBase64: string): string {
  if (!dataBase64) return '';
  if (dataBase64.startsWith('data:')) return dataBase64;
  return `data:${mimeType};base64,${dataBase64}`;
}

export const MediaRenderer: React.FC<MediaRendererProps> = ({
  mediaId,
  mimeTypeHint,
  alt = 'Post media',
  className = '',
  onImageClick,
  onVideoPlay,
}) => {
  const [media, setMedia] = useState<MediaDoc | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(mediaId));
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!mediaId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    getMediaById(mediaId)
      .then((res) => {
        if (!active) return;
        setMedia(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mediaId]);

  if (loading) {
    return (
      <div
        className={`w-full aspect-video rounded-xl bg-zinc-100 dark:bg-zinc-800/80 animate-pulse flex items-center justify-center ${className}`}
      >
        {mimeTypeHint?.startsWith('video') && (
          <Film className="w-6 h-6 text-zinc-400 dark:text-zinc-500" />
        )}
      </div>
    );
  }

  if (error || !media || !media.dataBase64) {
    return (
      <div
        className={`w-full h-44 rounded-xl bg-zinc-100 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 flex flex-col items-center justify-center gap-1.5 text-zinc-400 dark:text-zinc-500 ${className}`}
      >
        <ImageOff className="w-5 h-5" />
        <span className="text-xs">Media unavailable</span>
      </div>
    );
  }

  const src = buildDataUri(media.mimeType || mimeTypeHint || 'image/jpeg', media.dataBase64);

  if (media.mimeType?.startsWith('video/') || mimeTypeHint?.startsWith('video/')) {
    return (
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        onPlay={() => onVideoPlay?.()}
        className={`w-full max-h-[520px] rounded-xl bg-black object-contain ${className}`}
      />
    );
  }

  if (media.mimeType?.startsWith('audio/') || mimeTypeHint?.startsWith('audio/')) {
    return (
      <div className="p-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800">
        <audio src={src} controls className="w-full h-9" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onClick={() => onImageClick?.(src)}
      className={`w-full h-full max-h-[540px] object-cover rounded-xl bg-zinc-100 dark:bg-zinc-800 ${
        onImageClick ? 'cursor-zoom-in' : ''
      } ${className}`}
    />
  );
};

interface AvatarProps {
  name?: string;
  avatarUrl?: string;
  avatarMediaId?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  name = 'Zynko User',
  avatarUrl,
  avatarMediaId,
  size = 'md',
  online,
  className = '',
}) => {
  const [mediaSrc, setMediaSrc] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setImgFailed(false);
    if (!avatarMediaId) {
      setMediaSrc('');
      return;
    }
    getMediaById(avatarMediaId).then((res) => {
      if (!active || !res?.dataBase64) return;
      setMediaSrc(buildDataUri(res.mimeType || 'image/jpeg', res.dataBase64));
    });
    return () => {
      active = false;
    };
  }, [avatarMediaId]);

  const finalSrc = mediaSrc || avatarUrl || '';
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'Z';

  return (
    <div className={`relative inline-flex shrink-0 ${SIZE_CLASSES[size]} ${className}`}>
      {finalSrc && !imgFailed ? (
        <img
          src={finalSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover bg-zinc-200 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80"
        />
      ) : (
        <div className="w-full h-full rounded-full bg-gradient-to-br from-violet-600/20 to-blue-600/20 text-indigo-700 dark:text-indigo-300 font-semibold flex items-center justify-center border border-indigo-500/20">
          {initials}
        </div>
      )}
      {online && (
        <span
          title="Online"
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900"
        />
      )}
    </div>
  );
};

interface FullscreenGalleryProps {
  mediaIds: string[];
  initialIndex: number;
  onClose: () => void;
}

export const FullscreenGallery: React.FC<FullscreenGalleryProps> = ({
  mediaIds,
  initialIndex,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(mediaIds.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mediaIds.length, onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/92 flex items-center justify-center p-4"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close gallery"
        className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center z-10 cursor-pointer"
      >
        <X className="w-6 h-6" />
      </button>

      {mediaIds.length > 1 && (
        <div className="absolute top-5 left-1/2 -translate-x-1/2 text-xs font-medium text-white/80 tabular-nums">
          {index + 1} / {mediaIds.length}
        </div>
      )}

      {index > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIndex((i) => i - 1);
          }}
          aria-label="Previous photo"
          className="absolute left-3 sm:left-6 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center z-10 cursor-pointer"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-4xl max-h-[85vh] w-full flex items-center justify-center"
      >
        <MediaRenderer
          mediaId={mediaIds[index]}
          mimeTypeHint="image/jpeg"
          className="!max-h-[84vh] !w-auto !object-contain"
        />
      </div>

      {index < mediaIds.length - 1 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIndex((i) => i + 1);
          }}
          aria-label="Next photo"
          className="absolute right-3 sm:right-6 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center z-10 cursor-pointer"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      )}
    </div>
  );
};
