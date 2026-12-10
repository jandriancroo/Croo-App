import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.hoisted(() => ({
  state: { blocks: [] as any[], unavailable: false, loading: false, saving: false },
  saveBlock: vi.fn(),
  deleteBlock: vi.fn(),
}));
vi.mock('@/hooks/useTemporaryAvailability', () => ({
  useTemporaryAvailabilityBlocks: () => ({ ...hook.state, error: null, saveBlock: hook.saveBlock, deleteBlock: hook.deleteBlock }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TemporaryAvailabilityPanel } from './TemporaryAvailabilityPanel';
import { EmployeePreferencesDialog } from './EmployeePreferencesDialog';

const TODAY = '2027-03-17';
const spring = { id: 'a', user_id: 'u1', name: 'Spring Break', start_date: '2027-03-15', end_date: '2027-03-19' };
const summer = { id: 'b', user_id: 'u1', name: 'Summer Break', start_date: '2027-06-14', end_date: '2027-08-20' };
const winter = { id: 'c', user_id: 'u1', name: 'Winter Break', start_date: '2026-12-21', end_date: '2027-01-02' };

beforeEach(() => {
  hook.state = { blocks: [spring, summer], unavailable: false, loading: false, saving: false };
  hook.saveBlock.mockReset().mockResolvedValue(undefined);
  hook.deleteBlock.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

const fillForm = (name: string, start: string, end: string) => {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: start } });
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: end } });
};

describe('TemporaryAvailabilityPanel', () => {
  it('lists blocks with full dates (with year) and Now / Upcoming tags', () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    const list = screen.getByRole('list', { name: 'Temporary availability blocks' });
    expect(within(list).getByText('Spring Break')).toBeInTheDocument();
    expect(within(list).getByText('Mar 15, 2027 – Mar 19, 2027')).toBeInTheDocument();
    expect(within(list).getByText('Jun 14, 2027 – Aug 20, 2027')).toBeInTheDocument();
    expect(within(list).getByText('Now')).toBeInTheDocument();
    expect(within(list).getByText('Upcoming')).toBeInTheDocument();
  });

  it('date inputs are full date pickers (type=date), never month/day only', () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    expect(screen.getByLabelText('Start date')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('End date')).toHaveAttribute('type', 'date');
  });

  it('adds a valid block with full dates', async () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    fillForm(' Trip ', '2027-04-05', '2027-04-09');
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    await waitFor(() => expect(hook.saveBlock).toHaveBeenCalledWith({ name: ' Trip ', start_date: '2027-04-05', end_date: '2027-04-09', weekly_windows: null }));
  });

  it('blocks an overlapping save in the UI and explains which block it hits', () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    fillForm('Trip', '2027-03-18', '2027-03-25');
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Overlaps Spring Break (Mar 15, 2027 – Mar 19, 2027)');
    expect(hook.saveBlock).not.toHaveBeenCalled();
  });

  it('blocks end-before-start in the UI', () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    fillForm('Trip', '2027-04-09', '2027-04-05');
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    expect(screen.getByRole('alert')).toHaveTextContent('End date must be on or after the start date');
    expect(hook.saveBlock).not.toHaveBeenCalled();
  });

  it('shows the server overlap message when the database refuses (second source of truth)', async () => {
    hook.saveBlock.mockRejectedValue({ code: '23P01', message: 'Overlaps "Saved elsewhere" (2027-04-01 to 2027-04-10)' });
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    fillForm('Trip', '2027-04-05', '2027-04-09');
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved elsewhere');
  });

  it('edits a block (keeps its id so it may cover its own dates)', async () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spring Break' }));
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-03-21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save block' }));
    await waitFor(() => expect(hook.saveBlock).toHaveBeenCalledWith({ id: 'a', name: 'Spring Break', start_date: '2027-03-15', end_date: '2027-03-21', weekly_windows: null }));
  });

  it('deletes after confirmation', async () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Summer Break' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(hook.deleteBlock).toHaveBeenCalledWith('b'));
  });

  it('read-only viewers get no add, edit or delete controls', () => {
    render(<TemporaryAvailabilityPanel userId="u1" canEdit={false} today={TODAY} />);
    expect(screen.getByText('Spring Break')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add block/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
  });

  it('says so instead of failing when the table is not there yet (frontend shipped before the migration)', () => {
    hook.state = { blocks: [], unavailable: true, loading: false, saving: false };
    render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
    expect(screen.getByText("Temporary availability isn't switched on yet.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add block/ })).not.toBeInTheDocument();
  });
  describe('per-weekday windows (same grid as weekly availability)', () => {
    const open = () => {
      render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
      fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
    };

    it('defaults to full days: no weekly grid until "Only certain days or hours" is switched on', () => {
      open();
      expect(screen.getByLabelText('Only certain days or hours')).not.toBeChecked();
      expect(screen.queryByTestId('temp-block-windows-editor')).not.toBeInTheDocument();
      expect(screen.getByText(/every full day from start to end is blocked/)).toBeInTheDocument();
    });

    it('switching it on shows the SAME grid weekly availability uses (7 days, "Can\'t work" buttons)', () => {
      open();
      fireEvent.click(screen.getByLabelText('Only certain days or hours'));
      const editor = screen.getByTestId('temp-block-windows-editor');
      expect(within(editor).getAllByRole('button', { name: /Can't work/ })).toHaveLength(7);
      expect(within(editor).getAllByText('Available all day')).toHaveLength(7);
    });

    it('saves hours for a day and keeps the dates required', async () => {
      open();
      fillForm('Classes', '2027-04-05', '2027-04-30');
      fireEvent.click(screen.getByLabelText('Only certain days or hours'));
      const editor = screen.getByTestId('temp-block-windows-editor');
      fireEvent.click(within(editor).getAllByRole('button', { name: /Can't work/ })[0]); // Mon
      fireEvent.change(within(editor).getByLabelText('Mon unavailable start'), { target: { value: '08:00' } });
      fireEvent.change(within(editor).getByLabelText('Mon unavailable end'), { target: { value: '12:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      await waitFor(() => expect(hook.saveBlock).toHaveBeenCalledTimes(1));
      const saved = hook.saveBlock.mock.calls[0][0];
      expect(saved).toMatchObject({ name: 'Classes', start_date: '2027-04-05', end_date: '2027-04-30' });
      expect(saved.weekly_windows.monday).toEqual({ available: true, blocks: [{ start: '08:00', end: '12:00' }] });
    });

    it('turning a whole day off is a window too', async () => {
      open();
      fillForm('Fridays off', '2027-04-05', '2027-04-30');
      fireEvent.click(screen.getByLabelText('Only certain days or hours'));
      const editor = screen.getByTestId('temp-block-windows-editor');
      fireEvent.click(within(editor).getAllByRole('switch')[4]); // Fri
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      await waitFor(() => expect(hook.saveBlock).toHaveBeenCalled());
      expect(hook.saveBlock.mock.calls[0][0].weekly_windows.friday).toEqual({ available: false, blocks: [] });
    });

    it('refuses windows that restrict nothing, and half-filled or backwards times', () => {
      open();
      fillForm('Nothing', '2027-04-05', '2027-04-30');
      fireEvent.click(screen.getByLabelText('Only certain days or hours'));
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      expect(screen.getByRole('alert')).toHaveTextContent(/Pick at least one day or time/);
      const editor = screen.getByTestId('temp-block-windows-editor');
      fireEvent.click(within(editor).getAllByRole('button', { name: /Can't work/ })[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Mon: fill in both times');
      fireEvent.change(within(editor).getByLabelText('Mon unavailable start'), { target: { value: '12:00' } });
      fireEvent.change(within(editor).getByLabelText('Mon unavailable end'), { target: { value: '09:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Mon: end time must be after start time');
      expect(hook.saveBlock).not.toHaveBeenCalled();
    });

    it('allows a second block on the same dates when the hours do not intersect, and refuses when they do', () => {
      const monMorning = { id: 'w1', user_id: 'u1', name: 'Mon mornings', start_date: '2027-04-05', end_date: '2027-04-30',
        weekly_windows: { monday: { available: true, blocks: [{ start: '08:00', end: '12:00' }] } } };
      hook.state = { blocks: [monMorning], unavailable: false, loading: false, saving: false };
      render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
      expect(screen.getByTestId('temp-block-windows')).toHaveTextContent('Mon 8 AM–12 PM');
      fireEvent.click(screen.getByRole('button', { name: /Add block/ }));
      fillForm('Second', '2027-04-05', '2027-04-30');
      fireEvent.click(screen.getByLabelText('Only certain days or hours'));
      const editor = screen.getByTestId('temp-block-windows-editor');
      fireEvent.click(within(editor).getAllByRole('button', { name: /Can't work/ })[0]);
      fireEvent.change(within(editor).getByLabelText('Mon unavailable start'), { target: { value: '11:00' } });
      fireEvent.change(within(editor).getByLabelText('Mon unavailable end'), { target: { value: '14:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Overlaps Mon mornings');
      expect(hook.saveBlock).not.toHaveBeenCalled();
      fireEvent.change(within(editor).getByLabelText('Mon unavailable start'), { target: { value: '13:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
      expect(hook.saveBlock).toHaveBeenCalledTimes(1);
    });

    it('editing a block that has windows opens with them switched on; a full-day block opens switched off', () => {
      hook.state = { blocks: [spring, { id: 'w1', user_id: 'u1', name: 'Mon mornings', start_date: '2027-04-05', end_date: '2027-04-30',
        weekly_windows: { monday: { available: true, blocks: [{ start: '08:00', end: '12:00' }] } } }], unavailable: false, loading: false, saving: false };
      render(<TemporaryAvailabilityPanel userId="u1" canEdit today={TODAY} />);
      fireEvent.click(screen.getByRole('button', { name: 'Edit Mon mornings' }));
      expect(screen.getByLabelText('Only certain days or hours')).toBeChecked();
      expect(screen.getByLabelText('Mon unavailable start')).toHaveValue('08:00');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: 'Edit Spring Break' }));
      expect(screen.getByLabelText('Only certain days or hours')).not.toBeChecked();
    });
  });
});

describe('EmployeePreferencesDialog layout', () => {
  const employee = { id: 'u1', full_name: 'Aiden Pounds', nickname: null, profile_photo_url: null, min_weekly_hours: 10, max_weekly_hours: 25, weekly_availability: null };

  it('name at top, then min/max hours, then the Weekly / Temporary availability tabs with a badge', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 17, 12));
    hook.state = { blocks: [winter, spring, summer], unavailable: false, loading: false, saving: false };
    render(<EmployeePreferencesDialog open onOpenChange={() => {}} employee={employee} onSave={vi.fn()} />);
    vi.useRealTimers();
    const dialog = screen.getByRole('dialog');
    const text = dialog.textContent ?? '';
    const name = text.indexOf('Aiden Pounds'), hours = text.indexOf('Minimum'), tabs = text.indexOf('Weekly availability');
    expect(name).toBeGreaterThanOrEqual(0);
    expect(hours).toBeGreaterThan(name);
    expect(tabs).toBeGreaterThan(hours);
    expect(screen.getByRole('tab', { name: 'Weekly availability' })).toHaveAttribute('aria-selected', 'true');
    // Winter Break is past, so 2 = Spring (now) + Summer (upcoming)
    expect(screen.getByTestId('temp-availability-badge')).toHaveTextContent('2');
    expect(screen.getByRole('tab', { name: /Temporary availability, 2 active or upcoming/ })).toBeInTheDocument();
  });

  it('switching to the Temporary availability tab shows the blocks', async () => {
    render(<EmployeePreferencesDialog open onOpenChange={() => {}} employee={employee} onSave={vi.fn()} />);
    const tab = screen.getByRole('tab', { name: /Temporary availability/ });
    fireEvent.mouseDown(tab, { button: 0 });
    fireEvent.click(tab);
    expect(await screen.findByText('Summer Break')).toBeInTheDocument();
  });

  it('no badge when nothing is active or upcoming', () => {
    hook.state = { blocks: [winter], unavailable: false, loading: false, saving: false };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 17, 12));
    render(<EmployeePreferencesDialog open onOpenChange={() => {}} employee={employee} onSave={vi.fn()} />);
    vi.useRealTimers();
    expect(screen.queryByTestId('temp-availability-badge')).not.toBeInTheDocument();
  });
});
