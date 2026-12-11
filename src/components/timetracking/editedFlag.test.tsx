import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PunchRow } from './PunchApprovalRow';
import { editedFlagFor } from './editedFlag';

vi.mock('@/integrations/supabase/client', () => {
  // Every read is denied/empty: the panel must fall back to the punch's own edit stamps.
  const chain: any = new Proxy({}, { get: (_t, p) => (p === 'then' ? (res: any) => res({ data: [], error: null }) : () => chain) });
  return { supabase: { from: () => chain } };
});

const punches = [{
  id: 'p1', punch_type: 'clock_in', punch_time: '2026-12-01T17:38:00Z', edited_by: 'joey', edited_by_name: 'Joey Tapia',
  edited_at: '2026-12-01T18:17:00Z', created_at: '2026-12-01T18:02:30Z',
}];

describe('Edited by badge', () => {
  it('self-edit shows the name, click opens the edit list and does NOT open the row editor', async () => {
    const flag = editedFlagFor(punches, 'America/Los_Angeles', 'joey', 'loc')!;
    expect(flag.label).toBe('Edited by Joey');
    const onRowClick = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PunchRow primary="Tue" scheduledStart={null} scheduledEnd={null} shifts={[]} breaks={[]} flags={[flag]} hours={null} state="pending" onRowClick={onRowClick} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getAllByLabelText(/Edited by Joey — tap to see the edits/)[0]);
    expect(await screen.findByText('Clock In now 9:38 AM')).toBeTruthy();
    expect(screen.getByText(/Detailed before\/after history began Dec 10, 2026/)).toBeTruthy();
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
