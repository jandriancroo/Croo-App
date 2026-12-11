/**
 * usePayrollData – single hook that owns ALL payroll state, data-fetching,
 * calculation helpers and mutation actions.
 *
 * ⚠️  IMPORTANT: Every calculation function in this file was copied VERBATIM
 * from the original PayrollReview.tsx monolith.  Do NOT modify any time-tracking,
 * overtime, overnight-grouping, or shift-pairing logic without explicit approval.
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { hasOpenClockIn, OPEN_SHIFT_APPROVE_REASON } from '@/lib/timeTracking/punchBreaks';
import { useQueryClient } from '@tanstack/react-query';
import { usePunchViewsRefresh, invalidatePunchViews } from '@/lib/punchEditGuard';
import { useShiftFlags, invalidateShiftFlags } from '@/hooks/useShiftFlags';
import { useLaborShiftHours, invalidateLaborShiftHours, useLaborSource, paddedRange } from '@/hooks/useLaborShiftHours';
import { buildShiftHoursMap, dayServerHours, cardServerHours, buildEstimatedSet, dayHasEstimatedEnd, approvalTallyByDate } from '@/lib/timeTracking/serverHours';
import { FLAG_META, flagsForDay, hasCode, indexByClockIn, labelFor } from '@/lib/timeTracking/shiftFlags';
import { fetchStoreLabor } from '@/hooks/useStoreLabor';
import { usePayrollHours } from '@/hooks/usePayrollHours';
import { supabase } from '@/integrations/supabase/client';
import { PROFILE_SAFE_COLUMNS } from '@/lib/profileColumns';
import { format, addDays, addWeeks } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { useUserRole } from '@/hooks/useUserRole';
import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { useTipDistribution } from '@/hooks/useTipDistribution';
import { toast } from 'sonner';
import { displayEmployeeName } from '@/utils/displayName';

/** Export-row name map from timeCards profiles (deleted people → "Former employee, <name>"). */
export function buildPayrollNameById(timeCards: any[] | null | undefined): Record<string, string> {
  const nameById: Record<string, string> = {};
  (timeCards || []).forEach((c: any) => {
    if (c?.profile?.id) nameById[c.profile.id] = displayEmployeeName(c.profile);
  });
  return nameById;
}

/** Client name map first: server payroll_hours carries the scrubbed full_name for deleted people. */
export function payrollExportName(r: { user_id: string; full_name?: string | null }, nameById: Record<string, string>): string {
  return nameById[r.user_id] || r.full_name || 'Team member';
}
import {
  toISOStringInTimezone,
  formatDateTimeInTimezone,
  getStartOfTodayInTimezone,
  getDateInTimezone,
  parseDateStringInTimezone,
  getEndOfDateStringInTimezone,
  calculateCutoffHour,
} from '@/utils/timezoneUtils';
import { bucketPunchesByUserAndDay, bucketUserPunchesByDay, findShiftStartClockIns } from '@/utils/payrollDayBucketing';
import { isUnpaidBreakNote } from '@/lib/storeBreakLengths';

export function usePayrollData() {
  const { isAdmin, isManager } = useUserRole();
  const { currentLocation } = useAppLocation();
  const { timezone, loading: timezoneLoading } = useLocationTimezone();
  const [payPeriods, setPayPeriods] = useState<any[]>([]);
  const [periodSummaries, setPeriodSummaries] = useState<Record<string, { hours: number; cost: number; sales: number; laborPercent: number | null; totalShifts: number; approvedShifts: number }>>({});
  const [selectedPeriod, setSelectedPeriod] = useState<any>(null);
  // Pay periods list shows the newest N; card numbers load only for those (+1 for deltas).
  const [visiblePeriodCount, setVisiblePeriodCount] = useState(4);
  const [timeCards, setTimeCards] = useState<any[]>([]);
  const [editingShift, setEditingShift] = useState<{ dayPunches: any[], userId: string, locationId: string, shiftDate: string } | null>(null);
  const [showQuickEntry, setShowQuickEntry] = useState(false);
  const [includeApproved, setIncludeApproved] = useState(true);
  const [filterEmployee, setFilterEmployee] = useState<string>('all');
  const [filterDay, setFilterDay] = useState<string>('all');
  const [filterFlag, setFilterFlag] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'employee' | 'day'>('day');
  const [periodStatuses, setPeriodStatuses] = useState<Record<string, any>>({});
  const [approvalWarning, setApprovalWarning] = useState<{ punches: any[], type: 'day' | 'all', hasBreakViolation?: boolean, hasAutoClockOut?: boolean, hasOvertime?: boolean, hasExtendedBreak?: boolean, flaggedShifts?: { employeeName: string, date: string, flags: string[] }[], cleanPunchIds?: string[], shiftInfo?: { dayPunches: any[], userId: string, locationId: string, shiftDate: string } } | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ dayPunches: any[], shiftDate: string } | null>(null);
  const [laborRules, setLaborRules] = useState<any>(null);
  const [approvingPunchIds, setApprovingPunchIds] = useState<Set<string>>(new Set());
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [closingPeriod, setClosingPeriod] = useState(false);
  const [ptoData, setPtoData] = useState<Record<string, number>>({});
  const payrollHoursQuery = usePayrollHours(currentLocation?.id, selectedPeriod?.startDate, selectedPeriod?.endDate);
  const refetchPayrollHours = payrollHoursQuery.refetch;
  const queryClient = useQueryClient();
  const shiftFlagsQuery = useShiftFlags(currentLocation?.id, selectedPeriod?.startDate, selectedPeriod?.endDate);
  // Time Tracking hours: server only (labor_shifts.paid_hours, same rows as payroll_hours). No browser math.
  const laborShiftHoursQuery = useLaborShiftHours(currentLocation?.id, selectedPeriod?.startDate, selectedPeriod?.endDate);
  const laborSourceQuery = useLaborSource(currentLocation?.id);
  const shiftHoursMap = useMemo(
    () => (laborShiftHoursQuery.error || !laborShiftHoursQuery.data ? null : buildShiftHoursMap(laborShiftHoursQuery.data)),
    [laborShiftHoursQuery.data, laborShiftHoursQuery.error],
  );
  const dayHours = useCallback((dayPunches: any[]) => dayServerHours(dayPunches, shiftHoursMap), [shiftHoursMap]);
  // Display only: shifts whose end time the server estimated (forgotten clock-out) get an "Estimated" label.
  const estimatedIds = useMemo(
    () => (laborShiftHoursQuery.error || !laborShiftHoursQuery.data ? null : buildEstimatedSet(laborShiftHoursQuery.data)),
    [laborShiftHoursQuery.data, laborShiftHoursQuery.error],
  );
  const dayEstimated = useCallback((dayPunches: any[]) => dayHasEstimatedEnd(dayPunches, estimatedIds), [estimatedIds]);
  const flagIndex = useMemo(() => indexByClockIn(shiftFlagsQuery.data), [shiftFlagsQuery.data]);
  useEffect(() => {
    const e: any = shiftFlagsQuery.error;
    if (e) console.error('[shift_flags] failed to load', { code: e?.code, message: e?.message });
  }, [shiftFlagsQuery.error]);

  // Cache guard: skip refetch if data was loaded within STALE_MS for same period+location
  const STALE_MS = 5 * 60 * 1000; // 5 minutes
  const lastFetchRef = useRef<{ key: string; at: number } | null>(null);

  // Cache current user ID on mount for instant approve feedback
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setCurrentUserId(user.id);
    });
  }, []);

  // Check if current period is closed (for tip fetching optimization)
  const periodStatusKey = selectedPeriod?.startDate && selectedPeriod?.endDate 
    ? `${selectedPeriod.startDate}_${selectedPeriod.endDate}` 
    : null;
  const periodClosedForTips = periodStatusKey && periodStatuses[periodStatusKey]?.status === 'closed';

  // Tip distribution hook - only fetch when period is closed (for export/summary)
  const { 
    isLoading: tipsLoading, 
    employeeTipShares, 
    totalTipPool,
    totalDistributedTips,
    totalHoursWithTips,
    dailyTips 
  } = useTipDistribution(
    currentLocation?.id || null,
    selectedPeriod?.startDate || null,
    selectedPeriod?.endDate || null,
    timeCards,
    periodClosedForTips
  );

  useEffect(() => {
    if ((isAdmin || isManager) && currentLocation) {
      fetchLaborRules();
    }
  }, [isAdmin, isManager, currentLocation]);

  useEffect(() => {
    // Wait for the location's real timezone before building period boundaries —
    // generating them against the default zone silently shifts the end date.
    if (laborRules && !timezoneLoading) {
      generatePayPeriods();
    }
  }, [laborRules, timezone, timezoneLoading]);

  // Pay period statuses are per store: refetch whenever the store changes.
  useEffect(() => {
    fetchPeriodStatuses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation?.id]);


  useEffect(() => {
    if (selectedPeriod && currentLocation && timezone) {
      const cacheKey = `${selectedPeriod.startDate}_${selectedPeriod.endDate}_${currentLocation.id}`;
      const now = Date.now();
      if (
        lastFetchRef.current &&
        lastFetchRef.current.key === cacheKey &&
        now - lastFetchRef.current.at < STALE_MS &&
        timeCards.length > 0
      ) {
        return; // Data is still fresh, skip refetch
      }
      fetchTimeCards();
    }
  }, [selectedPeriod, currentLocation, timezone]);

  // Coming back to the window/app always reloads (bypasses the 5-minute skip guard),
  // so other managers' edits and kiosk punches show up.
  usePunchViewsRefresh(() => {
    if (selectedPeriod && currentLocation && timezone) fetchTimeCards();
  });

  // Fetch PTO data when period is selected
  useEffect(() => {
    const fetchPtoData = async () => {
      if (!selectedPeriod || !currentLocation) return;

      const startDate = selectedPeriod.startDate;
      const endDate = selectedPeriod.endDate;

      const { data: ptoRequests } = await supabase
        .from('availability_requests')
        .select('user_id, hours_requested, request_type')
        .eq('location_id', currentLocation.id)
        .eq('status', 'approved')
        .in('request_type', ['paid', 'vacation', 'sick'])
        .gte('start_date', startDate)
        .lte('start_date', endDate);

      const ptoByUser: Record<string, number> = {};
      ptoRequests?.forEach((req) => {
        if (!ptoByUser[req.user_id]) ptoByUser[req.user_id] = 0;
        ptoByUser[req.user_id] += req.hours_requested || 0;
      });

      setPtoData(ptoByUser);
    };

    fetchPtoData();
  }, [selectedPeriod, currentLocation]);

  // ─── Labor Rules ───────────────────────────────────────────────────
  const fetchLaborRules = async () => {
    if (!currentLocation) return;
    
    const { data } = await supabase
      .from('labor_rules')
      .select('*')
      .eq('location_id', currentLocation.id)
      .limit(1)
      .single();
    
    setLaborRules(data);
  };

  // ─── Pay Periods ───────────────────────────────────────────────────
  const getPeriodKey = (period: any) => `${period.startDate}_${period.endDate}`;

  /**
   * Pay-period summary cards.
   *
   * Hours/cost come from labor_cache — the SAME source the dashboard Sales
   * Summary reads (punch_clock row wins over qubeyond for a given day), so the
   * period cards can never disagree with the dashboard. Punch-derived hours are
   * only a fallback for days that have no labor_cache row yet.
   */

  const fetchPeriodSummaries = async (periods: any[]) => {
    if (!currentLocation?.id || periods.length === 0) {
      setPeriodSummaries({});
      return;
    }

    const oldestPeriod = periods[periods.length - 1];
    const newestPeriod = periods[0];

    // Widen the punch query past the period edges so overnight shifts that
    // roll back a day are still captured.
    const punchQueryStart = parseDateStringInTimezone(oldestPeriod.startDate, timezone);
    punchQueryStart.setDate(punchQueryStart.getDate() - 1);
    const punchQueryEnd = new Date(
      getEndOfDateStringInTimezone(newestPeriod.endDate, timezone)
    );
    punchQueryEnd.setDate(punchQueryEnd.getDate() + 1);

    // Punches can easily exceed the 1000-row default cap across 20 periods, which
    // silently truncated the newest days (today's live shifts vanished). Page
    // through the full range instead.
    const fetchAllPunches = async () => {
      const pageSize = 1000;
      const rows: any[] = [];
      for (let page = 0; page < 40; page++) {
        const { data, error } = await supabase
          .from('time_punches')
          .select('id, user_id, punch_type, punch_time, notes, approved_at')
          .eq('location_id', currentLocation.id)
          .gte('punch_time', punchQueryStart.toISOString())
          .lte('punch_time', punchQueryEnd.toISOString())
          .order('punch_time', { ascending: true })
          .range(page * pageSize, page * pageSize + pageSize - 1);
        if (error) {
          console.error('[PayrollReview] punch page error:', error);
          break;
        }
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      return rows;
    };

    // Approval counts come from the server shift list (labor_shifts), the same rows the Time Tracking
    // screen shows hours for. One extra day each side (period edges), counted by business_date below.
    const shiftRange = paddedRange(oldestPeriod.startDate, newestPeriod.endDate);
    const [salesResult, laborResult, allPunchesRows, hoursResult, serverShiftsResult] = await Promise.all([
      supabase
        .from('sales_cache')
        .select('sale_date, net_sales')
        .eq('location_id', currentLocation.id)
        .gte('sale_date', oldestPeriod.startDate)
        .lte('sale_date', newestPeriod.endDate),
      fetchStoreLabor([currentLocation.id], oldestPeriod.startDate, newestPeriod.endDate),
      fetchAllPunches(),
      supabase
        .from('location_hours')
        .select('day_of_week, close_time')
        .eq('location_id', currentLocation.id),
      supabase.rpc('labor_shifts', { _location_id: currentLocation.id, _start: shiftRange.start, _end: shiftRange.end }),
    ]);


    if (salesResult.error || laborResult.error) {
      console.error('[PayrollReview] period summary query error:', salesResult.error || laborResult.error);
      setPeriodSummaries({});
      return;
    }

    const salesByDate = new Map<string, number>();
    (salesResult.data || []).forEach((row: any) => {
      salesByDate.set(row.sale_date, (salesByDate.get(row.sale_date) || 0) + (Number(row.net_sales) || 0));
    });

    // ── Punch-derived hours/cost (authoritative, matches the payroll grid) ──
    const cutoffByDayOfWeek = new Map<number, number>();
    ((hoursResult as any).data || []).forEach((h: any) => {
      cutoffByDayOfWeek.set(h.day_of_week, calculateCutoffHour(h.close_time));
    });

    const allPunches = allPunchesRows || [];
    const punchUserIds = [...new Set(allPunches.map((p: any) => p.user_id))] as string[];

    const wageByUserId = new Map<string, number>();
    if (punchUserIds.length > 0) {
      const { data: wageRows } = await supabase.rpc('get_current_wages_batch', {
        p_user_ids: punchUserIds,
      });
      ((wageRows as any[]) || []).forEach((row: any) => {
        if (row.hourly_wage != null) wageByUserId.set(row.user_id, Number(row.hourly_wage));
      });
    }

    // Business date "today" — in-progress shifts on this date count live hours
    // (clock-in → now) so the current period reflects labor already on the floor,
    // matching what the dashboard shows for today.
    const todayBusinessDate = getDateInTimezone(new Date(), timezone);

    const punchByDate = new Map<string, { hours: number; cost: number }>();
    // Shift-level approval tally: one per server shift (labor_shifts), approved when every punch in the
    // day the grid approves against is approved. Zero-hour shifts count too. No browser hour math.
    const shiftsByDate = new Map<string, { total: number; approved: number }>();
    const bucketed = allPunches.length > 0 ? bucketPunchesByUserAndDay(allPunches, timezone, cutoffByDayOfWeek, 5) : new Map();
    if (serverShiftsResult.error) {
      // Unknown, not guessed: counts stay empty (the period card hides x/y) until the server answers.
      console.error('[PayrollReview] labor_shifts for approval counts failed:', serverShiftsResult.error);
    } else {
      const allDays: any[][] = [];
      bucketed.forEach((daysForUser: Record<string, any[]>) => { allDays.push(...Object.values(daysForUser)); });
      approvalTallyByDate(serverShiftsResult.data as any[], allDays).forEach((v, k) => shiftsByDate.set(k, v));
    }
    if (allPunches.length > 0) {
      bucketed.forEach((daysForUser: Record<string, any[]>, userId: string) => {
        const wage = wageByUserId.get(userId) ?? 0; // no default wage
        Object.entries(daysForUser).forEach(([day, dayPunches]) => {
          // Locked: Time Tracking / payroll must never live-extend open punches.
          const hours = calculateDayHours(dayPunches as any[], false);
          if (!(hours > 0)) return;

          const existing = punchByDate.get(day) || { hours: 0, cost: 0 };
          existing.hours += hours;
          existing.cost += hours * wage;
          punchByDate.set(day, existing);
        });
      });
    }

    // ── labor_cache (authoritative — same source as the dashboard) ──────────
    const laborByDate = new Map<string, { hours: number; cost: number; priority: number }>();
    (laborResult.data || []).forEach((row: any) => {
      const priority = row.source === 'punch_clock' ? 2 : 1;
      const existing = laborByDate.get(row.labor_date);
      if (!existing || priority > existing.priority) {
        laborByDate.set(row.labor_date, {
          hours: Number(row.labor_hours) || 0,
          cost: Number(row.labor_cost) || 0,
          priority,
        });
      }
    });

    const nextSummaries = periods.reduce((acc: Record<string, { hours: number; cost: number; sales: number; laborPercent: number | null; totalShifts: number; approvedShifts: number }>, period) => {
      let hours = 0;
      let cost = 0;
      let sales = 0;
      let totalShifts = 0;
      let approvedShifts = 0;

      salesByDate.forEach((value, date) => {
        if (date >= period.startDate && date <= period.endDate) sales += value;
      });

      shiftsByDate.forEach((tally, date) => {
        if (date < period.startDate || date > period.endDate) return;
        totalShifts += tally.total;
        approvedShifts += tally.approved;
      });

      // C7: hours/cost = server labor (get_store_labor), same number as every screen.
      laborByDate.forEach((v, date) => {
        if (date < period.startDate || date > period.endDate) return;
        hours += v.hours;
        cost += v.cost;
      });

      acc[getPeriodKey(period)] = {
        hours,
        cost,
        sales,
        laborPercent: sales > 0 ? (cost / sales) * 100 : null,
        totalShifts,
        approvedShifts,
      };
      return acc;
    }, {});

    setPeriodSummaries(nextSummaries);
  };


  useEffect(() => {
    if (visiblePeriodCount === 4 || payPeriods.length === 0) return;
    fetchPeriodSummaries(payPeriods.slice(0, visiblePeriodCount + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiblePeriodCount]);

  const generatePayPeriods = async () => {
    const today = getStartOfTodayInTimezone(timezone);
    const periods: any[] = [];

    const payPeriodType = laborRules?.pay_period_type || 'biweekly';
    const baseStartDateStr = laborRules?.pay_period_start_date || '2025-11-03';
    const baseStart = parseDateStringInTimezone(baseStartDateStr, timezone);

    // DST-safe: add days using pure calendar arithmetic on date strings
    // This avoids addDays/addWeeks which use 24h ms increments and break on DST boundaries
    const addCalendarDays = (dateStr: string, days: number): string => {
      const [y, m, d] = dateStr.split('-').map(Number);
      const result = new Date(Date.UTC(y, m - 1, d + days));
      return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}-${String(result.getUTCDate()).padStart(2, '0')}`;
    };

    const makeLabel = (startDateStr: string, endDateStr: string) => {
      const startLabel = formatDateTimeInTimezone(
        parseDateStringInTimezone(startDateStr, timezone),
        timezone,
        { weekday: 'short', month: 'short', day: 'numeric' }
      );
      const endLabel = formatDateTimeInTimezone(
        parseDateStringInTimezone(endDateStr, timezone),
        timezone,
        { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
      );
      return `${startLabel} - ${endLabel}`;
    };

    // Dynamically calculate how many periods exist between base date and today
    const daysSinceBase = Math.max(0, Math.floor((today.getTime() - baseStart.getTime()) / 86400000));

    if (payPeriodType === 'weekly') {
      const maxPeriods = Math.floor(daysSinceBase / 7) + 1;
      for (let i = 0; i <= maxPeriods; i++) {
        const startDateStr = addCalendarDays(baseStartDateStr, i * 7);
        const endDateStr = addCalendarDays(startDateStr, 6);
        const start = parseDateStringInTimezone(startDateStr, timezone);
        const end = getEndOfDateStringInTimezone(endDateStr, timezone);

        if (start <= today) {
          periods.push({
            start, end, startDate: startDateStr, endDate: endDateStr,
            label: makeLabel(startDateStr, endDateStr),
          });
        }
      }
    } else if (payPeriodType === 'biweekly') {
      const maxPeriods = Math.floor(daysSinceBase / 14) + 1;
      for (let i = 0; i <= maxPeriods; i++) {
        const startDateStr = addCalendarDays(baseStartDateStr, i * 14);
        const endDateStr = addCalendarDays(startDateStr, 13);
        const start = parseDateStringInTimezone(startDateStr, timezone);
        const end = getEndOfDateStringInTimezone(endDateStr, timezone);

        if (start <= today) {
          periods.push({
            start, end, startDate: startDateStr, endDate: endDateStr,
            label: makeLabel(startDateStr, endDateStr),
          });
        }
      }
    } else if (payPeriodType === 'semimonthly') {
      const currentYear = Number(getDateInTimezone(today, timezone).slice(0, 4));
      const currentMonth = today.getMonth();

      for (let monthOffset = -3; monthOffset <= 0; monthOffset++) {
        const month = currentMonth + monthOffset;
        const year = currentYear + Math.floor(month / 12);
        const actualMonth = ((month % 12) + 12) % 12;
        const mm = String(actualMonth + 1).padStart(2, '0');

        const firstStartStr = `${year}-${mm}-01`;
        const firstEndStr = `${year}-${mm}-15`;
        const firstStart = parseDateStringInTimezone(firstStartStr, timezone);
        const firstEnd = getEndOfDateStringInTimezone(firstEndStr, timezone);

        if (firstStart <= today) {
          periods.push({
            start: firstStart, end: firstEnd,
            startDate: firstStartStr, endDate: firstEndStr,
            label: makeLabel(firstStartStr, firstEndStr),
          });
        }

        const secondStartStr = `${year}-${mm}-16`;
        const secondStart = parseDateStringInTimezone(secondStartStr, timezone);

        const nextMonth = new Date(Date.UTC(year, actualMonth + 1, 1));
        const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), 0));
        const lastDayStr = `${lastDay.getUTCFullYear()}-${String(lastDay.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
        const secondEnd = getEndOfDateStringInTimezone(lastDayStr, timezone);

        if (secondStart <= today) {
          periods.push({
            start: secondStart, end: secondEnd,
            startDate: secondStartStr, endDate: lastDayStr,
            label: makeLabel(secondStartStr, lastDayStr),
          });
        }
      }
    } else if (payPeriodType === 'monthly') {
      const currentYear = Number(getDateInTimezone(today, timezone).slice(0, 4));
      const currentMonth = today.getMonth();

      for (let monthOffset = -3; monthOffset <= 0; monthOffset++) {
        const month = currentMonth + monthOffset;
        const year = currentYear + Math.floor(month / 12);
        const actualMonth = ((month % 12) + 12) % 12;
        const mm = String(actualMonth + 1).padStart(2, '0');

        const startDateStr = `${year}-${mm}-01`;
        const start = parseDateStringInTimezone(startDateStr, timezone);

        const nextMonth = new Date(Date.UTC(year, actualMonth + 1, 1));
        const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), 0));
        const endDateStr = `${lastDay.getUTCFullYear()}-${String(lastDay.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
        const end = getEndOfDateStringInTimezone(endDateStr, timezone);

        if (start <= today) {
          periods.push({
            start, end, startDate: startDateStr, endDate: endDateStr,
            label: makeLabel(startDateStr, endDateStr),
          });
        }
      }
    }

    periods.reverse();
    setPayPeriods(periods);
    await fetchPeriodSummaries(periods.slice(0, visiblePeriodCount + 1));

    await fetchPeriodStatuses();
  };

  // Latest requested store, so a slow response for a previous store is ignored.
  const statusLocationRef = useRef<string | null>(null);

  const fetchPeriodStatuses = async () => {
    const locationId = currentLocation?.id ?? null;
    statusLocationRef.current = locationId;
    if (!locationId) {
      setPeriodStatuses({});
      return;
    }

    // This store's rows plus legacy (pre store-scoping) rows with no store.
    const { data: statuses } = await supabase
      .from('pay_periods')
      .select('*')
      .or(`location_id.eq.${locationId},location_id.is.null`);

    if (statusLocationRef.current !== locationId) return;

    const statusMap: Record<string, any> = {};
    statuses?.forEach((status) => {
      const key = `${status.start_date}_${status.end_date}`;
      const existing = statusMap[key];
      // A row for this store always wins over a legacy null-store row.
      if (existing && existing.location_id === locationId && status.location_id !== locationId) return;
      statusMap[key] = status;
    });
    setPeriodStatuses(statusMap);
  };

  // ─── Calculation helpers (VERBATIM from original) ─────────────────
  const calculateTimeDifferenceHours = (startTime: Date, endTime: Date): number => {
    let hours = (endTime.getTime() - startTime.getTime()) / 3600000;
    if (hours < 0) hours += 24;
    return hours;
  };

  const sortPunches = (punches: any[]) => {
    const priority: Record<string, number> = {
      clock_in: 0,
      break_start: 1,
      break_end: 2,
      clock_out: 3,
    };

    return [...punches].sort((a, b) => {
      const t = new Date(a.punch_time).getTime() - new Date(b.punch_time).getTime();
      if (t !== 0) return t;
      const pa = priority[a.punch_type] ?? 99;
      const pb = priority[b.punch_type] ?? 99;
      if (pa !== pb) return pa - pb;
      return String(a.id ?? '').localeCompare(String(b.id ?? ''));
    });
  };

  // showLive defaults to false — payroll/Time Tracking stays locked to closed
  // segments. Only live-labor paths (liveLabor.ts) count open punches through now.
  const calculateDayHours = (dayPunches: any[], showLive = false) => {
    const sortedPunches = sortPunches(dayPunches);
    
    if (sortedPunches.length === 0) return 0;
    
    const shiftStartClockIns: any[] = findShiftStartClockIns(sortedPunches);
    
    const clockOuts = sortedPunches.filter(p => p.punch_type === 'clock_out');
    
    if (shiftStartClockIns.length === 0) return 0;
    
    let totalHours = 0;
    const usedClockOutIds = new Set<string>();
    
    const earliestClockInTime = shiftStartClockIns.length > 0 
      ? new Date(shiftStartClockIns[0].punch_time).getTime() 
      : Infinity;
    
    shiftStartClockIns.forEach((clockIn, index) => {
      const clockInTime = new Date(clockIn.punch_time).getTime();
      const nextShiftStart = shiftStartClockIns[index + 1];
      const nextShiftStartTime = nextShiftStart ? new Date(nextShiftStart.punch_time).getTime() : Infinity;
      
      const shiftClockOuts = clockOuts.filter(co => {
        const coTime = new Date(co.punch_time).getTime();
        return coTime > clockInTime && coTime < nextShiftStartTime && !usedClockOutIds.has(co.id) && coTime > earliestClockInTime;
      });
      const clockOut = shiftClockOuts.length > 0 ? shiftClockOuts[0] : null;

      const lastPunchInWindow = sortedPunches
        .filter(p => {
          const t = new Date(p.punch_time).getTime();
          return t >= clockInTime && t < nextShiftStartTime;
        })
        .at(-1);

      const endTime = clockOut
        ? new Date(clockOut.punch_time)
        : (lastPunchInWindow ? new Date(lastPunchInWindow.punch_time) : null);
      
      if (!endTime) return;
      
      if (clockOut) usedClockOutIds.add(clockOut.id);
      
      let hours = calculateTimeDifferenceHours(new Date(clockIn.punch_time), endTime);
      
      const clockOutTime = endTime.getTime();
      const shiftBreaks = sortedPunches.filter(p => 
        p.punch_type === 'break_start' && 
        isUnpaidBreakNote(p.notes) &&
        new Date(p.punch_time).getTime() > clockInTime &&
        new Date(p.punch_time).getTime() < clockOutTime
      );
      
      shiftBreaks.forEach(breakStart => {
        const breakStartTime = new Date(breakStart.punch_time).getTime();
        
        const breakEnd = sortedPunches.find(p => {
          const pTime = new Date(p.punch_time).getTime();
          if (p.punch_type === 'break_end') {
            return pTime > breakStartTime && pTime < clockOutTime;
          }
          if (p.punch_type === 'clock_in' && pTime > breakStartTime && pTime < clockOutTime) {
            const nextPunchAfterBreak = sortedPunches.find(np => 
              new Date(np.punch_time).getTime() > breakStartTime
            );
            return nextPunchAfterBreak?.id === p.id;
          }
          return false;
        });
        
        if (breakEnd) {
          const breakHours = calculateTimeDifferenceHours(
            new Date(breakStart.punch_time), 
            new Date(breakEnd.punch_time)
          );
          hours -= breakHours;
        }
      });
      
      totalHours += hours;
    });
    
    return totalHours;
  };

  // Flags come only from the server's shift_flags (one source of truth).
  const getDayFlags = (dayPunches: any[]) => {
    const flags = flagsForDay(dayPunches, flagIndex);
    const hasAutoClockOut = hasCode(flags, 'auto_clock_out');
    const hasBreakViolation = hasCode(flags, 'no_meal_break') || hasCode(flags, 'second_meal_missing');
    // Any clock-in without a clock-out is open, including a live shift still in progress.
    const hasOpenShift = hasCode(flags, 'missing_clock_out') || hasOpenClockIn(dayPunches);
    return {
      hasAutoClockOut,
      hasBreakViolation,
      hasOpenShift,
      hasAnyFlag: flags.some((r) => (r.flags || []).length > 0),
      flags,
    };
  };

  /** Labels that need a look before approving (info-only codes except OT are skipped). */
  const reviewLabelsFor = (dayPunches: any[]) => {
    const rows = getDayFlags(dayPunches).flags;
    const labels: string[] = [];
    rows.forEach((r) => (r.flags || []).forEach((code) => {
      if (code === 'missing_clock_out') return;
      const meta = FLAG_META[code];
      if (!meta || (meta.tone === 'info' && code !== 'overtime')) return;
      const l = labelFor(code, r.details);
      if (!labels.includes(l)) labels.push(l);
    }));
    return labels;
  };

  // ─── Fetch Time Cards ─────────────────────────────────────────────
  const fetchTimeCards = async () => {
    if (!selectedPeriod || !currentLocation || !timezone) return;
    invalidateShiftFlags(queryClient);
    invalidateLaborShiftHours(queryClient);

    const punchQueryStart = new Date(selectedPeriod.start.getTime() - 24 * 60 * 60 * 1000);
    const punchQueryEnd = new Date(selectedPeriod.end.getTime() + 24 * 60 * 60 * 1000);

    const [{ data: locationHours }, { data: userLocations }, { data: punchUsers }] = await Promise.all([
      supabase
        .from('location_hours')
        .select('day_of_week, close_time')
        .eq('location_id', currentLocation.id),
      supabase
        .from('user_locations')
        .select('user_id')
        .eq('location_id', currentLocation.id),
      supabase
        .from('time_punches')
        .select('user_id')
        .eq('location_id', currentLocation.id)
        .gte('punch_time', punchQueryStart.toISOString())
        .lte('punch_time', punchQueryEnd.toISOString()),
    ]);
    
    const cutoffByDayOfWeek = new Map<number, number>();
    (locationHours || []).forEach((h: { day_of_week: number; close_time: string | null }) => {
      cutoffByDayOfWeek.set(h.day_of_week, calculateCutoffHour(h.close_time));
    });
    const defaultCutoff = 5;

    const assignedUserIds = new Set(userLocations?.map(ul => ul.user_id) || []);
    const punchUserIds = new Set(punchUsers?.map(p => p.user_id) || []);
    
    const allUserIds = [...new Set([...assignedUserIds, ...punchUserIds])];

    if (allUserIds.length === 0) {
      setTimeCards([]);
      return;
    }

    // Include inactive employees too — payroll history must surface
    // punches from deactivated users for legal/audit compliance.
    const { data: profilesRaw } = await supabase
      .from('profiles')
      .select(PROFILE_SAFE_COLUMNS)
      .in('id', allUserIds)
      .order('full_name');
    const profiles = (profilesRaw || []) as any[];

    if (!profiles) return;

    const [allPunchesResult, allShiftsResult, wagesResult] = await Promise.all([
      supabase
        .from('time_punches')
        .select('*')
        .eq('location_id', currentLocation.id)
        .in('user_id', allUserIds)
        .gte('punch_time', punchQueryStart.toISOString())
        .lte('punch_time', punchQueryEnd.toISOString())
        .order('punch_time'),
      supabase
        .from('scheduled_shifts' as any)
        .select('user_id, shift_date, start_time, end_time, is_time_off, is_phantom')
        .in('user_id', allUserIds)
        .gte('shift_date', selectedPeriod.startDate)
        .lte('shift_date', selectedPeriod.endDate) as any,
      supabase.rpc('get_current_wages_batch', { p_user_ids: allUserIds }),
    ]);

    const wageByUserId = new Map<string, number>();
    ((wagesResult.data as any[]) || []).forEach((row: any) => {
      if (row.hourly_wage != null) wageByUserId.set(row.user_id, row.hourly_wage);
    });

    const punchesByUser = new Map<string, any[]>();
    (allPunchesResult.data || []).forEach((p: any) => {
      const arr = punchesByUser.get(p.user_id) || [];
      arr.push(p);
      punchesByUser.set(p.user_id, arr);
    });

    const shiftsByUser = new Map<string, any[]>();
    ((allShiftsResult as any).data || []).forEach((s: any) => {
      const arr = shiftsByUser.get(s.user_id) || [];
      arr.push(s);
      shiftsByUser.set(s.user_id, arr);
    });

    const allCreatorIds = [...new Set(
      (allPunchesResult.data || [])
        .filter((p: any) => p.created_by || p.edited_by)
        .flatMap((p: any) => [p.created_by, p.edited_by].filter(Boolean))
    )] as string[];
    
    const { data: allCreatorProfiles } = allCreatorIds.length > 0
      ? await supabase.from('profiles').select('id, full_name, deleted_at, former_name').in('id', allCreatorIds)
      : { data: [] };
    
    const globalCreatorMap = new Map((allCreatorProfiles || []).map((p: any) => [p.id, displayEmployeeName(p)]));

    const cards = profiles.map((profile) => {
        const punches = punchesByUser.get(profile.id) || [];
        const scheduledShifts = shiftsByUser.get(profile.id) || [];
        const currentWage = wageByUserId.get(profile.id) ?? null;
        
        // First (earliest) shift of the day is the headline; `all` keeps every real shift so split shifts stack.
        const shiftsByDate = new Map<string, { start_time: string; end_time: string; is_time_off: boolean; is_phantom: boolean; all: { start_time: string; end_time: string }[] }>();
        [...scheduledShifts]
          .sort((a: any, b: any) => String(a.start_time).localeCompare(String(b.start_time)))
          .forEach((shift: any) => {
            const existing = shiftsByDate.get(shift.shift_date);
            const real = !shift.is_time_off && !shift.is_phantom;
            if (existing) {
              if (real) {
                if (existing.is_phantom || existing.is_time_off) {
                  Object.assign(existing, { start_time: shift.start_time, end_time: shift.end_time, is_time_off: false, is_phantom: false });
                }
                existing.all.push({ start_time: shift.start_time, end_time: shift.end_time });
              }
              return;
            }
            shiftsByDate.set(shift.shift_date, {
              start_time: shift.start_time,
              end_time: shift.end_time,
              is_time_off: shift.is_time_off,
              is_phantom: !!shift.is_phantom,
              all: real ? [{ start_time: shift.start_time, end_time: shift.end_time }] : [],
            });
          });

        const creatorMap = globalCreatorMap;

        const punchesByDay: { [key: string]: any[] } = {};
        const allPunches = punches || [];
        
        const bucketed = bucketUserPunchesByDay(allPunches, timezone, cutoffByDayOfWeek, defaultCutoff);
        Object.entries(bucketed).forEach(([day, dayPunchList]) => {
          if (day < selectedPeriod.startDate || day > selectedPeriod.endDate) return;
          dayPunchList.forEach((punch: any) => {
          if (!punchesByDay[day]) punchesByDay[day] = [];
          const createdByName = punch.created_by && punch.created_by !== profile.id
            ? creatorMap.get(punch.created_by) || null
            : null;
          // Always name the editor, including when someone edits their own card (Joey, Nov 25).
          const editedByName = punch.edited_by
            ? creatorMap.get(punch.edited_by) || null
            : null;
          punchesByDay[day].push({ ...punch, created_by_name: createdByName, edited_by_name: editedByName });
          });
        });

        return {
          profile: {
            ...profile,
            hourly_wage: currentWage || 0 // no default wage — 0 means "wage missing"
          },
          punches: punches || [],
          punchesByDay,
          shiftsByDate,
        };
      })
      // Roster visibility rules:
      //  - hidden-from-schedule people never appear
      //  - deactivated people only appear if they have hours/punches in this period
      .filter((card: any) => {
        const p = card.profile || {};
        if (p.appears_on_schedule === false) return false;
        if (p.is_active === false) {
          return (card.punches?.length || 0) > 0;
        }
        return true;
      });

    setTimeCards(cards);
    // Other screens (schedule clocked-in status) reload too.
    invalidatePunchViews(queryClient);
    // Punches reloaded (edit/add/delete) — re-read server payroll hours too.
    refetchPayrollHours();
    // Stamp cache so navigating away/back skips refetch for 5 min
    if (selectedPeriod && currentLocation) {
      lastFetchRef.current = {
        key: `${selectedPeriod.startDate}_${selectedPeriod.endDate}_${currentLocation.id}`,
        at: Date.now(),
      };
    }
  };

  // ─── Delete handlers ──────────────────────────────────────────────
  const handleDeletePunch = async (punchId: string) => {
    if (!currentLocation?.id) {
      toast.error('No location selected');
      return;
    }

    const { data, error } = await supabase.functions.invoke('delete-time-punches', {
      body: {
        location_id: currentLocation.id,
        punch_ids: [punchId],
      },
    });

    if (error) {
      console.error('[PayrollReview] delete-time-punches error:', error);
      toast.error('Failed to delete punch');
      return;
    }

    if (!data?.deleted_ids?.length) {
      toast.error('Nothing was deleted');
      return;
    }

    toast.success('Punch deleted');
    fetchTimeCards();
  };

  const handleDeleteAllDayPunches = async (dayPunches: any[]) => {
    if (!currentLocation?.id) {
      toast.error('No location selected');
      return;
    }

    const punchIds = dayPunches.map((p) => p.id).filter(Boolean);
    console.log('[PayrollReview] Deleting punches:', { location_id: currentLocation.id, punch_ids: punchIds, count: punchIds.length });

    if (punchIds.length === 0) {
      toast.error('No punch records to delete');
      setDeleteConfirmation(null);
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke('delete-time-punches', {
        body: {
          location_id: currentLocation.id,
          punch_ids: punchIds,
        },
      });

      console.log('[PayrollReview] delete-time-punches response:', { data, error });

      if (error) {
        console.error('[PayrollReview] delete-time-punches error:', error);
        toast.error('Failed to delete shift');
        return;
      }

      toast.success('Shift deleted');
      setEditingShift(null);
      setDeleteConfirmation(null);
      fetchTimeCards();
    } catch (err: any) {
      console.error('[PayrollReview] delete-time-punches exception:', err);
      toast.error('Failed to delete shift: ' + (err?.message || 'Unknown error'));
    }
  };

  // ─── Approval handlers ────────────────────────────────────────────
  const handleApprovePunch = async (punchId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { error } = await supabase
      .from('time_punches')
      .update({ 
        approved_by: user.id,
        approved_at: new Date().toISOString()
      })
      .eq('id', punchId);

    if (error) {
      toast.error(error.message?.includes(OPEN_SHIFT_APPROVE_REASON) ? OPEN_SHIFT_APPROVE_REASON : 'Failed to approve punch');
      fetchTimeCards();
      return;
    }

    toast.success('Punch approved');
    fetchTimeCards();
  };

  const handleUnapproveDay = (dayPunches: any[]) => {
    const punchIds = dayPunches.map(p => p.id);
    
    setApprovingPunchIds(prev => new Set([...prev, ...punchIds]));
    setTimeCards(prev => prev.map(card => ({
      ...card,
      punchesByDay: Object.fromEntries(
        Object.entries(card.punchesByDay).map(([day, dpunches]: [string, any]) => [
          day,
          dpunches.map((p: any) => 
            punchIds.includes(p.id) 
              ? { ...p, approved_by: null, approved_at: null }
              : p
          )
        ])
      )
    })));

    supabase
      .from('time_punches')
      .update({ 
        approved_by: null,
        approved_at: null
      })
      .in('id', punchIds)
      .then(({ error }) => {
        setApprovingPunchIds(prev => {
          const next = new Set(prev);
          punchIds.forEach(id => next.delete(id));
          return next;
        });

        if (error) {
          toast.error('Failed to unapprove shift');
          fetchTimeCards();
        }
      });
  };

  const approvePunches = async (punchIds: string[]) => {
    if (!currentUserId) return;

    const now = new Date().toISOString();
    setApprovingPunchIds(prev => new Set([...prev, ...punchIds]));
    setTimeCards(prev => prev.map(card => ({
      ...card,
      punchesByDay: Object.fromEntries(
        Object.entries(card.punchesByDay).map(([day, dayPunches]: [string, any]) => [
          day,
          dayPunches.map((p: any) => 
            punchIds.includes(p.id) 
              ? { ...p, approved_by: currentUserId, approved_at: now }
              : p
          )
        ])
      )
    })));

    supabase
      .from('time_punches')
      .update({ 
        approved_by: currentUserId,
        approved_at: now
      })
      .in('id', punchIds)
      .then(({ error }) => {
        setApprovingPunchIds(prev => {
          const next = new Set(prev);
          punchIds.forEach(id => next.delete(id));
          return next;
        });

        if (error) {
          toast.error(error.message?.includes(OPEN_SHIFT_APPROVE_REASON) ? OPEN_SHIFT_APPROVE_REASON : 'Failed to approve punches');
          fetchTimeCards();
        } else {
          setApprovalWarning(null);
          invalidateShiftFlags(queryClient);
        }
      });
  };

  const handleApproveDay = async (dayPunches: any[]) => {
    if (getDayFlags(dayPunches).hasOpenShift) {
      toast.error(OPEN_SHIFT_APPROVE_REASON);
      return;
    }
    const dayFlagRows = getDayFlags(dayPunches).flags;
    const hasAutoClockOut = hasCode(dayFlagRows, 'auto_clock_out');
    const hasOvertime = hasCode(dayFlagRows, 'overtime');
    const hasExtendedBreak = hasCode(dayFlagRows, 'long_break');
    const hasBreakViolation = hasCode(dayFlagRows, 'no_meal_break') || hasCode(dayFlagRows, 'second_meal_missing');

    if (reviewLabelsFor(dayPunches).length > 0) {
      const shiftClockIn = dayPunches.find((p: any) => p.punch_type === 'clock_in');
      const shiftDate = shiftClockIn ? getDateInTimezone(new Date(shiftClockIn.punch_time), timezone) : '';
      const userId = shiftClockIn?.user_id || '';
      const locationId = currentLocation?.id || '';

      setApprovalWarning({
        punches: dayPunches,
        type: 'day',
        hasBreakViolation,
        hasAutoClockOut,
        hasOvertime,
        hasExtendedBreak,
        shiftInfo: { dayPunches, userId, locationId, shiftDate },
      });
      return;
    }
    await approvePunches(dayPunches.map(p => p.id));
  };

  // ─── Filtering & counts ───────────────────────────────────────────
  const periodDates = useMemo(() => {
    if (!selectedPeriod) return [];

    const dates: { value: string; label: string }[] = [];
    let current = parseDateStringInTimezone(selectedPeriod.startDate, timezone);
    const end = parseDateStringInTimezone(selectedPeriod.endDate, timezone);

    while (current <= end) {
      const value = getDateInTimezone(current, timezone);
      dates.push({
        value,
        label: formatDateTimeInTimezone(current, timezone, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      });
      current = addDays(current, 1);
    }

    return dates;
  }, [selectedPeriod, timezone]);

  // Employee header total = server hours over the UNFILTERED card (filters never shrink it).
  const timeCardsWithHours = useMemo(
    () => timeCards.map((card: any) => ({ ...card, totalHours: cardServerHours(card.punchesByDay, shiftHoursMap) })),
    [timeCards, shiftHoursMap],
  );

  const filteredCards = useMemo(() => {
    let cards = filterEmployee === 'all' 
      ? timeCardsWithHours 
      : timeCardsWithHours.filter(card => card.profile.id === filterEmployee);
    
    if (filterDay !== 'all') {
      cards = cards.map(card => {
        const filteredPunchesByDay: { [key: string]: any[] } = {};
        Object.entries(card.punchesByDay).forEach(([day, punches]) => {
          if (day === filterDay) {
            filteredPunchesByDay[day] = punches as any[];
          }
        });
        return {
          ...card,
          punchesByDay: filteredPunchesByDay
        };
      }).filter(card => Object.keys(card.punchesByDay).length > 0);
    }
    
    if (filterFlag !== 'all') {
      cards = cards
        .map((card) => {
          const filteredPunchesByDay: { [key: string]: any[] } = {};

          Object.entries(card.punchesByDay).forEach(([day, dayPunches]: [string, any]) => {
            const flags = getDayFlags(dayPunches);

            if (filterFlag === 'flagged' && flags.hasAnyFlag) {
              filteredPunchesByDay[day] = dayPunches;
              return;
            }

            if (filterFlag === 'auto_punch' && flags.hasAutoClockOut) {
              filteredPunchesByDay[day] = dayPunches;
              return;
            }

            if (filterFlag === 'break_violation' && flags.hasBreakViolation) {
              filteredPunchesByDay[day] = dayPunches;
              return;
            }

            if (filterFlag === 'open_shift' && flags.hasOpenShift) {
              filteredPunchesByDay[day] = dayPunches;
            }
          });

          return {
            ...card,
            punchesByDay: filteredPunchesByDay,
          };
        })
        .filter((card) => Object.keys(card.punchesByDay).length > 0);
    }

    return cards;
  }, [timeCardsWithHours, filterEmployee, filterDay, filterFlag, flagIndex]);

  const countShiftsAwaitingApproval = (cards: typeof timeCards) => {
    return cards.reduce((sum, card) => {
      const daysWithUnapproved = Object.values(card.punchesByDay).filter(
        (dayPunches: any[]) => {
          const hasUnapproved = dayPunches.some((p: any) => !p.approved_at);
          if (!hasUnapproved) return false;
          const flags = getDayFlags(dayPunches);
          return !flags.hasOpenShift;
        }
      );
      return sum + daysWithUnapproved.length;
    }, 0);
  };

  const totalPunchesAwaitingApproval = countShiftsAwaitingApproval(timeCards);
  const filteredPunchesAwaitingApproval = countShiftsAwaitingApproval(filteredCards);

  const handleApproveAll = async () => {
    const cleanPunchIds: string[] = [];
    const flaggedShifts: { employeeName: string, date: string, flags: string[] }[] = [];
    let hasAnyFlags = false;
    const flaggedCodes = new Set<string>();
    
    filteredCards.forEach(card => {
      Object.entries(card.punchesByDay).forEach(([day, dayPunches]: [string, any]) => {
        const hasUnapproved = dayPunches.some((p: any) => !p.approved_at);
        if (!hasUnapproved) return;
        
        const dayFlags = getDayFlags(dayPunches);
        if (dayFlags.hasOpenShift) return;
        
        const flags = reviewLabelsFor(dayPunches);
        const codes = dayFlags.flags.flatMap((r) => r.flags || []);
        
        if (flags.length > 0) {
          hasAnyFlags = true;
          codes.forEach((c) => flaggedCodes.add(c));
          flaggedShifts.push({
            employeeName: displayEmployeeName(card.profile),
            date: day,
            flags
          });
        } else {
          dayPunches.forEach((p: any) => {
            if (!p.approved_at) cleanPunchIds.push(p.id);
          });
        }
      });
    });

    if (cleanPunchIds.length === 0 && flaggedShifts.length === 0) {
      toast.info('No punches to approve');
      return;
    }

    if (hasAnyFlags) {
      setApprovalWarning({ 
        punches: [], 
        type: 'all', 
        flaggedShifts,
        cleanPunchIds,
        hasAutoClockOut: flaggedCodes.has('auto_clock_out'),
        hasBreakViolation: flaggedCodes.has('no_meal_break') || flaggedCodes.has('second_meal_missing'),
        hasOvertime: flaggedCodes.has('overtime'),
        hasExtendedBreak: flaggedCodes.has('long_break')
      });
      return;
    }
    
    await approvePunches(cleanPunchIds);
  };

  // ─── Period status & close/reopen ─────────────────────────────────
  const getPeriodStatus = (period: any) => {
    const key = `${period.startDate}_${period.endDate}`;
    return periodStatuses[key];
  };

  const handleClosePeriod = async (opts?: { resyncTips?: boolean }) => {
    if (!selectedPeriod || !currentLocation) return;

    if (totalPunchesAwaitingApproval > 0) {
      toast.error(`Cannot close pay period: ${totalPunchesAwaitingApproval} shift(s) still need approval`);
      return;
    }

    const startDate = selectedPeriod.startDate;
    const endDate = selectedPeriod.endDate;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setClosingPeriod(true);

    // ── Closed-period guard ──────────────────────────────────────────
    // A period that was already closed once has audited tip numbers. Re-closing
    // it (after a reopen) must NOT silently re-pull tips from the POS and restate
    // history — only an explicit resyncTips request may do that.
    let hasBeenClosedBefore = false;
    try {
      const { data: existingPeriods } = await supabase
        .from('pay_periods')
        .select('closed_at')
        .eq('start_date', startDate)
        .eq('end_date', endDate)
        .or(`location_id.eq.${currentLocation.id},location_id.is.null`);
      hasBeenClosedBefore = (existingPeriods ?? []).some((p) => !!p.closed_at);
    } catch { /* non-blocking */ }

    const shouldSyncTips = opts?.resyncTips === true || !hasBeenClosedBefore;

    if (!shouldSyncTips) {
      console.log('[PayrollReview] Closed-period guard: skipping tip re-sync (period previously closed)');
    }

    if (shouldSyncTips) try {

      // Detect which POS this location uses so we sync tips from the right source
      const { data: cloverIntegration } = await supabase
        .from('location_integrations')
        .select('id')
        .eq('location_id', currentLocation.id)
        .eq('integration_type', 'clover')
        .eq('is_active', true)
        .maybeSingle();

      const isClover = !!cloverIntegration;
      toast.info(isClover ? 'Syncing tips from Clover...' : 'Syncing tips from QuBeyond...');

      const url = isClover
        ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/clover-sync`
        : `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sales-service?action=sync-tips`;

      const payload = isClover
        ? { action: 'sync_range', locationId: currentLocation.id, startDate, endDate }
        : { locationId: currentLocation.id, startDate, endDate };

      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;

      const syncResponse = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
          'apikey': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify(payload),
      });

      if (syncResponse.ok) {
        const syncData = await syncResponse.json();
        console.log('[PayrollReview] Tips sync result:', syncData);
        const syncedDays = isClover
          ? (Array.isArray(syncData.results) ? syncData.results.length : 0)
          : (syncData.synced ?? 0);
        if (syncedDays > 0) {
          toast.success(`Synced tips for ${syncedDays} days`);
        }
      } else {
        console.warn('[PayrollReview] Tips sync failed, continuing with close');
      }
    } catch (tipSyncError) {
      console.warn('[PayrollReview] Tips sync error (non-blocking):', tipSyncError);
    }


    const { error } = await supabase
      .from('pay_periods')
      .upsert(
        {
          location_id: currentLocation.id,
          start_date: startDate,
          end_date: endDate,
          status: 'closed',
          closed_at: new Date().toISOString(),
          closed_by: user.id,
        },
        { onConflict: 'location_id,start_date,end_date' }
      );

    setClosingPeriod(false);

    if (error) {
      // The close guard explains what's blocking in plain words; show only that.
      // Anything else (policy/SQL text) stays out of the toast.
      const message = typeof error.message === 'string' ? error.message : '';
      if (message.startsWith('Cannot close pay period:')) {
        toast.error(message.slice(0, 500));
      } else {
        console.error('[PayrollReview] Close pay period failed:', error);
        toast.error('Failed to close pay period');
      }
      return;
    }

    toast.success('Pay period closed');
    generatePayPeriods();
  };

  const handleReopenPeriod = async () => {
    if (!selectedPeriod) return;

    // Reopen exactly the record shown for this store (its own row, or the
    // legacy null-store row) — never every row that shares these dates.
    const record = getPeriodStatus(selectedPeriod);
    if (!record?.id) return;

    const { error } = await supabase
      .from('pay_periods')
      .update({
        status: 'open',
        closed_at: null,
        closed_by: null,
      })
      .eq('id', record.id);

    if (error) {
      toast.error('Failed to reopen pay period');
      return;
    }

    toast.success('Pay period reopened');
    generatePayPeriods();
  };

  // ─── Payroll Summary & Exports ────────────────────────────────────
  const getWeekStartForDate = (dateStr: string): string => {
    const weekdayShort = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(
      parseDateStringInTimezone(dateStr, timezone)
    );
    const map: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
    const dow = map[weekdayShort] ?? 0;
    const weekStart = addDays(parseDateStringInTimezone(dateStr, timezone), -dow);
    return getDateInTimezone(weekStart, timezone);
  };

  // Hours classification (Reg / OT / DT) comes ONLY from the server payroll_hours
  // function — state rules (daily, CA 7th day, weekly, NV cutoff/24h window) live there.
  // No wage fallback: a missing wage is flagged and blocks export.
  const payrollSummaryMemo = useMemo(() => {
    const otMultiplier = laborRules?.overtime_multiplier ?? 1.5;
    const dtMultiplier = laborRules?.double_time_multiplier ?? 2.0;
    const rows = payrollHoursQuery.data || [];
    const nameById = buildPayrollNameById(timeCards);

    const summary = rows.map(r => {
      // Blank wage = missing (flagged). $0 = intentional (e.g. owner/salaried), not flagged.
      const wageMissing = r.wage == null;
      const wage = wageMissing ? 0 : Number(r.wage) || 0;
      const grossWages = (r.regular_hours * wage) + (r.ot_hours * wage * otMultiplier) + (r.dt_hours * wage * dtMultiplier) + (r.pto_hours * wage);
      const tips = employeeTipShares.find(t => t.userId === r.user_id)?.totalTips || 0;
      return {
        name: payrollExportName(r, nameById),
        odId: r.user_id,
        wage,
        wageMissing,
        regularHours: r.regular_hours,
        overtimeHours: r.ot_hours,
        ptoHours: r.pto_hours,
        doubleOvertimeHours: r.dt_hours,
        openShiftCount: r.open_shift_count,
        tips,
        grossWages,
        totalCompensation: grossWages + tips,
      };
    });

    const filteredSummary = summary
      .filter(emp => emp.regularHours > 0 || emp.overtimeHours > 0 || emp.doubleOvertimeHours > 0 || emp.ptoHours > 0 || emp.tips > 0)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const totals = filteredSummary.reduce((acc, emp) => ({
      regularHours: acc.regularHours + emp.regularHours,
      overtimeHours: acc.overtimeHours + emp.overtimeHours,
      doubleOvertimeHours: acc.doubleOvertimeHours + emp.doubleOvertimeHours,
      ptoHours: acc.ptoHours + emp.ptoHours,
      tips: acc.tips + emp.tips,
      grossWages: acc.grossWages + emp.grossWages,
      totalCompensation: acc.totalCompensation + emp.totalCompensation
    }), { regularHours: 0, overtimeHours: 0, doubleOvertimeHours: 0, ptoHours: 0, tips: 0, grossWages: 0, totalCompensation: 0 });

    const openShiftCount = filteredSummary.reduce((n, e) => n + e.openShiftCount, 0);
    const wageMissingNames = filteredSummary.filter(e => e.wageMissing).map(e => e.name);
    return { employees: filteredSummary, totals, openShiftCount, wageMissingNames };
  }, [payrollHoursQuery.data, laborRules, employeeTipShares, timeCards]);

  const calculatePayrollSummary = () => payrollSummaryMemo;

  const groupPunchesByWeek = (punchesByDay: { [key: string]: any[] }) => {
    const weeks: {
      [weekKey: string]: { start: Date; end: Date; days: { [day: string]: any[] } };
    } = {};

    const getWeekStartStr = (dateStr: string) => {
      const weekdayShort = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(
        parseDateStringInTimezone(dateStr, timezone)
      );
      const map: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
      const dow = map[weekdayShort] ?? 0;
      const weekStart = addDays(parseDateStringInTimezone(dateStr, timezone), -dow);
      return getDateInTimezone(weekStart, timezone);
    };

    Object.entries(punchesByDay).forEach(([day, punches]) => {
      const dayDate = parseDateStringInTimezone(day, timezone);

      if (selectedPeriod) {
        if (dayDate < selectedPeriod.start || dayDate > selectedPeriod.end) return;
      }

      const weekStartStr = getWeekStartStr(day);
      const weekStart = parseDateStringInTimezone(weekStartStr, timezone);
      const weekEndStr = getDateInTimezone(addDays(weekStart, 6), timezone);
      const weekEnd = getEndOfDateStringInTimezone(weekEndStr, timezone);
      const weekKey = weekStartStr;

      if (!weeks[weekKey]) {
        weeks[weekKey] = { start: weekStart, end: weekEnd, days: {} };
      }
      weeks[weekKey].days[day] = punches;
    });

    return Object.entries(weeks).sort(([a], [b]) => a.localeCompare(b));
  };

  // Blocks export when hours aren't final or a wage is missing. Returns true if export may proceed.
  const checkExportReady = (summary: ReturnType<typeof calculatePayrollSummary>): boolean => {
    if (payrollHoursQuery.isLoading) { toast.error('Payroll hours are still loading'); return false; }
    if (payrollHoursQuery.isError) { toast.error("Can't export: payroll hours failed to load. Try again."); return false; }
    // Missing wage never blocks: gross shows 0 and a note lists the names.
    if (summary.openShiftCount > 0) { toast.error(`Can't export: ${summary.openShiftCount} shift(s) need a clock-out`); return false; }
    return true;
  };

  const exportToCSV = () => {
    const summary = calculatePayrollSummary();
    if (!checkExportReady(summary)) return;
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const headers = ['Employee', 'Hourly Wage', 'Regular Hours', 'Overtime Hours', 'Double Time Hours', 'PTO Hours', 'Tips', 'Gross Wages', 'Total Compensation'];
    const rows = summary.employees.map(emp => [
      esc(emp.name || ''),
      emp.wageMissing ? 'wage missing' : emp.wage.toFixed(2),
      emp.regularHours.toFixed(2),
      emp.overtimeHours.toFixed(2),
      emp.doubleOvertimeHours.toFixed(2),
      emp.ptoHours.toFixed(2),
      emp.tips.toFixed(2),
      emp.grossWages.toFixed(2),
      emp.totalCompensation.toFixed(2)
    ]);
    const t = summary.totals;
    rows.push(['TOTALS', '', t.regularHours.toFixed(2), t.overtimeHours.toFixed(2), t.doubleOvertimeHours.toFixed(2), t.ptoHours.toFixed(2), t.tips.toFixed(2), t.grossWages.toFixed(2), t.totalCompensation.toFixed(2)]);
    if (summary.wageMissingNames.length) {
      rows.push([esc(`Note: wage missing for ${summary.wageMissingNames.join(', ')} (gross wages shown as 0)`)]);
    }

    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll-${selectedPeriod.startDate}-to-${selectedPeriod.endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV exported');
  };

  const exportToPDF = () => {
    const summary = calculatePayrollSummary();
    if (!checkExportReady(summary)) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Please allow popups to export PDF');
      return;
    }
    const t = summary.totals;
    const escHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

    printWindow.document.write(`
      <html>
        <head>
          <title>Payroll Report - ${selectedPeriod.label}</title>
          <style>
            body { font-family: system-ui, sans-serif; padding: 40px; }
            h1 { font-size: 24px; margin-bottom: 8px; }
            h2 { font-size: 14px; color: #666; margin-bottom: 24px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { padding: 8px; text-align: left; border-bottom: 1px solid #ddd; }
            th { background: #f5f5f5; font-weight: 600; }
            .right { text-align: right; }
            .total { font-weight: bold; background: #f0f0f0; }
            .summary { margin-top: 24px; padding: 16px; background: #f9f9f9; border-radius: 8px; }
            .summary-row { display: flex; justify-content: space-between; padding: 4px 0; }
            .summary-total { font-size: 18px; font-weight: bold; border-top: 2px solid #333; margin-top: 8px; padding-top: 8px; }
          </style>
        </head>
        <body>
          <h1>Payroll Report</h1>
          <h2>${selectedPeriod.label}</h2>
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th class="right">Hourly Wage</th>
                <th class="right">Regular Hours</th>
                <th class="right">Overtime Hours</th>
                <th class="right">Double Time Hours</th>
                <th class="right">PTO Hours</th>
                <th class="right">Tips</th>
                <th class="right">Gross Wages</th>
                <th class="right">Total Compensation</th>
              </tr>
            </thead>
            <tbody>
              ${summary.employees.map(emp => `
                <tr>
                  <td>${escHtml(emp.name || '')}</td>
                  <td class="right">${emp.wageMissing ? 'wage missing' : `$${emp.wage.toFixed(2)}`}</td>
                  <td class="right">${emp.regularHours.toFixed(2)}</td>
                  <td class="right">${emp.overtimeHours.toFixed(2)}</td>
                  <td class="right">${emp.doubleOvertimeHours.toFixed(2)}</td>
                  <td class="right">${emp.ptoHours.toFixed(2)}</td>
                  <td class="right">$${emp.tips.toFixed(2)}</td>
                  <td class="right">$${emp.grossWages.toFixed(2)}</td>
                  <td class="right">$${emp.totalCompensation.toFixed(2)}</td>
                </tr>
              `).join('')}
              <tr class="total">
                <td>TOTALS</td>
                <td></td>
                <td class="right">${t.regularHours.toFixed(2)}</td>
                <td class="right">${t.overtimeHours.toFixed(2)}</td>
                <td class="right">${t.doubleOvertimeHours.toFixed(2)}</td>
                <td class="right">${t.ptoHours.toFixed(2)}</td>
                <td class="right">$${t.tips.toFixed(2)}</td>
                <td class="right">$${t.grossWages.toFixed(2)}</td>
                <td class="right">$${t.totalCompensation.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          ${summary.wageMissingNames.length ? `<p style="margin-top:12px;color:#b45309;"><strong>Note:</strong> wage missing for ${escHtml(summary.wageMissingNames.join(', '))} (gross wages shown as 0)</p>` : ''}
          <div class="summary">
            <div class="summary-row"><span>Total Regular Hours:</span><span>${t.regularHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Total Overtime Hours:</span><span>${t.overtimeHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Total Double Time Hours:</span><span>${t.doubleOvertimeHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Approved PTO Hours:</span><span>${t.ptoHours.toFixed(2)}</span></div>
            <div class="summary-row summary-total"><span>Total Gross Wages:</span><span>$${t.grossWages.toFixed(2)}</span></div>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  const currentPeriodStatus = selectedPeriod ? getPeriodStatus(selectedPeriod) : null;
  const isPeriodClosed = currentPeriodStatus?.status === 'closed';

  return {
    // Auth / location
    isAdmin,
    isManager,
    currentLocation,
    timezone,

    // Pay periods
    payPeriods,
    visiblePeriodCount,
    showMorePeriods: () => setVisiblePeriodCount((n) => n + 4),
    periodSummaries,
    selectedPeriod,
    setSelectedPeriod,
    getPeriodStatus,
    currentPeriodStatus,
    isPeriodClosed,
    closingPeriod,
    handleClosePeriod,
    handleReopenPeriod,

    // Time cards & punches
    timeCards: timeCardsWithHours,
    fetchTimeCards,
    editingShift,
    setEditingShift,
    showQuickEntry,
    setShowQuickEntry,
    deleteConfirmation,
    setDeleteConfirmation,
    handleDeletePunch,
    handleDeleteAllDayPunches,

    // Filters
    includeApproved,
    setIncludeApproved,
    filterEmployee,
    setFilterEmployee,
    filterDay,
    setFilterDay,
    filterFlag,
    setFilterFlag,
    viewMode,
    setViewMode,
    periodDates,
    filteredCards,

    // Approvals
    approvalWarning,
    setApprovalWarning,
    approvingPunchIds,
    handleApprovePunch,
    handleApproveDay,
    handleUnapproveDay,
    handleApproveAll,
    approvePunches,
    totalPunchesAwaitingApproval,
    filteredPunchesAwaitingApproval,

    // Calculations (passed to child components)
    dayHours,
    dayEstimated,
    hoursLoading: laborShiftHoursQuery.isLoading,
    hoursError: !!laborShiftHoursQuery.error,
    laborSource: laborSourceQuery.data ?? null,
    sortPunches,
    getDayFlags,
    shiftFlagsLoading: shiftFlagsQuery.isLoading,
    shiftFlagsError: !!shiftFlagsQuery.error,
    groupPunchesByWeek,

    // Payroll summary & exports
    calculatePayrollSummary,
    exportToCSV,
    exportToPDF,

    // Tips
    tipsLoading,
    employeeTipShares,
    totalTipPool,
    totalDistributedTips,
    totalHoursWithTips,
    dailyTips,
  };
}
