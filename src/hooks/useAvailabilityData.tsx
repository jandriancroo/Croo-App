import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";
import { format, startOfWeek, isBefore, isThisWeek, addWeeks, isSameWeek } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { useUserRole } from "@/hooks/useUserRole";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { useRolePermissions } from "@/hooks/useRolePermissions";
import {
  useAvailabilityReviewPermissions,
  canReviewRequest,
  reviewHint,
  reviewChainErrorMessage,
} from "@/lib/availabilityReviewChain";
import { reviewAvailabilityRequest, type ReviewDecision } from "@/lib/availabilityRequestReview";
import { paidEligibilityErrorMessage } from "@/lib/paidTimeOffEligibility";
import { ALL_LOCATIONS, filterMyRequestsByLocation, myRequestLocationOptions, myRequestStoreLabel } from "@/lib/myTimeOffRequests";
import {
  fetchTimeOffStoreInfo,
  fetchStoreUserIds,
  chunk,
  mergeById,
  submittedAtLabel,
  withdrawTimeOffRequest,
  decisionLabel,
  type TimeOffStoreInfoMap,
} from "@/lib/multiStoreTimeOff";
import {
  formatDateTimeInTimezone,
  parseDateStringInTimezone,
} from "@/utils/timezoneUtils";

/** Format a date-only string (YYYY-MM-DD) in the given timezone — safe from off-by-one bugs */
const fmtDateTZ = (dateStr: string, pattern: string, tz: string): string => {
  // Use noon UTC to guarantee the date lands on the correct calendar day in any timezone
  return formatInTimeZone(new Date(`${dateStr}T12:00:00Z`), tz, pattern);
};

export interface AvailabilityRequest {
  id: string;
  user_id: string;
  /** Store the request was submitted from (RC-147: it can be another of the person's stores). */
  location_id?: string | null;
  request_type: string;
  time_scope: string;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  hours_requested: number;
  status: string;
  denial_reason: string | null;
  notes: string | null;
  created_at: string;
  edited_by: string | null;
  edited_at: string | null;
  profiles: {
    full_name: string;
    nickname: string | null;
    profile_photo_url: string | null;
  };
  editor?: {
    full_name: string;
  } | null;
}

export function useAvailabilityData() {
  const { user } = useAuth();
  const { canApproveRequests, loading: roleLoading } = useUserRole();
  const { currentLocation, locations: myLocations } = useAppLocation();
  const { timezone: TZ } = useLocationTimezone();
  const fmtDate = (dateStr: string, pattern: string) => fmtDateTZ(dateStr, pattern, TZ);
  const { canViewSickTime } = useRolePermissions();

  const [requests, setRequests] = useState<AvailabilityRequest[]>([]);
  // RC-147: submitted-from store names, decision store and blackouts (0163). Empty until loaded / if not applied.
  const [storeInfo, setStoreInfo] = useState<TimeOffStoreInfoMap>({});
  // Bumped after each load so review permissions refresh with the list.
  const [reviewRefresh, setReviewRefresh] = useState(0);
  const [myPtoBalance, setMyPtoBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  // Filter state
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [hidePastRequests, setHidePastRequests] = useState(true);
  const [showWithdrawn, setShowWithdrawn] = useState(false);
  // RC-166: employee "My Requests" location filter (default All). Managers' store list is unchanged.
  const [myLocationFilter, setMyLocationFilter] = useState<string>(ALL_LOCATIONS);

  // Dialog state
  const [denyDialogOpen, setDenyDialogOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<string | null>(null);
  const [denialReason, setDenialReason] = useState("");
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingRequest, setEditingRequest] = useState<AvailabilityRequest | null>(null);
  const [editRequestType, setEditRequestType] = useState<"paid" | "unpaid">("unpaid");
  const [editTimeScope, setEditTimeScope] = useState<"multi_day" | "full_day" | "partial_day">("full_day");
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editStartTime, setEditStartTime] = useState("09:00");
  const [editEndTime, setEditEndTime] = useState("17:00");
  const [editHours, setEditHours] = useState("");
  const [editStatus, setEditStatus] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingRequestId, setDeletingRequestId] = useState<string | null>(null);

  const [employeeEditDialogOpen, setEmployeeEditDialogOpen] = useState(false);
  const [employeeEditingRequest, setEmployeeEditingRequest] = useState<AvailabilityRequest | null>(null);
  const [employeeEditNotes, setEmployeeEditNotes] = useState("");

  const DEFAULT_PTO_HOURS = 40;

  useEffect(() => {
    if (currentLocation) {
      fetchData();
    }
  }, [user, canApproveRequests, currentLocation]);

  // Time-off approval chain (0155): which requests the signed-in user may approve/deny, per the server rule.
  const reviewPermissions = useAvailabilityReviewPermissions(
    requests.map((r) => r.id),
    !!user && canApproveRequests,
    reviewRefresh,
  );
  const canReview = (requestId: string | null | undefined) => canReviewRequest(reviewPermissions, requestId);
  const reviewBlockedHint = (requestId: string | null | undefined) => reviewHint(reviewPermissions, requestId);

  // Handle quick status changes from dropdown
  useEffect(() => {
    if (selectedRequest && editStatus && !editDialogOpen) {
      const applyQuickStatusChange = async () => {
        setProcessing(true);
        try {
          // Same write the schedule pop-up cards use (src/lib/availabilityRequestReview.ts).
          // RC-147: records the store the manager is in (0163); pending etc. keep the original write.
          await reviewAvailabilityRequest(selectedRequest, editStatus as ReviewDecision, {
            decisionLocationId: currentLocation?.id ?? null,
          });
          toast.success(`Request ${editStatus}`);
          fetchData();
        } catch (error: any) {
          console.error("Error updating status:", error);
          toast.error(reviewChainErrorMessage(error) ?? "Failed to update status");
        } finally {
          setProcessing(false);
          setSelectedRequest(null);
          setEditStatus("");
        }
      };
      applyQuickStatusChange();
    }
  }, [selectedRequest, editStatus, editDialogOpen]);

  const fetchData = async () => {
    if (!user || !currentLocation) return;

    try {
      setLoading(true);

      if (canApproveRequests) {
        const { data: requestsData, error: requestsError } = await supabase
          .from("availability_requests")
          .select(`
            *,
            profiles!availability_requests_user_id_fkey(full_name, nickname, profile_photo_url),
            editor:profiles!availability_requests_edited_by_fkey(full_name)
          `)
          .eq("location_id", currentLocation.id)
          .order("created_at", { ascending: false });

        if (requestsError) throw requestsError;

        // RC-147: also requests this store's people submitted at their OTHER stores. The database (0162
        // SELECT policy, same org) decides which of those this manager may see; before 0162 is applied it
        // only returns stores the manager already has access to. Any error here keeps the single-store list.
        let rows = (requestsData || []) as AvailabilityRequest[];
        try {
          const storeUserIds = await fetchStoreUserIds(currentLocation.id);
          const extra: AvailabilityRequest[] = [];
          for (const part of chunk(storeUserIds)) {
            const { data: crossData, error: crossError } = await supabase
              .from("availability_requests")
              .select(`
                *,
                profiles!availability_requests_user_id_fkey(full_name, nickname, profile_photo_url),
                editor:profiles!availability_requests_edited_by_fkey(full_name)
              `)
              .in("user_id", part)
              .neq("location_id", currentLocation.id)
              .order("created_at", { ascending: false });
            if (!crossError && crossData) extra.push(...(crossData as AvailabilityRequest[]));
          }
          if (extra.length > 0) {
            rows = mergeById(rows, extra).sort(
              (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
            );
          }
        } catch (crossErr) {
          console.warn("Cross-store time-off requests unavailable:", crossErr);
        }
        setRequests(rows);
        setReviewRefresh((n) => n + 1);
        fetchTimeOffStoreInfo(rows.map((r) => r.id)).then((info) => setStoreInfo(info ?? {}));
      } else {
        const { data: requestsData, error: requestsError } = await supabase
          .from("availability_requests")
          .select(`
            *,
            profiles!availability_requests_user_id_fkey(full_name, nickname, profile_photo_url)
          `)
          .eq("user_id", user.id)
          // RC-166: the employee's own requests from ALL their stores (was: only the store being viewed).
          // RLS still decides what comes back.
          .order("created_at", { ascending: false });

        if (requestsError) throw requestsError;
        setRequests(requestsData || []);
        fetchTimeOffStoreInfo((requestsData || []).map((r: { id: string }) => r.id)).then((info) => setStoreInfo(info ?? {}));

        const currentYear = new Date().getFullYear();
        const { data: ptoData } = await supabase
          .from("availability_requests")
          .select("hours_requested")
          .eq("user_id", user.id)
          .eq("request_type", "paid")
          .eq("status", "approved")
          .gte("start_date", `${currentYear}-01-01`)
          .lte("start_date", `${currentYear}-12-31`);

        const usedPto = (ptoData || []).reduce((sum, req) => sum + (req.hours_requested || 0), 0);
        setMyPtoBalance(DEFAULT_PTO_HOURS - usedPto);
      }
    } catch (error: any) {
      console.error("Error fetching data:", error);
      toast.error("Failed to load availability data");
    } finally {
      setLoading(false);
    }
  };

  const handleDeny = async () => {
    if (!selectedRequest) return;
    setProcessing(true);
    try {
      // Same write path as approve / quick deny; records the store the manager is in (RC-147).
      await reviewAvailabilityRequest(selectedRequest, "denied", {
        decisionLocationId: currentLocation?.id ?? null,
        denialReason: denialReason || null,
      });
      toast.success("Request denied");
      setDenyDialogOpen(false);
      setDenialReason("");
      setSelectedRequest(null);
      fetchData();
    } catch (error: any) {
      console.error("Error denying request:", error);
      toast.error(reviewChainErrorMessage(error) ?? "Failed to deny request");
    } finally {
      setProcessing(false);
    }
  };

  const openEditDialog = (request: AvailabilityRequest) => {
    setEditingRequest(request);
    setEditRequestType((request.request_type as any) || "unpaid");
    setEditTimeScope((request.time_scope as any) || "full_day");
    setEditStartDate(request.start_date);
    setEditEndDate(request.end_date || "");
    setEditStartTime(request.start_time || "09:00");
    setEditEndTime(request.end_time || "17:00");
    setEditHours(request.hours_requested.toString());
    setEditStatus(request.status);
    setEditNotes(request.notes || "");
    setEditDialogOpen(true);
  };

  const handleEditRequest = async () => {
    if (!editingRequest) return;
    setProcessing(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");
      const payload: any = {
        request_type: editRequestType,
        time_scope: editTimeScope,
        start_date: editStartDate,
        end_date: editTimeScope === "multi_day" ? (editEndDate || editStartDate) : editStartDate,
        start_time: editTimeScope === "partial_day" ? (editStartTime || null) : null,
        end_time: editTimeScope === "partial_day" ? (editEndTime || null) : null,
        hours_requested: parseFloat(editHours),
        status: editStatus,
        notes: editNotes || null,
        edited_by: user.id,
        edited_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("availability_requests")
        .update(payload)
        .eq("id", editingRequest.id);
      if (error) throw error;
      toast.success("Request updated");
      setEditDialogOpen(false);
      setEditingRequest(null);
      fetchData();
    } catch (error: any) {
      console.error("Error updating request:", error);
      toast.error(paidEligibilityErrorMessage(error) ?? reviewChainErrorMessage(error) ?? "Failed to update request");
    } finally {
      setProcessing(false);
    }
  };

  const openDeleteDialog = (requestId: string) => {
    setDeletingRequestId(requestId);
    setDeleteDialogOpen(true);
  };

  const openEmployeeEditDialog = (request: AvailabilityRequest) => {
    setEmployeeEditingRequest(request);
    setEmployeeEditNotes(request.notes || "");
    setEmployeeEditDialogOpen(true);
  };

  const handleEmployeeEditRequest = async () => {
    if (!employeeEditingRequest) return;
    setProcessing(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");
      const { error } = await supabase
        .from("availability_requests")
        .update({
          notes: employeeEditNotes || null,
          status: "pending",
          edited_by: user.id,
          edited_at: new Date().toISOString(),
          reviewed_by: null,
          reviewed_at: null,
        })
        .eq("id", employeeEditingRequest.id);
      if (error) throw error;
      toast.success("Request updated and resubmitted for approval");
      setEmployeeEditDialogOpen(false);
      setEmployeeEditingRequest(null);
      fetchData();
    } catch (error: any) {
      console.error("Error updating request:", error);
      toast.error(reviewChainErrorMessage(error) ?? "Failed to update request");
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteRequest = async () => {
    if (!deletingRequestId) return;
    setProcessing(true);
    try {
      // RC-147: works from any of the person's stores once 0163 is applied; records the store acted from.
      await withdrawTimeOffRequest(deletingRequestId, currentLocation?.id);
      toast.success("Request withdrawn. It stays on record.");
      setDeleteDialogOpen(false);
      setDeletingRequestId(null);
      fetchData();
    } catch (error: any) {
      console.error("Error deleting request:", error);
      toast.error(error?.message || "Failed to withdraw request");
    } finally {
      setProcessing(false);
    }
  };

  // Formatting helpers
  const formatTimeScope = (request: AvailabilityRequest) => {
    if (request.time_scope === "partial_day") {
      const dateStr = fmtDate(request.start_date, "MMM d");
      const timeRange = `${format(new Date(`2000-01-01T${request.start_time}`), "h:mm a")} - ${format(new Date(`2000-01-01T${request.end_time}`), "h:mm a")}`;
      return `${dateStr} • ${timeRange}`;
    } else if (request.time_scope === "multi_day") {
      const start = request.start_date;
      const end = request.end_date;
      if (!end) return fmtDate(start, "MMM d");
      const [rangeStart, rangeEnd] = start <= end ? [start, end] : [end, start];
      return `${fmtDate(rangeStart, "MMM d")} - ${fmtDate(rangeEnd, "MMM d")}`;
    } else {
      return fmtDate(request.start_date, "MMM d");
    }
  };

  const formatDayOfWeek = (request: AvailabilityRequest) => {
    if (request.time_scope === "multi_day") {
      const start = request.start_date;
      const end = request.end_date;
      if (!end) return fmtDate(start, "EEE");
      const [rangeStart, rangeEnd] = start <= end ? [start, end] : [end, start];
      return `${fmtDate(rangeStart, "EEE")} - ${fmtDate(rangeEnd, "EEE")}`;
    }
    return fmtDate(request.start_date, "EEEE");
  };

  const formatRequestedDate = (createdAt: string) => {
    const options: Intl.DateTimeFormatOptions = {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    };
    // Fall back to the browser's local time when no store timezone is available
    if (!TZ) return new Intl.DateTimeFormat("en-US", options).format(new Date(createdAt));
    return formatDateTimeInTimezone(createdAt, TZ, options);
  };

  // Filtering & grouping
  const currentWeekStart = startOfWeek(new Date(), { weekStartsOn: 0 });

  const filteredRequests = requests.filter((request) => {
    if (hidePastRequests) {
      const requestDate = parseDateStringInTimezone(request.start_date, TZ);
      if (isBefore(requestDate, currentWeekStart)) return false;
    }
    if (request.status === "withdrawn" && !showWithdrawn && filterStatus !== "withdrawn") return false;
    if (filterStatus !== "all" && request.status !== filterStatus) return false;
    if (filterType !== "all" && request.request_type !== filterType) return false;
    if (!canApproveRequests && filterMyRequestsByLocation([request], myLocationFilter).length === 0) return false;
    return true;
  });

  const getWeekKey = (dateStr: string) => {
    const date = parseDateStringInTimezone(dateStr, TZ);
    const weekStart = startOfWeek(date, { weekStartsOn: 1 });
    return format(weekStart, "yyyy-MM-dd");
  };

  const getWeekLabel = (weekKeyStr: string): string => {
    // Compute Sunday = Monday + 6 days using noon UTC to avoid timezone issues
    const mondayNoon = new Date(`${weekKeyStr}T12:00:00Z`);
    mondayNoon.setUTCDate(mondayNoon.getUTCDate() + 6);
    const sundayStr = mondayNoon.toISOString().slice(0, 10);
    const startLabel = fmtDate(weekKeyStr, "MMM d");
    const endLabel = fmtDate(sundayStr, "MMM d, yyyy");
    const dateRange = `${startLabel} – ${endLabel}`;

    const weekStart = parseDateStringInTimezone(weekKeyStr, TZ);
    const now = new Date();
    if (isThisWeek(weekStart, { weekStartsOn: 1 })) return `This Week (${dateRange})`;
    if (isSameWeek(weekStart, addWeeks(now, 1), { weekStartsOn: 1 })) return `Next Week (${dateRange})`;
    if (isSameWeek(weekStart, addWeeks(now, -1), { weekStartsOn: 1 })) return `Last Week (${dateRange})`;
    return dateRange;
  };

  const sortedRequests = [...filteredRequests].sort((a, b) =>
    a.start_date.localeCompare(b.start_date)
  );

  const groupedByWeek = sortedRequests.reduce((acc, request) => {
    const weekKey = getWeekKey(request.start_date);
    if (!acc[weekKey]) acc[weekKey] = [];
    acc[weekKey].push(request);
    return acc;
  }, {} as Record<string, AvailabilityRequest[]>);

  // Within each week group, show newest requests first (created_at descending)
  Object.values(groupedByWeek).forEach((group) =>
    group.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  );

  const sortedWeekKeys = Object.keys(groupedByWeek).sort();

  /** "Submitted at Sewell" for a request from another of the person's stores; null for this store. */
  const storeLabelFor = (request: AvailabilityRequest) =>
    canApproveRequests
      ? submittedAtLabel(request.location_id, currentLocation?.id, {
          serverName: storeInfo[request.id]?.submittedLocationName,
          myLocations,
        })
      : // RC-166 My Requests: paid shows its store; unpaid is person-level (no store label).
        myRequestStoreLabel(request, { serverName: storeInfo[request.id]?.submittedLocationName, myLocations });

  const myLocationOptions = canApproveRequests
    ? []
    : myRequestLocationOptions(
        requests,
        myLocations,
        Object.fromEntries(Object.values(storeInfo).map((i) => [i.submittedLocationId ?? "", i.submittedLocationName])),
      );

  return {
    user,
    canApproveRequests,
    canViewSickTime,
    roleLoading,
    loading,
    processing,
    myPtoBalance,
    // Filters
    filterStatus, setFilterStatus,
    filterType, setFilterType,
    myLocationFilter, setMyLocationFilter, myLocationOptions,
    hidePastRequests, setHidePastRequests,
    showWithdrawn, setShowWithdrawn,
    // Request dialog
    requestDialogOpen, setRequestDialogOpen,
    // Deny dialog
    denyDialogOpen, setDenyDialogOpen,
    selectedRequest, setSelectedRequest,
    denialReason, setDenialReason,
    handleDeny,
    // Edit dialog
    editDialogOpen, setEditDialogOpen,
    editingRequest,
    editRequestType, setEditRequestType,
    editTimeScope, setEditTimeScope,
    editStartDate, setEditStartDate,
    editEndDate, setEditEndDate,
    editStartTime, setEditStartTime,
    editEndTime, setEditEndTime,
    editHours, setEditHours,
    editStatus, setEditStatus,
    editNotes, setEditNotes,
    openEditDialog,
    handleEditRequest,
    // Delete dialog
    deleteDialogOpen, setDeleteDialogOpen,
    openDeleteDialog,
    handleDeleteRequest,
    // Employee edit dialog
    employeeEditDialogOpen, setEmployeeEditDialogOpen,
    employeeEditNotes, setEmployeeEditNotes,
    openEmployeeEditDialog,
    handleEmployeeEditRequest,
    // Data
    requests,
    filteredRequests,
    groupedByWeek,
    sortedWeekKeys,
    // Formatters
    formatTimeScope,
    formatDayOfWeek,
    formatRequestedDate,
    getWeekLabel,
    // Refetch
    fetchData,
    // RC-147 multi-store
    storeInfo,
    storeLabelFor,
    decisionLabelFor: (request: AvailabilityRequest) => decisionLabel(storeInfo[request.id], request.status),
    // Approval chain
    canReview,
    reviewBlockedHint,
  };
}
