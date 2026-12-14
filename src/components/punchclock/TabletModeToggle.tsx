import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tablet } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { TABLET_MODE_DESCRIPTION, TABLET_MODE_TITLE, tabletModeToggleView } from '@/lib/tabletMode';

/**
 * Tablet mode switch for one store (location_settings.tablet_mode_enabled).
 * Self-contained: reads the value, asks the server whether the signed-in person may change it
 * (can_manage_tablet_mode), and saves through set_tablet_mode, which re-checks org admin on the
 * server and writes the audit row. Hiding / disabling here is only a convenience.
 */
export function TabletModeToggle({ locationId }: { locationId: string | undefined }) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!locationId) return;
    setLoading(true);
    (async () => {
      const [settings, perm] = await Promise.all([
        supabase.from('location_settings').select('tablet_mode_enabled').eq('location_id', locationId).maybeSingle(),
        supabase.rpc('can_manage_tablet_mode' as any, { _location_id: locationId } as any),
      ]);
      if (cancelled) return;
      // Column missing (migration not applied) = not available; no row yet = off.
      setAvailable(!settings.error);
      setEnabled(!settings.error && (settings.data as any)?.tablet_mode_enabled === true);
      setCanManage(!perm.error && perm.data === true);
      setLoading(false);
    })().catch(() => {
      if (cancelled) return;
      setAvailable(false);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [locationId]);

  const onChange = useCallback(async (next: boolean) => {
    if (!locationId) return;
    const prev = enabled;
    setEnabled(next);
    setSaving(true);
    const { data, error } = await supabase.rpc('set_tablet_mode' as any, { _location_id: locationId, _enabled: next } as any);
    setSaving(false);
    if (error) {
      setEnabled(prev);
      toast({ title: 'Tablet mode not saved', description: /org admins/i.test(error.message) ? 'Only org admins can change this.' : 'Please try again.', variant: 'destructive' });
      return;
    }
    setEnabled(data === true);
    toast({ title: data === true ? 'Tablet mode on' : 'Tablet mode off' });
  }, [enabled, locationId, toast]);

  const view = tabletModeToggleView({ loading, available, canManage, saving });

  return (
    <Card data-testid="tablet-mode-toggle">
      <CardContent className="flex items-center justify-between gap-4 p-4">
        <div className="flex items-start gap-3">
          <Tablet className="mt-0.5 h-5 w-5 text-muted-foreground" />
          <div className="space-y-0.5">
            <Label htmlFor="tablet-mode-switch">{TABLET_MODE_TITLE}</Label>
            <p className="text-sm text-muted-foreground">{TABLET_MODE_DESCRIPTION}</p>
            {view.note && <p className="text-xs text-muted-foreground">{view.note}</p>}
          </div>
        </div>
        <Switch
          id="tablet-mode-switch"
          aria-label={TABLET_MODE_TITLE}
          checked={enabled}
          disabled={view.disabled}
          onCheckedChange={(v) => { void onChange(v); }}
        />
      </CardContent>
    </Card>
  );
}

export default TabletModeToggle;
