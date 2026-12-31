import { useState, type ReactNode } from 'react';
import { Activity, AlertCircle, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Flame, TrendingDown, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, Tooltip, ComposedChart, Bar, Area, XAxis, YAxis, CartesianGrid, ReferenceLine } from 'recharts';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control';
import { useLaborGoals, laborGoalTone } from '@/hooks/useLaborGoals';

/**
 * The Sales Summary on every screen. Display only: every number arrives from SalesSummary,
 * which stays the one owner of fetching, pace, goal and comparison math.
 */
export type SummaryMetric = 'sales' | 'labor' | 'product';

export interface SummaryPoint {
  label: string;
  title: string;
  sales: number;
  projected?: number;
  laborPercent?: number;
  guests?: number;
  /** Estimated from each hour's share of sales. */
  pizzas?: number;
  gross?: number | null;
}

interface Props {
  view: 'today' | 'week' | 'month';
  /** Phones and the Duo group the month graph by week; wider screens show each day. */
  monthByWeek: boolean;
  periodLabel: string;
  onPrev: () => void;
  onNext: () => void;
  nextDisabled: boolean;
  onCycleView: () => void;
  salesLabel: string;
  sales?: number;
  gross?: number | null;
  comparison?: { value: number; label: string; detail: string } | null;
  goal: number;
  pace: number;
  paceStatus: 'ahead' | 'onTrack' | 'behind' | null;
  lastYear?: number;
  labor?: { laborPercent: number; laborCost: number; hoursWorked: number } | null;
  laborPercentText: string;
  /** Store-local date (yyyy-MM-dd) whose labor goal applies on the day view. */
  goalDate: string;
  pizzas: string;
  ticket: string;
  guests: string;
  points: SummaryPoint[];
  /** This week by day: the day view falls back to it when a store has no hourly labor or guests. */
  dayPoints: SummaryPoint[];
  delayedNote?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}

const usd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

const STATUS = {
  ahead: { label: 'On Fire', Icon: Flame, tone: 'good' },
  onTrack: { label: 'On Track', Icon: Activity, tone: 'info' },
  behind: { label: 'Behind', Icon: AlertCircle, tone: 'bad' },
} as const;

/** Tap-open chip with the two amounts and the difference behind a percentage. */
function ComparePopup({ percent, chipText, title, rows, className = '' }: {
  percent: number; chipText: string; title: string; rows: [[string, number], [string, number]]; className?: string;
}) {
  const up = percent >= 0;
  const diff = rows[0][1] - rows[1][1];
  const Trend = up ? TrendingUp : TrendingDown;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`ssp-chip ${up ? 'ssp-chip-good' : 'ssp-chip-bad'} ${className}`} aria-label={`${chipText}. Show details`}>
          <Trend aria-hidden="true" />{chipText}<ChevronUp aria-hidden="true" className="ssp-chip-more" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={6} className="w-auto rounded-md border-border bg-card px-3 py-2 text-sm text-popover-foreground shadow-lg">
        <p className="font-medium">{title}</p>
        {rows.map(([label, value]) => <p key={label} className="text-muted-foreground">{label}: <span className="text-foreground">{usd(value)}</span></p>)}
        <p className={up ? 'text-success' : 'text-destructive'}>Difference: <span className="font-medium">{diff >= 0 ? '+' : '-'}{usd(Math.abs(diff))} ({signed(percent)})</span></p>
      </PopoverContent>
    </Popover>
  );
}

const OPTIONS: SegmentedOption<SummaryMetric>[] = [
  { value: 'sales', label: 'Sales' },
  { value: 'labor', label: 'Labor' },
  { value: 'product', label: 'Guests' },
];

function Stat({ label, children, tone }: { label: string; children: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="ssp-stat">
      <p className="ssp-label">{label}</p>
      <div className={`ssp-value ${tone ? `ssp-${tone}` : ''}`}>{children}</div>
    </div>
  );
}

export function SalesSummaryCard(p: Props) {
  const [metric, setMetric] = useState<SummaryMetric>('sales');
  const goals = useLaborGoals();
  const laborGoal = p.view === 'today' ? goals.forDate(p.goalDate) : goals.weekly;
  const hasLabor = !!p.labor && p.labor.laborPercent > 0;
  const laborTone = hasLabor ? laborGoalTone(p.labor!.laborPercent, laborGoal) : 'neutral';
  const overGoal = hasLabor && laborGoal != null ? p.labor!.laborPercent - laborGoal : 0;
  const goalPct = p.goal > 0 && p.sales !== undefined ? (p.sales / p.goal) * 100 : null;
  const change = p.comparison && p.comparison.value > 0 && p.sales !== undefined
    ? ((p.sales - p.comparison.value) / p.comparison.value) * 100 : null;
  const status = p.paceStatus ? STATUS[p.paceStatus] : null;
  const paceVsLY = p.pace > 0 && p.lastYear && p.lastYear > 0 ? ((p.pace - p.lastYear) / p.lastYear) * 100 : null;

  // Without real per-hour labor every hour carries the same daily %, which is not worth graphing.
  const hourlyLabor = new Set(p.points.filter((d) => (d.laborPercent || 0) > 0).map((d) => d.laborPercent!.toFixed(2))).size > 1;
  const hourlyGuests = p.points.some((d) => (d.guests || 0) > 0);
  const byDay = p.view === 'today' && ((metric === 'labor' && !hourlyLabor) || (metric === 'product' && !hourlyGuests));
  const points = byDay ? p.dayPoints : p.points;
  const key = metric === 'sales' ? 'sales' : metric === 'labor' ? 'laborPercent' : 'guests';
  const hasBars = points.some((d) => (Number(d[key]) || 0) > 0 || (metric === 'sales' && (d.projected || 0) > 0));
  const noun = metric === 'sales' ? 'Sales' : metric === 'labor' ? 'Labor %' : 'Guests';
  const per = p.view === 'month' && p.monthByWeek ? 'by week' : p.view !== 'today' || byDay ? 'by day' : 'by hour';
  const fmt = (v: number) => (metric === 'sales' ? usd(v) : metric === 'labor' ? `${v.toFixed(1)}%` : String(Math.round(v)));

  return (
    <div className="ssp">
      <div className="ssp-grid">
        <div className="ssp-head">
          <button type="button" aria-label="Previous" onClick={p.onPrev}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="ssp-period" aria-label="Change view: Today, Week, Month" onClick={p.onCycleView}>
            <span>{p.periodLabel}</span><ChevronDown aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next" onClick={p.onNext} disabled={p.nextDisabled}><ChevronRight aria-hidden="true" /></button>
        </div>
      <section className="ssp-card ssp-numbers">
        <div className="ssp-body">
          <div className="ssp-heroes">
            <div>
              <p className="ssp-label">{p.salesLabel}</p>
              <p className="ssp-big ssp-sales">{p.sales !== undefined ? usd(p.sales) : '--'}</p>
              {p.gross != null && <p className="ssp-label" data-testid="gross-sales-line">Gross {usd(p.gross)}</p>}
              {change !== null && (
                <ComparePopup percent={change} chipText={`${signed(change)} vs ${p.comparison!.label}`} title={p.comparison!.detail}
                  rows={[[p.salesLabel, p.sales!], [p.comparison!.label === 'LY' ? 'Last year' : p.comparison!.label, p.comparison!.value]]} />
              )}
            </div>
            <div className="ssp-labor">
              <p className="ssp-label">Labor</p>
              <p className="ssp-big ssp-labor-num">{p.laborPercentText}</p>
              {hasLabor && laborTone !== 'neutral' && (
                <span className={`ssp-chip ssp-chip-${laborTone}`}>
                  {laborTone === 'good' ? 'On goal' : `${overGoal.toFixed(1)} over goal`}
                </span>
              )}
            </div>
          </div>
          {p.delayedNote}

          {goalPct !== null && (
            <div className="ssp-goal">
              <div className="ssp-track"><i style={{ width: `${Math.min(100, Math.max(0, goalPct))}%` }} /></div>
              <div className="ssp-goal-row">
                <p className="ssp-label">{Math.round(goalPct)}% of goal</p>
                {status && <span className={`ssp-chip ssp-chip-${status.tone}`}><status.Icon aria-hidden="true" />{status.label}</span>}
              </div>
            </div>
          )}

          <SegmentedControl<SummaryMetric> value={metric} onValueChange={setMetric} options={OPTIONS} variant="primary" fullWidth
            aria-label="Sales, labor or product" className="ssp-switch" itemClassName="ssp-switch-item" />

          <div className="ssp-stats">
            {metric === 'sales' && <>
              <Stat label="Last year">{p.lastYear && p.lastYear > 0 ? usd(p.lastYear) : '--'}</Stat>
              <Stat label="Goal">{p.goal > 0 ? usd(p.goal) : '--'}</Stat>
              <Stat label="Pace" tone={p.paceStatus === 'ahead' ? 'good' : p.paceStatus === 'behind' ? 'bad' : undefined}>
                {p.pace > 0 ? usd(p.pace) : '--'}
                {paceVsLY !== null && (
                  <ComparePopup className="ssp-chip-sm" percent={paceVsLY} chipText={`${signed(paceVsLY)} vs LY`} title="Pace vs last year"
                    rows={[['Pace', p.pace], ['Last year', p.lastYear!]]} />
                )}
              </Stat>
            </>}
            {metric === 'labor' && <>
              <Stat label="Labor $">{p.labor ? usd(p.labor.laborCost) : '--'}</Stat>
              <Stat label="Hours">{p.labor ? `${p.labor.hoursWorked.toFixed(1)}h` : '--'}</Stat>
              {laborGoal != null && <Stat label="Labor goal">{laborGoal}%</Stat>}
            </>}
            {metric === 'product' && <>
              <Stat label="Pizzas">{p.pizzas}</Stat>
              <Stat label="Ticket">{p.ticket}</Stat>
              <Stat label="Guests">{p.guests}</Stat>
            </>}
          </div>
        </div>
      </section>

      <section className="ssp-card ssp-chart">
        <div className="ssp-chart-head">
          <p className="ssp-label">{noun} {per}</p>
          {metric === 'sales' && <p className="ssp-label ssp-key">Projected</p>}
        </div>
        {hasBars ? (
          <div className="ssp-plot"><ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} barCategoryGap="14%" margin={{ top: 8, right: 2, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} interval="equidistantPreserveStart" axisLine={false} tickLine={false} />
              <YAxis width={46} domain={metric === 'labor' ? [0, (max: number) => Math.min(100, Math.ceil(max / 10) * 10)] : undefined} allowDataOverflow={metric === 'labor'} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false}
                tickFormatter={(v: number) => (metric === 'sales' ? (v >= 1000 ? `$${Math.round(v / 100) / 10}k` : `$${v}`) : metric === 'labor' ? `${v}%` : String(v))} />
              <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }) => {
                const d = payload?.[0]?.payload as SummaryPoint | undefined;
                if (!active || !d) return null;
                return (
                  <div className="rounded-md border border-border bg-card p-2 text-sm text-foreground shadow-lg">
                    <p className="font-medium">{d.title}</p>
                    <p>{noun}: <span className="font-semibold">{fmt(Number(d[key]) || 0)}</span></p>
                    {metric === 'sales' && <p className="text-muted-foreground">Projected: {usd(d.projected || 0)}</p>}
                    {metric === 'sales' && d.gross != null && <p className="text-muted-foreground">Gross: {usd(d.gross)}</p>}
                    {metric === 'sales' && (d.laborPercent || 0) > 0 && <p className="ssp-labor-text">Labor: <span className="font-medium">{d.laborPercent!.toFixed(1)}%</span></p>}
                    {metric === 'sales' && (d.guests || 0) > 0 && <p className="text-muted-foreground">Guests: {d.guests}</p>}
                    {metric !== 'labor' && (d.pizzas || 0) > 0 && <p className="text-muted-foreground">🍕 Pizzas: about {Math.round(d.pizzas!)}</p>}
                    {metric === 'product' && (d.guests || 0) > 0 && d.sales > 0 && <p className="text-muted-foreground">Avg ticket: ${(d.sales / d.guests!).toFixed(2)}</p>}
                    {metric !== 'sales' && <p className="text-muted-foreground">Sales: {usd(d.sales)}</p>}
                  </div>
                );
              }} />
              {metric === 'sales' && <Area type="monotone" dataKey="projected" stroke="hsl(var(--muted-foreground) / 0.55)" strokeWidth={2} fill="hsl(var(--muted-foreground) / 0.12)" isAnimationActive={false} />}
              {metric === 'labor' && laborGoal != null && <ReferenceLine y={laborGoal} ifOverflow="extendDomain" stroke="hsl(var(--foreground) / 0.55)" strokeDasharray="4 4" />}
              <Bar dataKey={key} fill={metric === 'labor' ? 'hsl(var(--accent))' : 'hsl(var(--primary))'} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer></div>
        ) : (
          <div className="ssp-empty">No {noun === 'Labor %' ? 'labor' : noun.toLowerCase()} data {per} yet</div>
        )}
        {p.footer}
      </section>
      </div>
      {p.children}
    </div>
  );
}
