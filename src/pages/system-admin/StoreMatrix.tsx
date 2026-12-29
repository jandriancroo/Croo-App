import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { PageTitle } from '@/components/PageTitle';
import { Button } from '@/components/ui/button';
import { useSystemAdmin } from '@/hooks/useSystemAdmin';
import { supabase } from '@/integrations/supabase/client';
import { sysDb } from './db';
import { buildMatrix, MATRIX_COLUMNS, type MatrixStore } from './storeMatrix';

const Dot = ({ state }: { state: 'on' | 'off' | 'none' }) =>
  state === 'on' ? <span role="img" aria-label="Wired and on" className="inline-block h-3 w-3 rounded-full bg-emerald-700" />
  : state === 'off' ? <span role="img" aria-label="Wired but off" className="inline-block h-3 w-3 rounded-full border-2 border-orange-600" />
  : <span aria-label="Not wired" className="text-muted-foreground">—</span>;

export default function StoreMatrix() {
  const navigate = useNavigate();
  const { isSystemAdmin, loading } = useSystemAdmin();
  const [showTest, setShowTest] = useState(false);
  const q = useQuery({
    queryKey: ['store-matrix'],
    enabled: isSystemAdmin,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await sysDb.rpc('get_store_matrix');
      if (error) throw error;
      return (data || []) as MatrixStore[];
    },
  });
  const m = useMemo(() => buildMatrix(q.data ?? [], showTest), [q.data, showTest]);

  if (loading) return <Layout><Loader2 className="mx-auto my-12 h-6 w-6 animate-spin" /></Layout>;
  if (!isSystemAdmin) return <Layout><PageTitle color="teal" status={null}>Store matrix</PageTitle><p className="text-muted-foreground">This page is for System Admins.</p></Layout>;

  const tile = 'rounded-xl border bg-card px-4 py-3';
  return (
    <Layout>
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <PageTitle color="teal" status={{ text: 'System Admin' }}
          leading={<Button variant="ghost" size="icon" aria-label="Back to System Command Center" onClick={() => navigate('/system')}><ArrowLeft className="h-5 w-5" /></Button>}
          action={<Button variant={showTest ? 'default' : 'outline'} className="min-h-11" onClick={() => setShowTest((v) => !v)}>{showTest ? 'Hide test stores' : 'Show test stores'}</Button>}
          subtitle="Every store by brand and org, active or not, and which integrations are wired.">
          Store matrix
        </PageTitle>

        <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[['Brands', m.totals.brands, ''], ['Orgs', m.totals.orgs, ''], ['Active stores', m.totals.active, 'text-emerald-700'], ['Inactive', m.totals.inactive, 'text-muted-foreground'], ['Needs a look', m.totals.flags, 'text-orange-700']].map(([l, n, c]) => (
            <div key={l as string} className={tile}><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{l}</p><p className={`text-2xl font-semibold tabular-nums ${c}`}>{n}</p></div>
          ))}
        </section>

        <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5"><Dot state="on" />Wired and on</span>
          <span className="flex items-center gap-1.5"><Dot state="off" />Wired but off</span>
          <span className="flex items-center gap-1.5"><Dot state="none" />Not wired</span>
        </div>

        {q.isError ? <div role="alert" className="rounded-xl border bg-card p-4"><p>Could not load stores.</p><Button variant="outline" className="mt-3 min-h-11" onClick={() => void q.refetch()}>Try again</Button></div>
        : q.isPending ? <p role="status" className="text-muted-foreground">Loading stores…</p> : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[960px] border-collapse text-sm tabular-nums">
              <thead><tr className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-semibold">Brand / org / store</th>
                <th scope="col" className="px-2 py-2.5 font-semibold">Status</th>
                {MATRIX_COLUMNS.map((c) => <th key={c.key} scope="col" className="px-2 py-2.5 text-center font-semibold">{c.label}</th>)}
                <th scope="col" className="px-4 py-2.5 font-semibold">Flag</th>
              </tr></thead>
              <tbody>
                {m.rows.map((r, i) => r.kind === 'brand' ? (
                  <tr key={i} className="border-t bg-primary/5"><td colSpan={MATRIX_COLUMNS.length + 3} className="px-4 pb-1.5 pt-3 text-base font-semibold text-primary">{r.label} <span className="text-xs font-normal text-muted-foreground">· {r.sub}</span></td></tr>
                ) : r.kind === 'org' ? (
                  <tr key={i}><td colSpan={MATRIX_COLUMNS.length + 3} className="px-4 pb-1 pl-7 pt-2 font-medium text-muted-foreground">{r.label} <span className="text-xs">· {r.sub}</span></td></tr>
                ) : (
                  <tr key={i} className="border-t">
                    <td className="py-2 pl-10 pr-4 font-medium">{r.label}{r.test && <span className="ml-1 text-xs text-muted-foreground">· test</span>}</td>
                    <td className="px-2 py-2"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${r.active ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{r.active ? 'Active' : 'Inactive'}</span></td>
                    {r.cells.map((c, j) => <td key={j} className="px-2 py-2 text-center"><Dot state={c} /></td>)}
                    <td className="px-4 py-2 text-xs text-orange-800">{r.flag}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}
