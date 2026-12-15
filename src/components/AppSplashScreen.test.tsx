import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { AppSplashScreen } from './AppSplashScreen';

describe('AppSplashScreen tap pass-through', () => {
  afterEach(() => vi.useRealTimers());

  it('catches taps while loading, lets them through once it starts fading (it can stay mounted while auth loads)', () => {
    vi.useFakeTimers();
    render(<AppSplashScreen minDuration={1800} />);
    const el = screen.getByTestId('app-splash');
    expect(el.style.pointerEvents).toBe('auto');
    act(() => { vi.advanceTimersByTime(1300); });
    expect(el.getAttribute('data-phase')).toBe('exit');
    expect(el.style.pointerEvents).toBe('none');
    act(() => { vi.advanceTimersByTime(1000); });
    expect(el.style.pointerEvents).toBe('none');
  });
});
