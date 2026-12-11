import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeRecordsSection } from './EmployeeRecordsSection';
import { I9DocumentsSection } from './I9DocumentsSection';

// RC-120: staff see their own signed documents, write-ups and hiring/I-9 documents on My Profile,
// view-only and without manager notes.
const SELF = 'staff-1';

const state = vi.hoisted(() => ({
  authUserId: 'staff-1',
  role: { isAdmin: true, isOrgAdmin: true, role: 'org_admin', loading: false },
  updates: [] as { table: string; payload: any }[],
  deletes: [] as string[],
  removes: [] as string[][],
  selects: [] as { table: string; cols: string }[],
  signedUrlCalls: [] as { bucket: string; path: string; expires: number }[],
  pdfCalls: [] as any[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: state.authUserId } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => state.role }));
vi.mock('@/utils/exportRecordPdf', () => ({ exportRecordToPdf: (opts: any) => { state.pdfCalls.push(opts); } }));

const writeUp = {
  id: 'wu-1', reason: 'Late arrival', issue_description: 'Arrived 20 minutes late.', next_steps: 'Arrive on time.',
  photo_url: null, is_final_warning: false, signature_url: null, signed_at: '2026-12-01T18:00:00Z',
  created_at: '2026-12-01T17:00:00Z', notes_bullets: [{ text: 'MANAGER-ONLY-BULLET' }], recording_duration_seconds: 30,
  created_by_profile: { full_name: 'Manager Mike' }, location: { name: 'Sandbox A' },
};
const signedDoc = {
  id: 'asg-1', document_id: 'doc-1', signed_at: '2026-11-20T18:00:00Z', signature_url: 'https://example.invalid/sig.png',
  document: { id: 'doc-1', title: 'Handbook Acknowledgment', list_style: 'numbered', created_at: '2026-11-01T00:00:00Z', created_by_profile: { full_name: 'Manager Mike' } },
};
const i9Request = { id: 'req-1', document_types: ['photo_id'], status: 'uploaded', notes: 'MANAGER-ONLY-NOTE', created_at: '2026-12-02T00:00:00Z', expires_at: null };
const i9Doc = { id: 'i9-1', request_id: 'req-1', employee_id: SELF, document_type: 'photo_id', storage_path: `${SELF}/photo.jpg`, file_name: 'photo.jpg', uploaded_at: '2026-12-02T01:00:00Z', retrieved_at: null, deleted_at: null };

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: (table: string) => {
    let action = 'read';
    const result = () => {
      if (action !== 'read') return { data: null, error: null };
      const data = table === 'employee_writeups' ? [writeUp]
        : table === 'read_and_sign_assignments' ? [signedDoc]
        : table === 'i9_document_requests' ? [i9Request]
        : table === 'i9_documents' ? [i9Doc]
        : [];
      return { data, error: null };
    };
    const q: any = {
      select: (cols = '') => { state.selects.push({ table, cols }); return q; },
      eq: () => q, in: () => q, is: () => q, not: () => q, order: () => q,
      single: async () => result(), maybeSingle: async () => result(),
      then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
      insert: () => { action = 'insert'; return q; },
      update: (payload: any) => { action = 'update'; state.updates.push({ table, payload }); return q; },
      delete: () => { action = 'delete'; state.deletes.push(table); return q; },
    };
    return q;
  },
  storage: { from: (bucket: string) => ({
    createSignedUrl: async (path: string, expires: number) => {
      state.signedUrlCalls.push({ bucket, path, expires });
      return { data: { signedUrl: 'https://example.invalid/signed' }, error: null };
    },
    remove: async (paths: string[]) => { state.removes.push(paths); return { data: null, error: null }; },
  }) },
  rpc: async () => ({ data: null, error: null }),
} }));

const wrap = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  state.authUserId = SELF;
  state.role = { isAdmin: true, isOrgAdmin: true, role: 'org_admin', loading: false };
  state.updates = []; state.deletes = []; state.removes = []; state.selects = []; state.signedUrlCalls = []; state.pdfCalls = [];
  vi.spyOn(window, 'open').mockImplementation(() => ({ location: { href: '' }, close: vi.fn(), opener: null } as any));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('RC-120 EmployeeRecordsSection selfView', () => {
  it('shows "My Records", lists signed docs and write-ups, hides Delete and Conversation Notes', async () => {
    wrap(<EmployeeRecordsSection userId={SELF} employeeName="Staff One" selfView />);
    expect(await screen.findByText('My Records')).toBeInTheDocument();
    expect(screen.queryByText('Employee Records')).toBeNull();
    expect(screen.getByText('Late arrival')).toBeInTheDocument();
    expect(screen.getByText('Handbook Acknowledgment')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Late arrival'));
    expect(await screen.findByText('Corrective Action Details')).toBeInTheDocument();
    expect(screen.getByText('Arrived 20 minutes late.')).toBeInTheDocument();
    expect(screen.queryByText('Conversation Notes')).toBeNull();
    expect(screen.queryByText('MANAGER-ONLY-BULLET')).toBeNull();
    expect(screen.queryByText(/transcript/i)).toBeNull();
    // Viewer is org_admin viewing their own record: Delete would normally show, selfView hides it.
    expect(screen.queryByText('Delete Corrective Action')).toBeNull();
    expect(screen.queryByRole('button', { name: /^delete/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    expect(state.pdfCalls).toHaveLength(1);
    expect(state.pdfCalls[0].notesBullets).toBeNull();
    expect(state.pdfCalls[0].transcriptText).toBeNull();
    expect(state.deletes).toEqual([]);
  });

  it('signed document opens and can be exported as PDF in selfView', async () => {
    wrap(<EmployeeRecordsSection userId={SELF} employeeName="Staff One" selfView />);
    fireEvent.click(await screen.findByText('Handbook Acknowledgment'));
    expect((await screen.findAllByText('Handbook Acknowledgment')).length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    expect(state.pdfCalls[0].type).toBe('document');
  });

  it('default (manager) view is unchanged: "Employee Records", Conversation Notes, Delete, notes in PDF', async () => {
    state.authUserId = 'manager-9';
    wrap(<EmployeeRecordsSection userId={SELF} employeeName="Staff One" />);
    expect(await screen.findByText('Employee Records')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Late arrival'));
    expect(await screen.findByText('Conversation Notes')).toBeInTheDocument();
    expect(screen.getByText('MANAGER-ONLY-BULLET')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^delete$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /pdf/i }));
    expect(state.pdfCalls[0].notesBullets).toEqual(writeUp.notes_bullets);
  });
});

describe('RC-120 I9DocumentsSection selfView', () => {
  it('shows read-only View (no Retrieve); View signs a 60s URL and never updates or removes', async () => {
    wrap(<I9DocumentsSection userId={SELF} employeeName="Staff One" selfView />);
    const view = await screen.findByRole('button', { name: /view/i });
    expect(screen.queryByRole('button', { name: /retrieve/i })).toBeNull();
    expect(screen.queryByText('Download & Delete')).toBeNull();
    expect(screen.queryByText('MANAGER-ONLY-NOTE')).toBeNull();
    const reqSelect = state.selects.find((s) => s.table === 'i9_document_requests');
    expect(reqSelect?.cols).not.toMatch(/notes/);

    fireEvent.click(view);
    await waitFor(() => expect(state.signedUrlCalls).toEqual([{ bucket: 'i9-documents', path: `${SELF}/photo.jpg`, expires: 60 }]));
    expect(screen.queryByText('Download & Delete')).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(state.updates).toEqual([]);
    expect(state.removes).toEqual([]);
  });

  it('default (manager) view still shows Retrieve and asks to confirm Download & Delete', async () => {
    state.authUserId = 'manager-9';
    wrap(<I9DocumentsSection userId={SELF} employeeName="Staff One" />);
    const retrieve = await screen.findByRole('button', { name: /retrieve/i });
    expect(screen.queryByRole('button', { name: /^view$/i })).toBeNull();
    fireEvent.click(retrieve);
    expect(await screen.findByText('Download & Delete')).toBeInTheDocument();
  });
});
