import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { useUserRole } from '@/hooks/useUserRole';
import { tipPoolingFromRow } from '@/lib/payroll/tipPooling';

/**
 * Per-store "Tip pooling" switch, shown inside each POS integration card on
 * Location settings. Saved on location_settings.tip_pooling_enabled (0160,
 * default on). Off = closing a pay period skips the POS tip sync for this store.
 * Writes follow the location_settings admin policy.
 */
export function TipPoolingSwitch({ locationId }: { locationId: string }) {
  const qc = useQueryClient();
  const { isAdmin } = useUserRole();
  const [saving, setSaving] = useState(false);

  const { data, isFetched } = useQuery({
    queryKey: ['tip-pooling-enabled', locationId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('location_settings')
        .select('id, tip_pooling_enabled')
        .eq('location_id', locationId)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; tip_pooling_enabled?: boolean | null } | null;
    },
    enabled: !!locationId,
  });

  const on = tipPoolingFromRow(data);

  const apply = async (next: boolean) => {
    setSaving(true);
    try {
      if (data?.id) {
        const { data: updated, error } = await (supabase as any)
          .from('location_settings')
          .update({ tip_pooling_enabled: next })
          .eq('location_id', locationId)
          .select('id');
        if (error) throw error;
        if (!updated || updated.length === 0) throw new Error('not allowed');
      } else {
        const { error } = await (supabase as any)
          .from('location_settings')
          .insert({ location_id: locationId, tip_pooling_enabled: next });
        if (error) throw error;
      }
      toast.success(next ? 'Tip pooling on' : 'Tip pooling off');
      qc.invalidateQueries({ queryKey: ['tip-pooling-enabled', locationId] });
    } catch {
      toast.error('Could not change tip pooling');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 rounded-md border p-3" data-testid="tip-pooling-switch">
      <div>
        <p className="text-sm font-medium">Tip pooling</p>
        <p className="text-xs text-muted-foreground">
          {isAdmin
            ? "Turn off if this store doesn't pool tips. Pay period close will skip the tip sync."
            : 'Only admins can change this.'}
        </p>
      </div>
      <Switch variant="compact"
        aria-label="Tip pooling"
        checked={on}
        disabled={!isAdmin || saving || !isFetched}
        onCheckedChange={apply}
      />
    </div>
  );
}
