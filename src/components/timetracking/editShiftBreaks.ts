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
  /** The original separate rows this line was collapsed from (only on collapsed lines). */
  originals?: EditBreakEntry[];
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
      out.push({ ...e, originals: e.id ? [{ ...e }] : undefined });
      continue;
    }
    twin.originals = [...(twin.originals || []), { ...e }];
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
  return out.map((o) => {
    if (duplicateCount(o) > 0) return o;
    const { originals: _o, ...rest } = o;
    return rest;
  });
}

/**
 * Apply a manager's edit to one break line. A time edit on a collapsed line first
 * expands it back into its original separate rows (each with its own ids and times)
 * and applies the edit to the first row only, so no duplicate stays hidden.
 * A type-only edit keeps the collapsed line.
 */
export function applyBreakPatch(lines: EditBreakEntry[], index: number, patch: Partial<EditBreakEntry>): EditBreakEntry[] {
  const line = lines[index];
  if (!line) return lines;
  const timeEdit = ('startTime' in patch && patch.startTime !== line.startTime)
    || ('endTime' in patch && patch.endTime !== line.endTime);
  if (!timeEdit || duplicateCount(line) === 0 || !line.originals?.length) {
    return lines.map((b, i) => (i === index ? { ...b, ...patch } : b));
  }
  const rows = line.originals.map((o) => ({ ...o }));
  rows[0] = { ...rows[0], ...patch };
  return [...lines.slice(0, index), ...rows, ...lines.slice(index + 1)];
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
