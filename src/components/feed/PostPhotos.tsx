import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A post's photos, shown whole. One photo keeps its own shape (very tall ones are
 * height-limited, never cut); several sit in square tiles, fitted inside.
 * The composer preview uses this too, so what you see is what gets posted.
 */
export function PostPhotos({ urls, onOpen, renderOverlay }: {
  urls: string[];
  onOpen?: (index: number) => void;
  renderOverlay?: (index: number) => ReactNode;
}) {
  const single = urls.length === 1;
  return (
    <div className={cn('grid gap-0.5', single ? 'grid-cols-1' : 'grid-cols-2')}>
      {urls.map((url, i) => {
        const img = (
          <img
            src={url}
            alt=""
            loading="lazy"
            className={cn('block w-full object-contain', single ? 'h-auto min-h-32 max-h-[70vh]' : 'h-full')}
          />
        );
        return (
          <div key={i} className={cn('relative min-w-0 overflow-hidden bg-muted', !single && 'aspect-square')}>
            {onOpen ? (
              <button
                type="button"
                aria-label="Open photo"
                onClick={() => onOpen(i)}
                className="block h-full w-full focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary"
              >
                {img}
              </button>
            ) : img}
            {renderOverlay?.(i)}
          </div>
        );
      })}
    </div>
  );
}
