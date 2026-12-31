// Billing email link: /billing?location=<id> preselects that store, only if it is
// one of the stores this person can bill (the same list as the store picker).
export function billingLinkStore(linkedId: string | null, billable: { id: string }[]): string | null {
  if (!linkedId) return null;
  return billable.some(l => l.id === linkedId) ? linkedId : null;
}
