import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PortraitRotateOverlay } from './PortraitRotateOverlay';
import { PUNCH_CLOCK_LOGO_DARK } from '@/lib/punchClockLogo';

// Portrait "Rotate to landscape" overlay (Jordan approved, Dec 20 2026). jsdom does not evaluate
// orientation media queries, so these tests check the markup, the CSS-only gating classes, and that
// PunchClock wires it in only while the manager dashboard is closed.

describe('PortraitRotateOverlay', () => {
  it('shows the approved heading and subtext', () => {
    render(<PortraitRotateOverlay locationName="Sewell" />);
    expect(screen.getByRole('heading', { name: 'Rotate to landscape' })).toBeInTheDocument();
    expect(screen.getByText('Turn this tablet sideways to use the punch clock.')).toBeInTheDocument();
  });

  it('shows the live store name in the top tab', () => {
    render(<PortraitRotateOverlay locationName="Mullica Hill" />);
    expect(screen.getByTestId('portrait-rotate-store-tab')).toHaveTextContent('Mullica Hill');
  });

  it('omits the store tab when the store name is not known yet', () => {
    render(<PortraitRotateOverlay locationName={null} />);
    expect(screen.queryByTestId('portrait-rotate-store-tab')).toBeNull();
  });

  it('is gated by CSS only: hidden by default, flex in portrait', () => {
    render(<PortraitRotateOverlay locationName="Sewell" />);
    const cls = screen.getByTestId('portrait-rotate-overlay').className.split(/\s+/);
    expect(cls).toContain('hidden');
    expect(cls).toContain('portrait:flex');
    expect(cls).toContain('fixed');
    expect(cls).toContain('inset-0');
  });

  it('sits above the swipe hint (z-102), dashboard overlays (z-100) and theme toggle (z-300)', () => {
    render(<PortraitRotateOverlay locationName="Sewell" />);
    expect(screen.getByTestId('portrait-rotate-overlay').className).toContain('z-[310]');
  });

  it('has no dismiss or other buttons', () => {
    render(<PortraitRotateOverlay locationName="Sewell" />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the rotate icon and the "Powered by" CrooHQ logo the punch clock already uses', () => {
    render(<PortraitRotateOverlay locationName="Sewell" />);
    expect(screen.getByTestId('portrait-rotate-icon')).toBeInTheDocument();
    expect(screen.getByText('Powered by')).toBeInTheDocument();
    expect(screen.getByAltText('Croo')).toHaveAttribute('src', PUNCH_CLOCK_LOGO_DARK);
  });
});

describe('PunchClock wiring', () => {
  const src = readFileSync(resolve(__dirname, '../../pages/PunchClock.tsx'), 'utf8');

  it('renders the overlay once, only while the manager dashboard is closed', () => {
    expect(src.match(/<PortraitRotateOverlay\b/g) || []).toHaveLength(1);
    expect(src).toMatch(/\{!showManagerDashboard && \(\s*<PortraitRotateOverlay locationName=\{currentLocation\?\.name\}/);
  });

  it('adds no orientation or resize listeners for the overlay', () => {
    const overlay = readFileSync(resolve(__dirname, './PortraitRotateOverlay.tsx'), 'utf8');
    expect(overlay).not.toMatch(/addEventListener|useState|useEffect|matchMedia/);
  });
});
