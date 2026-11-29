import React from 'react';

interface RichTextProps {
  text: string;
  onHashtagClick: (hashtag: string) => void;
  className?: string;
}

export const RichText: React.FC<RichTextProps> = ({
  text,
  onHashtagClick,
  className = '',
}) => {
  if (!text) return null;
  const parts = text.split(/(#[a-zA-Z0-9_]+)/g);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (/^#[a-zA-Z0-9_]+$/.test(part)) {
          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onHashtagClick(part);
              }}
              className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline cursor-pointer"
            >
              {part}
            </button>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
