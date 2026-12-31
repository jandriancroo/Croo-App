import { useState, useEffect } from "react";
import { AppDialog, AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader, AppDialogTitle } from "@/components/ui/app-dialog";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { differenceInHours, parseISO, format } from "date-fns";
import { useLocation } from "@/hooks/useLocation";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { parseDateStringInTimezone } from "@/utils/timezoneUtils";
import { blackoutAutoDenyReason, blackoutDaysInRequest } from "@/lib/timeOffAutoDeny";
import { getTimeOffCutoffMoment, formatCutoffLabel } from "@/utils/timeOffCutoff";
import { Calendar } from "@/components/ui/calendar";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/hooks/useUserRole";
import { fetchStoreUserIds, isMissingDbFunction } from "@/lib/multiStoreTimeOff";
import {
  type EligibleStore,
  PAID_LOOKBACK_DAYS,
  addDaysIso,
  fetchPaidTimeOffEligibility,
  ineligibleDays,
  isPaidDateSelectable,
  paidConfirmText,
  paidEligibilityErrorMessage,
  paidRequestDays,
  storesEligibleForAll,
} from "@/lib/paidTimeOffEligibility";

const isoOf = (d: Date) => format(d, "yyyy-MM-dd");
const dateOf = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const shortDay = (s: string) => format(dateOf(s), "MMM d");
// RC-168: smaller calendar for the two-column Request Time Off (32px days instead of 36px).
const COMPACT_CALENDAR_CLASSES = {
  head_cell: "text-muted-foreground rounded-md w-8 font-normal text-[0.75rem]",
  cell: "h-8 w-8 text-center text-sm p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected].day-outside)]:bg-accent/50 [&:has([aria-selected])]:bg-accent first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
  day: "inline-flex h-8 w-8 items-center justify-center rounded-lg p-0 text-sm font-normal hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:opacity-100",
};
const requestedDaysFor = (start: string, end: string, scope: string) =>
  paidRequestDays(start, scope === "multi_day" ? end || start : start);


interface RequestAvailabilityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function RequestAvailabilityDialog({ open, onOpenChange, onSuccess }: RequestAvailabilityDialogProps) {
  const { currentLocation } = useLocation();
  const { timezone } = useLocationTimezone();
  const [requestType, setRequestType] = useState<"paid" | "unpaid">("unpaid");
  const [timeScope, setTimeScope] = useState<"multi_day" | "full_day" | "partial_day">("full_day");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [blackoutDates, setBlackoutDates] = useState<string[]>([]);
  const [hasBlackoutWarning, setHasBlackoutWarning] = useState(false);
  // RC-147 (Jordan, Dec 15): paid time off belongs to the PERSON; this only makes the store link explicit
  // at submit. It does not change where any balance lives or how paid time off is counted.
  const [confirmPaidOpen, setConfirmPaidOpen] = useState(false);
  // RC-166 (Jordan, Dec 15): paid time off is picked per STORE. Location first, then only that store's eligible
  // dates can be picked (0164). undefined = still checking; null = 0164 not available -> previous behavior.
  const { user: authUser } = useAuth();
  const [eligibility, setEligibility] = useState<EligibleStore[] | null | undefined>(undefined);
  const [paidLocationId, setPaidLocationId] = useState("");
  // RC-166 item 8: org admins / super admins may file paid time off for someone else and/or override the
  // eligibility rule with a reason (0165 submit_paid_time_off_override; logged in paid_time_off_overrides).
  const { role, isSuperAdmin } = useUserRole();
  const canOverride = role === "org_admin" || !!isSuperAdmin;
  const [forUserId, setForUserId] = useState("");
  const [overrideOn, setOverrideOn] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [targetStores, setTargetStores] = useState<{ id: string; name: string }[]>([]);
  const targetUserId = canOverride && forUserId ? forUserId : authUser?.id;
  const onBehalf = !!(canOverride && forUserId && forUserId !== authUser?.id);

  // Time-off cutoff settings
  const [cutoffEnabled, setCutoffEnabled] = useState(false);
  const [cutoffDaysBefore, setCutoffDaysBefore] = useState(7);
  const [cutoffTime, setCutoffTime] = useState("17:00");

  const today = format(new Date(), "yyyy-MM-dd");

  // RC-166: load which stores / dates are eligible for paid time off (the person's own stores).
  useEffect(() => {
    if (!open || requestType !== "paid") return;
    if (!targetUserId) {
      setEligibility(null); // no signed-in user yet: keep the previous behavior
      return;
    }
    let cancelled = false;
    setEligibility(undefined);
    fetchPaidTimeOffEligibility(targetUserId, addDaysIso(today, -PAID_LOOKBACK_DAYS), today).then((stores) => {
      if (cancelled) return;
      setEligibility(stores);
      if (stores && stores.length > 0) {
        setPaidLocationId((prev) =>
          stores.some((s) => s.locationId === prev)
            ? prev
            : (stores.find((s) => s.locationId === currentLocation?.id) ?? stores[0]).locationId,
        );
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestType, targetUserId]);

  // RC-166 item 8: people at this store (for "Request for") and the target person's stores (override choices).
  useEffect(() => {
    if (!open || requestType !== "paid" || !canOverride || !currentLocation?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const ids = (await fetchStoreUserIds(currentLocation.id)).slice(0, 500);
        if (ids.length === 0) return;
        const { data } = await supabase.from("profiles").select("id, full_name").in("id", ids);
        if (!cancelled && data) {
          setPeople(
            (data as { id: string; full_name: string | null }[])
              .filter((p) => p.id !== authUser?.id)
              .map((p) => ({ id: p.id, name: p.full_name || "Team member" }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        }
      } catch {
        /* picker just stays empty */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestType, canOverride, currentLocation?.id]);

  useEffect(() => {
    if (!open || requestType !== "paid" || !canOverride || !targetUserId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.from("user_locations").select("location_id, locations(name)").eq("user_id", targetUserId);
        if (!cancelled) {
          setTargetStores(
            ((data || []) as any[])
              .filter((r) => r?.location_id)
              .map((r) => ({ id: String(r.location_id), name: String(r.locations?.name ?? "Store") })),
          );
        }
      } catch {
        if (!cancelled) setTargetStores([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, requestType, canOverride, targetUserId]);

  /** New paid flow is on only when the server answered (0164 applied). */
  const paidStoreMode = requestType === "paid" && Array.isArray(eligibility);
  const eligibleOnly = eligibility ?? [];
  // With the override on, any of the person's stores can be picked (days there may not qualify).
  const eligibleStores: EligibleStore[] = (() => {
    if (!(canOverride && overrideOn)) return eligibleOnly;
    const map = new Map(eligibleOnly.map((s) => [s.locationId, s]));
    const extra = targetStores.length > 0 ? targetStores : currentLocation ? [{ id: currentLocation.id, name: currentLocation.name }] : [];
    for (const t of extra) if (!map.has(t.id)) map.set(t.id, { locationId: t.id, locationName: t.name, dates: new Set() });
    return Array.from(map.values()).sort((a, b) => a.locationName.localeCompare(b.locationName));
  })();
  const chosenStore = paidStoreMode ? eligibleStores.find((s) => s.locationId === paidLocationId) ?? null : null;
  // RC-168: paid + a store picked = calendar shows, so the laptop layout goes two columns (phones always stack).
  const twoColumn = paidStoreMode && !!chosenStore;
  const overrideDays = paidStoreMode && overrideOn ? ineligibleDays(chosenStore, requestedDaysFor(startDate, endDate, timeScope)) : [];
  // Keep the picked store valid when the choices change (override toggled, different person).
  const storeKey = eligibleStores.map((s) => s.locationId).join(",");
  useEffect(() => {
    if (!paidStoreMode || eligibleStores.length === 0) return;
    if (eligibleStores.some((s) => s.locationId === paidLocationId)) return;
    setPaidLocationId((eligibleStores.find((s) => s.locationId === currentLocation?.id) ?? eligibleStores[0]).locationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paidStoreMode, storeKey]);
  /** Goes through the logged admin function (someone else's request, or days that don't qualify). */
  const useOverrideRpc = paidStoreMode && canOverride && (onBehalf || (overrideOn && overrideDays.length > 0));
  const requestedDays = requestedDaysFor(startDate, endDate, timeScope);
  const confirmStores = paidStoreMode ? storesEligibleForAll(eligibleStores, requestedDays) : [];
  const paidStoreName = paidStoreMode ? chosenStore?.locationName ?? "this store" : currentLocation?.name || "this store";
  // Blackout / settings come from the store the request goes to (chosen store for paid, current store otherwise).
  const settingsLocationId = paidStoreMode && chosenStore ? chosenStore.locationId : currentLocation?.id;

  useEffect(() => {
    if (settingsLocationId && open) {
      fetchLocationSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLocationId, open]);

  useEffect(() => {
    checkBlackoutDates();
  }, [startDate, endDate, blackoutDates, timeScope]);

  const fetchLocationSettings = async () => {
    if (!settingsLocationId) return;

    try {
      const { data, error } = await supabase
        .from("location_settings")
        .select("blackout_dates, time_off_cutoff_enabled, time_off_cutoff_days_before, time_off_cutoff_time")
        .eq("location_id", settingsLocationId)
        .maybeSingle();

      if (error) throw error;
      setBlackoutDates(data?.blackout_dates || []);
      setCutoffEnabled(!!(data as any)?.time_off_cutoff_enabled);
      if (typeof (data as any)?.time_off_cutoff_days_before === "number") setCutoffDaysBefore((data as any).time_off_cutoff_days_before);
      if ((data as any)?.time_off_cutoff_time) setCutoffTime(String((data as any).time_off_cutoff_time).slice(0, 5));
    } catch (error) {
      console.error("Error fetching location settings:", error);
    }
  };

  const checkBlackoutDates = () => {
    // Same day list + comparison the submit uses, so the warning and the auto-deny always agree.
    const end = timeScope === "multi_day" ? endDate : null;
    setHasBlackoutWarning(!!startDate && blackoutDaysInRequest(blackoutDates, startDate, end).length > 0);
  };

  const maxIsoDate = (a?: string, b?: string) => {
    if (!a) return b || "";
    if (!b) return a;
    return a >= b ? a : b;
  };

  // Paid can only be past/present. Unpaid can only be present/future.
  const getDateConstraints = (opts?: { min?: string; max?: string }) => {
    if (requestType === "paid") {
      return { ...opts, max: today };
    }
    return { ...opts, min: maxIsoDate(opts?.min, today) };
  };

  const calculateHours = (range?: { startDate: string; endDate?: string }) => {
    const effectiveStartDate = range?.startDate ?? startDate;
    const effectiveEndDate = range?.endDate ?? endDate;

    if (timeScope === "partial_day") {
      if (!startTime || !endTime) return 0;
      const start = parseISO(`2000-01-01T${startTime}`);
      const end = parseISO(`2000-01-01T${endTime}`);
      return Math.max(0, differenceInHours(end, start));
    } else if (timeScope === "full_day") {
      return 8; // Standard work day
    } else if (timeScope === "multi_day") {
      if (!effectiveStartDate || !effectiveEndDate) return 0;
      const [rangeStart, rangeEnd] =
        effectiveStartDate <= effectiveEndDate
          ? [effectiveStartDate, effectiveEndDate]
          : [effectiveEndDate, effectiveStartDate];

      const start = parseISO(rangeStart);
      const end = parseISO(rangeEnd);
      const days = Math.max(1, Math.ceil(differenceInHours(end, start) / 24) + 1);
      return days * 8; // 8 hours per day
    }
    return 0;
  };

  // Past-cutoff detection (only for future-dated unpaid requests)
  const cutoffInfo = (() => {
    if (!cutoffEnabled || !startDate || requestType !== "unpaid") return null;
    try {
      const cutoffMoment = getTimeOffCutoffMoment(startDate, cutoffDaysBefore, cutoffTime, timezone);
      const isPast = new Date() > cutoffMoment;
      return { cutoffMoment, isPast, label: formatCutoffLabel(cutoffDaysBefore, cutoffTime) };
    } catch {
      return null;
    }
  })();
  const isPastCutoff = !!cutoffInfo?.isPast;

  const validate = () => {
    if (!startDate) {
      toast.error("Please select a start date");
      return false;
    }
    if (timeScope === "multi_day" && !endDate) {
      toast.error("Please select an end date");
      return false;
    }
    return true;
  };

  /** Submit button: paid requests confirm the store first; unpaid submit straight away (unchanged). */
  const handleSubmitClick = () => {
    if (!validate()) return;
    if (requestType === "paid") {
      if (paidStoreMode) {
        if (!chosenStore) {
          toast.error("Pick a location first");
          return;
        }
        const bad = ineligibleDays(chosenStore, requestedDays);
        if (bad.length > 0 && !(canOverride && overrideOn)) {
          toast.error(
            "Not eligible for paid time off at " + chosenStore.locationName + ": " + bad.map(shortDay).join(", ") +
              ". You need a published shift at that store in the same pay period." +
              (canOverride ? " Org admins can turn on Override eligibility and enter a reason." : ""),
          );
          return;
        }
        if (useOverrideRpc) {
          const reason = overrideReason.trim();
          if (!reason) {
            toast.error("Enter a reason. It's saved in the override log.");
            return;
          }
          if (reason.length > 500) {
            toast.error("Reason is too long (500 characters max).");
            return;
          }
        }
      }
      setConfirmPaidOpen(true);
      return;
    }
    handleSubmit();
  };

  const handleSubmit = async () => {
    if (!validate()) return;

    // Store dates as user entered them - don't reorder
    setSubmitting(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const hours = calculateHours({ startDate, endDate });

      // RC-166 item 8: someone else's request, or days that don't qualify → the logged admin function (0165).
      if (requestType === "paid" && useOverrideRpc && chosenStore && targetUserId) {
        const { error: rpcError } = await (supabase.rpc as any)("submit_paid_time_off_override", {
          _user_id: targetUserId,
          _location_id: chosenStore.locationId,
          _time_scope: timeScope,
          _start_date: startDate,
          _end_date: timeScope === "multi_day" ? endDate || startDate : startDate,
          _start_time: timeScope === "partial_day" ? startTime : null,
          _end_time: timeScope === "partial_day" ? endTime : null,
          _hours_requested: hours,
          _notes: notes || null,
          _reason: overrideReason.trim(),
        });
        if (rpcError) {
          if (isMissingDbFunction(rpcError)) {
            toast.error("Override isn't available yet: the database update for it (0165) hasn't been applied. Nothing was saved.");
            return;
          }
          throw rpcError;
        }
        toast.success(
          onBehalf
            ? "Paid time off request created for " + (people.find((p) => p.id === targetUserId)?.name ?? "them") + " (logged)"
            : "Paid time off request submitted with override (logged)",
        );
        onSuccess();
        onOpenChange(false);
        resetForm();
        return;
      }

      // Blackout dates of the store the request goes to, re-read at submit (the form's copy could be stale).
      let submitBlackouts = blackoutDates;
      if (settingsLocationId) {
        const { data: fresh } = await supabase
          .from("location_settings")
          .select("blackout_dates")
          .eq("location_id", settingsLocationId)
          .maybeSingle();
        if (fresh) submitBlackouts = (fresh as { blackout_dates?: string[] | null }).blackout_dates || [];
      }
      const blackoutDays = blackoutDaysInRequest(
        submitBlackouts,
        startDate,
        timeScope === "multi_day" ? endDate || startDate : startDate,
      );
      const blackoutDeny = blackoutDays.length > 0;

      // Blackout (Dec 16) wins over the past-cutoff reason; both save status "denied".
      const autoDeny = blackoutDeny || isPastCutoff;
      const denialReason = blackoutDeny
        ? blackoutAutoDenyReason(blackoutDays)
        : autoDeny
        ? `Auto-denied: submitted after the ${cutoffInfo?.label} cutoff for the week of ${format(parseDateStringInTimezone(startDate, timezone), "MMM d")}. A manager can still approve in Availability.`
        : null;

      const { error } = await supabase.from("availability_requests").insert({
        user_id: user.id,
        // RC-166: paid = the store picked (eligible per 0164); unpaid keeps the previous value (person-level,
        // not used for anything store-specific). Before 0164: the store being viewed, as before.
        location_id: paidStoreMode ? chosenStore?.locationId : currentLocation?.id,
        request_type: requestType,
        time_scope: timeScope,
        start_date: startDate,
        end_date: timeScope === "multi_day" ? (endDate || startDate) : startDate,
        start_time: timeScope === "partial_day" ? startTime : null,
        end_time: timeScope === "partial_day" ? endTime : null,
        hours_requested: hours,
        notes: notes || null,
        status: autoDeny ? "denied" : "pending",
        denial_reason: denialReason,
        reviewed_at: autoDeny ? new Date().toISOString() : null,
      });

      if (error) throw error;

      toast.success(
        blackoutDeny
          ? "Request auto-denied: it falls on a blackout date. Time off isn't available on blackout dates."
          : autoDeny
          ? "Submitted — flagged past cutoff, manager will review"
          : "Availability request submitted"
      );
      onSuccess();
      onOpenChange(false);
      resetForm();
    } catch (error: any) {
      console.error("Error submitting request:", error);
      // RC-166: the database's paid time off check (0165) names the store and dates; show it as-is.
      toast.error(
        error?.code === "23505"
          ? "You already have a time-off request for this date. Edit or withdraw the existing request in Availability instead."
          : paidEligibilityErrorMessage(error) ?? "Failed to submit request"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setRequestType("unpaid");
    setTimeScope("full_day");
    setStartDate("");
    setEndDate("");
    setStartTime("09:00");
    setEndTime("17:00");
    setNotes("");
    setForUserId("");
    setOverrideOn(false);
    setOverrideReason("");
  };

  // Reset date when changing request type
  const handleRequestTypeChange = (newType: "paid" | "unpaid") => {
    setRequestType(newType);
    setStartDate("");
    setEndDate("");
  };

  return (
    <AppDialog open={open} onOpenChange={onOpenChange}>
      {/* RC-168: AppDialog template (90dvh cap, pinned title + buttons, only the form scrolls, ring room, Duo popup).
          Paid with a store picked: two columns on laptop (form left, smaller centered calendar right); phones stack. */}
      <AppDialogContent
        className={cn("sm:max-w-[500px]", twoColumn && "md:max-w-[760px]")}
        data-testid="request-time-off-dialog"
      >
        <AppDialogHeader>
          <AppDialogTitle>Request Time Off</AppDialogTitle>
        </AppDialogHeader>

        <AppDialogBody data-testid="request-time-off-body">
        <div
          className={cn("grid gap-4", twoColumn && "md:grid-cols-[minmax(0,1fr)_300px] md:gap-x-6")}
          data-testid="request-time-off-layout"
        >
        <div className={cn("space-y-4", twoColumn && "md:col-start-1 md:row-start-1")}>
          {hasBlackoutWarning && (
            <Alert variant="destructive">
              <AlertDescription>
                Warning: One or more selected dates are blackout dates. If you submit, this request will be auto-denied.
              </AlertDescription>
            </Alert>
          )}

          {isPastCutoff && (
            <Alert variant="destructive">
              <AlertDescription>
                Heads up: the cutoff for next week's time-off requests was <strong>{cutoffInfo?.label}</strong>. You can still submit, but it will be auto-denied and routed to a manager for manual review.
              </AlertDescription>
            </Alert>
          )}

          
          <div className="space-y-2">
            <Label htmlFor="request-type">Request Type</Label>
            <Select value={requestType} onValueChange={handleRequestTypeChange}>
              <SelectTrigger id="request-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="paid">Paid Sick Leave (Past/Present)</SelectItem>
                <SelectItem value="unpaid">Unpaid Time Off (Present/Future)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {requestType === "paid" && eligibility === undefined && (
            <p className="text-sm text-muted-foreground" data-testid="paid-location-loading">Checking which stores you can use…</p>
          )}

          {paidStoreMode && canOverride && (
            <div className="space-y-3 rounded-md border border-dashed p-3" data-testid="paid-admin-override">
              <div className="space-y-2">
                <Label htmlFor="paid-for-user">Request for</Label>
                <Select
                  value={forUserId || "__me__"}
                  onValueChange={(v) => {
                    setForUserId(v === "__me__" ? "" : v);
                    setStartDate("");
                    setEndDate("");
                  }}
                >
                  <SelectTrigger id="paid-for-user" data-testid="paid-for-user">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__me__">Me</SelectItem>
                    {people.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  data-testid="paid-override-toggle"
                  checked={overrideOn}
                  onChange={(e) => setOverrideOn(e.target.checked)}
                />
                Override eligibility (org admin): allow any of their stores and dates
              </label>
              {(overrideOn || onBehalf) && (
                <div className="space-y-1">
                  <Label htmlFor="paid-override-reason">Reason (required, saved in the override log)</Label>
                  <Textarea
                    id="paid-override-reason"
                    data-testid="paid-override-reason"
                    value={overrideReason}
                    maxLength={500}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    rows={2}
                  />
                </div>
              )}
            </div>
          )}

          {paidStoreMode && eligibleStores.length === 0 && (
            <Alert data-testid="paid-no-eligible">
              <AlertDescription>
                You don't have any dates that qualify for paid time off right now. Paid time off needs a published shift at the store in the same pay period.
              </AlertDescription>
            </Alert>
          )}

          {paidStoreMode && eligibleStores.length === 1 && (
            <div className="space-y-2">
              <Label>Location</Label>
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="paid-location-readonly">
                {eligibleStores[0].locationName}
              </div>
            </div>
          )}

          {paidStoreMode && eligibleStores.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="paid-location">Location</Label>
              <Select
                value={paidLocationId}
                onValueChange={(v) => {
                  setPaidLocationId(v);
                  setStartDate("");
                  setEndDate("");
                }}
              >
                <SelectTrigger id="paid-location" data-testid="paid-location-select">
                  <SelectValue placeholder="Pick a location" />
                </SelectTrigger>
                <SelectContent>
                  {eligibleStores.map((s) => (
                    <SelectItem key={s.locationId} value={s.locationId}>{s.locationName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="time-scope">Time Period</Label>
            <Select value={timeScope} onValueChange={(val) => setTimeScope(val as any)}>
              <SelectTrigger id="time-scope">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full_day">Full Work Day</SelectItem>
                <SelectItem value="partial_day">Partial Day (Specific Hours)</SelectItem>
                <SelectItem value="multi_day">Multiple Days</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {twoColumn && (
            <div
              className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm"
              data-testid="paid-selected-dates"
            >
              <span className="text-muted-foreground">Selected {timeScope === "multi_day" ? "dates" : "date"}</span>
              {startDate ? (
                <span className="font-medium" data-testid="paid-picked-dates">
                  {timeScope === "multi_day" && endDate && endDate !== startDate
                    ? shortDay(startDate) + " – " + shortDay(endDate)
                    : shortDay(startDate)}
                </span>
              ) : (
                <span className="text-muted-foreground">Pick on the calendar</span>
              )}
            </div>
          )}

          {!paidStoreMode && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="start-date">Start Date</Label>
              <Input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                {...getDateConstraints()}
              />
            </div>
            {timeScope === "multi_day" && (
              <div className="space-y-2">
                <Label htmlFor="end-date">End Date</Label>
                <Input
                  id="end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  {...getDateConstraints({ min: startDate || undefined })}
                />
              </div>
            )}
          </div>
          )}
        </div>

        {twoColumn && chosenStore && (
          <div
            className="flex flex-col items-center gap-2 md:col-start-2 md:row-start-1 md:row-span-2 md:border-l md:border-border/40 md:pl-6"
            data-testid="paid-date-picker"
          >
            <Label className="self-start md:self-center">{timeScope === "multi_day" ? "Dates" : "Date"} at {chosenStore.locationName}</Label>
                {timeScope === "multi_day" ? (
                  <Calendar
                    mode="range"
                    selected={startDate ? { from: dateOf(startDate), to: endDate ? dateOf(endDate) : undefined } : undefined}
                    onSelect={(r) => {
                      setStartDate(r?.from ? isoOf(r.from) : "");
                      setEndDate(r?.to ? isoOf(r.to) : "");
                    }}
                    disabled={(d) => (canOverride && overrideOn ? isoOf(d) > today : !isPaidDateSelectable(isoOf(d), chosenStore, today))}
                    defaultMonth={dateOf(startDate || today)}
                    className="rounded-md border p-2"
                    classNames={COMPACT_CALENDAR_CLASSES}
                  />
                ) : (
                  <Calendar
                    mode="single"
                    selected={startDate ? dateOf(startDate) : undefined}
                    onSelect={(d) => setStartDate(d ? isoOf(d) : "")}
                    disabled={(d) => (canOverride && overrideOn ? isoOf(d) > today : !isPaidDateSelectable(isoOf(d), chosenStore, today))}
                    defaultMonth={dateOf(startDate || today)}
                    className="rounded-md border p-2"
                    classNames={COMPACT_CALENDAR_CLASSES}
                  />
                )}
            <p className="max-w-[260px] text-center text-xs text-muted-foreground" data-testid="paid-calendar-legend">
              {canOverride && overrideOn
                ? "Override is on: any past or present day can be picked. Days without a published shift here in that pay period will be logged as an override."
                : "Grayed-out days don't qualify here: there was no published shift for you at this store in that pay period."}
            </p>
          </div>
        )}

        <div className={cn("space-y-4", twoColumn && "md:col-start-1 md:row-start-2")}>
          {timeScope === "partial_day" && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="start-time">Start Time</Label>
                <Input
                  id="start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="end-time">End Time</Label>
                <Input
                  id="end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="notes">Notes (Optional)</Label>
            <Textarea
              id="notes"
              placeholder="Add any additional information..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
            />
          </div>

          <div className="p-3 bg-muted rounded-md">
            <p className="text-sm">
              <strong>Hours Requested:</strong> {calculateHours()} hours
            </p>
          </div>
        </div>
        </div>
        </AppDialogBody>

        <AppDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmitClick}
            disabled={submitting || (requestType === "paid" && (eligibility === undefined || (paidStoreMode && eligibleStores.length === 0)))}
          >
            {submitting ? "Submitting..." : "Submit Request"}
          </Button>
        </AppDialogFooter>
      </AppDialogContent>

      <AlertDialog open={confirmPaidOpen} onOpenChange={setConfirmPaidOpen}>
        <AlertDialogContent data-testid="paid-store-confirm" className="max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm paid time off</AlertDialogTitle>
            <AlertDialogDescription>{paidConfirmText(paidStoreName)}</AlertDialogDescription>
          </AlertDialogHeader>
          {useOverrideRpc && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="paid-confirm-override">
              {onBehalf && <p>For: {people.find((p) => p.id === targetUserId)?.name ?? "Team member"}</p>}
              {overrideDays.length > 0 && (
                <p>Override: {overrideDays.map(shortDay).join(", ")} {overrideDays.length === 1 ? "doesn't" : "don't"} qualify at {paidStoreName}.</p>
              )}
              <p>Reason (logged): {overrideReason.trim()}</p>
            </div>
          )}
          {paidStoreMode && !useOverrideRpc && confirmStores.length > 1 ? (
            <div className="space-y-2">
              <Label htmlFor="paid-confirm-location">Location</Label>
              <Select value={paidLocationId} onValueChange={setPaidLocationId}>
                <SelectTrigger id="paid-confirm-location" data-testid="paid-confirm-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {confirmStores.map((s) => (
                    <SelectItem key={s.locationId} value={s.locationId}>{s.locationName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="paid-confirm-store">
              {paidStoreName}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmPaidOpen(false);
                handleSubmit();
              }}
            >
              Submit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppDialog>
  );
}