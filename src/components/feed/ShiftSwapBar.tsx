import { useState } from 'react';
import { OpenShiftCard } from '@/components/feed/OpenShiftCard';
import type { OpenShiftOffer } from '@/hooks/useOpenShiftOffers';

/** Open shifts row above the feed: short cards that scroll sideways; "See all" stacks every one. */
export function ShiftSwapBar({ offers }: { offers: OpenShiftOffer[] }) {
  const [all, setAll] = useState(false);
  if (!offers.length) return null;
  const sorted = [...offers].sort((a, b) => (a.shift_date || '').localeCompare(b.shift_date || ''));

  return (
    <section aria-label="Open shifts" className="space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">Open shifts, {offers.length}</span>
        {offers.length > 1 && (
          <button type="button" className="text-xs font-semibold text-primary" onClick={() => setAll((v) => !v)}>
            {all ? 'Show less' : 'See all'}
          </button>
        )}
      </div>
      <div className={all ? 'flex flex-wrap gap-2' : 'flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]'}>
        {sorted.map((o) => (
          <OpenShiftCard key={o.id} offerId={o.id} variant="pill" started={o.started} />
        ))}
      </div>
    </section>
  );
}
