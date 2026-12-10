/**
 * Edit Shift — DISPLAY-ONLY collapse of duplicate break rows (e.g. a double-tapped
 * Start Break). The collapsed line keeps every underlying punch id so a save with
 * no changes deletes nothing; removing the line deletes all of them. Edits apply
 * to the line's first id only; hidden duplicates are never touched. No auto-clean.
 */
export interface EditBreakEntry {
  id?: string;
  endId?: string;
  startTime: string;
  endTime: string;
  type: 'paid' | 'unpaid';
  /** Hidden duplicate break_start ids carried by this visible line. */
  dupStartIds?: string[];
  /** Hidden duplicate break_end ids carried by this visible line. */
  dupEndIds?: string[];
}

/**
 * Two existing break rows are duplicates when they show the same start (HH:mm),
 * the same type, and the same end — or one of them has no end (the twin of a
 * double tap never gets its own end because the pairing gives it to the last tap).
 */
export function collapseDuplicateBreaks(entries: EditBreakEntry[]): EditBreakEntry[] {
  const out: EditBreakEntry[] = [];
  for (const e of entries) {
    const twin = e.id
      ? out.find((o) => o.id && o.startTime === e.startTime && o.type === e.type
          && (o.endTime === e.endTime || !o.endTime || !e.endTime))
      : undefined;
    if (!twin) {
      out.push({ ...e });
      continue;
    }
    twin.dupStartIds = [...(twin.dupStartIds || []), e.id!];
    if (e.endId) {
      if (!twin.endId) {
        twin.endId = e.endId;
        twin.endTime = e.endTime;
      } else {
        twin.dupEndIds = [...(twin.dupEndIds || []), e.endId];
      }
    }
  }
  return out;
}

export const duplicateCount = (b: EditBreakEntry) => (b.dupStartIds?.length || 0) + (b.dupEndIds?.length || 0);

/** Every break punch id the form still holds (visible + hidden duplicates); anything else was removed. */
export function keptBreakIds(lines: EditBreakEntry[]): { startIds: Set<string>; endIds: Set<string> } {
  const startIds = new Set<string>();
  const endIds = new Set<string>();
  lines.forEach((b) => {
    if (b.id) startIds.add(b.id);
    if (b.endId) endIds.add(b.endId);
    (b.dupStartIds || []).forEach((id) => startIds.add(id));
    (b.dupEndIds || []).forEach((id) => endIds.add(id));
  });
  return { startIds, endIds };
}

/** Break punch ids the save step deletes: existing break rows the form no longer holds. */
export function breakIdsToDelete(dayPunches: any[], lines: EditBreakEntry[]): string[] {
  const { startIds, endIds } = keptBreakIds(lines);
  return (dayPunches || [])
    .filter((p: any) => (p.punch_type === 'break_start' && !startIds.has(p.id)) || (p.punch_type === 'break_end' && !endIds.has(p.id)))
    .map((p: any) => p.id);
}
