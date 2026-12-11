import { describe, it, expect } from 'vitest';
import { pickSharedCopy } from './checklistSharedCopy';
import { getBusinessDayRangeInTimezone, parseDateStringInTimezone } from '@/utils/timezoneUtils';
import { countChecklistCompletion } from './checklistCompletionCount';

// RC-119. Sewell = America/New_York, closes 10 PM => business day starts 1 AM ET.
const TZ = 'America/New_York';
const CLOSE = '22:00:00';
const day = '2026-12-11';
const { start: windowStart, end: windowEnd } = getBusinessDayRangeInTimezone(day, TZ, CLOSE);
const calendarDayStart = parseDateStringInTimezone(day, TZ);

const responses = (n: number, firstIso: string) =>
  Array.from({ length: n }, (_, i) => ({ created_at: new Date(new Date(firstIso).getTime() + i * 15000).toISOString() }));

const helana = {
  id: '73e9f3d4', // opened 12:03 AM ET = 05:03 UTC; Amber checked 24 items from 8:21 AM ET (13:21 UTC)
  submitted_at: '2026-12-11T05:03:00Z',
  checklist_responses: responses(24, '2026-12-11T13:21:00Z'),
};
const jordanBlank = { id: 'd1eb54c1', submitted_at: '2026-12-11T19:22:00Z', checklist_responses: [] as { created_at: string }[] };
const opts = { windowStart, windowEnd, calendarDayStart, daily: true };

describe('store business day for Sewell', () => {
  it('starts at 1 AM ET, so 12:03 AM ET is before the window', () => {
    expect(windowStart.toISOString()).toBe('2026-12-11T06:00:00.000Z');
    expect(new Date(helana.submitted_at).getTime()).toBeLessThan(windowStart.getTime());
    expect(calendarDayStart.toISOString()).toBe('2026-12-11T05:00:00.000Z');
  });
});

describe('pickSharedCopy: Pacific viewer opening an East Coast store', () => {
  it('finds the 12:03 AM ET copy that has 8:21 AM ET responses, not a new blank copy', () => {
    expect(pickSharedCopy([helana], opts)).toBe('73e9f3d4');
  });
  it('still picks that copy when a blank copy was created later', () => {
    expect(pickSharedCopy([jordanBlank, helana], opts)).toBe('73e9f3d4');
  });
  it('creates nothing new when only the earlier copy exists, and returns null when nothing matches', () => {
    expect(pickSharedCopy([], opts)).toBeNull();
    // a 12:03 AM copy nobody has checked anything on is last night's, not today's
    expect(pickSharedCopy([{ ...helana, checklist_responses: [] }], opts)).toBeNull();
  });
  it('does not pull in yesterday evening\'s copy', () => {
    const yesterday = { id: 'old', submitted_at: '2026-12-10T20:00:00Z', checklist_responses: responses(40, '2026-12-10T21:00:00Z') };
    expect(pickSharedCopy([jordanBlank, yesterday], opts)).toBe('d1eb54c1');
  });
  it('a closing copy opened after midnight with only pre-1 AM checks does not win', () => {
    const closing = { id: 'closing', submitted_at: '2026-12-11T05:30:00Z', checklist_responses: responses(30, '2026-12-11T05:31:00Z') };
    expect(pickSharedCopy([jordanBlank, closing], opts)).toBe('d1eb54c1');
  });
  it('period lists: reuse the period copy with the most responses', () => {
    const wStart = new Date('2026-12-07T05:00:00Z');
    const wEnd = new Date('2026-12-14T04:59:59Z');
    const a = { id: 'a', submitted_at: '2026-12-09T15:00:00Z', checklist_responses: responses(3, '2026-12-09T15:01:00Z') };
    const b = { id: 'b', submitted_at: '2026-12-11T15:00:00Z', checklist_responses: [] as { created_at: string }[] };
    expect(pickSharedCopy([b, a], { windowStart: wStart, windowEnd: wEnd, daily: false })).toBe('a');
  });
});

describe('Dash completion counts (same rule as the checklist screen)', () => {
  const item = (id: string, type: string) => ({ id, item_type: type });
  const items = [
    item('h1', 'section_header'),
    ...Array.from({ length: 20 }, (_, i) => item(`a${i}`, 'confirmation')),
    item('h2', 'section_header'),
    ...Array.from({ length: 20 }, (_, i) => item(`b${i}`, 'confirmation')),
    item('h3', 'section_header'),
    ...Array.from({ length: 16 }, (_, i) => item(`c${i}`, 'confirmation')),
  ];
  const answered = new Set<string>([
    ...Array.from({ length: 20 }, (_, i) => `a${i}`),
    ...Array.from({ length: 4 }, (_, i) => `b${i}`),
  ]);

  it('56 tasks + 3 headers with 24 done across 2 sections is 24 / 56 (43%), not 26 / 59', () => {
    expect(items.length).toBe(59);
    const { expected, completed } = countChecklistCompletion(items, answered, { isDynamic: false, currentDay: 4 });
    expect({ completed, expected }).toEqual({ completed: 24, expected: 56 });
    expect(Math.round((completed / expected) * 100)).toBe(43);
  });
  it('dynamic lists only expect today\'s items', () => {
    const dyn = [
      { id: 'h', item_type: 'section_header', days_of_week: [4] },
      { id: 'x', item_type: 'confirmation', days_of_week: [4] },
      { id: 'y', item_type: 'confirmation', days_of_week: [1] },
    ];
    expect(countChecklistCompletion(dyn, new Set(['x']), { isDynamic: true, currentDay: 4 })).toEqual({ expected: 1, completed: 1 });
  });
});
