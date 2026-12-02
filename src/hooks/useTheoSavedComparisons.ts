import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';
import { toast } from 'sonner';

export interface SavedComparison { id: string; title: string; prompt: string; pinned: boolean; sort_order: number }
export function useTheoSavedComparisons() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const key = ['theo-saved-comparisons', user?.id];
  const query = useQuery({
    queryKey: key, enabled: !!user?.id,
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase.from('theo_saved_comparisons').select('id,title,prompt,pinned,sort_order').eq('user_id', user.id).order('sort_order').order('created_at');
      if (error) throw error;
      return data as SavedComparison[];
    }, staleTime: 30_000,
  });
  const mutation = useMutation({
    mutationFn: async (action: { kind: 'save'; title: string; prompt: string } | { kind: 'update'; id: string; values: { title?: string; pinned?: boolean } } | { kind: 'delete'; id: string }) => {
      if (!user) throw new Error('Sign in to save a dashboard.');
      if (action.kind === 'save') {
        const prompt = action.prompt.trim();
        if (!prompt || prompt.length > 500) throw new Error('Saved questions must be 1–500 characters.');
        const { error } = await supabase.from('theo_saved_comparisons').insert({ user_id: user.id, title: action.title.trim().slice(0, 80) || 'Comparison', prompt, sort_order: query.data?.length ?? 0 });
        if (error) throw error;
      } else if (action.kind === 'update') {
        const { error } = await supabase.from('theo_saved_comparisons').update(action.values).eq('id', action.id).eq('user_id', user.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('theo_saved_comparisons').delete().eq('id', action.id).eq('user_id', user.id);
        if (error) throw error;
      }
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
    onError: (e: Error) => toast.error(e.message || 'Could not save this dashboard.'),
  });
  return { ...query, items: query.data || [], change: mutation.mutateAsync, pending: mutation.isPending };
}