import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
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
import { getTimeOffCutoffMoment, formatCutoffLabel } from "@/utils/timeOffCutoff";
import { Calendar } from "@/components/ui/calendar";
import { useAuth } from "@/lib/auth";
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

  // Time-off cutoff settings
  const [cutoffEnabled, setCutoffEnabled] = useState(false);
  const [cutoffDaysBefore, setCutoffDaysBefore] = useState(7);
  const [cutoffTime, setCutoffTime] = useState("17:00");

  const today = format(new Date(), "yyyy-MM-dd");

  // RC-166: load which stores / dates are eligible for paid time off (the person's own stores).
  useEffect(() => {
    if (!open || requestType !== "paid") return;
    if (!authUser?.id) {
      setEligibility(null); // no signed-in user yet: keep the previous behavior
      return;
    }
    let cancelled = false;
    setEligibility(undefined);
    fetchPaidTimeOffEligibility(authUser.id, addDaysIso(today, -PAID_LOOKBACK_DAYS), today).then((stores) => {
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
  }, [open, requestType, authUser?.id]);

  /** New paid flow is on only when the server answered (0164 applied). */
  const paidStoreMode = requestType === "paid" && Array.isArray(eligibility);
  const eligibleStores = eligibility ?? [];
  const chosenStore = paidStoreMode ? eligibleStores.find((s) => s.locationId === paidLocationId) ?? null : null;
  const requestedDays = paidRequestDays(startDate, timeScope === "multi_day" ? endDate || startDate : startDate);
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
    if (blackoutDates.length === 0) {
      setHasBlackoutWarning(false);
      return;
    }

    const dates: string[] = [];

    if (timeScope === "full_day" || timeScope === "partial_day") {
      if (startDate) dates.push(startDate);
    } else if (timeScope === "multi_day") {
      if (startDate && endDate) {
        const [rangeStart, rangeEnd] = startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
        const start = parseDateStringInTimezone(rangeStart, timezone);
        const end = parseDateStringInTimezone(rangeEnd, timezone);
        const current = new Date(start);

        while (current <= end) {
          dates.push(format(current, "yyyy-MM-dd"));
          current.setDate(current.getDate() + 1);
        }
      }
    }

    const hasConflict = dates.some((date) => blackoutDates.includes(date));
    setHasBlackoutWarning(hasConflict);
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
        if (bad.length > 0) {
          toast.error(
            "Not eligible for paid time off at " + chosenStore.locationName + ": " + bad.map(shortDay).join(", ") +
              ". You need a published shift at that store in the same pay period.",
          );
          return;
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

      const autoDeny = isPastCutoff;
      const denialReason = autoDeny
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
        autoDeny
          ? "Submitted — flagged past cutoff, manager will review"
          : "Availability request submitted"
      );
      onSuccess();
      onOpenChange(false);
      resetForm();
    } catch (error: any) {
      console.error("Error submitting request:", error);
      // RC-166: the database's paid time off check (0165) names the store and dates; show it as-is.
      toast.error(paidEligibilityErrorMessage(error) ?? "Failed to submit request");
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
  };

  // Reset date when changing request type
  const handleRequestTypeChange = (newType: "paid" | "unpaid") => {
    setRequestType(newType);
    setStartDate("");
    setEndDate("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Request Time Off</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {hasBlackoutWarning && (
            <Alert variant="destructive">
              <AlertDescription>
                Warning: One or more selected dates are blackout dates. Your request can still be submitted but may require special approval.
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

          {paidStoreMode ? (
            chosenStore && (
              <div className="space-y-2" data-testid="paid-date-picker">
                <Label>{timeScope === "multi_day" ? "Dates" : "Date"} at {chosenStore.locationName}</Label>
                <p className="text-xs text-muted-foreground">
                  Grayed-out days don't qualify here: there was no published shift for you at this store in that pay period.
                </p>
                {timeScope === "multi_day" ? (
                  <Calendar
                    mode="range"
                    selected={startDate ? { from: dateOf(startDate), to: endDate ? dateOf(endDate) : undefined } : undefined}
                    onSelect={(r) => {
                      setStartDate(r?.from ? isoOf(r.from) : "");
                      setEndDate(r?.to ? isoOf(r.to) : "");
                    }}
                    disabled={(d) => !isPaidDateSelectable(isoOf(d), chosenStore, today)}
                    defaultMonth={dateOf(startDate || today)}
                    className="rounded-md border"
                  />
                ) : (
                  <Calendar
                    mode="single"
                    selected={startDate ? dateOf(startDate) : undefined}
                    onSelect={(d) => setStartDate(d ? isoOf(d) : "")}
                    disabled={(d) => !isPaidDateSelectable(isoOf(d), chosenStore, today)}
                    defaultMonth={dateOf(startDate || today)}
                    className="rounded-md border"
                  />
                )}
                {startDate && (
                  <p className="text-sm" data-testid="paid-picked-dates">
                    {timeScope === "multi_day" && endDate && endDate !== startDate
                      ? shortDay(startDate) + " – " + shortDay(endDate)
                      : shortDay(startDate)}
                  </p>
                )}
              </div>
            )
          ) : (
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

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmitClick}
            disabled={submitting || (requestType === "paid" && (eligibility === undefined || (paidStoreMode && eligibleStores.length === 0)))}
          >
            {submitting ? "Submitting..." : "Submit Request"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmPaidOpen} onOpenChange={setConfirmPaidOpen}>
        <AlertDialogContent data-testid="paid-store-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm paid time off</AlertDialogTitle>
            <AlertDialogDescription>{paidConfirmText(paidStoreName)}</AlertDialogDescription>
          </AlertDialogHeader>
          {paidStoreMode && confirmStores.length > 1 ? (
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
    </Dialog>
  );
}