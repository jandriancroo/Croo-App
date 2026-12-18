import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { useActivePromoTracker } from '@/hooks/useActivePromoTracker';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { useDuo } from '@/hooks/useDuo';
import { campaignDay } from '@/lib/promoTrackers';
import { DashSectionTitle } from '../DashSectionTitle';
import { TrackerWidget } from '../TrackerWidget';

/** Dash "Promo" section: the one promo this store shows right now, or nothing.
 *  Outside the iPhone Duo the section title is the promo's own name, with the
 *  live day count across from it (like "2 of 4 completed" on Checklists). */
export function PromoTrackerSection() {
  const { currentLocation } = useAppLocation();
  const { data: promo } = useActivePromoTracker(currentLocation?.id);
  const { timezone } = useLocationTimezone();
  const duo = useDuo();
  if (!promo) return null;
  const day = campaignDay(promo.starts_on, promo.ends_on, timezone || 'America/Los_Angeles');
  return (
    <div className="flex flex-col gap-2" data-tour="dashboard-promo" data-dash-section="promo-tracker">
      {duo.isDuo ? (
        <DashSectionTitle>Promo</DashSectionTitle>
      ) : (
        <DashSectionTitle
          className="promo-section-title"
          action={(
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--success))]" />
              Live{day ? ` · Day ${day.day}/${day.total}` : ''}
            </span>
          )}
        >
          {promo.title}
        </DashSectionTitle>
      )}
      <TrackerWidget key={promo.id} promo={promo} />
    </div>
  );
}
