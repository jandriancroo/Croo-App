import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup, within } from '@testing-library/react';
import { EventCategoriesCard } from './EventCategoriesCard';

const db = vi.hoisted(() => ({ calls: [] as any[], categories: [] as any[], eventCount: 0, blockWrites: false }));

vi.mock('@/integrations/supabase/client', () => {
  function builder(table: string) {
    const call: any = { table, op: 'select', filters: {} };
    const b: any = {
      select: (_cols?: string, opts?: any) => { if (opts?.head) call.head = true; call.select = true; return b; },
      update: (v: any) => { call.op = 'update'; call.values = v; return b; },
      delete: () => { call.op = 'delete'; return b; },
      eq: (k: string, v: any) => { call.filters[k] = v; return b; },
      order: () => b,
      then: (resolve: any, reject: any) => {
        db.calls.push(call);
        let res: any;
        if (table === 'event_categories' && call.op === 'select') res = { data: db.categories, error: null };
        else if (table === 'schedule_events') res = { count: db.eventCount, error: null };
        else if (call.op === 'update' || call.op === 'delete') res = { data: db.blockWrites ? [] : [{ id: call.filters.id }], error: null };
        else res = { data: null, error: null };
        return Promise.resolve(res).then(resolve, reject);
      },
    };
    return b;
  }
  return { supabase: { from: (t: string) => builder(t) } };
});
vi.mock('@/components/schedule/CopyEventCategoriesDialog', () => ({ CopyEventCategoriesDialog: () => null }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

async function openMenu(name: string) {
  const trigger = await screen.findByRole('button', { name: `Options for ${name}` });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.findByRole('menu');
}

beforeEach(() => {
  db.calls = []; db.eventCount = 0; db.blockWrites = false;
  db.categories = [{ id: 'c1', name: 'Catering', color: '#3b82f6' }, { id: 'c2', name: 'Meetings', color: '#ef4444' }];
  toasts.success.mockReset(); toasts.error.mockReset();
  (Element.prototype as any).hasPointerCapture ??= () => false;
  (Element.prototype as any).scrollIntoView ??= () => {};
});
afterEach(cleanup);

describe('Schedule Settings event category edit and delete', () => {
  it('lists categories, each with a menu offering Edit and Delete', async () => {
    render(<EventCategoriesCard locationId="loc1" />);
    expect(await screen.findByText('Catering')).toBeTruthy();
    const menu = await openMenu('Catering');
    expect(within(menu).getByText('Edit')).toBeTruthy();
    expect(within(menu).getByText('Delete')).toBeTruthy();
  });

  it('edits name and color of one category', async () => {
    render(<EventCategoriesCard locationId="loc1" />);
    const menu = await openMenu('Catering');
    fireEvent.click(within(menu).getByText('Edit'));
    const input = await screen.findByLabelText('Name') as HTMLInputElement;
    expect(input.value).toBe('Catering');
    fireEvent.change(input, { target: { value: 'Catering orders' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Color #22c55e' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Category updated'));
    const upd = db.calls.find(c => c.op === 'update');
    expect(upd.table).toBe('event_categories');
    expect(upd.values).toEqual({ name: 'Catering orders', color: '#22c55e' });
    expect(upd.filters).toEqual({ id: 'c1' });
  });

  it('refuses a rename to another category\'s name', async () => {
    render(<EventCategoriesCard locationId="loc1" />);
    const menu = await openMenu('Catering');
    fireEvent.click(within(menu).getByText('Edit'));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'meetings' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalled());
    expect(db.calls.some(c => c.op === 'update')).toBe(false);
  });

  it('delete asks first and says events stay on the schedule', async () => {
    db.eventCount = 3;
    render(<EventCategoriesCard locationId="loc1" />);
    const menu = await openMenu('Meetings');
    fireEvent.click(within(menu).getByText('Delete'));
    expect(await screen.findByText('Delete category “Meetings”?')).toBeTruthy();
    expect(await screen.findByText(/3 events use this category\. They stay on the schedule/)).toBeTruthy();
    expect(db.calls.some(c => c.op === 'delete')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete category “Meetings”?')).toBeNull());
    expect(db.calls.some(c => c.op === 'delete')).toBe(false);
  });

  it('confirming deletes only the category row', async () => {
    render(<EventCategoriesCard locationId="loc1" />);
    const menu = await openMenu('Meetings');
    fireEvent.click(within(menu).getByText('Delete'));
    expect(await screen.findByText(/No events use this category/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete category' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Category "Meetings" deleted'));
    const dels = db.calls.filter(c => c.op === 'delete');
    expect(dels).toHaveLength(1);
    expect(dels[0].table).toBe('event_categories');
    expect(dels[0].filters).toEqual({ id: 'c2' });
    expect(db.calls.some(c => c.table === 'schedule_events' && c.op !== 'select')).toBe(false);
  });

  it('reports a delete blocked by access rules instead of pretending it worked', async () => {
    db.blockWrites = true;
    render(<EventCategoriesCard locationId="loc1" />);
    const menu = await openMenu('Meetings');
    fireEvent.click(within(menu).getByText('Delete'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete category' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalled());
    expect(toasts.success).not.toHaveBeenCalled();
  });
});
