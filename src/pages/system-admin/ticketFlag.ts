// Same flags as the nightly support summary (_shared/supportSummary.ts):
// a person is waiting on us → "Needs a reply"; nothing for 3+ days → "Quiet Nd".
export const QUIET_DAYS = 3;

export type OverviewTicket = {
  id: string;
  ticket_number: number;
  category: string;
  status: string;
  is_system: boolean;
  description: string;
  created_at: string;
  last_message: string | null;
  last_message_at: string | null;
  last_from_staff: boolean | null;
};

export function ticketFlag(t: OverviewTicket, now: Date = new Date(Date.now())): { text: string; tone: 'red' | 'orange' } | null {
  if (t.status === 'resolved') return null;
  const lastAt = new Date(t.last_message_at ?? t.created_at).getTime();
  const days = Math.floor((now.getTime() - lastAt) / 86_400_000);
  const waitingOnUs = !t.is_system && t.last_from_staff !== true;
  if (waitingOnUs) return { text: days >= 1 ? `Needs a reply · waiting ${days}d` : 'Needs a reply', tone: 'red' };
  if (days >= QUIET_DAYS) return { text: `Quiet ${days}d`, tone: 'orange' };
  return null;
}
