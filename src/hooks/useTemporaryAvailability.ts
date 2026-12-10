import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  sortBlocks,
  toScheduleAvailabilityRequest,
  type ScheduleTemporaryAvailabilityRequest,
  type TemporaryAvailabilityBlock,
  type TemporaryBlockDraft,
} from "@/lib/temporaryAvailability";

// public.temporary_availability_blocks (drizzle 0138) is not in the generated Supabase types yet;
// Lovable regenerates src/integrations/supabase/types.ts once the migration is applied.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same pattern as library_settings until types regenerate
const TABLE = "temporary_availability_blocks" as any;
const COLUMNS = "id, user_id, name, start_date, end_date, created_at, updated_at";

export const temporaryBlocksKey = (userId?: string | null) => ["temporary-availability-blocks", userId ?? null] as const;
export const SCHEDULE_TEMP_BLOCKS_KEY = "schedule-temporary-availability";

/** Table not there yet (migration not applied): treat as "no blocks" so nothing else breaks. */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" ||
    (/temporary_availability_blocks/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? ""));
}

/** One person's blocks + add / edit / delete. RLS decides who may do what (self, or scoped manager/admin). */
export function useTemporaryAvailabilityBlocks(userId?: string | null) {
  const queryClient = useQueryClient();
  const key = temporaryBlocksKey(userId);

  const query = useQuery({
    queryKey: key,
    enabled: !!userId,
    queryFn: async (): Promise<{ blocks: TemporaryAvailabilityBlock[]; unavailable: boolean }> => {
      const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("user_id", userId as string).order("start_date");
      if (error) {
        if (isMissingTableError(error)) return { blocks: [], unavailable: true };
        throw error;
      }
      return { blocks: sortBlocks((data ?? []) as unknown as TemporaryAvailabilityBlock[]), unavailable: false };
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: [SCHEDULE_TEMP_BLOCKS_KEY] });
  };

  const save = useMutation({
    mutationFn: async (draft: TemporaryBlockDraft) => {
      const values = { name: draft.name.trim(), start_date: draft.start_date, end_date: draft.end_date };
      const { error } = draft.id
        ? await supabase.from(TABLE).update(values).eq("id", draft.id).select("id").single()
        : await supabase.from(TABLE).insert({ ...values, user_id: userId }).select("id").single();
      if (error) throw error;
    },
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: async (blockId: string) => {
      const { error } = await supabase.from(TABLE).delete().eq("id", blockId).select("id").single();
      if (error) throw error;
    },
    onSettled: invalidate,
  });

  return {
    blocks: query.data?.blocks ?? [],
    unavailable: query.data?.unavailable ?? false,
    loading: query.isLoading,
    error: query.error,
    saveBlock: save.mutateAsync,
    deleteBlock: remove.mutateAsync,
    saving: save.isPending || remove.isPending,
  };
}

/**
 * Blocks overlapping one schedule week for the people on that schedule, in the same shape as the
 * schedule's time-off requests. RLS limits rows to what the viewer may see (own, or scoped manager).
 */
export function useScheduleTemporaryAvailability(userIds: string[], weekStart: string, weekEnd: string) {
  const ids = useMemo(() => [...new Set(userIds.filter((id) => id && id !== "unassigned"))].sort(), [userIds]);
  const query = useQuery({
    queryKey: [SCHEDULE_TEMP_BLOCKS_KEY, weekStart, weekEnd, ids],
    enabled: ids.length > 0 && !!weekStart && !!weekEnd,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ScheduleTemporaryAvailabilityRequest[]> => {
      const { data, error } = await supabase
        .from(TABLE)
        .select(COLUMNS)
        .in("user_id", ids)
        .lte("start_date", weekEnd)
        .gte("end_date", weekStart);
      if (error) {
        if (isMissingTableError(error)) return [];
        throw error;
      }
      return ((data ?? []) as unknown as TemporaryAvailabilityBlock[]).map(toScheduleAvailabilityRequest);
    },
  });
  return query.data ?? EMPTY;
}
const EMPTY: ScheduleTemporaryAvailabilityRequest[] = [];
