import { useState, useMemo, Suspense } from "react";
import { keepPreviousDataForSameStore } from '@/lib/locationSwitchCache';
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { getTodayInTimezone } from "@/utils/timezoneUtils";
import { format, subDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Layout } from "@/components/Layout";
import { PageTitle } from "@/components/PageTitle";
import { Button } from "@/components/ui/button";

import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClipboardList, Settings, Package, MapPin, ArrowLeft, DollarSign, ArrowRightLeft, Plus, FileText, Sparkles } from "lucide-react";
import TransferDialog from "@/components/inventory/TransferDialog";
import { useInventoryTransfers, getTransferTotalsForPeriod, Transfer } from "@/hooks/useInventoryTransfers";
import { readPersisted, writePersisted } from "@/utils/persistedQueryCache";
import MenuPricingCard from "@/components/inventory/menu-pricing/MenuPricingCard";
import RecipeGeniusCard from "@/components/inventory/menu-pricing/RecipeGeniusCard";
import InventoryCountTab from "@/components/inventory/InventoryCountTab";

import { formatPeriodLabel } from "@/utils/periodLabelUtils";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/hooks/useUserRole";
import { useRolePermissions } from "@/hooks/useRolePermissions";
import { useInventoryPermissions } from "@/hooks/useInventoryPermissions";
import InventoryItemsManager from "@/components/inventory/InventoryItemsManager";
import LiteInventoryItemsList from "@/components/inventory/LiteInventoryItemsList";
import LiteInvoicesList from "@/components/inventory/LiteInvoicesList";
import LiteCountTab from "@/components/inventory/LiteCountTab";
import LiteStorageLocationsManager from "@/components/inventory/LiteStorageLocationsManager";
import LiteVendorOrderDaysManager from "@/components/inventory/LiteVendorOrderDaysManager";
import InventoryScheduleSettings from "@/components/inventory/InventoryScheduleSettings";
import GeniusOrderCoachPanel from "@/components/inventory/GeniusOrderCoachPanel";

import SandboxCountsPanel from "@/components/inventory/SandboxCountsPanel";
import { SandboxPostDeployBanner } from "@/components/inventory/SandboxPostDeployBanner";
import { useBrandConversions } from "@/hooks/useBrandConversions";
import { useInventoryMode } from "@/hooks/useInventoryMode";

const StartCountDialog = lazyWithRetry(() => import("@/components/inventory/StartCountDialog"));
import DeleteCountDialog from "@/components/inventory/DeleteCountDialog";


import DailySpotCount from "@/components/inventory/DailySpotCount";



const Inventory = () => {
  const { locationId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { isAdmin, loading: roleLoading } = useUserRole();
  const { hasPermission, loading: permsLoading } = useRolePermissions();
  const { isBrandLevel } = useInventoryPermissions();
  const { timezone } = useLocationTimezone();
  const permissionsLoading = roleLoading || permsLoading;
  const canAccessInventory = isAdmin || hasPermission('manage_inventory');
  const { isLite } = useInventoryMode(locationId);
  const [activeTab, setActiveTab] = useState("count");
  const [showStartDialog, setShowStartDialog] = useState(false);
  const [preselectedPeriod, setPreselectedPeriod] = useState<{ type: string; endDate: string } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [countToDelete, setCountToDelete] = useState<{ id: string; period: string } | null>(null);
  
  
  
  const [showDailyCount, setShowDailyCount] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTransferDialog, setShowTransferDialog] = useState(false);
  const { pendingIncoming } = useInventoryTransfers(locationId || "");

  // Fetch location details
  const { data: location } = useQuery({
    queryKey: ["location-details", locationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("locations")
        .select("id, name, store_number, inventory_enabled")
        .eq("id", locationId)
        .single();
      
      if (error) throw error;
      return data;
    },
    enabled: !!locationId
  });

  // Get brand ID for this location — prefer locations.brand_id, fall back to org chain
  const { data: brandInfo, isPending: brandPending } = useQuery({
    queryKey: ["location-brand", locationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("locations")
        .select("brand_id, organization_id, organizations(brand_id)")
        .eq("id", locationId)
        .single();
      if (error) throw error;
      return ((data as any)?.brand_id ?? (data?.organizations as any)?.brand_id ?? null) as string | null;
    },
    enabled: !!locationId,
  });


  const brandId = brandInfo ?? null;
  const { conversionMap, isLoading: conversionsLoading } = useBrandConversions(brandId);

  // Check for in-progress count
  const { data: inProgressCount } = useQuery({
    queryKey: ["inventory-in-progress", locationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_counts")
        .select("*")
        .eq("location_id", locationId)
        .eq("is_sandbox", false)
        .eq("status", "in_progress")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (error) throw error;
      return data;
    },
    enabled: !!locationId
  });

  // Fetch recent counts with stats
  // How many past periods the count list shows. Only those (plus the counts
  // their starting value depends on) get their line items loaded.
  const [countsShown, setCountsShown] = useState(4);
  // Saved copy of the last card values (per user + store) so the list shows
  // instantly and refreshes in the background. See utils/persistedQueryCache.
  const countsCacheKey = user?.id && locationId ? `inv-counts:${user.id}:${locationId}:${countsShown}` : null;
  const countsCached = useMemo(() => readPersisted<any[]>(countsCacheKey), [countsCacheKey]);
  const {
    data: recentCounts,
    isFetching: countsRefreshing,
    dataUpdatedAt: countsUpdatedAt,
  } = useQuery({
    queryKey: ["inventory-counts", locationId, conversionMap.size, countsShown],
    placeholderData: keepPreviousDataForSameStore(locationId),
    initialData: countsCached?.data,
    initialDataUpdatedAt: countsCached?.savedAt,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_counts")
        .select(`
          *,
          counted_by_profile:profiles!inventory_counts_counted_by_fkey(full_name)
        `)
        .eq("location_id", locationId)
        .eq("is_sandbox", false)
        .order("count_date", { ascending: false })
        .limit(500);
      
      if (error) throw error;
      if (!data || data.length === 0) return [];

      // Fetch stats for all counts from count_items (source of truth).
      // Paginated to bypass Supabase/PostgREST default 1000-row cap — without this,
      // locations with >~5 counts silently drop rows and counts appear "not started".
      // ─── Load line items only for the counts that need totals ─────────
      // Shown = the `countsShown` most recent per type (+2 slack for the
      // monthly/weekly same-end dedupe), every in-progress count, and each
      // one's predecessors (same-type previous + any-type before its start),
      // because a card's beginning value is the prior count's ending value.
      const pwin = (c: any): { start: string; end: string } | null => {
        const end = c.period_end_date as string | null;
        if (!end) return null;
        if (c.period_start_date) return { start: c.period_start_date, end };
        if (c.period_type === "weekly") {
          const d = new Date(end + "T12:00:00");
          d.setDate(d.getDate() - 6);
          return { start: d.toISOString().slice(0, 10), end };
        }
        if (c.period_type === "monthly") return { start: end.slice(0, 7) + "-01", end };
        return null;
      };
      const endOf = (c: any) => (c.period_end_date || c.count_date || "") as string;
      const live = data.filter((c: any) => c.status === "completed" || c.status === "in_progress");
      const neededIds = new Set<string>();
      const takeTop = (arr: any[]) =>
        [...arr].sort((a, b) => endOf(b).localeCompare(endOf(a))).slice(0, countsShown + 1).forEach(c => neededIds.add(c.id));
      takeTop(live);
      for (const t of ["weekly", "monthly", "yearly"]) takeTop(live.filter((c: any) => c.period_type === t));
      live.filter((c: any) => c.status === "in_progress").forEach((c: any) => neededIds.add(c.id));
      const completedAsc = live
        .filter((c: any) => c.status === "completed" && pwin(c))
        .sort((a: any, b: any) => (pwin(a)!.end > pwin(b)!.end ? 1 : -1));
      for (const id of [...neededIds]) {
        const c: any = data.find((x: any) => x.id === id);
        const w = c && pwin(c);
        if (!w) continue;
        const sameBefore = completedAsc.filter((x: any) => x.id !== id && x.period_type === c.period_type && pwin(x)!.end <= w.end);
        sameBefore.slice(-2).forEach((x: any) => neededIds.add(x.id));
        const anyBeforeStart = completedAsc.filter((x: any) => x.id !== id && pwin(x)!.end < w.start);
        if (anyBeforeStart.length) neededIds.add(anyBeforeStart[anyBeforeStart.length - 1].id);
      }

      const countIds = data.map(c => c.id).filter(id => neededIds.has(id));

      // ─── Purchases / sales / transfers for the list-row preview ─────────
      // These only depend on which counts are shown, not on count values, so
      // they load IN PARALLEL with the count lines below instead of after them.
      const periodWindow = (c: any): { start: string; end: string } | null => {
        const end = c.period_end_date as string | null;
        if (!end) return null;
        if (c.period_start_date) return { start: c.period_start_date, end };
        if (c.period_type === "weekly") {
          const d = new Date(end + "T12:00:00");
          d.setDate(d.getDate() - 6);
          return { start: d.toISOString().slice(0, 10), end };
        }
        if (c.period_type === "monthly") {
          return { start: end.slice(0, 7) + "-01", end };
        }
        return null;
      };

      const completedWithWindow = data
        .filter(c => neededIds.has(c.id) && (c.status === "completed" || c.status === "in_progress") && periodWindow(c))
        .map(c => ({ c, win: periodWindow(c)! }));

      // Loads everything the COGS % preview needs besides count values. The
      // three groups (orders+sales, transfers, order assignments) are
      // independent, so they run side by side. Same queries, same rules as before.
      async function loadPeriodEnrichInputs(completedWithWindow: { c: any; win: { start: string; end: string } }[]) {
          const earliestStart = completedWithWindow.reduce(
            (min, x) => (x.win.start < min ? x.win.start : min),
            completedWithWindow[0].win.start,
          );
          const latestEnd = completedWithWindow.reduce(
            (max, x) => (x.win.end > max ? x.win.end : max),
            completedWithWindow[0].win.end,
          );

          // Sales can run past the period end (sales_end_override, late/flex
          // counts) or start before it (sales_start_override). Widen the sales
          // fetch so the list pill sees the same days as PeriodDetailPanel.
          let salesFetchStart = earliestStart;
          let salesFetchEnd = latestEnd;
          for (const { c } of completedWithWindow) {
            const so = (c as any).sales_start_override as string | null;
            const eo = (c as any).sales_end_override as string | null;
            if (so && so < salesFetchStart) salesFetchStart = so;
            if (eo && eo > salesFetchEnd) salesFetchEnd = eo;
            if (c.counted_at) {
              const cd = formatInTimeZone(new Date(c.counted_at), timezone, "yyyy-MM-dd");
              if (cd > salesFetchEnd) salesFetchEnd = cd;
            }
          }


        const ordersAndSales = (async () => {
          return await Promise.all([
            supabase.from("pfg_orders").select("delivery_date,total_amount").eq("location_id", locationId).gte("delivery_date", earliestStart).lte("delivery_date", latestEnd),
            supabase.from("pa_orders").select("delivery_date,total_amount").eq("location_id", locationId).gte("delivery_date", earliestStart).lte("delivery_date", latestEnd),
            supabase.from("vendor_invoices").select("delivery_date,total_amount").eq("location_id", locationId).gte("delivery_date", earliestStart).lte("delivery_date", latestEnd),
            supabase.from("sales_cache").select("sale_date,net_sales").eq("location_id", locationId).gte("sale_date", salesFetchStart).lte("sale_date", salesFetchEnd),
          ]);


        })();

        const transfersP = (async () => {
          let periodTransfers: Transfer[] = [];
          {
            const { data: tData } = await supabase
              .from("inventory_transfers")
              .select("*, inventory_transfer_items (*)")
              .or(`from_location_id.eq.${locationId},to_location_id.eq.${locationId}`)
              .eq("status", "received")
              .gte("transfer_date", earliestStart)
              .lte("transfer_date", latestEnd);
            const tRows = (tData as any[]) || [];
            const tItemIds = [...new Set(tRows.flatMap(t => (t.inventory_transfer_items || []).map((i: any) => i.item_id)))];
            const packMap = new Map<string, number | null>();
            if (tItemIds.length > 0) {
              const { data: packRows } = await supabase
                .from("inventory_items")
                .select("id, pack_quantity")
                .in("id", tItemIds);
              for (const r of ((packRows as any[]) || [])) packMap.set(r.id, r.pack_quantity);
            }
            periodTransfers = tRows.map(t => ({
              ...t,
              inventory_transfer_items: (t.inventory_transfer_items || []).map((ti: any) => ({
                ...ti,
                pack_quantity: packMap.get(ti.item_id) ?? null,
              })),
            }));
          }

          return periodTransfers;
        })();

        const assignmentsP = (async () => {
          const [assignAllRes, exclRes, weeklyCountsRes] = await Promise.all([
            supabase
              .from("inventory_order_assignments" as any)
              .select("count_id, source_type, source_row_id, period_type")
              .eq("location_id", locationId),
            supabase
              .from("inventory_order_exclusions" as any)
              .select("count_id, source_type, source_row_id, period_type")
              .eq("location_id", locationId),
            supabase
              .from("inventory_counts")
              .select("id, period_end_date")
              .eq("location_id", locationId)
              .eq("is_sandbox", false)
              .eq("period_type", "weekly"),
          ]);
          const assignAll = (assignAllRes.data as any[]) || [];
          const exclAll = (exclRes.data as any[]) || [];
          const weeklyCounts = (weeklyCountsRes.data as any[]) || [];

          // key -> count_id, per period_type (same-type lock map)
          const lockByType: Record<string, Map<string, string>> = {};
          const directByCount: Record<string, Set<string>> = {};
          for (const a of assignAll) {
            const k = `${a.source_type}_${a.source_row_id}`;
            (lockByType[a.period_type] ||= new Map()).set(k, a.count_id);
            (directByCount[a.count_id] ||= new Set()).add(k);
          }
          const exclByCountType: Record<string, Set<string>> = {};
          for (const e of exclAll) {
            (exclByCountType[`${e.count_id}|${e.period_type}`] ||= new Set()).add(`${e.source_type}_${e.source_row_id}`);
          }

          const assignedByCount: Record<string, Set<string>> = {};
          const idsByType: Record<string, Set<string>> = { pfg: new Set(), pa: new Set(), invoice: new Set() };
          for (const { c, win } of completedWithWindow) {
            const pt = c.period_type as string;
            const set = new Set<string>();
            const lockMap = lockByType[pt] || new Map();
            for (const [k, cid] of lockMap) if (cid === c.id) set.add(k);
            if (pt === "monthly" || pt === "yearly") {
              const excl = exclByCountType[`${c.id}|${pt}`] || new Set();
              for (const w of weeklyCounts) {
                if (!w.period_end_date || w.period_end_date < win.start || w.period_end_date > win.end) continue;
                for (const k of directByCount[w.id] || []) {
                  const lockedTo = lockMap.get(k);
                  if (excl.has(k) || (lockedTo && lockedTo !== c.id)) continue;
                  set.add(k);
                }
              }
            }
            assignedByCount[c.id] = set;
            for (const k of set) {
              const i = k.indexOf("_");
              idsByType[k.slice(0, i)]?.add(k.slice(i + 1));
            }
          }

          const amountByKey: Record<string, number> = {};
          if (Object.values(idsByType).some(s => s.size > 0)) {
            const byIds = async (table: string, type: string) => {
              const ids = [...idsByType[type]];
              if (ids.length === 0) return;
              const { data } = await supabase.from(table as any).select("id,total_amount").in("id", ids);
              for (const row of ((data as any[]) || [])) {
                amountByKey[`${type}_${row.id}`] = Number(row.total_amount) || 0;
              }
            };
            await Promise.all([
              byIds("pfg_orders", "pfg"),
              byIds("pa_orders", "pa"),
              byIds("vendor_invoices", "invoice"),
            ]);
          }


          return { assignedByCount, amountByKey };
        })();

        const [[pfgRes, paRes, invRes, salesRes], periodTransfers, { assignedByCount, amountByKey }] =
          await Promise.all([ordersAndSales, transfersP, assignmentsP]);

        const allOrders: { delivery_date: string | null; total_amount: number | null }[] = [
          ...((pfgRes.data as any[]) || []),
          ...((paRes.data as any[]) || []),
          ...((invRes.data as any[]) || []),
        ];
        const salesRows = (salesRes.data as any[]) || [];
        return { salesRows, periodTransfers, assignedByCount, amountByKey, allOrders };
      }

      const enrichFetchPromise = completedWithWindow.length > 0
        ? loadPeriodEnrichInputs(completedWithWindow)
        : Promise.resolve(null);
      // Avoid an unhandled rejection if the count-line chain fails first.
      enrichFetchPromise.catch(() => {});

      // Count lines: one request per count, all at once (each count is a few
      // hundred lines). Paged per count to stay under the 1000-row cap.
      const PAGE_SIZE = 1000;
      const fetchCountLines = async (countId: string) => {
        const rows: any[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data: page, error: pageErr } = await supabase
            .from("inventory_count_items")
            .select("id, count_id, item_id, quantity, cost_at_count, pack_quantity_at_count, inner_pack_quantity_at_count, entered_cases, entered_units, entered_inner_packs")
            .eq("count_id", countId)
            .order("id")
            .range(from, from + PAGE_SIZE - 1);
          if (pageErr) throw pageErr;
          if (!page || page.length === 0) break;
          rows.push(...page);
          if (page.length < PAGE_SIZE) break;
        }
        return rows;
      };
      const countItems: any[] = (await Promise.all(countIds.map(fetchCountLines))).flat();

      // Get unique item IDs for cost lookup (include inner_pack_quantity + is_recipe)
      const itemIds = [...new Set((countItems || []).map(ci => ci.item_id))];
      const itemMap = new Map<string, any>();
      const recipeIds = new Set<string>();
      if (itemIds.length > 0) {
        const { data: items } = await supabase
          .from("inventory_items")
          .select("id, cost_per_unit, pack_quantity, pack_quantity_override, inner_pack_quantity, brand_item_id, is_recipe, unit, recipe_yield_qty, recipe_yield_unit")
          .in("id", itemIds);
        for (const i of (items || [])) {
          if (i.is_recipe) recipeIds.add(i.id);
          itemMap.set(i.id, i);
        }
      }

      // Live recipe costs are ONLY used for in-progress counts (completed counts
      // read their cost_at_count snapshot), so skip that whole load otherwise.
      const inProgressIds = new Set(
        (data || []).filter((c: any) => c.status === "in_progress").map((c: any) => c.id),
      );
      const needsLiveRecipeCosts = !!locationId && (countItems || []).some(
        (ci: any) => inProgressIds.has(ci.count_id) && recipeIds.has(ci.item_id),
      );

      const { calculateCountItemValue } = await import("@/utils/countItemValue");
      const { fetchLegsValuationContext, makeGetItemValueWithLegs } = await import("@/hooks/useLegsValuation");
      void calculateCountItemValue;

      // Leg context shared with Review / Session / Export — one fetch covers
      // every count in the summary. When legs are off at this location the
      // helper returns empty maps and getItemValueWithLegs cleanly falls
      // through to the canonical parent-row path (no regression).
      const [recipeCostMap, legsCtx] = await Promise.all([
        needsLiveRecipeCosts
          ? import("@/utils/recipeCostCalculation")
              .then(({ fetchRecipeCosts }) => fetchRecipeCosts(locationId!))
              .catch((e) => {
                // Keep the count list visible; recipe lines just show without a price.
                console.warn("[Inventory] recipe prices unavailable", e);
                return null as Map<string, number> | null;
              })
          : Promise.resolve(null as Map<string, number> | null),
        fetchLegsValuationContext({ locationId: locationId!, countIds }),
      ]);
      const getItemValueWithLegs = makeGetItemValueWithLegs(legsCtx);

      // Aggregate stats per count using the canonical valuation calculator so
      // inner-pack items value identically to PeriodDetailPanel / COGSReport,
      // and multi-config items value identically to the Review screen.
      const statsMap: Record<string, { totalItems: number; countedItems: number; totalCost: number }> = {};
      // Status-by-count map so the recipe live-cost override only fires for
      // in_progress counts; completed counts honor cost_at_count snapshots.
      const statusByCount = new Map<string, string>(
        (data || []).map((c: any) => [c.id, c.status]),
      );
      for (const ci of (countItems || [])) {
        if (!statsMap[ci.count_id]) statsMap[ci.count_id] = { totalItems: 0, countedItems: 0, totalCost: 0 };
        statsMap[ci.count_id].totalItems++;
        if (ci.quantity > 0) {
          statsMap[ci.count_id].countedItems++;
          const item = itemMap.get(ci.item_id);
          // Mirror PeriodDetailPanel exactly: snapshot-honoring + brand conversion.
          // Without the conversion arg, items with a brand_item_id whose
          // canonical_qty_per_inner differs from the local pack chain value
          // differently, drifting the rail vs the COGS card (was ~$302 on
          // Palm Desert May 2026). See PeriodDetailPanel.tsx:435 / :450.
          const conversion = item?.brand_item_id
            ? conversionMap.get(item.brand_item_id) ?? null
            : null;
          // Recipe live-cost fallback — mirrors InventoryCountView.tsx:263.
          // Only override when: count is in_progress AND item is a recipe AND
          // cost_per_unit is null/0. Completed counts read cost_at_count.
          const isInProgress = statusByCount.get(ci.count_id) === 'in_progress';
          const isRecipe = item?.is_recipe === true;
          const needsLive = isRecipe && (item?.cost_per_unit == null || item?.cost_per_unit === 0);
          const liveCpu = (isInProgress && needsLive) ? recipeCostMap?.get(ci.item_id) : undefined;
          const itemForValue = liveCpu != null ? { ...item, cost_per_unit: liveCpu } : item;
          statsMap[ci.count_id].totalCost += getItemValueWithLegs(
            ci as any,
            itemForValue,
            conversion,
            { forceLiveData: false },
          );
        }
      }

      // ─── Enrich with purchasesTotal + cogsPct for list-row preview ──────
      // Glanceable preview — the expanded PeriodDetailPanel still owns the
      // authoritative value. Inputs were loaded in parallel above.
      const enrichMap: Record<string, { purchasesTotal: number; cogsPct: number | null }> = {};

      if (completedWithWindow.length > 0) {
        const { salesRows, periodTransfers, assignedByCount, amountByKey, allOrders } = (await enrichFetchPromise)!;

        // Previous completed count's totalCost = this count's beginning.
        // Prefer same period_type chain (weekly→weekly, monthly→monthly), but
        // fall back to "most recent completed count of ANY type before this
        // period's start" when no same-type prior exists. This handles the
        // edge case where the only prior count is a different cadence — e.g.
        // a location's first weekly after a month-end that doubled as the
        // week-end (May 31 = Sat & month close). Without the fallback,
        // beginValue=0 produces a nonsense negative COGS% in the list pill
        // even though the expanded PeriodDetailPanel resolves it correctly.
        const sortedByType = (type: string) =>
          completedWithWindow
            .filter(x => x.c.period_type === type && x.c.status === "completed")
            .sort((a, b) => (a.win.end > b.win.end ? 1 : -1));
        const prevEndingMap: Record<string, number> = {};
        for (const type of ["weekly", "monthly", "yearly"]) {
          const chain = sortedByType(type);
          for (let i = 1; i < chain.length; i++) {
            const prev = chain[i - 1];
            const cur = chain[i];
            prevEndingMap[cur.c.id] = statsMap[prev.c.id]?.totalCost ?? 0;
          }
        }

        // Cross-type fallback: any completed count strictly before this
        // period's start, most recent by period_end.
        const allCompleted = completedWithWindow
          .filter(x => x.c.status === "completed")
          .sort((a, b) => (a.win.end > b.win.end ? 1 : -1));

        // Morning-count rule: a count taken before the store opens (before 10 AM
        // local) reflects the shelves at END OF THE PRIOR DAY — so that day's
        // sales must NOT be in the denominator. Sales end = day before the count.
        const salesEndFor = (c: any, win: { start: string; end: string }): string => {
          if (c.sales_end_override) return c.sales_end_override;
          if (!c.counted_at) return win.end;
          const d = new Date(c.counted_at);
          const localDate = formatInTimeZone(d, timezone, "yyyy-MM-dd");
          const localHour = parseInt(formatInTimeZone(d, timezone, "HH"), 10);
          const boundary = localHour < 10
            ? format(subDays(new Date(localDate + "T12:00:00"), 1), "yyyy-MM-dd")
            : localDate;
          // Late/flex counts extend the window; normal counts can only pull it in.
          return c.is_late_close ? boundary : (boundary < win.end ? boundary : win.end);
        };

        for (const { c, win } of completedWithWindow) {
          const assigned = assignedByCount[c.id];
          const purchasesTotal = assigned
            ? [...assigned].reduce((s, k) => s + (amountByKey[k] || 0), 0)
            : 0;
          void allOrders;

          const salesEnd = salesEndFor(c, win);
          const netSales = salesRows.reduce((s, r) => {
            if (!r.sale_date) return s;
            const salesStart = (c as any).sales_start_override || win.start;
            if (r.sale_date < salesStart || r.sale_date > salesEnd) return s;
            return s + (Number(r.net_sales) || 0);
          }, 0);

          let beginValue = prevEndingMap[c.id];
          if (beginValue === undefined) {
            // No same-type prior — find most recent completed of any type
            // whose period_end is strictly before this window's start.
            let fallback: typeof allCompleted[number] | null = null;
            for (const x of allCompleted) {
              if (x.c.id === c.id) continue;
              if (x.win.end < win.start) fallback = x; // sorted asc, keep latest match
            }
            beginValue = fallback ? (statsMap[fallback.c.id]?.totalCost ?? 0) : 0;
          }
          const ending = statsMap[c.id]?.totalCost ?? 0;
          const { transfersIn, transfersOut } = getTransferTotalsForPeriod(
            periodTransfers,
            locationId!,
            win.start,
            win.end,
          );
          const cogsTotal = beginValue + purchasesTotal + transfersIn - transfersOut - ending;
          const cogsPct = netSales > 0 ? (cogsTotal / netSales) * 100 : null;
          enrichMap[c.id] = { purchasesTotal, cogsPct };
        }
      }

      // Ensure all counts have stats even if no count items yet
      const result = data.map(c => ({
        ...c,
        _stats: {
          ...(statsMap[c.id] || { totalItems: 0, countedItems: 0, totalCost: 0 }),
          purchasesTotal: enrichMap[c.id]?.purchasesTotal ?? null,
          cogsPct: enrichMap[c.id]?.cogsPct ?? null,
        },
      }));
      writePersisted(countsCacheKey, result);
      return result;
    },
    // Wait for the store's brand + conversions so the numbers are computed
    // ONCE with the full conversion map (it used to run twice).
    enabled: !!locationId && !brandPending && !conversionsLoading,
  });

  // Start new count mutation — resumes existing in-progress count for the same period if one exists
  const startCountMutation = useMutation({
    mutationFn: async ({ periodType, periodEndDate, isLateClose, lateCloseNotes }: { periodType: string | null; periodEndDate: string | null; isLateClose?: boolean; lateCloseNotes?: string }) => {
      // Check for existing in-progress count with the same period
      let query = supabase
        .from("inventory_counts")
        .select("*")
        .eq("location_id", locationId)
        .eq("is_sandbox", false)
        .eq("status", "in_progress");

      if (periodType && periodEndDate) {
        query = query.eq("period_type", periodType).eq("period_end_date", periodEndDate);
      } else {
        const todayDate = getTodayInTimezone(timezone);
        query = query.is("period_type", null).eq("count_date", todayDate);
      }

      const { data: existing } = await query.order("started_at", { ascending: false }).limit(1).maybeSingle();

      if (existing) {
        // Resume the existing session instead of creating a duplicate
        return existing;
      }

      const { data, error } = await supabase
        .from("inventory_counts")
        .insert({
          location_id: locationId,
          counted_by: user?.id,
          count_date: getTodayInTimezone(timezone),
          period_type: periodType,
          period_end_date: periodEndDate,
          is_late_close: isLateClose || false,
          late_close_notes: lateCloseNotes || null,
        } as any)
        .select()
        .single();
      
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      setShowStartDialog(false);
      queryClient.invalidateQueries({ queryKey: ["inventory-counts", locationId] });
      queryClient.invalidateQueries({ queryKey: ["inventory-in-progress", locationId] });
      queryClient.invalidateQueries({ queryKey: ["inventory-existing-periods", locationId] });
      toast.success("Count session started");
      // Navigate to the count page
      navigate(`/inventory/${locationId}/count/${data.id}`);
    },
    onError: () => {
      toast.error("Failed to start count");
    }
  });

  // Delete count mutation
  const deleteCountMutation = useMutation({
    mutationFn: async (countId: string) => {
      // First get all count item IDs for this count
      const { data: countItems } = await supabase
        .from("inventory_count_items")
        .select("id")
        .eq("count_id", countId);
      
      const itemIds = countItems?.map(i => i.id) || [];
      
      // Delete edits referencing those count items
      if (itemIds.length > 0) {
        const { error: editsError } = await supabase
          .from("inventory_count_edits")
          .delete()
          .in("count_item_id", itemIds);
        
        if (editsError) throw editsError;
      }
      
      // Delete count items
      const { error: itemsError } = await supabase
        .from("inventory_count_items")
        .delete()
        .eq("count_id", countId);
      
      if (itemsError) throw itemsError;
      
      // Delete the count itself
      const { error: countError } = await supabase
        .from("inventory_counts")
        .delete()
        .eq("id", countId);
      
      if (countError) throw countError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-counts", locationId] });
      queryClient.invalidateQueries({ queryKey: ["inventory-in-progress", locationId] });
      queryClient.invalidateQueries({ queryKey: ["inventory-existing-periods", locationId] });
      toast.success("Inventory count deleted");
      setDeleteDialogOpen(false);
      setCountToDelete(null);
    },
    onError: () => {
      toast.error("Failed to delete count");
    }
  });

  const handleStartCount = () => {
    setShowStartDialog(true);
  };

  const handleConfirmStart = (periodType: string | null, periodEndDate: string | null, isLateClose?: boolean, lateCloseNotes?: string) => {
    startCountMutation.mutate({ periodType, periodEndDate, isLateClose, lateCloseNotes });
  };

  const handleDeleteClick = (count: any) => {
    const periodLabel = formatPeriodLabel(count);
    setCountToDelete({ id: count.id, period: periodLabel });
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (countToDelete) {
      deleteCountMutation.mutate(countToDelete.id);
    }
  };




  // While permissions are still loading (or transiently errored on a flaky
  // preview network), do NOT redirect — otherwise the page bounces to
  // /dashboard every render before isAdmin/hasPermission resolve, which
  // makes Sandbox unreachable on slow connections.
  if (permissionsLoading) {
    return null;
  }
  if (!canAccessInventory) {
    navigate('/dashboard', { replace: true });
    return null;
  }

  // Gate: inventory not enabled for this location
  if (location && (location as any).inventory_enabled === false) {
    return (
      <Layout>
        <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
          <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>
          <div className="rounded-lg border bg-muted/40 p-8 text-center space-y-3">
            <Package className="h-10 w-10 mx-auto text-muted-foreground" />
            <h2 className="text-lg font-semibold">Inventory not enabled</h2>
            <p className="text-sm text-muted-foreground">
              {location?.name ?? "This location"} hasn't been onboarded to inventory yet.
              Contact your admin to enable inventory for this store.
            </p>
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-4">
        {/* Page header */}
        <PageTitle
          color="green"
          subtitle={
            <>
              {location?.name || "Loading..."}
              {location?.store_number && <> · #{location.store_number}</>}
            </>
          }
          action={
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button
              variant="outline"
              size="icon"
              className="rounded-xl relative"
              onClick={() => setShowTransferDialog(true)}
              title="Transfer"
            >
              <ArrowRightLeft className="h-5 w-5" />
              {pendingIncoming.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] flex items-center justify-center font-bold">
                  {pendingIncoming.length}
                </span>
              )}
            </Button>
            {!isLite && (
              <Button
                size="icon"
                className="rounded-xl"
                onClick={handleStartCount}
                title="New count"
              >
                <Plus className="h-5 w-5" />
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              className="rounded-xl"
              onClick={() => setShowSettings(true)}
            >
              <Settings className="h-5 w-5" />
            </Button>
          </div>
          }
        >Inventory</PageTitle>


        <TransferDialog open={showTransferDialog} onClose={() => setShowTransferDialog(false)} locationId={locationId!} />

        <SandboxPostDeployBanner />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className={`grid w-full ${isLite ? "grid-cols-4" : "grid-cols-3"}`}>
            <TabsTrigger value="count" className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              <span>Count</span>
            </TabsTrigger>
            <TabsTrigger value="items" className="flex items-center gap-2">
              <Package className="h-4 w-4" />
              <span>Items</span>
            </TabsTrigger>
            {isLite ? (
              <>
                <TabsTrigger value="invoices" className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  <span>Invoices</span>
                </TabsTrigger>
                <TabsTrigger value="genius" className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  <span>Genius</span>
                </TabsTrigger>
              </>
            ) : (
              <TabsTrigger value="pricing" className="flex items-center gap-2">
                <DollarSign className="h-4 w-4" />
                <span>Genius</span>
              </TabsTrigger>
            )}
          </TabsList>


          <TabsContent value="count" className="mt-4 space-y-4">
            {isLite ? (
              <LiteCountTab locationId={locationId!} timezone={timezone} locationName={location?.name} />
            ) : (
              <>
                <SandboxCountsPanel locationId={locationId!} />
                <InventoryCountTab
                  locationId={locationId!}
                  inProgressCount={inProgressCount}
                  recentCounts={recentCounts}
                  refreshing={countsRefreshing}
                  lastUpdatedAt={countsUpdatedAt || undefined}
                  visibleCount={countsShown}
                  onLoadMore={() => setCountsShown(n => n + 4)}
                  onStartCount={handleStartCount}
                  onDeleteCount={handleDeleteClick}
                  onCreateCountForPeriod={(periodType, periodEndDate) => {
                    setPreselectedPeriod({ type: periodType, endDate: periodEndDate });
                    setShowStartDialog(true);
                  }}
                  onStartDailyCount={() => setShowDailyCount(true)}
                />
              </>
            )}
          </TabsContent>



          <TabsContent value="items" className="mt-4 space-y-4">
            {isLite ? (
              <LiteInventoryItemsList locationId={locationId!} />
            ) : (
              <InventoryItemsManager locationId={locationId!} mode="items" />
            )}
          </TabsContent>

          {isLite ? (
            <>
              <TabsContent value="invoices" className="mt-4 space-y-4">
                <LiteInvoicesList locationId={locationId!} />
              </TabsContent>
              <TabsContent value="genius" className="mt-4 space-y-4">
                <GeniusOrderCoachPanel locationId={locationId!} timezone={timezone} />
              </TabsContent>
            </>
          ) : (
            <TabsContent value="pricing" className="mt-4 space-y-4">
              <MenuPricingCard locationId={locationId!} />
              <RecipeGeniusCard locationId={locationId!} />
            </TabsContent>
          )}

        </Tabs>

      </div>

      {/* Settings Slide-over */}
      <Sheet open={showSettings} onOpenChange={setShowSettings}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 overflow-y-auto">
          <div className="sticky top-0 z-10 bg-background border-b border-border px-4 py-3 flex items-center gap-3">
            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setShowSettings(false)}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h2 className="text-lg font-semibold">Settings</h2>
          </div>
          <div className="p-4 space-y-4">
            {isLite ? (
              <>
                <InventoryScheduleSettings locationId={locationId!} />
                <LiteVendorOrderDaysManager locationId={locationId!} />
                <LiteStorageLocationsManager locationId={locationId!} />
              </>
            ) : (
              <InventoryItemsManager locationId={locationId!} mode="setup" />
            )}
          </div>
        </SheetContent>
      </Sheet>

      {showStartDialog && (
        <Suspense fallback={null}>
          <StartCountDialog
            open={showStartDialog}
            onOpenChange={(open) => {
              setShowStartDialog(open);
              if (!open) setPreselectedPeriod(null);
            }}
            locationId={locationId!}
            onStartCount={handleConfirmStart}
            onStartDailyCount={() => setShowDailyCount(true)}
            isPending={startCountMutation.isPending}
            preselectedPeriodType={preselectedPeriod?.type}
            preselectedPeriodEndDate={preselectedPeriod?.endDate}
          />
        </Suspense>
      )}

      <DeleteCountDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={handleConfirmDelete}
        isDeleting={deleteCountMutation.isPending}
        countPeriod={countToDelete?.period || ""}
      />





      <Sheet open={showDailyCount} onOpenChange={setShowDailyCount}>
        <SheetContent side="bottom" className="max-h-[85vh] rounded-t-2xl pb-safe overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Daily Count</SheetTitle>
          </SheetHeader>
          <div className="pt-2">
            <DailySpotCount locationId={locationId!} />
          </div>
        </SheetContent>
      </Sheet>
    </Layout>
  );
};

export default Inventory;