import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  role: { canApproveRequests: true },
  rpc: vi.fn(),
  review: vi.fn(),
}));

vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ ...h.role }) };
});
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: undefined }) }));
vi.mock('@/hooks/useScheduleLaborRules', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useScheduleLaborRules')>();
  return { ...orig, useScheduleLaborRules: () => ({ data: undefined }) };
});
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: 'Jordan Andrian' } }) }) }),
    }),
  },
}));
vi.mock('@/lib/availabilityRequestReview', () => ({ reviewAvailabilityRequest: (...a: unknown[]) => h.review(...a) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import { QuickReview, QuickReviewPill, QuickReviewFooter, shortReviewerName } from './QuickReviewStatus';
import { TimeOffRequestDetails } from './BlockedDayDetails';
import { EmployeeRow } from './EmployeeRow';

function withClient(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function Card(props: { status?: string; variant?: 'desktop' | 'mobile'; disabled?: boolean; reviewedBy?: string | null; reviewedAt?: string | null }) {
  return (
    <QuickReview requestId="r1" status={props.status ?? 'pending'} variant={props.variant ?? 'desktop'} disabled={props.disabled} reviewedBy={props.reviewedBy} reviewedAt={props.reviewedAt}>
      <QuickReviewPill />
      <QuickReviewFooter />
    </QuickReview>
  );
}

const allow = (can: boolean) => h.rpc.mockResolvedValue({ data: [{ request_id: 'r1', can_review: can, hint: can ? null : 'Needs approval from an admin' }], error: null });
const buttons = () => document.querySelector('[data-quick-review-actions]');

beforeEach(() => {
  h.role.canApproveRequests = true;
  h.rpc.mockReset();
  h.review.mockReset();
  allow(true);
});
afterEach(cleanup);

describe('quick approve: who sees Approve / Deny', () => {
  it('manager/admin the approval chain allows: buttons are visible as soon as the card opens, Pending is not a tap target', async () => {
    withClient(<Card />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deny' })).toBeInTheDocument();
    const pill = document.querySelector('[data-quick-review-pill]')!;
    expect(pill.tagName).toBe('SPAN');
    expect(pill.textContent).toBe('Pending');
    expect(screen.queryByRole('button', { name: /Pending/ })).toBeNull();
  });

  it('approval chain says no (e.g. own request, or requester outranks approver): plain Pending, no buttons', async () => {
    allow(false);
    withClient(<Card />);
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(buttons()).toBeNull();
    expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Pending');
  });

  it('scheduling manager / shift manager / crew (canApproveRequests false): plain Pending, server not even asked', async () => {
    h.role.canApproveRequests = false;
    withClient(<Card />);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.rpc).not.toHaveBeenCalled();
    expect(buttons()).toBeNull();
  });

  it('server check unavailable: no buttons (never tappable by default)', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'missing' } });
    withClient(<Card />);
    await new Promise((r) => setTimeout(r, 20));
    expect(buttons()).toBeNull();
  });

  it('temporary availability block: no buttons', async () => {
    withClient(<Card disabled />);
    await new Promise((r) => setTimeout(r, 20));
    expect(buttons()).toBeNull();
  });

  it('phone card keeps its wording: "Pending Approval"', async () => {
    withClient(<Card variant="mobile" />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Pending Approval');
  });
});

describe('quick approve: after a decision', () => {
  it('Approve: uses the Availability page write, shows green Approved + "Approved by" line, read-only', async () => {
    h.review.mockResolvedValue('admin-1');
    withClient(<Card />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Approved'));
    expect(h.review).toHaveBeenCalledWith('r1', 'approved', { decisionLocationId: null });
    expect(buttons()).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-quick-review-byline]')!.textContent).toMatch(/^Approved by Jordan A · [A-Z][a-z]{2} \d{1,2}$/));
  });

  it('Deny: shows Denied + "Denied by" line, no buttons', async () => {
    h.review.mockResolvedValue('admin-1');
    withClient(<Card variant="mobile" />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Denied'));
    expect(h.review).toHaveBeenCalledWith('r1', 'denied', { decisionLocationId: null });
    expect(buttons()).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-quick-review-byline]')!.textContent).toMatch(/^Denied by Jordan A · /));
  });

  it('already approved request opened later: Approved pill + approver line, no buttons', async () => {
    withClient(<Card status="approved" reviewedBy="admin-1" reviewedAt="2026-12-15T03:00:00Z" />);
    expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Approved');
    expect(buttons()).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-quick-review-byline]')!.textContent).toBe('Approved by Jordan A · Dec 14'));
  });

  it('database guard error: toast with the guard message, card stays pending with buttons', async () => {
    h.review.mockRejectedValue({ code: '42501', message: 'Needs approval from an admin' });
    withClient(<Card />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Needs approval from an admin'));
    expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Pending');
    expect(buttons()).not.toBeNull();
  });

  it('shortens names to first name + last initial', () => {
    expect(shortReviewerName('Desiree Martinez')).toBe('Desiree M');
    expect(shortReviewerName('Cher')).toBe('Cher');
    expect(shortReviewerName('')).toBeNull();
  });

  it('desktop card renders the footer under the details', async () => {
    withClient(<TimeOffRequestDetails request={{ id: 'r1', request_type: 'unpaid', status: 'pending', time_scope: 'full_day', start_date: '2026-12-14' }} />);
    await waitFor(() => expect(buttons()).not.toBeNull());
    expect(screen.getByText('Availability Request')).toBeInTheDocument();
  });
});

describe('quick approve: clicking Approve does not trigger the cell Smart Tap', () => {
  const profile = { id: 'u1', full_name: 'Desiree Martinez', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };
  const templates = [{ id: 't1', template_name: 'Opening', position: 'Opening', start_time: '08:00', end_time: '16:00', color: null }];
  const pending = [{ id: 'r1', user_id: 'u1', request_type: 'unpaid', status: 'pending', time_scope: 'full_day', start_date: '2026-11-23', end_date: null, start_time: null, end_time: null }];

  function renderScheduleRow() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DndContext>
            <SortableContext items={['u1']}>
              <EmployeeRow
                profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
                shifts={[]}
                templates={templates as unknown as React.ComponentProps<typeof EmployeeRow>['templates']}
                availabilityRequests={pending as unknown as React.ComponentProps<typeof EmployeeRow>['availabilityRequests']}
                currentWeekStart={new Date('2026-11-23T12:00:00')}
                isEditable
                onUpdate={() => {}}
                onSmartTap={() => {}}
                onNewShift={() => {}}
              />
            </SortableContext>
          </DndContext>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  const smartTapMenu = () => screen.queryByText('Opening');

  it('first tap opens the card with Approve/Deny; Approve does not open Smart Tap; second tap on the cell still does', async () => {
    h.review.mockResolvedValue('admin-1');
    const { container } = renderScheduleRow();
    const cell = container.querySelector('[data-timeoff-box]') as HTMLElement;
    expect(cell).not.toBeNull();

    fireEvent.click(cell);
    await waitFor(() => expect(buttons()).not.toBeNull());
    expect(smartTapMenu()).toBeNull();

    const approve = screen.getByRole('button', { name: 'Approve' });
    fireEvent.pointerDown(approve);
    fireEvent.mouseDown(approve);
    fireEvent.touchStart(approve);
    fireEvent.click(approve);
    await waitFor(() => expect(h.review).toHaveBeenCalledWith('r1', 'approved', { decisionLocationId: null }));
    await new Promise((r) => setTimeout(r, 30));
    expect(smartTapMenu()).toBeNull();

    // Card still open and read-only after the decision.
    await waitFor(() => expect(document.querySelector('[data-quick-review-pill]')!.textContent).toBe('Approved'));

    // Second tap on the cell: closes details and opens Smart Tap, as before.
    const cellAgain = container.querySelector('[data-timeoff-box]') as HTMLElement;
    fireEvent.click(cellAgain);
    await waitFor(() => expect(smartTapMenu()).not.toBeNull());
  });
});
