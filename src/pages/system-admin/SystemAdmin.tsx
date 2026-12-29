import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { DateTime } from 'luxon';
import { BookOpen, Bell, Grid3x3, Headphones, Loader2, BarChart3 } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { PageTitle } from '@/components/PageTitle';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useUserRole } from '@/hooks/useUserRole';
import { useSystemAdmin } from '@/hooks/useSystemAdmin';
import { supabase } from '@/integrations/supabase/client';
import { sysDb } from './db';
import { SupportChatPanel } from '@/components/support/SupportChatPanel';
import { TheoUsageSection } from '@/components/settings/TheoUsageSection';
import { SystemAdminsManager } from './SystemAdminsManager';
import { ticketFlag, type OverviewTicket } from './ticketFlag';

type Range = '4' | '8' | '24' | '48';
type Point = { t: string; connections: number | null; busy: number | null; lock_waiters: number | null; idle_in_tx: number | null; slowest_s: number | null };
type Overview = {
  hours: number;
  now: { connections: number; busy: number; max_connections: number; last_tick: string | null; db_up_since: string };
  series: Point[];
  freeze_gaps: { at: string; seconds: number }[];
  failed_jobs: { count: number | null; recent: { at: string; job: string | null; message: string }[] };
  queries: { name: string; avg_ms: number; calls: number }[];
  tickets: OverviewTicket[];
  tickets_open: number;
  tickets_open_people: number;
  panel_alerts: { title: string; status: string; at: string | null }[];
  kb: { drafts: number; published: number };
};

const PT = 'America/Los_Angeles';
const when = (iso: string | null | undefined) => (iso ? DateTime.fromISO(iso).setZone(PT).toFormat('LLL d, h:mm a') : '—');
const card = 'rounded-xl border bg-card p-4 md:p-5';
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground';

function Spark({ points, color, limit }: { points: (number | null)[]; color: string; limit?: number }) {
  const vals = points.map((v) => (v == null ? 0 : Number(v)));
  const max = Math.max(1, limit ?? 0, ...vals) * 1.1;
  const step = vals.length > 1 ? 240 / (vals.length - 1) : 240;
  const y = (v: number) => (66 - (v / max) * 60).toFixed(1);
  return (
    <svg viewBox="0 0 240 70" className="mt-2 h-[70px] w-full" aria-hidden="true">
      {limit != null && <line x1="0" x2="240" y1={y(limit)} y2={y(limit)} stroke="#f58220" strokeDasharray="4 4" strokeWidth="1" />}
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" points={vals.map((v, i) => `${(i * step).toFixed(1)},${y(v)}`).join(' ')} />
    </svg>
  );
}

export default function SystemAdmin() {
  const navigate = useNavigate();
  const { isSuperAdmin } = useUserRole();
  const { isSystemAdmin, loading } = useSystemAdmin();
  const [range, setRange] = useState<Range>('24');
  const [supportOpen, setSupportOpen] = useState(false);
  const [theoOpen, setTheoOpen] = useState(false);

  const q = useQuery({
    queryKey: ['system-overview', range],
    enabled: isSystemAdmin,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await sysDb.rpc('get_system_overview', { _hours: Number(range) });
      if (error) throw error;
      return data as Overview;
    },
  });

  if (loading) return <Layout><Loader2 className="mx-auto my-12 h-6 w-6 animate-spin" /></Layout>;
  if (!isSystemAdmin) return <Layout><PageTitle color="teal" status={null}>System Admin</PageTitle><p className="text-muted-foreground">This page is for System Admins.</p></Layout>;

  const o = q.data;
  const series = o?.series ?? [];
  const peak = (k: keyof Point) => Math.max(0, ...series.map((p) => Number(p[k] ?? 0)));
  const biggestGap = Math.max(0, ...(o?.freeze_gaps ?? []).map((g) => g.seconds));
  const recorderStale = o?.now.last_tick ? DateTime.now().diff(DateTime.fromISO(o.now.last_tick), 'minutes').minutes > 3 : true;
  const charts = [
    { name: 'Connections', now: o?.now.connections, peak: peak('connections'), color: '#2a8399', limit: o?.now.max_connections, note: `${o?.now.max_connections ?? 120} max`, pts: series.map((p) => p.connections) },
    { name: 'Busy sessions', now: o?.now.busy, peak: peak('busy'), color: '#1f7a4f', limit: 20, note: 'alert at 20', pts: series.map((p) => p.busy) },
    { name: 'Slowest query · s', now: series.at(-1)?.slowest_s ?? 0, peak: peak('slowest_s'), color: '#6b4fa0', limit: 5, note: 'alert at 5 s', pts: series.map((p) => p.slowest_s) },
    { name: 'Lock waiters', now: series.at(-1)?.lock_waiters ?? 0, peak: peak('lock_waiters'), color: '#b8321f', limit: 5, note: 'alert at 5', pts: series.map((p) => p.lock_waiters) },
  ];
  const feed = [
    ...(o?.freeze_gaps ?? []).map((g) => ({ at: g.at, kind: 'FREEZE', tone: 'text-red-700', text: `Database silent about ${Math.round(g.seconds / 60)} min` })),
    ...(o?.failed_jobs.recent ?? []).map((f) => ({ at: f.at, kind: 'FAIL', tone: 'text-orange-700', text: `${f.job ?? 'Scheduled job'} failed${f.message ? ` · ${f.message}` : ''}` })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10);

  return (
    <Layout>
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <PageTitle
          color="teal"
          status={{ text: isSuperAdmin ? 'Settings › Super Admin › System Admin' : 'System Admin' }}
          action={<SegmentedControl<Range> aria-label="Chart range" value={range} onValueChange={setRange} variant="neutral"
            options={[{ value: '4', label: '4h' }, { value: '8', label: '8h' }, { value: '24', label: '24h' }, { value: '48', label: '48h' }]} />}
        >
          System Command Center
        </PageTitle>

        {q.isError && <div role="alert" className={card}><p>Could not load the panel.</p><Button variant="outline" className="mt-3 min-h-11" onClick={() => void q.refetch()}>Try again</Button></div>}

        <section aria-label="Status" className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div className={card}><p className={label}>Database</p><p className="mt-1 text-xl font-semibold text-emerald-700">● {biggestGap >= 60 ? 'Recovered' : 'Healthy'}</p><p className="mt-1 text-xs text-muted-foreground tabular-nums">up since {when(o?.now.db_up_since)}</p></div>
          <div className={card}><p className={label}>Connections</p><p className="mt-1 text-2xl font-semibold tabular-nums">{o?.now.connections ?? '—'}<span className="text-sm font-normal text-muted-foreground"> / {o?.now.max_connections ?? '—'}</span></p>
            <div className="mt-2 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${o ? Math.min(100, (o.now.connections / o.now.max_connections) * 100) : 0}%` }} /></div></div>
          <div className={card}><p className={label}>Busy now</p><p className="mt-1 text-2xl font-semibold tabular-nums">{o?.now.busy ?? '—'}</p><p className="mt-1 text-xs text-muted-foreground">queries running</p></div>
          <div className={card}><p className={label}>Failed jobs · {range}h</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${o?.failed_jobs.count ? 'text-orange-700' : 'text-emerald-700'}`}>{o?.failed_jobs.count ?? '—'}</p></div>
          <div className={card}><p className={label}>Freeze recorder</p><p className={`mt-1 text-xl font-semibold ${recorderStale ? 'text-red-700' : 'text-emerald-700'}`}>● {recorderStale ? 'Not ticking' : 'Ticking'}</p><p className="mt-1 text-xs text-muted-foreground tabular-nums">last {when(o?.now.last_tick)}</p></div>
        </section>

        <section aria-label="System pressure" className={card}>
          <div className="mb-3 flex flex-wrap items-baseline gap-2"><h2 className="text-lg font-semibold">System pressure</h2><span className="text-xs text-muted-foreground">from the freeze recorder · last {range}h</span></div>
          {q.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {charts.map((c) => (
                <div key={c.name} className="rounded-lg border bg-muted/30 p-3">
                  <div className="flex items-baseline justify-between"><p className={label}>{c.name}</p><p className="text-lg font-semibold tabular-nums" style={{ color: c.color }}>{c.now ?? '—'}</p></div>
                  <Spark points={c.pts} color={c.color} limit={c.limit} />
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">peak {c.peak} · dashed = {c.note}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid gap-4 lg:grid-cols-3">
          <section aria-label="Alert feed" className={`${card} lg:col-span-2`}>
            <div className="mb-2 flex items-baseline gap-2"><h2 className="text-lg font-semibold">Alert feed</h2><span className="text-xs text-muted-foreground">freezes and failed jobs · last {range}h</span></div>
            {feed.length === 0 ? <p className="py-3 text-sm text-muted-foreground">Nothing in this window.</p> : (
              <ul className="divide-y text-sm tabular-nums">
                {feed.map((f, i) => <li key={i} className="flex gap-3 py-2"><span className="w-28 shrink-0 text-muted-foreground">{when(f.at)}</span><span className={`w-16 shrink-0 font-semibold ${f.tone}`}>{f.kind}</span><span className="min-w-0 break-words">{f.text}</span></li>)}
              </ul>
            )}
          </section>
          <section aria-label="Query watch" className={card}>
            <h2 className="mb-2 text-lg font-semibold">Query watch</h2>
            {(o?.queries ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No numbers yet.</p> : o!.queries.map((qq) => (
              <div key={qq.name} className="mb-3"><p className={label}>{qq.name}</p><p className="text-2xl font-semibold tabular-nums">{qq.avg_ms} ms <span className="text-sm font-normal text-muted-foreground">avg · {qq.calls.toLocaleString()} calls</span></p></div>
            ))}
          </section>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <section aria-label="Support tickets" className={card}>
            <div className="mb-2 flex items-baseline justify-between gap-2"><h2 className="text-lg font-semibold">Support tickets</h2><span className="text-xs text-muted-foreground tabular-nums">{o?.tickets_open ?? 0} open</span></div>
            <ul className="space-y-2">
              {(o?.tickets ?? []).slice(0, 5).map((t) => {
                const flag = ticketFlag(t);
                return (
                  <li key={t.id} className="rounded-lg border bg-muted/30 p-2.5 text-sm">
                    <p><span className="font-semibold text-primary tabular-nums">#SUP-{t.ticket_number}</span> · {t.is_system ? 'System alert' : t.category}
                      {flag && <span className={`ml-1.5 rounded-full px-2 py-0.5 text-xs ${flag.tone === 'red' ? 'bg-red-100 text-red-800' : 'bg-orange-100 text-orange-800'}`}>{flag.text}</span>}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>
                    {t.last_message && <p className="mt-0.5 line-clamp-1 text-xs italic text-muted-foreground">Latest: {t.last_message}</p>}
                  </li>
                );
              })}
              {o && o.tickets.length === 0 && <li className="text-sm text-muted-foreground">No open tickets.</li>}
            </ul>
            {isSuperAdmin && <Button variant="outline" className="mt-3 min-h-11 w-full" onClick={() => setSupportOpen(true)}><Headphones className="mr-2 h-4 w-4" />Open support chats</Button>}
          </section>

          <section aria-label="Theo usage" className={card}>
            <h2 className="mb-1 text-lg font-semibold">Theo usage</h2>
            <p className="mb-3 text-sm text-muted-foreground">Voice minutes, questions and cost by store and person.</p>
            <Button variant="outline" className="min-h-11 w-full" onClick={() => setTheoOpen(true)}><BarChart3 className="mr-2 h-4 w-4" />Open Theo usage</Button>
          </section>

          <section aria-label="Panel alert history" className={card}>
            <h2 className="text-lg font-semibold">Panel alert history</h2>
            <p className="mb-2 text-xs text-muted-foreground">alerts sent to users{isSuperAdmin ? '' : ' · view only'}</p>
            <ul className="divide-y text-sm">
              {(o?.panel_alerts ?? []).map((a, i) => <li key={i} className="py-1.5"><span className="text-muted-foreground tabular-nums">{when(a.at)}</span> · {a.title} <span className="text-xs text-muted-foreground">({a.status})</span></li>)}
            </ul>
            {isSuperAdmin && <Button variant="outline" className="mt-3 min-h-11 w-full" onClick={() => navigate('/super-admin/system-alerts')}><Bell className="mr-2 h-4 w-4" />Manage system alerts</Button>}
          </section>

          <section aria-label="Knowledge Base" className={card}>
            <h2 className="mb-1 text-lg font-semibold">Knowledge Base</h2>
            <p className="mb-2 text-sm text-muted-foreground">Write and edit articles. Drafts go live after Jordan approves.</p>
            <p className="mb-3 text-sm tabular-nums"><b>{o?.kb.drafts ?? 0}</b> drafts · <b>{o?.kb.published ?? 0}</b> published</p>
            <Button className="min-h-11 w-full" onClick={() => navigate('/knowledge-base')}><BookOpen className="mr-2 h-4 w-4" />Open Knowledge Base</Button>
          </section>
        </div>

        <section aria-label="Store matrix" className={`${card} flex flex-wrap items-center justify-between gap-3`}>
          <div><h2 className="text-lg font-semibold">Store matrix</h2><p className="text-sm text-muted-foreground">Every store by brand and org, active or not, and which integrations are wired.</p></div>
          <Button variant="outline" className="min-h-11" onClick={() => navigate('/system/stores')}><Grid3x3 className="mr-2 h-4 w-4" />Open Store matrix</Button>
        </section>

        {isSuperAdmin && <SystemAdminsManager />}
      </div>

      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent className="max-w-4xl"><DialogHeader><DialogTitle>Support chats</DialogTitle><DialogDescription>Reply to tickets.</DialogDescription></DialogHeader>
          <div className="h-[70vh] min-h-[420px]">{supportOpen && <SupportChatPanel />}</div></DialogContent>
      </Dialog>
      <Dialog open={theoOpen} onOpenChange={setTheoOpen}>
        <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto"><DialogHeader><DialogTitle>Theo usage</DialogTitle><DialogDescription>By store and person.</DialogDescription></DialogHeader>
          {theoOpen && <TheoUsageSection />}</DialogContent>
      </Dialog>
    </Layout>
  );
}
