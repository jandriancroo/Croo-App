import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { sysDb } from './db';
import { useAuth } from '@/lib/auth';

type Row = { user_id: string; full_name: string | null; email: string | null; granted_at: string };

/** Super admin only: who has System Admin, add by email, remove. The database enforces it. */
export function SystemAdminsManager() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ['system-admins'],
    queryFn: async () => {
      const { data, error } = await sysDb.rpc('list_system_admins');
      if (error) throw error;
      return (data || []) as Row[];
    },
  });

  const add = async () => {
    const e = email.trim().toLowerCase();
    if (!e) return;
    setBusy(true);
    try {
      const { data: p, error } = await supabase.from('profiles').select('id, full_name').ilike('email', e).maybeSingle();
      if (error || !p) { toast.error('No CrooHQ account with that email.'); return; }
      const { error: insErr } = await sysDb.from('system_admins').insert({ user_id: p.id, granted_by: user?.id });
      if (insErr) { toast.error(insErr.code === '23505' ? 'Already a System Admin.' : 'Could not add them.'); return; }
      toast.success(`${p.full_name || e} is now a System Admin.`);
      setEmail('');
      await qc.invalidateQueries({ queryKey: ['system-admins'] });
    } finally { setBusy(false); }
  };

  const remove = async (r: Row) => {
    const { error } = await sysDb.from('system_admins').delete().eq('user_id', r.user_id);
    if (error) { toast.error('Could not remove them.'); return; }
    toast.success(`${r.full_name || r.email} is no longer a System Admin.`);
    await qc.invalidateQueries({ queryKey: ['system-admins'] });
  };

  return (
    <section aria-label="System Admins" className="rounded-xl border bg-card p-4 md:p-5">
      <h2 className="text-lg font-semibold">System Admins</h2>
      <p className="mb-3 text-sm text-muted-foreground">They keep their normal store access, see this panel, get support alerts and can write Knowledge Base drafts. They can't change settings or reply to tickets.</p>
      <ul className="mb-3 divide-y rounded-lg border">
        {(list.data ?? []).map((r) => (
          <li key={r.user_id} className="flex min-h-12 items-center gap-3 px-3">
            <span className="min-w-0 flex-1 truncate"><span className="font-medium">{r.full_name || 'Unknown'}</span> <span className="text-sm text-muted-foreground">{r.email}</span></span>
            <Button variant="ghost" size="icon" aria-label={`Remove ${r.full_name || r.email}`} onClick={() => void remove(r)}><X className="h-4 w-4" /></Button>
          </li>
        ))}
        {list.data?.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nobody yet.</li>}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1 space-y-1"><Label htmlFor="sysadmin-email">Add by email</Label><Input id="sysadmin-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></div>
        <Button className="min-h-11" disabled={busy || !email.trim()} onClick={() => void add()}><UserPlus className="mr-2 h-4 w-4" />Add</Button>
      </div>
    </section>
  );
}
