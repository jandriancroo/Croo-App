import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The dashboard prefetch and the schedule share the ['schedule-stable', locationId] cache.
// If the prefetch's profiles select lacks columns the schedule reads (min/max weekly hours),
// the schedule can show "No min/max set" for people who have them saved.
const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

function profileSelects(src: string): string[][] {
  const out: string[][] = [];
  const re = /\.from\("profiles"\)\s*\.select\(`([^`]*)`\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push(m[1].split(',').map((c) => c.trim()).filter(Boolean));
  return out;
}

describe("['schedule-stable'] prefetch profile select", () => {
  it('includes every column the schedule stable query selects, including min/max weekly hours', () => {
    const schedule = profileSelects(read('./useScheduleData.tsx'))[0];
    const prefetch = profileSelects(read('./usePrefetchDashboard.tsx'))[0];
    expect(schedule).toContain('min_weekly_hours');
    expect(schedule).toContain('max_weekly_hours');
    const missing = schedule.filter((c) => !prefetch.includes(c));
    expect(missing).toEqual([]);
  });

  it('saving Scheduling Preferences invalidates the schedule roster cache', () => {
    const src = read('../components/availability/SchedulingPreferencesSection.tsx');
    expect(src).toMatch(/invalidateQueries\(\{\s*queryKey:\s*\["schedule-stable"\]/);
  });
});
