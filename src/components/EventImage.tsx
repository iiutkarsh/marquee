import { useState } from 'react';
import { Calendar } from 'lucide-react';

interface EventImageProps {
  src: string;
  alt: string;
  category?: string;
  venue?: string;
  className?: string;
}

export function EventImage({ src, alt, category, venue, className = '' }: EventImageProps) {
  const [failed, setFailed] = useState(false);

  const isPoster = src.startsWith('poster:');
  if (isPoster || failed || !src) {
    return (
      <div
        className={`relative flex flex-col justify-between overflow-hidden bg-slate-900 p-6 text-slate-100 select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
          viewBox="0 0 400 300"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="310" cy="70" r="110" stroke="currentColor" strokeWidth="1" />
          <circle cx="310" cy="70" r="70" stroke="currentColor" strokeWidth="1" />
          <line x1="0" y1="220" x2="400" y2="220" stroke="currentColor" strokeWidth="1" />
          <line x1="90" y1="0" x2="90" y2="300" stroke="currentColor" strokeWidth="1" />
        </svg>
        <div className="relative flex items-center justify-between text-xs tracking-wide text-slate-400">
          <span>{category || 'Program'}</span>
          <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </div>
        <div className="relative">
          <p className="font-display text-lg font-semibold leading-snug text-white line-clamp-2">
            {alt}
          </p>
          {venue && <p className="mt-1 text-xs text-slate-400 truncate">{venue}</p>}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
