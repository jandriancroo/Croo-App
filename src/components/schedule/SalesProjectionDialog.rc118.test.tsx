import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => {
  const b: any = { select: () => b, eq: () => b, in: () => b, or: () => b, neq: () => b, not: () => b, gte: () => b, lte: () => b,
    maybeSingle: async () => ({ data: null }), then: (r: any) => Promise.resolve({ data: [] }).then(r) };
  return { supabase: { from: () => b } };
});
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ role: 'manager' }) }));
vi.mock('@/components/ui/projection-tag', () => ({ ProjectionTag: () => null }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));

import { SalesProjectionDialog } from './SalesProjectionDialog';
import { duoOverlayClass } from '@/lib/duoOverlay';
import fs from 'node:fs';
import path from 'node:path';

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('duo');
});

const renderDialog = () =>
  render(
    <SalesProjectionDialog
      open
      onOpenChange={() => {}}
      locationId="loc-1"
      dateStr="2026-12-18"
      todayStr="2026-12-11"
      currentValue={4074}
      currentSource="living"
      canEdit
      onSaveOverride={() => {}}
      onResetToProjection={() => {}}
    />,
  );

describe('SalesProjectionDialog scroll (RC-118)', () => {
  it('is capped at 90dvh and scrolls vertically (PWA / desktop)', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[90dvh]');
    // RC-168: AppDialog template. Header/footer pinned, the body is the scroller.
    expect(dialog.className).toContain('app-dialog');
    expect(dialog.querySelector('[data-app-dialog-body]')!.className).toContain('overflow-y-auto');
  });

  it('on Duo it is the centered popup with a scrolling body (RC-168; was a slide-over in RC-118)', () => {
    document.documentElement.classList.add('duo');
    renderDialog();
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('duo-popup');
    expect(dialog.className).not.toContain('duo-slide');
    expect(dialog.querySelector('[data-app-dialog-body]')!.className).toContain('overflow-y-auto');
    expect(duoOverlayClass('sm:max-w-md max-h-[90dvh] overflow-y-auto', 'dialog')).toBe('duo-slide');
    const css = fs.readFileSync(path.resolve(__dirname, '../duo/duo-dash.css'), 'utf8');
    expect(css).toContain('html.duo .duo-slide.overflow-y-auto{overflow-y:auto!important}');
  });
});
