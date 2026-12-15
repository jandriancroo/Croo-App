import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SchedulePopupErrorBoundary } from './SchedulePopupErrorBoundary';

afterEach(cleanup);

function Boom(): React.ReactElement {
  throw new Error('(e ?? "").trim is not a function');
}

describe('SchedulePopupErrorBoundary', () => {
  it('shows a fallback inside the card instead of letting the error unmount the page', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <div>
        <div data-testid="grid">schedule grid</div>
        <SchedulePopupErrorBoundary label="time-off card"><Boom /></SchedulePopupErrorBoundary>
      </div>,
    );
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(document.querySelector('[data-schedule-popup-error]')?.textContent).toMatch(/Couldn't show this card/);
    spy.mockRestore();
  });

  it('renders children normally when nothing throws', () => {
    render(<SchedulePopupErrorBoundary><span>card body</span></SchedulePopupErrorBoundary>);
    expect(screen.getByText('card body')).toBeInTheDocument();
  });
});
