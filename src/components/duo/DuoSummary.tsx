import type { ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Duo sales summary: one centered pill — back / label (tap cycles Today -> Week -> Month, plain down chevron, no menu) / forward. */
export function DuoSummary({ label, onCycleView, onPrev, onNext, nextDisabled, chart, stats, children }: {
  label: string; chart?: ReactNode; stats?: { label: string; value: string }[][]; onCycleView: () => void; onPrev: () => void; onNext: () => void;
  nextDisabled?: boolean; children: ReactNode;
}) {
  return <section className="duo-sales-summary">
    <div className="duo-period-pill duo-glass">
      <Button variant="ghost" aria-label="Previous" onClick={onPrev}><ChevronLeft size={18} /></Button>
      <Button variant="ghost" className="duo-period-label" aria-label="Change view: Today, Week, Month" onClick={onCycleView}>{label}<ChevronDown size={14} aria-hidden="true" /></Button>
      <Button variant="ghost" aria-label="Next" disabled={nextDisabled} onClick={onNext}><ChevronRight size={18} /></Button>
    </div>
    <div className="duo-scoreboard">{children}</div>
    {stats?.map((row, i) => <div key={i} className="duo-stat-row">{row.map(t => <div key={t.label}><b>{t.value}</b><small>{t.label}</small></div>)}</div>)}
    {chart}</section>;
}
