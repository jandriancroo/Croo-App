import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LiveStatusBadge } from './LiveStatusBadge';

const renderQ = (ui: React.ReactElement) =>
  render(<TooltipProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></TooltipProvider>);

const base = { isPublishing: false, onGoLive: () => {}, onUpdate: () => {}, scheduleId: 's1' };

describe('LiveStatusBadge toolbar states', () => {
  it('not published: Post keeps the default (primary) color, status line under it when withdrawn', () => {
    renderQ(<LiveStatusBadge {...base} isPublished={false} hasPendingChanges={false} lastStatusAction="withdrawn" lastStatusChangedAt="2026-12-14T20:00:00Z" lastStatusChangedByName="Jordan Andrian" />);
    const post = screen.getByRole('button', { name: 'Post' });
    expect(post.className).toContain('bg-primary');
    expect(post.className).toContain('h-[46px]');
    const status = screen.getByText('Withdrawn by Jordan Andrian');
    expect(status.className).toContain('text-muted-foreground');
    // status comes after the button in the DOM (own line under Post)
    expect(post.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('published with pending changes: yellow Update', () => {
    renderQ(<LiveStatusBadge {...base} isPublished hasPendingChanges pendingCount={2} />);
    const upd = screen.getByRole('button', { name: /Update/ });
    expect(upd.className).toContain('bg-yellow-400');
    expect(upd.className).toContain('h-[46px]');
  });
  it('published, no pending changes: green Live with a blinking dot that respects reduced motion', () => {
    const { container } = renderQ(<LiveStatusBadge {...base} isPublished hasPendingChanges={false} />);
    const live = screen.getByText('Live').parentElement!;
    expect(live.className).toContain('bg-green-600');
    expect(live.className).toContain('h-[46px]');
    expect(container.querySelector('.animate-ping.motion-reduce\\:animate-none')).toBeTruthy();
  });
  it('undo is a bordered 46px square', () => {
    renderQ(<LiveStatusBadge {...base} isPublished hasPendingChanges={false} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo.className).toContain('w-[46px]');
    expect(undo.className).toContain('border-border');
  });
});
