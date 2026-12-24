import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation as useRouterLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SubmissionDetails from './SubmissionDetails';

const fx = vi.hoisted(() => ({ current: 'sewell' as string | null, submissionLocation: 'mullica' as string | null }));

vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: fx.current ? { id: fx.current } : null }) }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/components/duo/DuoPage', () => ({ DuoPage: ({ children }: any) => <div>{children}</div> }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        order: async () => ({ data: [], error: null }),
        single: async () => ({
          data: table === 'checklist_submissions'
            ? { id: 's1', location_id: fx.submissionLocation, submitted_at: '2026-12-21T17:00:00Z', notes: null,
                checklists: { title: 'Temp Check #1 MH', frequency: 'daily' },
                profiles: { full_name: 'Krissy Christian', email: 'k@example.com', profile_photo_url: null } }
            : null,
          error: null,
        }),
      };
      return q;
    },
  },
}));

function Where() { const l = useRouterLocation(); return <div data-testid="path">{l.pathname}</div>; }
function open() {
  render(
    <MemoryRouter initialEntries={['/submission/s1']}>
      <Where />
      <Routes>
        <Route path="/submission/:id" element={<SubmissionDetails />} />
        <Route path="/dashboard" element={<div>dash</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { fx.current = 'sewell'; fx.submissionLocation = 'mullica'; });
afterEach(cleanup);

it('sends a submission from another store back to the dashboard without showing it', async () => {
  open();
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/dashboard'));
  expect(screen.queryByText('Temp Check #1 MH')).toBeNull();
});

it('shows a submission that belongs to the selected store', async () => {
  fx.current = 'mullica';
  open();
  await screen.findByText('Temp Check #1 MH');
  expect(screen.getByTestId('path')).toHaveTextContent('/submission/s1');
});

it('shows a submission that has no store (org-wide) under any selected store', async () => {
  fx.submissionLocation = null;
  open();
  await screen.findByText('Temp Check #1 MH');
  expect(screen.getByTestId('path')).toHaveTextContent('/submission/s1');
});
