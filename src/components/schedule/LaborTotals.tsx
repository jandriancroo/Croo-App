import { useWeekLaborCost } from '@/hooks/useWeekLaborCost';
import { dayPay } from '@/utils/laborCost';
import { formatLaborPercent, NO_LABOR_PERCENT } from '@/lib/storeClosures';
import { useMemo, useEffect, useState } from 'react';
import { format, addDays } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useUserRole } from '@/hooks/useUserRole';
import { useTeamSalesVisibility } from '@/hooks/useTeamSalesVisibility';
import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { Loader2, RotateCcw, CheckCircle2, Radio, Sparkles, ChevronDown, ChevronUp, BarChart3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getCachedSalesData, setCachedSalesData } from '@/utils/salesCache';
import { resolveProjection } from '@/hooks/useResolvedProjection';
import { canEditDailyGoal } from '@/lib/goalResolver';
import { ProjectionTag } from '@/components/ui/projection-tag';
import { refreshLiveSalesForToday } from '@/lib/pos/liveSales';
import { fetchStoreLabor } from '@/hooks/useStoreLabor';
import { SalesProjectionDialog } from '@/components/schedule/SalesProjectionDialog';
import { LaborGoalPopover } from '@/components/schedule/LaborGoalPopover';
import { InsightField } from '@/components/schedule/InsightField';
import { useLaborGoals, laborGoalTone, dowFromDate } from '@/hooks/useLaborGoals';
import { ensureFutureWeekLiving } from '@/lib/ensureFutureWeekLiving';
import {
  dayPhase,
  resolveInsightSales,
  resolveInsightLabor,
  insightLaborPercent,
  insightSalesPerLaborHour,
} from '@/lib/scheduleDayInsights';
import { DateTime } from 'luxon';

const toneClass = (t: 'good' | 'warn' | 'bad' | 'neutral') => (t === 'neutral' ? 'text-slate-100' : t === 'good' ? 'text-green-400' : t === 'warn' ? 'text-yellow-400' : 'text-red-400');

// Get current date in the given timezone (YYYY-MM-DD format)
function getTodayInTZ(timezone: string): string {
  return DateTime.now().setZone(timezone || 'America/Los_Angeles').toFormat('yyyy-MM-dd');
}
interface Profile {
  id: string;
  full_name: string;
  hourly_wage?: number;
}
interface ScheduledShift {
  id: string;
  user_id: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  shift_date: string;
  is_time_off?: boolean | null;
  is_phantom?: boolean | null;
}
interface LaborTotalsProps {
  shifts: ScheduledShift[];
  profiles: Profile[];
  currentWeekStart: Date;
  scheduleId?: string | null;
  isEditable?: boolean;
}

export function LaborTotals({
  shifts,
  profiles,
  currentWeekStart,
  scheduleId,
  isEditable = false
}: LaborTotalsProps) {
  const { canViewAllWages: canSeeWages, wageMode, role } = useUserRole();
  // Totals only: real wages for managers+, store blended rate for Scheduling Managers.
  const canViewAllWages = canSeeWages || wageMode === 'blended';
  const { canSeeSales } = useTeamSalesVisibility();
  const { currentLocation } = useAppLocation();
  const { timezone } = useLocationTimezone();
  const laborGoals = useLaborGoals();
  const getTodayPST = () => getTodayInTZ(timezone);
  const weekDays = Array.from({
    length: 7
  }, (_, i) => addDays(currentWeekStart, i));
  const [projectedSales, setProjectedSales] = useState<Record<number, number>>({});
  const [salesSource, setSalesSource] = useState<Record<number, 'manual' | 'historical' | 'ai' | 'override' | 'living' | 'planning' | 'none'>>({});
  const [todayGoal, setTodayGoal] = useState<{ date: string; value: number | null; source: typeof salesSource[number] | undefined } | null>(null);
  const [isLoadingSales, setIsLoadingSales] = useState(false);
  const [isLoadingQuSales, setIsLoadingQuSales] = useState(false);
  const [actualLabor, setActualLabor] = useState<Record<string, { hours: number; cost: number }>>({});
  const [projectionDialogDay, setProjectionDialogDay] = useState<number | null>(null);


  // The ONE scheduled pay read (wages on shift date + store rules -> weekLaborCost)
  const weekDateStrs = useMemo(() => weekDays.map((d) => format(d, 'yyyy-MM-dd')), [currentWeekStart]); // eslint-disable-line react-hooks/exhaustive-deps
  const { pay: weekPay } = useWeekLaborCost(shifts, profiles, currentLocation?.id, weekDateStrs, { wageMode }); // ladder: real totals, never per person

  // Memoize the week dates string to prevent unnecessary re-fetches
  const weekDatesKey = useMemo(() => 
    weekDays.map(d => format(d, 'yyyy-MM-dd')).join(','), 
    [currentWeekStart]
  );

  // Sales row:
  // - Past days: actual net_sales from sales_cache
  // - Today AND future days: the daily goal / projection (override > living > planning).
  //   Today's partial live sales (e.g. $22 at 11 AM) are NOT a goal and never replace it,
  //   otherwise full-day labor % blows up (4,290%).
  // A week switch cancels the previous week's in-flight load so a slow old response can
  // never paint over the new week's columns.
  useEffect(() => {
    let cancelled = false;
    const fetchQuSalesData = async () => {
      if (!currentLocation?.id || isLoadingSales) return;
      
      const todayPST = getTodayPST();
      
      setIsLoadingQuSales(true);
      // Drop the previous week's numbers so they can never show under the new week's dates.
      setProjectedSales({});
      setSalesSource({});
      try {
        // Collect past and future dates to batch-fetch from sales_cache
        const pastDates: string[] = [];
        const futureDates: string[] = [];
        const pastDayIndexMap: Record<string, number> = {};
        const futureDayIndexMap: Record<string, number> = {};
        let todayIndex: number | null = null;
        
        weekDays.forEach((day, dayIndex) => {
          const dateStr = format(day, 'yyyy-MM-dd');
          const isPast = dateStr < todayPST;
          const isTodayDate = dateStr === todayPST;
          
          if (isPast) {
            pastDates.push(dateStr);
            pastDayIndexMap[dateStr] = dayIndex;
          } else if (isTodayDate) {
            todayIndex = dayIndex;
          } else {
            futureDates.push(dateStr);
            futureDayIndexMap[dateStr] = dayIndex;
          }
        });
        
        // PHASE 1: Batch fetch from sales_cache (FAST - ~200ms)
        // Fetch both past actuals and future projections in parallel
        const [pastResponse, futureResponse, todayCacheInitial] = await Promise.all([
          pastDates.length > 0 
            ? supabase.from('sales_cache').select('sale_date, net_sales').eq('location_id', currentLocation.id).in('sale_date', pastDates)
            : Promise.resolve({ data: null }),
          futureDates.length > 0
            ? supabase.from('sales_cache').select('sale_date, initial_projection, living_projection, override_projection').eq('location_id', currentLocation.id).in('sale_date', futureDates)
            : Promise.resolve({ data: null }),
          // Also try to get today's cached data for instant display
          todayIndex !== null
            ? supabase.from('sales_cache').select('sale_date, net_sales, initial_projection, living_projection, override_projection').eq('location_id', currentLocation.id).eq('sale_date', todayPST).maybeSingle()
            : Promise.resolve({ data: null })
        ]);
        
        if (cancelled) return;

        // Any future day still missing a projection is filled by the shared,
        // POS-neutral projection service (works for every brand and POS).
        let futureRows = futureResponse.data;
        let todayCacheResponse: typeof todayCacheInitial = todayCacheInitial;
        // Safety net: today counts too (current week), never past days.
        const ensureDates = todayIndex !== null ? [todayPST, ...futureDates] : futureDates;
        const ensureRows = () => [
          ...(futureRows ?? []),
          ...(todayIndex !== null && todayCacheResponse.data ? [todayCacheResponse.data] : []),
        ];
        const missingProjection = ensureDates.filter(dateStr => {
          const row = ensureRows().find(r => r.sale_date === dateStr);
          if (!row) return true;
          return !resolveProjection({
            initial_projection: row.initial_projection,
            living_projection: row.living_projection,
            override_projection: row.override_projection,
          }).value;
        });
        
        if (missingProjection.length > 0) {
          try {
            await ensureFutureWeekLiving(currentLocation.id, format(weekDays[0], 'yyyy-MM-dd'), todayPST, ensureRows());
            {
              const { data: refreshed } = await supabase
                .from('sales_cache')
                .select('sale_date, initial_projection, living_projection, override_projection')
                .eq('location_id', currentLocation.id)
                .in('sale_date', futureDates);
              if (refreshed) futureRows = refreshed;
            }
              if (todayIndex !== null) {
                const { data: refreshedToday } = await supabase
                  .from('sales_cache')
                  .select('sale_date, net_sales, initial_projection, living_projection, override_projection')
                  .eq('location_id', currentLocation.id)
                  .eq('sale_date', todayPST)
                  .maybeSingle();
                if (refreshedToday) todayCacheResponse = { ...todayCacheResponse, data: refreshedToday };
              }
          } catch (seedErr) {
            console.warn('[LaborTotals] shared week projection seed failed:', seedErr);
          }
          if (cancelled) return;
        }
        
        // Process cached data immediately
        const newSales: Record<number, number> = Object.fromEntries(weekDays.map((_, i) => [i, 0]));
        const newSources: Record<number, 'manual' | 'historical' | 'ai' | 'override' | 'living' | 'planning' | 'none'> = Object.fromEntries(weekDays.map((_, i) => [i, 'none']));
        
        // Past days from net_sales (shared rule: src/lib/scheduleDayInsights.ts)
        if (pastResponse.data) {
          pastResponse.data.forEach(row => {
            const picked = resolveInsightSales('completed', row);
            if (picked.value > 0) {
              const dayIndex = pastDayIndexMap[row.sale_date];
              if (dayIndex !== undefined) {
                newSales[dayIndex] = picked.value;
                newSources[dayIndex] = 'historical';
              }
            }
          });
        }
        
        // Future days from projections
        if (futureRows) {
          futureRows.forEach(row => {
            const picked = resolveInsightSales('future', row);
            if (picked.source !== 'none') {
              const dayIndex = futureDayIndexMap[row.sale_date];
              if (dayIndex !== undefined) {
                newSales[dayIndex] = picked.value;
                newSources[dayIndex] = picked.source as 'override' | 'living' | 'planning' | 'none';
              }
            }
          });
        }
        
        // Today: the daily goal / projection, never partial live sales.
        if (todayIndex !== null) {
          const row = todayCacheResponse.data;
          const picked = resolveInsightSales('today', row);
          const goal = picked.goal!;
          setTodayGoal({ date: todayPST, value: goal.value, source: goal.source });
          if (picked.source !== 'none') {
            newSales[todayIndex] = picked.value;
            newSources[todayIndex] = picked.source as 'override' | 'living' | 'planning';
          }
        }
        
        setProjectedSales(newSales);
        setSalesSource(newSources);
        setIsLoadingQuSales(false);
        
      } catch (error) {
        console.error('Error fetching sales data:', error);
        if (!cancelled) setIsLoadingQuSales(false);
      }
    };
    
    fetchQuSalesData();
    return () => {
      cancelled = true;
    };
  }, [currentLocation?.id, isLoadingSales, weekDatesKey]);

  // Fetch actual labor data from labor_cache for past days
  useEffect(() => {
    const fetchActualLabor = async () => {
      if (!currentLocation?.id) return;
      
      const todayPST = getTodayPST();
      const pastDates = weekDays
        .map(d => format(d, 'yyyy-MM-dd'))
        .filter(dateStr => dateStr < todayPST);
      
      if (pastDates.length === 0) {
        setActualLabor({});
        return;
      }
      
      // Actual labor = server number (get_store_labor), same as every screen.
      const sorted = [...pastDates].sort();
      const { data, error } = await fetchStoreLabor([currentLocation.id], sorted[0], sorted[sorted.length - 1]);
      if (error) {
        console.error('Error fetching actual labor:', error);
        return;
      }
      const laborMap: Record<string, { hours: number; cost: number }> = {};
      data?.forEach(row => {
        if (pastDates.includes(row.labor_date)) {
          laborMap[row.labor_date] = { hours: row.labor_hours || 0, cost: row.labor_cost || 0 };
        }
      });

      setActualLabor(laborMap);
    };
    
    fetchActualLabor();
  }, [currentLocation?.id, weekDatesKey, timezone]);

  const handleSalesChange = async (dayIndex: number, value: string, excludedDates?: string[]) => {
    if (!currentLocation?.id) return;
    const numValue = parseFloat(value) || 0;
    const day = weekDays[dayIndex];
    const dateStr = format(day, 'yyyy-MM-dd');
    
    if (dateStr === getTodayPST()) {
      setTodayGoal({ date: dateStr, value: numValue, source: 'override' });
    }
    setProjectedSales(prev => ({
      ...prev,
      [dayIndex]: numValue
    }));
    setSalesSource(prev => ({
      ...prev,
      [dayIndex]: 'override'
    }));

    if (!canEditDailyGoal(role, dateStr, getTodayPST())) return;
    const { error } = await supabase.rpc('set_goal_override', {
      _location_id: currentLocation.id, _sale_date: dateStr, _value: Math.round(numValue), _excluded_dates: excludedDates ?? [], _reason: null,
    });
    if (error) {
      toast.error(error.code === '42501' ? 'Only managers and above can change the daily goal.' : 'Failed to save override');
      throw error;
    }
  };

  // Reload AI/living projection for a specific day (clears override)
  const handleReloadProjection = async (dayIndex: number) => {
    if (!currentLocation?.id) return;
    
    const day = weekDays[dayIndex];
    const dateStr = format(day, 'yyyy-MM-dd');
    const todayPST = getTodayPST();
    const isPast = dateStr < todayPST;
    const isTodayDate = dateStr === todayPST;
    
    try {
      if (!canEditDailyGoal(role, dateStr, todayPST)) return;
      const { error } = await supabase.rpc('clear_goal_override', { _location_id: currentLocation.id, _sale_date: dateStr, _reason: null });
      if (error) throw error;

      // Clear from local state
      setProjectedSales(prev => {
        const newState = { ...prev };
        delete newState[dayIndex];
        return newState;
      });
      setSalesSource(prev => {
        const newState = { ...prev };
        delete newState[dayIndex];
        return newState;
      });
      
      // Fetch fresh projection from sales_cache with resolution priority
      const { data: cacheData } = await supabase
        .from('sales_cache')
        .select('initial_projection, living_projection, override_projection, net_sales')
        .eq('location_id', currentLocation.id)
        .eq('sale_date', dateStr)
        .maybeSingle();
      
      if (isTodayDate) {
        const goal = resolveProjection(cacheData);
        setTodayGoal({ date: dateStr, value: goal.value, source: goal.source });
      }
      let reloadCache = cacheData;
      if (!isPast && !resolveProjection(reloadCache).value) {
        await ensureFutureWeekLiving(currentLocation.id, format(weekDays[0], 'yyyy-MM-dd'), todayPST,
          [{ ...reloadCache, sale_date: dateStr }]);
        const { data: refreshed } = await supabase.from('sales_cache')
          .select('initial_projection, living_projection, override_projection, net_sales')
          .eq('location_id', currentLocation.id).eq('sale_date', dateStr).maybeSingle();
        reloadCache = refreshed;
      }
      if (reloadCache) {
        let salesValue: number;
        let source: 'historical' | 'living' | 'planning' | 'none' | 'ai';
        
        if (isPast) {
          // Past days use actual sales
          salesValue = Math.round((reloadCache.net_sales || 0) * 100) / 100;
          source = 'historical';
        } else {
          // Today and future days use the goal / projection (never partial live sales)
          const resolved = resolveProjection({
            initial_projection: reloadCache.initial_projection,
            living_projection: reloadCache.living_projection,
            override_projection: null, // We just cleared it
          });
          salesValue = Math.round((resolved.value || 0) * 100) / 100;
          source = (resolved.source as 'living' | 'planning' | 'none') || 'ai';
        }
        
        if (salesValue > 0) {
          setProjectedSales(prev => ({ ...prev, [dayIndex]: salesValue }));
          setSalesSource(prev => ({ ...prev, [dayIndex]: source }));
          const sourceLabel = source === 'living' ? 'Live AI goal' : 
                             source === 'planning' ? 'AI goal' : 
                             source === 'historical' ? 'actual sales' : 'AI goal';
          toast.success(`Reloaded ${sourceLabel} for ${format(day, 'EEE')}`);
        } else {
          toast.info(`No goal available for ${format(day, 'EEE')}`);
        }
      } else if (isPast) {
        // Past day with no cached row: refresh through the store's own POS.
        const daily = await refreshLiveSalesForToday(currentLocation.id, timezone);
        if (daily && daily > 0) {
          setProjectedSales(prev => ({ ...prev, [dayIndex]: Math.round(daily * 100) / 100 }));
          setSalesSource(prev => ({ ...prev, [dayIndex]: 'historical' }));
          toast.success(`Reloaded actual sales for ${format(day, 'EEE')}`);
        } else {
          toast.info(`No sales available for ${format(day, 'EEE')}`);
        }
      } else {
        // Future day with no row: use the shared projection service (any POS).
        const { data: seeded } = await supabase
          .from('sales_cache')
          .select('initial_projection, living_projection')
          .eq('location_id', currentLocation.id)
          .eq('sale_date', dateStr)
          .maybeSingle();
        
        const resolved = resolveProjection({
          initial_projection: seeded?.initial_projection,
          living_projection: seeded?.living_projection,
          override_projection: null,
        });
        const salesValue = Math.round((resolved.value || 0) * 100) / 100;
        
        if (salesValue > 0) {
          setProjectedSales(prev => ({ ...prev, [dayIndex]: salesValue }));
          setSalesSource(prev => ({ ...prev, [dayIndex]: (resolved.source as 'living' | 'planning' | 'none') || 'ai' }));
          toast.success(`Reloaded AI projection for ${format(day, 'EEE')}`);
        } else {
          toast.info(`No goal available for ${format(day, 'EEE')}`);
        }
      }
    } catch (error) {
      console.error('Error reloading projection:', error);
      toast.error((error as { code?: string }).code === '42501' ? 'Only managers and above can change the daily goal.' : 'Failed to reload projection');
      throw error;
    }
  };
  
  const dailyTotals = useMemo(() => {
    const todayPST = getTodayPST();
    
    return weekDays.map((day) => {
      const dayStr = format(day, 'yyyy-MM-dd');
      const isPast = dayStr < todayPST;
      
      // Shared rule (src/lib/scheduleDayInsights.ts): past days = actual labor when the
      // server has it; today and future = the ONE week-pay calculation (weekly OT, 7th day).
      const l = resolveInsightLabor(isPast ? 'completed' : 'today', isPast ? actualLabor[dayStr] : null, dayPay(weekPay, dayStr));
      return { date: format(day, 'EEE'), hours: l.hours, wages: l.cost, isActual: l.isActual };
    });
  }, [weekDays, actualLabor, weekPay]);
  const weeklyTotals = useMemo(() => {
    const totalHours = dailyTotals.reduce((sum, day) => sum + day.hours, 0);
    const totalWages = dailyTotals.reduce((sum, day) => sum + day.wages, 0);
    const totalSales = Object.values(projectedSales).reduce((sum, sale) => sum + sale, 0);
    const avgLaborPercent = totalSales > 0 ? totalWages / totalSales * 100 : 0;
    return {
      hours: totalHours,
      wages: totalWages,
      sales: totalSales,
      laborPercent: avgLaborPercent
    };
  }, [dailyTotals, projectedSales]);

  const [isToolsOpen, setIsToolsOpen] = useState(false);

  // Day phase helper: completed days get a shaded column, today is in progress, future days stay clean
  const getDayPhase = (index: number): 'completed' | 'today' | 'future' => {
    return dayPhase(format(weekDays[index], 'yyyy-MM-dd'), getTodayPST());
  };

  // Only show labor totals to users who can view sales/labor
  // (shift managers and above, OR team members with location setting enabled)
  if (!canSeeSales) {
    return null;
  }

  const insightGrid = "grid grid-cols-[96px_repeat(7,1fr)] md:grid-cols-[116px_repeat(7,1fr)] lg:grid-cols-[150px_repeat(7,1fr)] xl:grid-cols-[170px_repeat(7,1fr)] gap-0 duo-insight-grid";

  return <div className="text-xs min-w-[700px] duo-insights">
      {/* Week Insights tab - dark floating pill */}
      <div className="-mt-5 mb-2 relative z-10 flex">
        <button
          onClick={() => setIsToolsOpen(!isToolsOpen)}
          className={`
            px-4 py-1.5 flex items-center gap-2 rounded-full text-sm font-semibold border shadow-lg
            transition-all duration-200 cursor-pointer
            ${isToolsOpen
              ? 'bg-slate-900 text-slate-100 border-slate-700/60'
              : 'bg-slate-800/90 text-slate-300 border-slate-700/40 hover:bg-slate-900 hover:text-slate-100'}
          `}
        >
          <BarChart3 className="h-4 w-4" />
          <span>Week Insights</span>
          {isToolsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Dark dock panel */}
      {isToolsOpen && (
        <div className="rounded-2xl bg-slate-900/95 backdrop-blur-sm border border-slate-700/60 shadow-[0_18px_50px_-12px_rgba(2,6,23,0.7)] overflow-hidden animate-accordion-down mb-2 text-slate-200">
          {/* Day header */}
          <div className={`${insightGrid} border-b border-slate-700/40`}>
            <div className="px-3 py-1.5 bg-blue-950/40 flex items-center">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Week of {format(weekDays[0], 'MMM d')}</span>
            </div>
            {weekDays.map((day, index) => {
              const phase = getDayPhase(index);
              return (
                <div key={index} className={`px-2 py-1.5 border-r border-slate-700/30 last:border-r-0 text-center whitespace-nowrap ${phase === 'completed' ? 'bg-white/[0.03]' : phase === 'today' ? 'bg-blue-500/15' : ''}`}>
                  <span className={`text-xs font-bold ${phase === 'today' ? 'text-blue-300' : phase === 'completed' ? 'text-slate-500' : 'text-slate-300'}`}>
                    {format(day, 'EEE')}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium ml-1">{format(day, 'M/d')}</span>
                </div>
              );
            })}
          </div>

          {/* Hours row */}
          <div className={`${insightGrid} border-b border-slate-700/40`}>
            <div className="px-3 py-2 bg-blue-950/40 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">Hours</span>
              <span className="text-sm font-bold text-slate-100">{weeklyTotals.hours.toFixed(1)}h</span>
              {canViewAllWages && <span className="text-[11px] font-bold text-blue-300">(${weeklyTotals.wages.toFixed(0)})</span>}
            </div>
            {dailyTotals.map((day, index) => {
              const phase = getDayPhase(index);
              return (
                <div key={index} className={`px-2 py-2 border-r border-slate-700/30 last:border-r-0 text-center flex items-center justify-center gap-1.5 ${phase === 'completed' ? 'bg-white/[0.03]' : phase === 'today' ? 'bg-blue-500/10' : ''}`}>
                  <span className={`text-sm font-bold ${phase === 'completed' ? 'text-slate-500' : 'text-slate-100'}`}>{day.hours.toFixed(1)}h</span>
                  {canViewAllWages && <span className="text-[11px] text-slate-500">(${day.wages.toFixed(0)})</span>}
                </div>
              );
            })}
          </div>

          {/* Labor % row — colored against the store labor goal (useLaborGoals) */}
          <div className={`${insightGrid} border-b border-slate-700/40`}>
            <div className="px-3 py-1.5 bg-blue-950/40 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">Labor %</span>
              <div className="flex-1 min-w-0"><LaborGoalPopover dow={null} projectedSales={weeklyTotals.sales} canEdit={isEditable}>
                <InsightField
                  plain={!laborGoals.available}
                  value={weeklyTotals.sales > 0 ? <span className={`text-[15px] font-bold ${toneClass(laborGoalTone(weeklyTotals.laborPercent, laborGoals.weekly))}`}>
                      {weeklyTotals.laborPercent.toFixed(1)}%
                    </span> : <span className="text-xs text-slate-500">-</span>}
                  suffix={laborGoals.weekly != null ? <>/ <span className="text-slate-300">{laborGoals.weekly}%</span></> : undefined}
                  suffixExtra={laborGoals.weekly != null ? '\u00a0weekly goal' : undefined}
                  tooltip={<><p>Edit weekly labor goal</p>{laborGoals.weekly != null && <p className="text-xs opacity-70">Currently {laborGoals.weekly}%</p>}</>}
                />
              </LaborGoalPopover></div>
            </div>
            {dailyTotals.map((day, index) => {
              const phase = getDayPhase(index);
              const sales = projectedSales[index] || 0;
              const laborPercent = insightLaborPercent(day.wages, sales);
              const dow = dowFromDate(format(weekDays[index], 'yyyy-MM-dd'));
              const goal = laborGoals.forDow(dow);
              return <div key={index} className={`px-1.5 py-1.5 border-r border-slate-700/30 last:border-r-0 text-center flex items-center justify-center ${phase === 'completed' ? 'bg-white/[0.03]' : phase === 'today' ? 'bg-blue-500/10' : ''}`}>
                    <LaborGoalPopover dow={dow} projectedSales={sales} canEdit={isEditable}>
                      <InsightField
                        plain={!laborGoals.available}
                        value={isLoadingSales ? <span className="text-xs text-slate-500">...</span> : sales > 0 ? <span className={`text-sm font-bold ${laborPercent > 0 ? toneClass(laborGoalTone(laborPercent, goal)) : 'text-slate-100'}`}>
                            {formatLaborPercent(laborPercent, sales)}
                          </span> : <span className="text-xs text-slate-500">{NO_LABOR_PERCENT}</span>}
                        suffix={goal != null ? <>/ <span className="text-slate-300">{goal}%</span></> : undefined}
                        tooltip={<><p>Edit {format(weekDays[index], 'EEE')} labor goal</p>{goal != null && <p className="text-xs opacity-70">Currently {goal}%</p>}</>}
                      />
                    </LaborGoalPopover>
                  </div>;
            })}
          </div>

          {/* $/LH row */}
          <div className={`${insightGrid} border-b border-slate-700/40`}>
            <div className="px-3 py-2 bg-blue-950/40 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">$/LH</span>
              {(() => {
                const weeklySalesPerLH = weeklyTotals.hours > 0 ? weeklyTotals.sales / weeklyTotals.hours : 0;
                return weeklySalesPerLH > 0 ? <span className="text-sm font-bold text-slate-100">${weeklySalesPerLH.toFixed(2)}</span> : <span className="text-xs text-slate-500">-</span>;
              })()}
            </div>
            {dailyTotals.map((day, index) => {
              const phase = getDayPhase(index);
              const salesPerLH = insightSalesPerLaborHour(projectedSales[index] || 0, day.hours);
              return <div key={index} className={`px-2 py-2 border-r border-slate-700/30 last:border-r-0 text-center flex items-center justify-center ${phase === 'completed' ? 'bg-white/[0.03]' : phase === 'today' ? 'bg-blue-500/10' : ''}`}>
                    {isLoadingSales ? <span className="text-xs text-slate-500">...</span> : day.hours > 0 && salesPerLH > 0 ? <span className={`text-sm font-bold ${phase === 'completed' ? 'text-slate-500' : 'text-slate-100'}`}>
                        ${salesPerLH.toFixed(2)}
                      </span> : <span className="text-xs text-slate-500">-</span>}
                  </div>;
            })}
          </div>

          {/* Sales row */}
          <div className={insightGrid}>
            <div className="px-3 py-2 bg-blue-950/40 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">Sales</span>
              {isLoadingQuSales && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />}
              <span className="text-sm font-bold text-slate-100">${weeklyTotals.sales.toFixed(0)}</span>
            </div>
            {weekDays.map((day, index) => {
              const displayGoal = todayGoal?.date === format(day, 'yyyy-MM-dd') && getDayPhase(index) === 'today';
              const displayValue = displayGoal ? todayGoal?.value : getDayPhase(index) === 'today' ? null : projectedSales[index];
              const source = displayGoal ? todayGoal?.source : getDayPhase(index) === 'today' ? undefined : salesSource[index];
              const isLiving = source === 'living';
              const isInitial = source === 'planning' || source === 'ai';
              const isHistorical = source === 'historical';
              const isOverride = source === 'override' || source === 'manual';
              
              const dayStr = format(day, 'yyyy-MM-dd');
              const todayPST = getTodayPST();
              const isPastDay = dayStr <= todayPST;
              const isToday = dayStr === todayPST;
              const phase = getDayPhase(index);
              
              const canReload = isOverride && canEditDailyGoal(role, dayStr, todayPST);
              
              const bgClass = isHistorical ? 'bg-green-500/10' : 
                             isOverride ? 'bg-amber-500/10' : 
                             isLiving ? 'bg-blue-500/5' :
                             phase === 'completed' ? 'bg-white/[0.03]' : isToday ? 'bg-blue-500/10' : '';
              
              return (
                 <div key={index} className={`p-1.5 border-r border-slate-700/30 last:border-r-0 text-center relative ${bgClass}`}>
                  {canEditDailyGoal(role, dayStr, todayPST) ? (
                    <div className="relative flex items-center justify-center gap-1">
                      <InsightField
                        onClick={() => setProjectionDialogDay(index)}
                        data-sales-cell={dayStr}
                        tone={isHistorical ? 'actual' : 'neutral'}
                        className="flex-1 text-sm font-bold"
                        leftIcon={isLiving ? <Radio className="h-[13px] w-[13px] text-blue-300 animate-pulse" aria-label="Live AI Projection" />
                          : isInitial ? <Sparkles className="h-[13px] w-[13px] text-blue-300/60" aria-label="AI Projection" />
                          : isHistorical ? <CheckCircle2 className="h-[13px] w-[13px] text-green-300" aria-label="Actual Sales" />
                          : undefined}
                        value={<span className={isHistorical ? 'text-green-200' : isOverride ? 'text-amber-200' : 'text-slate-100'}>
                          {isLoadingSales || isLoadingQuSales ? '...' : displayValue != null ? `$${displayValue.toFixed(0)}` : '—'}
                        </span>}
                      />
                      {canReload && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-5 w-5 p-0 shrink-0"
                              onClick={() => handleReloadProjection(index)}
                            >
                              <RotateCcw className="h-3 w-3 text-slate-400 hover:text-blue-300" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            <p>Clear override & reload AI projection</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setProjectionDialogDay(index)}
                      data-sales-cell={dayStr}
                      className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
                    >
                      <p className={`text-sm font-bold ${phase === 'completed' ? 'text-slate-500' : 'text-slate-100'}`}>
                        {isLoadingSales || isLoadingQuSales ? '...' : displayValue != null ? `$${displayValue.toFixed(0)}` : '—'}
                      </p>
                      {isLiving && <Radio className="h-2.5 w-2.5 text-blue-300 animate-pulse" />}
                      {isInitial && <Sparkles className="h-2.5 w-2.5 text-blue-300/60" />}
                      {isHistorical && <CheckCircle2 className="h-2.5 w-2.5 text-green-400" />}
                    </button>
                  )}
                  {phase !== 'completed' && <ProjectionTag source={source === 'override' || source === 'living' || source === 'planning' ? source : 'none'} locationId={currentLocation?.id} dateStr={dayStr} timezone={timezone} />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {projectionDialogDay !== null && (
        <SalesProjectionDialog
          open={projectionDialogDay !== null}
          onOpenChange={open => { if (!open) setProjectionDialogDay(null); }}
          locationId={currentLocation?.id}
          dateStr={format(weekDays[projectionDialogDay], 'yyyy-MM-dd')}
          todayStr={getTodayPST()}
          currentValue={getDayPhase(projectionDialogDay) === 'today' ? todayGoal?.value ?? 0 : projectedSales[projectionDialogDay] || 0}
          currentSource={getDayPhase(projectionDialogDay) === 'today' ? todayGoal?.source : salesSource[projectionDialogDay]}
          canEdit={canEditDailyGoal(role, format(weekDays[projectionDialogDay], 'yyyy-MM-dd'), getTodayPST())}
          onSaveOverride={async (value, excludedDates) => {
            await handleSalesChange(projectionDialogDay, String(value), excludedDates);
            toast.success('Sales number saved');
          }}
          onResetToProjection={async () => {
            await handleReloadProjection(projectionDialogDay);
          }}
        />
      )}
    </div>;
}