import { describe, expect, it } from 'vitest';
import { buildEditLines, getEditedInfo, historyRowToLine, PUNCH_HISTORY_NOTE, type HistoryRow } from './editedBy';

const TZ = 'America/Los_Angeles';
const names: Record<string, string> = { joey: 'Joey Tapia', dave: 'Dave Patrick' };
const nameOf = (id: string | null) => (id ? names[id] ?? null : null);

describe('getEditedInfo', () => {
  it('nothing edited → no badge', () => {
    expect(getEditedInfo([{ id: 'a' }, { id: 'b', edited_by: null }])).toEqual({ hasManualEdit: false, editedByName: null, label: null });
  });
  it('self-edit keeps the editor name (Joey edited his own card)', () => {
    const r = getEditedInfo([{ id: 'a', edited_by: 'joey', edited_by_name: 'Joey Tapia', edited_at: '2026-11-25T23:12:00Z' }]);
    expect(r.label).toBe('Edited by Joey');
  });
  it('unknown name → plain "Edited"', () => {
    expect(getEditedInfo([{ id: 'a', edited_by: 'x', edited_by_name: null }]).label).toBe('Edited');
  });
  it('most recent editor wins', () => {
    const r = getEditedInfo([
      { id: 'a', edited_by: 'joey', edited_by_name: 'Joey Tapia', edited_at: '2026-11-25T23:12:00Z' },
      { id: 'b', edited_by: 'dave', edited_by_name: 'Dave Patrick', edited_at: '2026-11-27T15:37:00Z' },
    ]);
    expect(r.label).toBe('Edited by Dave');
  });
});

const hist = (o: Partial<HistoryRow>): HistoryRow => ({
  id: 'h1', event_at: '2026-12-11T05:16:00Z', action: 'update', actor_id: 'dave', actor_source: 'browser', punch_id: 'p1',
  old_punch_type: 'clock_in', old_punch_time: '2026-12-01T18:02:00Z', old_notes: null,
  new_punch_type: 'clock_in', new_punch_time: '2026-12-01T17:38:00Z', new_notes: null, ...o,
});

describe('historyRowToLine', () => {
  it('shows before → after with editor and time in the store zone', () => {
    const l = historyRowToLine(hist({}), TZ, nameOf)!;
    expect(l.kind).toBe('edited');
    expect(l.text).toBe('Clock In: 10:02 AM → 9:38 AM');
    expect(l.editor).toBe('Dave Patrick');
    expect(l.when).toBe('Dec 10, 9:16 PM');
  });
  it('added / deleted punches', () => {
    expect(historyRowToLine(hist({ action: 'insert', new_punch_type: 'break_end', new_punch_time: '2026-11-25T21:02:00Z' }), TZ, nameOf)!.text).toBe('Added Break End at 1:02 PM');
    expect(historyRowToLine(hist({ action: 'delete', old_punch_type: 'clock_out' }), TZ, nameOf)!.text).toBe('Deleted Clock Out (was 10:02 AM)');
  });
  it('ignores kiosk taps and shift-link-only changes', () => {
    expect(historyRowToLine(hist({ action: 'insert', actor_source: 'kiosk' }), TZ, nameOf)).toBeNull();
    expect(historyRowToLine(hist({ new_punch_time: '2026-12-01T18:02:00Z' }), TZ, nameOf)).toBeNull();
  });
});

describe('buildEditLines', () => {
  const punches = [
    { id: 'p1', punch_type: 'clock_in', punch_time: '2026-12-01T17:38:00Z', edited_by: 'dave', edited_at: '2026-12-11T05:16:00Z', edited_by_name: 'Dave Patrick', created_at: '2026-12-01T18:02:30Z' },
    { id: 'p2', punch_type: 'break_end', punch_time: '2026-12-04T03:47:00Z', edited_by: 'joey', edited_at: '2026-12-04T15:56:00Z', edited_by_name: 'Joey Tapia', created_at: '2026-12-04T04:13:00Z' },
    { id: 'p3', punch_type: 'clock_out', punch_time: '2026-12-01T23:00:00Z', edited_by: null },
  ];
  it('history rows cover their punch; pre-history edits fall back to the punch stamps with a note', () => {
    const r = buildEditLines(punches, [hist({})], TZ, nameOf);
    expect(r.lines.map((l) => l.kind)).toEqual(['legacy', 'edited']);
    const legacy = r.lines[0];
    expect(legacy.text).toBe('Break End now 7:47 PM');
    expect(legacy.editor).toBe('Joey Tapia');
    expect(legacy.when).toBe('Dec 4, 7:56 AM');
    expect(legacy.createdAt).toBe('Dec 3, 8:13 PM');
    expect(r.hasLegacy).toBe(true);
    expect(PUNCH_HISTORY_NOTE).toMatch(/Dec 10, 2026/);
  });
  it('empty or denied history → every edited punch still listed', () => {
    const r = buildEditLines(punches, null, TZ, nameOf);
    expect(r.lines).toHaveLength(2);
    expect(r.lines.every((l) => l.kind === 'legacy')).toBe(true);
  });
  it('no history and no edited punches → nothing', () => {
    expect(buildEditLines([punches[2]], [], TZ, nameOf).lines).toEqual([]);
  });
});
