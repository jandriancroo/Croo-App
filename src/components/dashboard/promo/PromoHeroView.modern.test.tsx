import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PromoHeroView } from './PromoHeroView';

if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

const slides = [
  { ref: '__all__', label: 'All items', imageUrl: null },
  { ref: 'a', label: 'Meat Eater', imageUrl: 'https://x/a.jpg' },
  { ref: 'b', label: 'BBQ Chkn', imageUrl: 'https://x/b.jpg' },
] as any;

function setup(over: Record<string, unknown> = {}) {
  const onSwipe = vi.fn();
  const onRankTap = vi.fn();
  const onPeriodChange = vi.fn();
  const utils = render(
    <PromoHeroView
      title="Home for the Holidays" slides={slides} activeRef="a" subtitle="Meat Eater · 5 sold"
      dayLabel="DAY 51/70" rankLabel="#6 of 7" canExpand expanded={false} paused={false}
      reducedMotion period="day" campaignImageUrl={null} onPeriodChange={onPeriodChange}
      onRankTap={onRankTap} onSwipe={onSwipe} variant="modern" {...over}
    />,
  );
  return { ...utils, onSwipe, onRankTap, onPeriodChange };
}

describe('PromoHeroView modern', () => {
  it('shows the item slider, rank and periods, with no title or LIVE chip or frame', () => {
    const { container, onSwipe, onRankTap } = setup();
    expect(screen.getByText('Meat Eater · 5 sold')).toBeTruthy();
    expect(screen.queryByText('Home for the Holidays')).toBeNull();
    expect(screen.queryByText(/LIVE/)).toBeNull();
    expect(container.querySelector('.border-\\[6px\\]')).toBeNull();
    expect(container.querySelectorAll('button[aria-pressed]').length).toBe(0); // no photo dots
    fireEvent.click(screen.getByLabelText('Next item'));
    fireEvent.click(screen.getByLabelText('Previous item'));
    expect(onSwipe.mock.calls).toEqual([['next'], ['prev']]);
    fireEvent.click(screen.getByLabelText(/Rank #6 of 7/));
    expect(onRankTap).toHaveBeenCalled();
    expect(screen.getByText('Campaign')).toBeTruthy();
  });
  it('classic stays as before', () => {
    setup({ variant: 'classic' });
    expect(screen.getByText('Home for the Holidays')).toBeTruthy();
    expect(screen.getByText(/LIVE · DAY 51\/70/)).toBeTruthy();
    expect(screen.queryByLabelText('Next item')).toBeNull();
  });
});
