import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';

type PosType = 'qubeyond' | 'clover' | 'aloha' | 'toast';
interface ProgressRow {
  integration_type: string;
  card_state: 'running' | 'retrying' | 'done' | 'needs_attention' | 'not_started' | 'robot';
  days_loaded: number;
  total_days: number;
  last_error: string | null;
  job_open: boolean;
  stage?: 'sales' | 'goals' | 'done' | null;
  goals_ready?: boolean | null;
}

/** Ordered steps after connecting a POS. No tips step: past tips were already paid out. */
const STEPS: { key: 'sales' | 'goals' | 'done'; label: string }[] = [
  { key: 'sales', label: 'Sales' },
  { key: 'goals', label: 'Goals' },
  { key: 'done', label: 'Done' },
];

const STATE_LABEL: Record<ProgressRow['card_state'], string> = {
  running: 'Running',
  retrying: 'Retrying',
  done: 'Done',
  needs_attention: 'Needs attention',
  not_started: 'Not started',
  robot: 'Loaded by robot',
};

/** Year-of-sales load status for a POS card. Reads only plain progress via RPC. */
export function PosBackfillStatus({ locationId, integrationType }: { locationId: string; integrationType: PosType }) {
  const queryClient = useQueryClient();
  const queryKey = ['pos-backfill-progress', locationId];
  const { data } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_pos_backfill_progress', { _location_id: locationId });
      if (error) throw error;
      return (data || []) as ProgressRow[];
    },
    refetchInterval: (q) => {
      const row = (q.state.data as ProgressRow[] | undefined)?.find((r) => r.integration_type === integrationType);
      return row && (row.job_open || row.card_state === 'running' || row.card_state === 'retrying') ? 5000 : false;
    },
  });
  const row = data?.find((r) => r.integration_type === integrationType);

  const rerun = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('request_pos_sales_backfill', { _location_id: locationId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Sales history load queued');
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (e: any) => {
      const msg = e?.code === '42501' ? 'Only managers for this store can re-run it.' : (e?.message || 'Could not start it.');
      toast.error(msg);
    },
  });

  if (!row) return null;
  const total = row.total_days || 366;
  const loaded = Math.min(row.days_loaded || 0, total);
  const isToast = integrationType === 'toast';
  const busy = row.job_open || rerun.isPending;

  return (
    <div className="space-y-2 pt-3 border-t">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-muted-foreground">Sales history (1 year)</div>
        <Badge variant={row.card_state === 'needs_attention' ? 'destructive' : 'secondary'} className="text-xs">
          {STATE_LABEL[row.card_state]}
        </Badge>
      </div>
      <Progress value={(loaded / total) * 100} className="h-2" />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{loaded} of {total} days loaded</p>
        {!isToast && (
          <Button size="sm" variant="outline" onClick={() => rerun.mutate()} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
            Re-run
          </Button>
        )}
      </div>
      {!isToast && row.stage && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {STEPS.map((step, i) => {
            const current = STEPS.findIndex((x) => x.key === row.stage);
            const finished = i < current || row.stage === 'done';
            const label = step.key === 'sales'
              ? `Sales ${loaded} of ${total}`
              : step.key === 'goals' && finished ? 'Goals ready' : step.label;
            return (
              <span key={step.key} className="flex items-center gap-1.5">
                {i > 0 && <span className="text-muted-foreground">›</span>}
                <span className={finished ? 'text-foreground' : i === current ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                  {label}
                </span>
              </span>
            );
          })}
        </div>
      )}
      {isToast && (
        <p className="text-xs text-muted-foreground">Toast history is loaded by the Toast robot, a day at a time.</p>
      )}
      {!isToast && row.last_error && (
        <p className="text-xs text-destructive">{row.last_error}</p>
      )}
    </div>
  );
}
