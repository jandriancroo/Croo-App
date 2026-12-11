import { getEditedInfo } from '@/lib/timeTracking/editedBy';
import { EditHistoryPanel } from './EditHistoryPanel';
import type { PunchFlag } from './PunchApprovalRow';

/** The one "Edited" / "Edited by [First Name]" chip used by By Day and By Employee. Clicking it lists the edits. */
export function editedFlagFor(
  dayPunches: any[],
  timezone: string,
  userId: string,
  locationId: string,
): PunchFlag | null {
  const info = getEditedInfo(dayPunches);
  if (!info.hasManualEdit || !info.label) return null;
  return {
    label: info.label,
    tone: 'info',
    detail: <EditHistoryPanel dayPunches={dayPunches} timezone={timezone} userId={userId} locationId={locationId} />,
  };
}
