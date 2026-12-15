import { Layout } from "@/components/Layout";
import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Clock, Plus, List, CalendarDays } from "lucide-react";
import { useState } from "react";
import { RequestAvailabilityDialog } from "@/components/availability/RequestAvailabilityDialog";
import { ShortStaffedThresholdSetting } from "@/components/availability/ShortStaffedThresholdSetting";
import { SchedulingPreferencesSection } from "@/components/availability/SchedulingPreferencesSection";
import { AvailabilityRequestCard } from "@/components/availability/AvailabilityRequestCard";
import { AvailabilityDialogs } from "@/components/availability/AvailabilityDialogs";
import { AvailabilityCalendarView, expandDates } from "@/components/availability/AvailabilityCalendarView";
import { useAvailabilityData } from "@/hooks/useAvailabilityData";
import { useBlackoutApprovalGuard } from "@/components/availability/BlackoutApproveDialog";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { storeToday, countStatus } from "@/hooks/usePageStatus";

import { DuoPage } from '@/components/duo/DuoPage';
export default function Availability() {
  const data = useAvailabilityData();
  // RC-147: warn (not block) before approving a request that hits a blackout at any of the person's stores.
  const { confirmApprove, blackoutDialog } = useBlackoutApprovalGuard();
  const handleSetStatus = async (id: string, status: string) => {
    if (status === "approved") {
      const request = data.requests.find((r) => r.id === id);
      if (request && !(await confirmApprove(request))) return;
    }
    data.setSelectedRequest(id);
    data.setEditStatus(status);
  };
  const activeRequests = data.requests.filter((r) => r.status !== "withdrawn");
  const { timezone } = useLocationTimezone();
  const today = storeToday(timezone);
  const newToday = data.loading ? null : data.requests.filter((r) => Date.parse(r.created_at) >= Date.parse(today.startIso) && Date.parse(r.created_at) < Date.parse(today.endIso)).length;
  const availabilityText = countStatus(newToday, 'NEW REQUEST TODAY', 'NEW REQUESTS TODAY', 'NO NEW REQUESTS TODAY');
  const availabilityStatus = availabilityText ? { text: availabilityText } : undefined;
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);
  const dayRequests = selectedDate
    ? activeRequests.filter((r) => expandDates(r).includes(selectedDate))
    : [];
  const weekRequests = selectedWeek
    ? (() => {
        const [y, m, d] = selectedWeek.split("-").map(Number);
        const days: string[] = [];
        for (let i = 0; i < 7; i++) {
          const dt = new Date(Date.UTC(y, m - 1, d + i));
          days.push(dt.toISOString().slice(0, 10));
        }
        const daySet = new Set(days);
        return activeRequests.filter((r) => expandDates(r).some((ds) => daySet.has(ds)));
      })()
    : [];
  const weekEndLabel = selectedWeek
    ? (() => {
        const [y, m, d] = selectedWeek.split("-").map(Number);
        const end = new Date(Date.UTC(y, m - 1, d + 6));
        return end.toISOString().slice(0, 10);
      })()
    : null;

  if (data.roleLoading || data.loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <p>Loading availability...</p>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
    <DuoPage>
      <div>
        <PageTitle color="indigo" status={availabilityStatus} action={
          <Button onClick={() => data.setRequestDialogOpen(true)}>
            <Plus className="h-5 w-5 mr-2" />
            Request Time Off
          </Button>
        }>Availability</PageTitle>

        {!data.canApproveRequests && data.canViewSickTime && (
          <Card className="p-6 bg-primary/5 border-primary/20">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                <Clock className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Paid Time Off Balance</p>
                <p className="text-3xl font-bold">{data.myPtoBalance} hours</p>
              </div>
            </div>
          </Card>
        )}

        {/* Short-staffed alert - Manager Only */}
        {data.canApproveRequests && <ShortStaffedThresholdSetting />}

        {/* View toggle + Filters + Content */}
        <Card className="p-4 md:p-6">
          {/* View mode tabs */}
          <div className="inline-flex rounded-lg border p-1 bg-muted/40 mb-4">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                viewMode === "list"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <List className="h-4 w-4" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                viewMode === "calendar"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              Calendar
            </button>
          </div>

          {viewMode === "list" ? (
            <>
              <div className="flex flex-wrap gap-4 items-center mb-4">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="hide-past-main"
                    checked={data.hidePastRequests}
                    onCheckedChange={(checked) => data.setHidePastRequests(checked === true)}
                  />
                  <label htmlFor="hide-past-main" className="text-sm cursor-pointer text-muted-foreground whitespace-nowrap">
                    Hide past
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="show-withdrawn"
                    checked={data.showWithdrawn}
                    onCheckedChange={(checked) => data.setShowWithdrawn(checked === true)}
                  />
                  <label htmlFor="show-withdrawn" className="text-sm cursor-pointer text-muted-foreground whitespace-nowrap">
                    Show withdrawn
                  </label>
                </div>
                <div className="flex-1 min-w-[120px]">
                  <Select value={data.filterStatus} onValueChange={data.setFilterStatus}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="approved">Approved</SelectItem>
                      <SelectItem value="denied">Denied</SelectItem>
                      <SelectItem value="withdrawn">Withdrawn</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {!data.canApproveRequests && data.myLocationOptions.length > 1 && (
                  <div className="flex-1 min-w-[120px]" data-testid="my-requests-location-filter">
                    <Select value={data.myLocationFilter} onValueChange={data.setMyLocationFilter}>
                      <SelectTrigger aria-label="Filter by location">
                        <SelectValue placeholder="All locations" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All locations</SelectItem>
                        {data.myLocationOptions.map((l) => (
                          <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex-1 min-w-[120px]">
                  <Select value={data.filterType} onValueChange={data.setFilterType}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Types</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                      <SelectItem value="unpaid">Unpaid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="h-px bg-border mb-4" />

              <h2 className="text-lg font-semibold mb-4">
                {data.canApproveRequests ? "All Requests" : "My Requests"} ({data.filteredRequests.length})
              </h2>

              {data.filteredRequests.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">No requests found</p>
              ) : (
                <div className="space-y-6">
                  {data.sortedWeekKeys.map((weekKey) => {
                    const weekRequests = data.groupedByWeek[weekKey];
                    const weekLabel = data.getWeekLabel(weekKey);

                    return (
                      <div key={weekKey}>
                        <div className="flex items-center gap-3 mb-3">
                          <div className="text-sm font-semibold text-foreground">{weekLabel}</div>
                          <div className="flex-1 h-px bg-border" />
                          <div className="text-xs text-muted-foreground">
                            {weekRequests.length} request{weekRequests.length !== 1 ? "s" : ""}
                          </div>
                        </div>
                        <div className="space-y-3">
                          {weekRequests.map((request) => (
                            <AvailabilityRequestCard
                              key={request.id}
                              request={request}
                              canApproveRequests={data.canApproveRequests}
                              userId={data.user?.id}
                              formatTimeScope={data.formatTimeScope}
                              formatDayOfWeek={data.formatDayOfWeek}
                              formatRequestedDate={data.formatRequestedDate}
                              canReview={data.canReview(request.id)}
                              reviewHint={data.reviewBlockedHint(request.id)}
                              storeLabel={data.storeLabelFor(request)}
                              decisionLabel={data.decisionLabelFor(request)}
                              onSetStatus={handleSetStatus}
                              onEdit={data.openEditDialog}
                              onEmployeeEdit={data.openEmployeeEditDialog}
                              onDelete={data.openDeleteDialog}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <AvailabilityCalendarView
                requests={activeRequests}
                selectedDate={selectedDate}
                onSelectDate={(d) => {
                  setSelectedDate(d);
                  if (d) setSelectedWeek(null);
                }}
                selectedWeek={selectedWeek}
                onSelectWeek={(w) => {
                  setSelectedWeek(w);
                  if (w) setSelectedDate(null);
                }}
              />
              {(selectedDate || selectedWeek) && (() => {
                const list = selectedDate ? dayRequests : weekRequests;
                const heading = selectedDate
                  ? `Requests for ${new Date(`${selectedDate}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}`
                  : `Week of ${new Date(`${selectedWeek}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(`${weekEndLabel}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
                const emptyLabel = selectedDate ? "No requests for this day" : "No requests for this week";
                return (
                  <div className="mt-6 pt-6 border-t">
                    <h3 className="text-sm font-semibold mb-3">
                      {heading} ({list.length})
                    </h3>
                    {list.length === 0 ? (
                      <p className="text-muted-foreground text-sm text-center py-6">{emptyLabel}</p>
                    ) : (
                      <div className="space-y-3">
                        {list.map((request) => (
                          <AvailabilityRequestCard
                            key={request.id}
                            request={request}
                            canApproveRequests={data.canApproveRequests}
                            userId={data.user?.id}
                            formatTimeScope={data.formatTimeScope}
                            formatDayOfWeek={data.formatDayOfWeek}
                            formatRequestedDate={data.formatRequestedDate}
                            canReview={data.canReview(request.id)}
                            reviewHint={data.reviewBlockedHint(request.id)}
                            storeLabel={data.storeLabelFor(request)}
                            decisionLabel={data.decisionLabelFor(request)}
                            onSetStatus={handleSetStatus}
                            onEdit={data.openEditDialog}
                            onEmployeeEdit={data.openEmployeeEditDialog}
                            onDelete={data.openDeleteDialog}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </Card>

        {/* Scheduling Preferences - Manager Only */}
        {data.canApproveRequests && <SchedulingPreferencesSection />}

        <AvailabilityDialogs
          processing={data.processing}
          denyDialogOpen={data.denyDialogOpen}
          setDenyDialogOpen={data.setDenyDialogOpen}
          denialReason={data.denialReason}
          setDenialReason={data.setDenialReason}
          handleDeny={data.handleDeny}
          editDialogOpen={data.editDialogOpen}
          setEditDialogOpen={data.setEditDialogOpen}
          editRequestType={data.editRequestType}
          setEditRequestType={data.setEditRequestType}
          editTimeScope={data.editTimeScope}
          setEditTimeScope={data.setEditTimeScope}
          editStartDate={data.editStartDate}
          setEditStartDate={data.setEditStartDate}
          editEndDate={data.editEndDate}
          setEditEndDate={data.setEditEndDate}
          editStartTime={data.editStartTime}
          setEditStartTime={data.setEditStartTime}
          editEndTime={data.editEndTime}
          setEditEndTime={data.setEditEndTime}
          editHours={data.editHours}
          setEditHours={data.setEditHours}
          editStatus={data.editStatus}
          setEditStatus={data.setEditStatus}
          editNotes={data.editNotes}
          setEditNotes={data.setEditNotes}
          handleEditRequest={data.handleEditRequest}
          canReviewEditing={data.editingRequest ? data.canReview(data.editingRequest.id) : true}
          reviewEditingHint={data.editingRequest ? data.reviewBlockedHint(data.editingRequest.id) : null}
          deleteDialogOpen={data.deleteDialogOpen}
          setDeleteDialogOpen={data.setDeleteDialogOpen}
          handleDeleteRequest={data.handleDeleteRequest}
          employeeEditDialogOpen={data.employeeEditDialogOpen}
          setEmployeeEditDialogOpen={data.setEmployeeEditDialogOpen}
          employeeEditNotes={data.employeeEditNotes}
          setEmployeeEditNotes={data.setEmployeeEditNotes}
          handleEmployeeEditRequest={data.handleEmployeeEditRequest}
        />

        {blackoutDialog}

        <RequestAvailabilityDialog
          open={data.requestDialogOpen}
          onOpenChange={data.setRequestDialogOpen}
          onSuccess={data.fetchData}
        />
      </div>
    </DuoPage>
    </Layout>
  );
}
