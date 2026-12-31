
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const duo = { on: false };

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver = (globalThis as any).ResizeObserver || RO;

vi.mock('@/hooks/useLocation', () => ({
  useLocation: () => ({ currentLocation: { id: 'loc-1', name: 'Sewell' } }),
  useOptionalLocation: () => ({ currentLocation: { id: 'loc-1', name: 'Sewell' } }),
}));
vi.mock('@/hooks/useLocationTimezone', () => ({
  useLocationTimezone: () => ({
    timezone: 'America/Los_Angeles',
    closeTime: null,
    formatStore: () => '6:52 AM',
    getBusinessDateInTimezone: () => '2026-12-17',
  }),
}));
vi.mock('@/components/duo/DuoDashContext', () => ({ useDuoDashPresentation: () => duo.on }));
vi.mock('@/hooks/useLaborGoals', () => ({ useLaborGoals: () => ({ forDate: () => 26, weekly: 26 }), laborGoalTone: () => 'warn' }));
vi.mock('@/hooks/useToastFreshness', () => ({ useToastFreshness: () => ({ isDelayed: false, lastLabel: null }) }));
vi.mock('@/integrations/supabase/client', () => {
  const chain: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'then') return (resolve: any) => resolve({ data: null, error: null });
      return () => chain;
    },
  });
  return { supabase: { from: () => chain, rpc: () => chain, functions: { invoke: async () => ({ data: null, error: null }) }, auth: { getSession: async () => ({ data: { session: null } }) } } };
});

import { SalesSummary } from './SalesSummary';

const DATA = {
  daily: 1342, weekly: 9930, monthly: 50080,
  hourly: [{ hour: '10 AM', sales: 95, projected: 120 }],
  weeklyBreakdown: [], monthlyBreakdown: [],
  projections: { todayProjected: 3150, weekProjected: 22750, monthProjected: 103400 },
  dateRange: { today: '2026-12-17', weekStart: '2026-12-14', monthStart: '2026-12-01' },
};

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['qubeyond-sales', 'loc-1', '2026-12-17'], DATA);
  return render(<QueryClientProvider client={qc}><SalesSummary /></QueryClientProvider>);
}

beforeEach(() => { duo.on = false; localStorage.clear(); });
afterEach(() => cleanup());

describe('Sales Summary date label chevron', () => {
  it('regular dashboard: label shows a plain down chevron and still cycles Today -> This Week -> Month -> Today', () => {
    mount();
    const label = screen.getByRole('button', { name: /Change view: Today, Week, Month/ });
    const chev = label.querySelector('svg.lucide-chevron-down');
    expect(chev).not.toBeNull();
    expect(chev!.getAttribute('class')).toContain('h-4 w-4');
    expect(chev!.getAttribute('class')).toContain('shrink-0');
    expect(chev!.getAttribute('class')).toContain('text-primary-foreground/90');
    expect(label.className).toContain('gap-1');
    expect(label.className).not.toMatch(/bg-|rounded-full/);
    expect(label).toHaveTextContent('Today');
    fireEvent.click(label);
    expect(label).toHaveTextContent('This Week');
    expect(screen.getByText('WEEK-TO-DATE')).toBeInTheDocument();
    fireEvent.click(label);
    expect(label).toHaveTextContent('December 2026');
    expect(screen.getByText('MONTH-TO-DATE')).toBeInTheDocument();
    fireEvent.click(label);
    expect(label).toHaveTextContent('Today');
  });

  it('Duo uses the phone summary: label cycles, labor % stays visible on every tab, stats follow the switch', () => {
    duo.on = true;
    mount();
    expect(document.querySelector('.ssp')).not.toBeNull();
    const label = screen.getByRole('button', { name: /Change view: Today, Week, Month/ });
    expect(label.querySelector('svg.lucide-chevron-down')).not.toBeNull();
    expect(label).toHaveTextContent('Today');
    const labor = document.querySelector('.ssp-labor-num')!;
    expect(screen.getByText('Last year')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Labor' }));
    expect(screen.getByText('Hours')).toBeInTheDocument();
    expect(screen.queryByText('Last year')).toBeNull();
    expect(labor).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Product' }));
    expect(screen.getByText('Pizzas')).toBeInTheDocument();
    expect(labor).toBeInTheDocument();
    fireEvent.click(label);
    expect(label).toHaveTextContent('This Week');
    fireEvent.click(label);
    expect(label).toHaveTextContent('December 2026');
    fireEvent.click(label);
    expect(label).toHaveTextContent('Today');
  });
});
